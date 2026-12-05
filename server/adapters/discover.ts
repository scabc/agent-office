import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { DiscoveredCli } from '../../shared/types.ts';
import { CLI_DRIVERS } from './cliDrivers.ts';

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

async function probeOllamaModels(): Promise<string[]> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 800);
  try {
    const res = await fetch('http://127.0.0.1:11434/api/tags', { signal: controller.signal });
    if (!res.ok) return [];
    const data = (await res.json()) as { models?: { name: string }[] };
    return (data.models || []).map((m) => m.name);
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
}

const versionCache = new Map<string, { version: string | null; ts: number }>();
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
  const version = await new Promise<string | null>((resolve) => {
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
  });
  versionCache.set(binaryPath, { version, ts: Date.now() });
  return version;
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
      description: driver.description,
      ...(driver.id === 'ollama' ? { models: [] } : {}),
    };
  });
}

export async function discoverLocalClis(
  overrides: Record<string, string> = {},
  opts?: { forceRefresh?: boolean; probeVersions?: boolean },
): Promise<DiscoveredCli[]> {
  const list = discoverLocalClisSync(overrides);
  const probeTasks: Promise<void>[] = [];

  const ollama = list.find((c) => c.id === 'ollama');
  if (ollama?.installed) {
    probeTasks.push(
      probeOllamaModels().then((ollamaModels) => {
        ollama.models = ollamaModels;
        if (ollamaModels.length > 0) {
          ollama.suggestedModels = ollamaModels;
          ollama.description = `检测到本地运行中的模型：${ollamaModels.join(', ')}`;
        }
      }),
    );
  }

  if (opts?.probeVersions !== false) {
    for (const item of list) {
      if (item.installed && item.binaryPath) {
        probeTasks.push(
          probeCliVersion(item.binaryPath, { forceRefresh: opts?.forceRefresh }).then((ver) => {
            item.version = ver;
          }),
        );
      }
    }
  }

  await Promise.all(probeTasks);
  return list;
}
