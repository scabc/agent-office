import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { DiscoveredCli } from '../../shared/types.ts';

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

export function discoverLocalClisSync(
  overrides: Record<string, string> = {},
  opts?: { overridesOnly?: boolean },
): DiscoveredCli[] {
  const resolveCmd = (id: string, cmd: string) =>
    opts?.overridesOnly
      ? checkOverrideExecutable(overrides[id])
      : findCliExecutable(cmd, overrides[id]);

  const claudePath = resolveCmd('claude', 'claude');
  const codexPath = resolveCmd('codex', 'codex');
  const geminiPath = resolveCmd('gemini', 'gemini');
  const opencodePath = resolveCmd('opencode', 'opencode');
  const qwenPath = resolveCmd('qwen', 'qwen');
  const aiderPath = resolveCmd('aider', 'aider');
  const ollamaPath = resolveCmd('ollama', 'ollama');

  return [
    {
      id: 'claude',
      name: 'Claude Code CLI',
      command: 'claude',
      binaryPath: claudePath,
      installed: Boolean(claudePath),
      recommendedArgs: ['-p', '--output-format', 'text', '--no-session-persistence', '--tools', ''],
      description: 'Anthropic 官方本地 CLI，默认以无工具只读文本模式安全参与群聊',
    },
    {
      id: 'codex',
      name: 'OpenAI Codex CLI',
      command: 'codex',
      binaryPath: codexPath,
      installed: Boolean(codexPath),
      recommendedArgs: ['exec', '--skip-git-repo-check', '-s', 'read-only'],
      description: 'OpenAI Codex 本地 CLI，以 read-only 沙盒模式参与群聊与代码分析',
    },
    {
      id: 'gemini',
      name: 'Gemini CLI',
      command: 'gemini',
      binaryPath: geminiPath,
      installed: Boolean(geminiPath),
      recommendedArgs: ['--approval-mode', 'plan', '-o', 'text'],
      description: 'Google Gemini 本地 CLI，默认以只读 plan 模式安全讨论',
    },
    {
      id: 'opencode',
      name: 'OpenCode CLI',
      command: 'opencode',
      binaryPath: opencodePath,
      installed: Boolean(opencodePath),
      recommendedArgs: ['run'],
      description: 'OpenCode 本地编码助手 CLI',
    },
    {
      id: 'qwen',
      name: 'Qwen Code CLI',
      command: 'qwen',
      binaryPath: qwenPath,
      installed: Boolean(qwenPath),
      recommendedArgs: ['-p'],
      description: 'Qwen Code 本地命令行助手，支持只读问答与协作',
    },
    {
      id: 'aider',
      name: 'Aider CLI',
      command: 'aider',
      binaryPath: aiderPath,
      installed: Boolean(aiderPath),
      recommendedArgs: ['--message', '--no-auto-commits', '--yes-always'],
      description: 'Aider 本地 AI 结对编程 CLI，适合代码审查与改造建议',
    },
    {
      id: 'ollama',
      name: 'Ollama (本地模型服务)',
      command: 'ollama',
      binaryPath: ollamaPath,
      installed: Boolean(ollamaPath),
      recommendedArgs: [],
      description: '本机已安装 Ollama，支持 CLI 调用或 OpenAI 兼容端点 http://127.0.0.1:11434/v1 接入',
      models: [],
    },
  ];
}

export async function discoverLocalClis(
  overrides: Record<string, string> = {},
): Promise<DiscoveredCli[]> {
  const list = discoverLocalClisSync(overrides);
  const ollama = list.find((c) => c.id === 'ollama');
  if (ollama?.installed) {
    const ollamaModels = await probeOllamaModels();
    ollama.models = ollamaModels;
    if (ollamaModels.length > 0) {
      ollama.description = `检测到本地运行中的模型：${ollamaModels.join(', ')}`;
    }
  }
  return list;
}
