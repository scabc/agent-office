import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { CliAuthStatus, DiscoveredCli } from '../../shared/types.ts';
import { CLI_DRIVERS, getCliDriverSpec, type CliDriverSpec } from './cliDrivers.ts';

let shellPathReadyWaiter: (() => Promise<void>) | null = null;

export function registerShellPathReadyWaiter(waiter: (() => Promise<void>) | null): void {
  shellPathReadyWaiter = waiter;
}

export async function awaitShellPathReady(): Promise<void> {
  if (!shellPathReadyWaiter) return;
  try {
    await shellPathReadyWaiter();
  } catch {
    // ignore shell path waiter failure
  }
}

const MAX_PROBE_CACHE_ENTRIES = 64;

function setBoundedCacheEntry<T extends { ts: number }>(
  cache: Map<string, T>,
  key: string,
  value: T,
  ttlMs: number,
  maxEntries = MAX_PROBE_CACHE_ENTRIES,
): void {
  const now = value.ts;
  if (cache.has(key)) {
    cache.delete(key);
  }
  cache.set(key, value);
  if (cache.size > maxEntries) {
    for (const [k, v] of cache) {
      if (now - v.ts >= ttlMs) {
        cache.delete(k);
      }
    }
    while (cache.size > maxEntries) {
      const oldest = cache.keys().next().value;
      if (oldest === undefined) break;
      cache.delete(oldest);
    }
  }
}

export function findDriverExecutable(preset: string, overridePath?: string): string | null {
  const overrideHit = checkOverrideExecutable(overridePath);
  if (overrideHit) return overrideHit;
  const driver = getCliDriverSpec(preset);
  if (!driver) return null;
  for (const cmd of driver.commands) {
    const hit = findCliExecutable(cmd);
    if (hit) return hit;
  }
  return null;
}

function isExecutableFile(filePath: string): boolean {
  try {
    fs.accessSync(filePath, fs.constants.X_OK);
    return fs.statSync(filePath).isFile();
  } catch {
    return false;
  }
}

function getSearchDirs(): string[] {
  const home = os.homedir();
  const envDirs = (process.env.PATH || '').split(path.delimiter).filter(Boolean);
  const nvmDirs: string[] = [];
  const nvmRoot = path.join(home, '.nvm', 'versions', 'node');
  try {
    if (fs.existsSync(nvmRoot)) {
      const versions = fs
        .readdirSync(nvmRoot)
        .filter((v) => !v.startsWith('.'))
        .sort((a, b) => b.localeCompare(a, undefined, { numeric: true }));
      for (const ver of versions) {
        nvmDirs.push(path.join(nvmRoot, ver, 'bin'));
      }
    }
  } catch {
    // ignore nvm scan errors
  }

  const extraDirs =
    process.platform === 'win32'
      ? [
          path.join(process.env.APPDATA || path.join(home, 'AppData', 'Roaming'), 'npm'),
          path.join(home, '.local', 'bin'),
        ]
      : [
          path.join(home, '.local', 'bin'),
          '/opt/homebrew/bin',
          '/opt/homebrew/sbin',
          '/usr/local/bin',
          path.join(home, '.npm-global', 'bin'),
          path.join(home, '.pnpm-home'),
          path.join(home, 'Library', 'pnpm'),
          path.join(home, '.volta', 'bin'),
          path.join(home, '.bun', 'bin'),
          path.join(home, '.cargo', 'bin'),
          path.join(home, '.kiro', 'bin'),
          path.join(home, '.opencode', 'bin'),
          path.join(home, '.cursor', 'bin'),
          path.join(home, 'bin'),
          ...nvmDirs,
          '/usr/bin',
          '/bin',
        ];

  const seen = new Set<string>();
  const merged: string[] = [];
  for (const dir of [...envDirs, ...extraDirs]) {
    const trimmed = dir.trim();
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    merged.push(trimmed);
  }
  return merged;
}

export function checkOverrideExecutable(overridePath?: string): string | null {
  if (!overridePath || !overridePath.trim()) return null;
  const p = overridePath.trim();
  return isExecutableFile(p) ? p : null;
}

export function findCliExecutable(cmd: string, overridePath?: string): string | null {
  const overrideHit = checkOverrideExecutable(overridePath);
  if (overrideHit) return overrideHit;

  const trimmed = cmd.trim();
  if (!trimmed) return null;
  if (path.isAbsolute(trimmed) || trimmed.includes('/') || trimmed.includes('\\')) {
    return isExecutableFile(trimmed) ? trimmed : null;
  }

  const exts =
    process.platform === 'win32'
      ? (process.env.PATHEXT || '.EXE;.CMD;.BAT;.COM').split(';').filter(Boolean)
      : [''];

  for (const dir of getSearchDirs()) {
    for (const ext of exts) {
      const candidate = path.join(dir, `${trimmed}${ext}`);
      if (isExecutableFile(candidate)) return candidate;
    }
  }
  return null;
}

async function probeOllamaStatus(): Promise<{ reachable: boolean; models: string[] }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 800);
  try {
    const res = await fetch('http://127.0.0.1:11434/api/tags', { signal: controller.signal });
    if (!res.ok) return { reachable: false, models: [] };
    const data = (await res.json()) as { models?: { name: string }[] };
    return { reachable: true, models: (data.models || []).map((m) => m.name) };
  } catch {
    return { reachable: false, models: [] };
  } finally {
    clearTimeout(timer);
  }
}

export function parseClaudeAuthStatus(
  raw: string,
  envHasKey: boolean,
): { authStatus: CliAuthStatus; authDetail: string } {
  const trimmed = raw.trim();
  if (trimmed) {
    try {
      const parsed = JSON.parse(trimmed) as { loggedIn?: unknown; authMethod?: unknown };
      if (parsed.loggedIn === true) {
        const method =
          parsed.authMethod === 'oauth_token'
            ? 'OAuth'
            : typeof parsed.authMethod === 'string' && parsed.authMethod
              ? parsed.authMethod
              : '账号';
        return { authStatus: 'authenticated', authDetail: `已登录 · ${method}` };
      }
    } catch {
      if (/logged in/i.test(trimmed)) {
        return { authStatus: 'authenticated', authDetail: '已登录' };
      }
    }
  }
  if (envHasKey) {
    return { authStatus: 'authenticated', authDetail: '已配置 ANTHROPIC_API_KEY' };
  }
  return { authStatus: 'unauthenticated', authDetail: '未登录，请执行 claude auth login' };
}

export function parseCodexAuthStatus(
  raw: string,
  envHasKey: boolean,
): { authStatus: CliAuthStatus; authDetail: string } {
  const cleaned = stripAnsi(raw).trim();
  if (!/\bnot logged in\b|\blogged out\b|\bunauthenticated\b/i.test(cleaned)) {
    const loggedMatch = cleaned.match(/logged in(?:\s+using\s+([^\r\n]+))?/i);
    if (loggedMatch) {
      const via = loggedMatch[1]?.trim();
      return {
        authStatus: 'authenticated',
        authDetail: via ? `已登录 · ${via.slice(0, 32)}` : '已登录',
      };
    }
  }
  if (envHasKey) {
    return { authStatus: 'authenticated', authDetail: '已配置 OPENAI_API_KEY' };
  }
  return { authStatus: 'unauthenticated', authDetail: '未登录，请执行 codex login' };
}

export function parseOpencodeAuthList(
  raw: string,
  envKeysSet: string[],
): { authStatus: CliAuthStatus; authDetail: string } {
  const cleaned = stripAnsi(raw).trim();
  if (/\b(stored|environment|oauth|api)\b/i.test(cleaned)) {
    return { authStatus: 'authenticated', authDetail: '已登录 · 本机凭证/环境变量' };
  }
  if (envKeysSet.length > 0) {
    return { authStatus: 'authenticated', authDetail: `已配置 ${envKeysSet[0]}` };
  }
  return { authStatus: 'unauthenticated', authDetail: '未配置凭证，请执行 opencode auth login' };
}

export function parseKiroWhoami(
  raw: string,
  ok: boolean,
  envHasKey: boolean,
): { authStatus: CliAuthStatus; authDetail: string } {
  const cleaned = stripAnsi(raw).trim();
  if (ok && cleaned && !/not logged in/i.test(cleaned)) {
    return { authStatus: 'authenticated', authDetail: `已登录 · ${cleaned.slice(0, 48)}` };
  }
  if (envHasKey) {
    return { authStatus: 'authenticated', authDetail: '已配置 KIRO_API_KEY' };
  }
  return { authStatus: 'unauthenticated', authDetail: '未登录，请执行 kiro-cli login' };
}

const authCache = new Map<
  string,
  { authStatus: CliAuthStatus; authDetail: string; ts: number }
>();
const authInFlight = new Map<string, Promise<{ authStatus: CliAuthStatus; authDetail: string }>>();
const AUTH_CACHE_TTL_MS = 30_000;

function runAuthCmd(
  binaryPath: string,
  args: string[],
  timeoutMs = 1800,
): Promise<{ stdout: string; stderr: string; ok: boolean }> {
  return new Promise((resolve) => {
    execFile(
      binaryPath,
      args,
      {
        timeout: timeoutMs,
        maxBuffer: 128 * 1024,
        env: { ...process.env, NO_COLOR: '1', FORCE_COLOR: '0' },
      },
      (err, stdout, stderr) => {
        resolve({
          stdout: String(stdout || ''),
          stderr: String(stderr || ''),
          ok: !err,
        });
      },
    );
  });
}

function getSetEnvKeys(keys?: string[]): string[] {
  if (!keys || keys.length === 0) return [];
  return keys.filter((k) => Boolean(process.env[k]?.trim()));
}

async function probeCliAuthStatus(
  driver: CliDriverSpec,
  binaryPath: string,
  forceRefresh = false,
): Promise<{ authStatus: CliAuthStatus; authDetail: string }> {
  const cacheKey = `${driver.id}:${binaryPath}`;
  if (!forceRefresh) {
    const cached = authCache.get(cacheKey);
    if (cached && Date.now() - cached.ts < AUTH_CACHE_TTL_MS) {
      return { authStatus: cached.authStatus, authDetail: cached.authDetail };
    }
  }

  const inFlightKey = `${cacheKey}:${forceRefresh ? '1' : '0'}`;
  const existingInFlight = authInFlight.get(inFlightKey);
  if (existingInFlight) {
    return existingInFlight;
  }

  const task = (async (): Promise<{ authStatus: CliAuthStatus; authDetail: string }> => {
    const setEnvKeys = getSetEnvKeys(driver.authEnvKeys);
    const home = os.homedir();
    let res: { authStatus: CliAuthStatus; authDetail: string };

    if (driver.id === 'claude') {
      const r = await runAuthCmd(binaryPath, ['auth', 'status']);
      res = parseClaudeAuthStatus(`${r.stdout}\n${r.stderr}`, setEnvKeys.includes('ANTHROPIC_API_KEY'));
    } else if (driver.id === 'codex') {
      const r = await runAuthCmd(binaryPath, ['login', 'status']);
      res = parseCodexAuthStatus(`${r.stdout}\n${r.stderr}`, setEnvKeys.includes('OPENAI_API_KEY'));
    } else if (driver.id === 'gemini') {
      const hasOAuthFile =
        fs.existsSync(path.join(home, '.gemini', 'oauth_creds.json')) ||
        fs.existsSync(path.join(home, '.gemini', 'google_accounts.json'));
      if (setEnvKeys.length > 0) {
        res = { authStatus: 'authenticated', authDetail: `已配置 ${setEnvKeys[0]}` };
      } else if (hasOAuthFile) {
        res = { authStatus: 'authenticated', authDetail: '已登录 · Google OAuth' };
      } else {
        res = { authStatus: 'unauthenticated', authDetail: '未登录，请运行 gemini 完成登录' };
      }
    } else if (driver.id === 'agy') {
      const hasAgyData = fs.existsSync(path.join(home, '.gemini', 'antigravity'));
      res = hasAgyData
        ? { authStatus: 'authenticated', authDetail: '复用本机 Antigravity 登录态' }
        : { authStatus: 'unknown', authDetail: '需确认 Antigravity 客户端登录态' };
    } else if (driver.id === 'opencode') {
      const r = await runAuthCmd(binaryPath, ['auth', 'list']);
      res = parseOpencodeAuthList(`${r.stdout}\n${r.stderr}`, setEnvKeys);
    } else if (driver.id === 'kiro') {
      const r = await runAuthCmd(binaryPath, ['whoami']);
      res = parseKiroWhoami(`${r.stdout}\n${r.stderr}`, r.ok, setEnvKeys.includes('KIRO_API_KEY'));
    } else if (driver.id === 'openclaw') {
      if (setEnvKeys.includes('OPENAI_API_KEY')) {
        res = { authStatus: 'authenticated', authDetail: '已配置 OPENAI_API_KEY' };
      } else if (setEnvKeys.length > 0) {
        res = {
          authStatus: 'partial',
          authDetail: `已配置 ${setEnvKeys[0]}，默认 openai/gpt-5.5 未鉴权`,
        };
      } else {
        res = { authStatus: 'unauthenticated', authDetail: '未检测到鉴权，请配置服务商 Key' };
      }
    } else if (setEnvKeys.length > 0) {
      res = { authStatus: 'authenticated', authDetail: `已配置 ${setEnvKeys[0]}` };
    } else {
      res = { authStatus: 'unknown', authDetail: '需在终端完成登录或配置 API Key' };
    }

    setBoundedCacheEntry(authCache, cacheKey, { ...res, ts: Date.now() }, AUTH_CACHE_TTL_MS);
    return res;
  })().finally(() => {
    authInFlight.delete(inFlightKey);
  });

  authInFlight.set(inFlightKey, task);
  return task;
}

const versionCache = new Map<string, { version: string | null; ts: number }>();
const versionInFlight = new Map<string, Promise<string | null>>();
const VERSION_CACHE_TTL_MS = 30_000;

function stripAnsi(str: string): string {
  return str.replace(/\x1B(?:[@-Z\\-_]|\[[0-?]*[ -/]*[@-~])/g, '');
}

export async function probeCliVersion(
  binaryPath: string,
  options?: { forceRefresh?: boolean; timeoutMs?: number },
): Promise<string | null> {
  const cached = versionCache.get(binaryPath);
  if (!options?.forceRefresh && cached && Date.now() - cached.ts < VERSION_CACHE_TTL_MS) {
    return cached.version;
  }

  const inFlightKey = `${binaryPath}:${options?.forceRefresh ? '1' : '0'}`;
  const existing = versionInFlight.get(inFlightKey);
  if (existing) {
    return existing;
  }

  const probe = new Promise<string | null>((resolve) => {
    execFile(
      binaryPath,
      ['--version'],
      {
        timeout: options?.timeoutMs ?? 1500,
        env: { ...process.env, NO_COLOR: '1', FORCE_COLOR: '0' },
      },
      (err, stdout, stderr) => {
        const combined = stripAnsi(`${stdout || ''}\n${stderr || ''}`)
          .split(/\r?\n/)
          .map((l) => l.trim())
          .filter(Boolean);
        const versionLine =
          combined.find((l) => !/^warning:/i.test(l)) ||
          combined.find((l) => /\d+\.\d+/.test(l)) ||
          combined[0] ||
          null;
        const clientVerMatch = versionLine?.match(/client version is\s+([^\s]+)/i);
        const cleanLine = clientVerMatch ? clientVerMatch[1] : versionLine;
        if (err && !cleanLine) {
          resolve(null);
          return;
        }
        resolve(cleanLine ? cleanLine.slice(0, 80) : null);
      },
    );
  })
    .then((version) => {
      setBoundedCacheEntry(versionCache, binaryPath, { version, ts: Date.now() }, VERSION_CACHE_TTL_MS);
      return version;
    })
    .finally(() => {
      versionInFlight.delete(inFlightKey);
    });

  versionInFlight.set(inFlightKey, probe);
  return probe;
}

export function discoverLocalClisSync(
  overrides: Record<string, string> = {},
  opts?: { overridesOnly?: boolean },
): DiscoveredCli[] {
  return CLI_DRIVERS.map((driver) => {
    let binaryPath: string | null = null;
    if (opts?.overridesOnly) {
      binaryPath = checkOverrideExecutable(overrides[driver.id]);
    } else {
      const overrideHit = checkOverrideExecutable(overrides[driver.id]);
      if (overrideHit) {
        binaryPath = overrideHit;
      } else {
        for (const cmd of driver.commands) {
          const hit = findCliExecutable(cmd);
          if (hit) {
            binaryPath = hit;
            break;
          }
        }
      }
    }

    const cachedAuth = binaryPath ? authCache.get(`${driver.id}:${binaryPath}`) : undefined;

    return {
      id: driver.id,
      name: driver.name,
      command: driver.commands[0],
      binaryPath,
      installed: Boolean(binaryPath),
      version: binaryPath ? versionCache.get(binaryPath)?.version ?? null : null,
      category: driver.category,
      recommendedArgs: driver.recommendedArgs,
      suggestedModels: driver.suggestedModels,
      supportsPermissions: driver.supportsPermissions,
      supportsStreamJson: driver.supportsStreamJson,
      supportsWorkingDir: driver.supportsWorkingDir,
      supportsSessionResume: Boolean(driver.supportsSessionResume),
      loginHint: driver.loginHint,
      loginCommand: driver.loginCommand,
      authEnvKeys: driver.authEnvKeys,
      ...(cachedAuth ? { authStatus: cachedAuth.authStatus, authDetail: cachedAuth.authDetail } : {}),
      description: driver.description,
      ...(driver.id === 'ollama' ? { models: [] } : {}),
    };
  });
}

const discoverInFlight = new Map<string, Promise<DiscoveredCli[]>>();

export async function discoverLocalClis(
  overrides: Record<string, string> = {},
  opts?: { forceRefresh?: boolean; probeVersions?: boolean },
): Promise<DiscoveredCli[]> {
  await awaitShellPathReady();
  const key = JSON.stringify({
    overrides,
    forceRefresh: Boolean(opts?.forceRefresh),
    probeVersions: opts?.probeVersions !== false,
  });
  const pending = discoverInFlight.get(key);
  if (pending) {
    return pending;
  }

  const job = (async () => {
    const list = discoverLocalClisSync(overrides);
    const driverMap = new Map(CLI_DRIVERS.map((d) => [d.id, d]));
    const probeTasks: Promise<void>[] = [];

    const ollama = list.find((c) => c.id === 'ollama');
    if (ollama?.installed) {
      probeTasks.push(
        probeOllamaStatus().then(({ reachable, models: ollamaModels }) => {
          ollama.models = ollamaModels;
          if (reachable) {
            ollama.authStatus = 'authenticated';
            ollama.authDetail = `本地服务运行中 · ${ollamaModels.length} 个模型`;
            if (ollamaModels.length > 0) {
              ollama.suggestedModels = ollamaModels;
              ollama.description = `检测到本地运行中的模型：${ollamaModels.join(', ')}`;
            }
          } else {
            ollama.authStatus = 'offline';
            ollama.authDetail = '本地服务未启动，请执行 ollama serve';
          }
        }),
      );
    }

    for (const item of list) {
      if (!item.installed || !item.binaryPath) continue;
      const bin = item.binaryPath;
      if (opts?.probeVersions !== false) {
        probeTasks.push(
          probeCliVersion(bin, { forceRefresh: opts?.forceRefresh }).then((ver) => {
            item.version = ver;
          }),
        );
      }
      const driver = driverMap.get(item.id as CliDriverSpec['id']);
      if (driver && driver.id !== 'ollama') {
        probeTasks.push(
          probeCliAuthStatus(driver, bin, Boolean(opts?.forceRefresh)).then((auth) => {
            item.authStatus = auth.authStatus;
            item.authDetail = auth.authDetail;
          }),
        );
      }
    }

    await Promise.all(probeTasks);
    return list;
  })().finally(() => {
    discoverInFlight.delete(key);
  });

  discoverInFlight.set(key, job);
  return job;
}
