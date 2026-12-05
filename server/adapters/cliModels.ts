import { execFile } from 'node:child_process';
import type { CliModelOption, CliModelsResponse, ModelTier } from '../../shared/types.ts';
import { discoverLocalClisSync } from './discover.ts';

function stripAnsi(str: string): string {
  return str.replace(/\x1B(?:[@-Z\\-_]|\[[0-?]*[ -/]*[@-~])/g, '');
}

function formatContextWindow(raw: string): string | undefined {
  const numMatch = raw.match(/([\d,]+)\s+input tokens/i);
  if (!numMatch) return undefined;
  const n = Number(numMatch[1].replace(/,/g, ''));
  if (!Number.isFinite(n) || n <= 0) return undefined;
  if (n >= 950_000) return '1M';
  if (n >= 1000) return `${Math.round(n / 1000)}K`;
  return String(n);
}

function inferProviderFromModelId(id: string): string {
  const lower = id.toLowerCase();
  if (lower.includes('claude')) return 'Anthropic';
  if (lower.includes('gemini')) return 'Google';
  if (lower.includes('gpt') || /^o\d/.test(lower)) return 'OpenAI';
  if (lower.includes('deepseek')) return 'DeepSeek';
  if (lower.includes('qwen')) return 'Qwen';
  if (lower.includes('minimax')) return 'MiniMax';
  return 'Built-in';
}

export function parseAgyModelsOutput(raw: string): CliModelOption[] {
  const lines = stripAnsi(raw)
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && !/^fetching\b/i.test(l));

  const out: CliModelOption[] = [];
  const seen = new Set<string>();
  for (const line of lines) {
    const parts = line.split(/\t+|\s{2,}/).map((p) => p.trim()).filter(Boolean);
    const id = parts[0];
    if (!id || !/^[a-z0-9][a-z0-9._:/-]+$/i.test(id) || seen.has(id)) continue;
    seen.add(id);
    const label = parts[1] || id;
    const lower = `${id} ${label}`.toLowerCase();
    let tier: ModelTier = 'balanced';
    if (lower.includes('xhigh') || lower.includes('opus') || lower.includes('neon')) {
      tier = 'flagship';
    } else if (lower.includes('low') || lower.includes('hydrogen') || lower.includes('flash')) {
      tier = 'fast';
    }
    out.push({
      id,
      label,
      provider: inferProviderFromModelId(id),
      tier,
      source: 'live',
    });
  }
  return out;
}

export function parseGeminiModelsOutput(raw: string): CliModelOption[] {
  const lines = stripAnsi(raw).split(/\r?\n/);
  const out: CliModelOption[] = [];
  let current: CliModelOption | null = null;

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed || /^available gemini models/i.test(trimmed)) continue;

    const headerMatch = trimmed.match(/^([a-z0-9][a-z0-9._:/-]+)\s+\(([^)]+)\)$/i);
    if (headerMatch && !rawLine.startsWith(' ')) {
      if (current) out.push(current);
      const id = headerMatch[1];
      const rawLabel = headerMatch[2];
      const lower = id.toLowerCase();
      let tier: ModelTier = 'balanced';
      if (lower === 'auto') tier = 'balanced';
      else if (lower.includes('pro')) tier = 'flagship';
      else if (lower.includes('flash')) tier = 'fast';

      current = {
        id,
        label: id === 'auto' ? 'Auto（自动选择）' : rawLabel,
        provider: 'Google',
        tier,
        isDefault: id === 'auto',
        source: 'live',
      };
      continue;
    }

    if (current) {
      if (trimmed.startsWith('Description:')) {
        current.description = trimmed.replace(/^Description:\s*/, '').slice(0, 120);
      } else if (trimmed.startsWith('Context limit:')) {
        current.contextWindow = formatContextWindow(trimmed);
      }
    }
  }
  if (current) out.push(current);
  return out;
}

export function parseOpencodeModelsOutput(raw: string): CliModelOption[] {
  const lines = stripAnsi(raw)
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const out: CliModelOption[] = [];
  const seen = new Set<string>();
  for (const line of lines) {
    if (!/^[a-z0-9._-]+\/[a-z0-9._:#/-]+$/i.test(line) || seen.has(line)) continue;
    seen.add(line);
    const slashIdx = line.indexOf('/');
    const provider = line.slice(0, slashIdx);
    const label = line.slice(slashIdx + 1);
    const lower = line.toLowerCase();
    let tier: ModelTier = 'balanced';
    if (lower.endsWith('-free') || lower.includes('free')) tier = 'free';
    else if (lower.includes('flash') || lower.includes('lightning') || /(?:^|[-/])mini(?:$|[-/])/i.test(lower)) tier = 'fast';
    else if (lower.includes('m4') || lower.includes('super') || lower.includes('opus') || lower.includes('pro')) {
      tier = 'flagship';
    }
    out.push({
      id: line,
      label,
      provider,
      tier,
      source: 'live',
    });
  }
  return out;
}

export function parseOpenclawModelsOutput(raw: string): {
  models: CliModelOption[];
  authWarning?: string;
} {
  const lines = stripAnsi(raw)
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const models: CliModelOption[] = [];
  let hasAnyAuthed = false;
  let sawAuthNo = false;

  for (const line of lines) {
    if (/^model\s+input\s+ctx/i.test(line) || /^[-─]+$/.test(line)) continue;
    const cols = line.split(/\s+/);
    if (cols.length < 3) continue;
    const id = cols[0];
    if (!/^[a-z0-9._:/-]+$/i.test(id)) continue;
    const ctx = cols[2];
    const authCol = (cols[4] || '').toLowerCase();
    const tags = cols.slice(5).join(' ').toLowerCase();
    if (authCol === 'yes' || authCol === 'true') hasAnyAuthed = true;
    if (authCol === 'no' || authCol === 'false') sawAuthNo = true;
    const slashIdx = id.indexOf('/');
    const provider = slashIdx > 0 ? id.slice(0, slashIdx) : inferProviderFromModelId(id);
    const label = slashIdx > 0 ? id.slice(slashIdx + 1) : id;
    models.push({
      id,
      label,
      provider,
      tier: tags.includes('default') ? 'flagship' : 'balanced',
      contextWindow: ctx && ctx !== '-' ? ctx.toUpperCase() : undefined,
      isDefault: tags.includes('default'),
      description: authCol === 'no' ? '未检测到本地鉴权（需先配置 Key 或网关）' : undefined,
      source: 'live',
    });
  }

  return {
    models,
    authWarning:
      sawAuthNo && !hasAnyAuthed
        ? 'OpenClaw 模型列表显示本地 Auth 为 no，请先在终端配置对应服务商 Key 或 Gateway'
        : undefined,
  };
}

export function parseKiroModelsOutput(raw: string): {
  models: CliModelOption[];
  authWarning?: string;
} {
  const cleaned = stripAnsi(raw).trim();
  if (/not logged in|kiro-cli login|KIRO_API_KEY/i.test(cleaned)) {
    return {
      models: [],
      authWarning: 'Kiro 尚未登录，请先在终端执行 kiro-cli login 或设置 KIRO_API_KEY',
    };
  }
  const models: CliModelOption[] = [];
  const seen = new Set<string>();
  for (const line of cleaned.split(/\r?\n/).map((l) => l.trim()).filter(Boolean)) {
    const token = line.split(/\s+/)[0];
    if (token && /^[a-z0-9][a-z0-9._:-]+$/i.test(token) && !seen.has(token)) {
      seen.add(token);
      models.push({
        id: token,
        label: token,
        provider: inferProviderFromModelId(token),
        tier: token.includes('opus') ? 'flagship' : token.includes('haiku') ? 'fast' : 'balanced',
        source: 'live',
      });
    }
  }
  return { models };
}

export const CATALOG_CLI_MODELS: Record<string, CliModelOption[]> = {
  claude: [
    {
      id: 'claude-sonnet-4-5',
      label: 'Claude Sonnet 4.5',
      provider: 'Anthropic',
      tier: 'balanced',
      contextWindow: '200K',
      description: '编码与日常群聊主力推荐',
      isDefault: true,
      source: 'catalog',
    },
    {
      id: 'claude-opus-4-1',
      label: 'Claude Opus 4.1',
      provider: 'Anthropic',
      tier: 'flagship',
      contextWindow: '200K',
      description: '复杂架构设计、深层排查',
      source: 'catalog',
    },
    {
      id: 'claude-haiku-3-5',
      label: 'Claude Haiku 3.5',
      provider: 'Anthropic',
      tier: 'fast',
      contextWindow: '200K',
      description: '极速低耗时轻量响应',
      source: 'catalog',
    },
  ],
  codex: [
    {
      id: 'gpt-5.3-codex',
      label: 'GPT-5.3 Codex',
      provider: 'OpenAI',
      tier: 'flagship',
      contextWindow: '195K',
      description: 'OpenAI Codex 默认旗舰工程模型',
      isDefault: true,
      source: 'catalog',
    },
    {
      id: 'o3',
      label: 'OpenAI o3',
      provider: 'OpenAI',
      tier: 'reasoning',
      contextWindow: '200K',
      description: '高阶逻辑与疑难 Bug 推理',
      source: 'catalog',
    },
    {
      id: 'gpt-4.1',
      label: 'GPT-4.1',
      provider: 'OpenAI',
      tier: 'balanced',
      contextWindow: '1M',
      description: '大上下文稳定代码生成',
      source: 'catalog',
    },
    {
      id: 'gpt-4.1-mini',
      label: 'GPT-4.1 Mini',
      provider: 'OpenAI',
      tier: 'fast',
      contextWindow: '1M',
      description: '快速高性价比响应',
      source: 'catalog',
    },
  ],
  gemini: [
    {
      id: 'auto',
      label: 'Auto（自动选择）',
      provider: 'Google',
      tier: 'balanced',
      contextWindow: '1M',
      description: '由 Gemini CLI 按任务复杂度自动路由',
      isDefault: true,
      source: 'catalog',
    },
    {
      id: 'gemini-2.5-pro',
      label: 'Gemini 2.5 Pro',
      provider: 'Google',
      tier: 'flagship',
      contextWindow: '1M',
      description: '复杂推理与超长代码仓理解',
      source: 'catalog',
    },
    {
      id: 'gemini-2.5-flash',
      label: 'Gemini 2.5 Flash',
      provider: 'Google',
      tier: 'fast',
      contextWindow: '1M',
      description: '毫秒级快速协同',
      source: 'catalog',
    },
  ],
  agy: [
    {
      id: 'gemini-4-neon-xhigh',
      label: 'Gemini 4 Neon (XHigh)',
      provider: 'Google',
      tier: 'flagship',
      description: '超强推理与复杂任务旗舰',
      source: 'catalog',
    },
    {
      id: 'claude-opus-5-5-high',
      label: 'Claude Opus 5.5 (High)',
      provider: 'Anthropic',
      tier: 'flagship',
      description: '深度工程重构与审阅',
      source: 'catalog',
    },
    {
      id: 'claude-sonnet-5-5-medium',
      label: 'Claude Sonnet 5.5 (Medium)',
      provider: 'Anthropic',
      tier: 'balanced',
      description: '均衡日常编码推荐',
      source: 'catalog',
    },
    {
      id: 'gemini-4-hydrogen-medium',
      label: 'Gemini 4 Hydrogen (Medium)',
      provider: 'Google',
      tier: 'fast',
      description: '高速低延迟响应',
      source: 'catalog',
    },
  ],
  opencode: [
    {
      id: 'anthropic/claude-sonnet-4-5',
      label: 'Claude Sonnet 4.5',
      provider: 'Anthropic',
      tier: 'balanced',
      source: 'catalog',
    },
    {
      id: 'openai/gpt-4.1',
      label: 'GPT-4.1',
      provider: 'OpenAI',
      tier: 'flagship',
      source: 'catalog',
    },
  ],
  kiro: [
    {
      id: 'claude-sonnet-4.5',
      label: 'Claude Sonnet 4.5',
      provider: 'Anthropic',
      tier: 'balanced',
      description: 'Kiro 默认主推模型',
      isDefault: true,
      source: 'catalog',
    },
    {
      id: 'claude-sonnet-4',
      label: 'Claude Sonnet 4',
      provider: 'Anthropic',
      tier: 'balanced',
      source: 'catalog',
    },
  ],
  openclaw: [
    {
      id: 'openai/gpt-5.5',
      label: 'GPT-5.5',
      provider: 'OpenAI',
      tier: 'flagship',
      contextWindow: '195K',
      isDefault: true,
      source: 'catalog',
    },
  ],
  qwen: [
    { id: 'qwen3-coder-plus', label: 'Qwen3 Coder Plus', provider: 'Qwen', tier: 'flagship', source: 'catalog' },
    { id: 'qwen-max', label: 'Qwen Max', provider: 'Qwen', tier: 'balanced', source: 'catalog' },
  ],
  aider: [
    { id: 'sonnet', label: 'Claude Sonnet (alias)', provider: 'Anthropic', tier: 'balanced', source: 'catalog' },
    { id: 'gpt-4o', label: 'GPT-4o', provider: 'OpenAI', tier: 'balanced', source: 'catalog' },
    { id: 'deepseek/deepseek-chat', label: 'DeepSeek Chat', provider: 'DeepSeek', tier: 'fast', source: 'catalog' },
  ],
  ollama: [
    { id: 'qwen2.5:7b', label: 'Qwen 2.5 (7B)', provider: 'Ollama', tier: 'local', description: '本地离线轻量推荐', source: 'catalog' },
    { id: 'llama3.2', label: 'Llama 3.2', provider: 'Ollama', tier: 'local', source: 'catalog' },
    { id: 'deepseek-r1:8b', label: 'DeepSeek R1 (8B)', provider: 'Ollama', tier: 'local', source: 'catalog' },
  ],
  cursor: [
    { id: 'claude-4-sonnet', label: 'Claude 4 Sonnet', provider: 'Anthropic', tier: 'balanced', source: 'catalog' },
    { id: 'gpt-5', label: 'GPT-5', provider: 'OpenAI', tier: 'flagship', source: 'catalog' },
  ],
  llm: [
    { id: 'gpt-4o-mini', label: 'GPT-4o Mini', provider: 'OpenAI', tier: 'fast', source: 'catalog' },
    { id: 'claude-3.5-sonnet', label: 'Claude 3.5 Sonnet', provider: 'Anthropic', tier: 'balanced', source: 'catalog' },
  ],
};

const modelCache = new Map<string, { value: CliModelsResponse; ts: number }>();
const MODEL_CACHE_TTL_MS = 60_000;

function runModelCmd(binaryPath: string, args: string[], timeoutMs = 4500): Promise<{ stdout: string; stderr: string; ok: boolean }> {
  return new Promise((resolve) => {
    execFile(
      binaryPath,
      args,
      {
        timeout: timeoutMs,
        maxBuffer: 512 * 1024,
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

async function probeOllamaLiveModels(): Promise<{ models: CliModelOption[]; authWarning?: string }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 800);
  try {
    const res = await fetch('http://127.0.0.1:11434/api/tags', { signal: controller.signal });
    if (!res.ok) {
      return { models: [], authWarning: 'Ollama 服务响应异常，请检查 ollama serve' };
    }
    const data = (await res.json()) as {
      models?: { name: string; details?: { parameter_size?: string; family?: string } }[];
    };
    const models: CliModelOption[] = (data.models || []).map((m) => ({
      id: m.name,
      label: m.name,
      provider: m.details?.family || 'Ollama 本机',
      tier: 'local',
      description: m.details?.parameter_size ? `参数量 ${m.details.parameter_size}` : '本机已拉取模型',
      source: 'live',
    }));
    return {
      models,
      authWarning:
        models.length === 0 ? 'Ollama 服务已运行，但尚未拉取模型（可执行 ollama pull qwen2.5:7b）' : undefined,
    };
  } catch {
    return {
      models: [],
      authWarning: 'Ollama 本地服务未运行，请先在终端执行 ollama serve',
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function probeCliModels(
  preset: string,
  opts?: { overrides?: Record<string, string>; forceRefresh?: boolean },
): Promise<CliModelsResponse> {
  const cleanPreset = preset.trim() || 'custom';
  const discovered = discoverLocalClisSync(opts?.overrides || {});
  const cli = discovered.find((c) => c.id === cleanPreset);
  const bin = cli?.binaryPath || null;
  const cacheKey = `${cleanPreset}:${bin || 'none'}`;

  if (!opts?.forceRefresh) {
    const hit = modelCache.get(cacheKey);
    if (hit && Date.now() - hit.ts < MODEL_CACHE_TTL_MS) {
      return hit.value;
    }
  }

  let models: CliModelOption[] = [];
  let source: 'live' | 'catalog' = 'catalog';
  let authWarning: string | null = null;

  if (bin) {
    if (cleanPreset === 'agy') {
      const res = await runModelCmd(bin, ['models']);
      models = parseAgyModelsOutput(`${res.stdout}\n${res.stderr}`);
    } else if (cleanPreset === 'gemini') {
      const res = await runModelCmd(bin, ['--list-models']);
      models = parseGeminiModelsOutput(`${res.stdout}\n${res.stderr}`);
    } else if (cleanPreset === 'opencode') {
      const res = await runModelCmd(bin, ['models']);
      models = parseOpencodeModelsOutput(`${res.stdout}\n${res.stderr}`);
    } else if (cleanPreset === 'openclaw') {
      const res = await runModelCmd(bin, ['models', 'list']);
      const parsed = parseOpenclawModelsOutput(`${res.stdout}\n${res.stderr}`);
      models = parsed.models;
      if (parsed.authWarning) authWarning = parsed.authWarning;
    } else if (cleanPreset === 'kiro') {
      const res = await runModelCmd(bin, ['chat', '--list-models']);
      const parsed = parseKiroModelsOutput(`${res.stdout}\n${res.stderr}`);
      models = parsed.models;
      if (parsed.authWarning) authWarning = parsed.authWarning;
    } else if (cleanPreset === 'ollama') {
      const parsed = await probeOllamaLiveModels();
      models = parsed.models;
      if (parsed.authWarning) authWarning = parsed.authWarning;
    }
  }

  if (models.length > 0) {
    source = 'live';
  } else {
    models = CATALOG_CLI_MODELS[cleanPreset] || [];
    source = 'catalog';
  }

  const result: CliModelsResponse = {
    preset: cleanPreset,
    models,
    source,
    authWarning,
    fetchedAt: new Date().toISOString(),
  };
  modelCache.set(cacheKey, { value: result, ts: Date.now() });
  return result;
}
