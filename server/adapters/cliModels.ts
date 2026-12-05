import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { CliModelOption, CliModelsResponse, ModelTier } from '../../shared/types.ts';
import { getCliDriverSpec } from './cliDrivers.ts';
import { awaitShellPathReady, findDriverExecutable } from './discover.ts';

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
  if (lower.includes('glm')) return 'Zhipu';
  return 'Built-in';
}

function formatCtxNumber(n?: number | null): string | undefined {
  if (typeof n !== 'number' || !Number.isFinite(n) || n <= 0) return undefined;
  if (n >= 950_000) return '1M';
  if (n >= 1000) return `${Math.round(n / 1000)}K`;
  return String(n);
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
    if (lower.includes('orchestrator')) {
      tier = 'reasoning';
    } else if (lower.includes('xhigh') || lower.includes('opus') || lower.includes('neon')) {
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

  const scored: Array<{ model: CliModelOption; score: number; idx: number }> = [];
  const seen = new Set<string>();
  for (const line of lines) {
    if (!/^[a-z0-9._-]+\/[a-z0-9._:#/-]+$/i.test(line) || seen.has(line)) continue;
    seen.add(line);
    const slashIdx = line.indexOf('/');
    const provider = line.slice(0, slashIdx);
    const label = line.slice(slashIdx + 1);
    const lower = line.toLowerCase();
    let tier: ModelTier = 'balanced';
    if (lower.endsWith('-free') || lower.includes('free')) {
      tier = 'free';
    } else if (
      lower.includes('flash') ||
      lower.includes('hydrogen') ||
      lower.includes('haiku') ||
      lower.includes('luna') ||
      lower.includes('-fast') ||
      lower.includes('lightning') ||
      /(?:^|[-/])mini(?:$|[-/])/i.test(lower)
    ) {
      tier = 'fast';
    } else if (
      lower.includes('fable') ||
      lower.includes('opus') ||
      lower.includes('gpt-6.2') ||
      lower.includes('gpt-6-2') ||
      lower.includes('gpt-6.1') ||
      lower.includes('gemini-4-neon') ||
      lower.includes('glm-5.4') ||
      lower.includes('m4') ||
      lower.includes('super') ||
      lower.includes('pro')
    ) {
      tier = 'flagship';
    }

    let score = 0;
    if (tier === 'flagship') score += 40;
    else if (tier === 'balanced') score += 20;
    else if (tier === 'free') score += 15;
    if (/gpt-6\.2|gpt-6-2|claude-fable-5-2|claude-opus-5-5|gemini-4-neon|glm-5\.4/i.test(lower)) {
      score += 50;
    } else if (/gpt-6\.1|claude-sonnet-5|minimax-m4|deepseek-v4\.1|qwen-3\.8/i.test(lower)) {
      score += 30;
    }

    scored.push({
      model: {
        id: line,
        label,
        provider,
        tier,
        source: 'live',
      },
      score,
      idx: scored.length,
    });
  }
  scored.sort((a, b) => b.score - a.score || a.idx - b.idx);
  return scored.map((item) => item.model);
}

export function parseCodexModelsCache(
  rawJson: string,
  defaultModel?: string | null,
): CliModelOption[] {
  let parsed: {
    models?: Array<{
      slug?: string;
      id?: string;
      display_name?: string;
      description?: string;
      visibility?: string;
      context_window?: number;
    }>;
  };
  try {
    parsed = JSON.parse(rawJson) as typeof parsed;
  } catch {
    return [];
  }
  const all = Array.isArray(parsed?.models) ? parsed.models : [];
  const listed = all.filter((m) => m.visibility === 'list');
  const pool = listed.length > 0 ? listed : all;

  const out: CliModelOption[] = [];
  const seen = new Set<string>();
  for (const m of pool) {
    const slug = (m.slug || m.id || '').trim();
    if (!slug || seen.has(slug)) continue;
    seen.add(slug);
    const lower = slug.toLowerCase();
    let tier: ModelTier = 'balanced';
    if (lower.includes('gpt-6.2') || lower.includes('astra') || lower.includes('terra')) {
      tier = 'flagship';
    } else if (lower.includes('luna') || lower.includes('mini') || lower.includes('fast')) {
      tier = 'fast';
    }
    out.push({
      id: slug,
      label: (m.display_name || slug).trim(),
      provider: 'OpenAI',
      tier,
      contextWindow: formatCtxNumber(m.context_window),
      description: m.description ? m.description.slice(0, 120) : undefined,
      isDefault: Boolean(defaultModel && slug === defaultModel),
      source: 'live',
    });
  }
  return out;
}

const CLAUDE_FAMILY_META: Record<
  'fable' | 'opus' | 'sonnet' | 'haiku',
  { title: string; tier: ModelTier; desc: string }
> = {
  fable: { title: 'Claude Fable', tier: 'flagship', desc: '超长深度思考与高阶规划旗舰' },
  opus: { title: 'Claude Opus', tier: 'flagship', desc: '架构设计与复杂代码审查旗舰' },
  sonnet: { title: 'Claude Sonnet', tier: 'balanced', desc: '日常开发与群聊协作主力' },
  haiku: { title: 'Claude Haiku', tier: 'fast', desc: '极速低耗时轻量响应' },
};

function compareSemverPair(a: [number, number], b: [number, number]): number {
  return a[0] - b[0] || a[1] - b[1];
}

export function parseClaudeLocalModels(input: {
  helpOutput?: string;
  settingsJson?: string;
  changelogText?: string;
}): CliModelOption[] {
  const bestByFamily = new Map<
    'fable' | 'opus' | 'sonnet' | 'haiku',
    { id: string; ver: [number, number] }
  >();

  if (input.changelogText) {
    const re = /\bclaude-(fable|opus|sonnet|haiku)-(\d+)(?:-(\d+))?\b/gi;
    let match: RegExpExecArray | null;
    while ((match = re.exec(input.changelogText)) !== null) {
      const fam = match[1].toLowerCase() as 'fable' | 'opus' | 'sonnet' | 'haiku';
      const ver: [number, number] = [Number(match[2]), match[3] ? Number(match[3]) : 0];
      const prev = bestByFamily.get(fam);
      if (!prev || compareSemverPair(ver, prev.ver) > 0) {
        bestByFamily.set(fam, { id: match[0].toLowerCase(), ver });
      }
    }
  }

  let settingsDefault: string | null = null;
  const settingsExtra: string[] = [];
  if (input.settingsJson) {
    try {
      const s = JSON.parse(input.settingsJson) as {
        model?: unknown;
        availableModels?: unknown;
      };
      if (typeof s.model === 'string' && s.model.trim()) {
        settingsDefault = s.model.trim();
      }
      if (Array.isArray(s.availableModels)) {
        for (const item of s.availableModels) {
          if (typeof item === 'string' && item.trim()) {
            settingsExtra.push(item.trim());
          }
        }
      }
    } catch {
      // ignore invalid settings json
    }
  }

  const out: CliModelOption[] = [];
  const seen = new Set<string>();
  const families: Array<'fable' | 'opus' | 'sonnet' | 'haiku'> = [
    'fable',
    'opus',
    'sonnet',
    'haiku',
  ];

  for (const fam of families) {
    const hit = bestByFamily.get(fam);
    if (!hit || seen.has(hit.id)) continue;
    seen.add(hit.id);
    const verLabel = hit.ver[1] > 0 ? `${hit.ver[0]}.${hit.ver[1]}` : `${hit.ver[0]}`;
    const meta = CLAUDE_FAMILY_META[fam];
    out.push({
      id: hit.id,
      label: `${meta.title} ${verLabel}`,
      provider: 'Anthropic',
      tier: meta.tier,
      contextWindow: '1M',
      description: meta.desc,
      isDefault: settingsDefault ? settingsDefault === hit.id : fam === 'sonnet',
      source: 'live',
    });
  }

  for (const extraId of settingsExtra) {
    if (seen.has(extraId)) continue;
    seen.add(extraId);
    const lower = extraId.toLowerCase();
    out.push({
      id: extraId,
      label: extraId,
      provider: inferProviderFromModelId(extraId),
      tier:
        lower.includes('fable') || lower.includes('opus')
          ? 'flagship'
          : lower.includes('haiku')
            ? 'fast'
            : 'balanced',
      isDefault: settingsDefault === extraId,
      source: 'live',
    });
  }

  // Extract latest aliases from `claude --help` (e.g. fable, opus, sonnet, plus haiku)
  const helpText = stripAnsi(input.helpOutput || '');
  const hasHelpModel = /--model\b/i.test(helpText);
  if (hasHelpModel) {
    const aliasOrder: Array<{ alias: 'sonnet' | 'opus' | 'fable' | 'haiku'; desc: string }> = [
      { alias: 'sonnet', desc: 'Claude 官方动态别名，始终指向最新 Sonnet' },
      { alias: 'opus', desc: 'Claude 官方动态别名，始终指向最新 Opus' },
      { alias: 'fable', desc: 'Claude 官方动态别名，始终指向最新 Fable' },
      { alias: 'haiku', desc: 'Claude 官方动态别名，始终指向最新 Haiku' },
    ];
    for (const { alias, desc } of aliasOrder) {
      if (seen.has(alias)) continue;
      if (alias === 'haiku' || new RegExp(`['"]${alias}['"]`, 'i').test(helpText)) {
        seen.add(alias);
        const meta = CLAUDE_FAMILY_META[alias];
        out.push({
          id: alias,
          label: `${meta.title} (最新别名)`,
          provider: 'Anthropic',
          tier: meta.tier,
          contextWindow: '1M',
          description: desc,
          isDefault: settingsDefault === alias || (out.length === 0 && alias === 'sonnet'),
          source: 'live',
        });
      }
    }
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
      id: 'claude-sonnet-5-5',
      label: 'Claude Sonnet 5.5',
      provider: 'Anthropic',
      tier: 'balanced',
      contextWindow: '1M',
      description: '日常开发与群聊协作主力推荐',
      isDefault: true,
      source: 'catalog',
    },
    {
      id: 'claude-fable-5-2',
      label: 'Claude Fable 5.2',
      provider: 'Anthropic',
      tier: 'flagship',
      contextWindow: '1M',
      description: '超长深度思考与高阶架构设计旗舰',
      source: 'catalog',
    },
    {
      id: 'claude-opus-5-5',
      label: 'Claude Opus 5.5',
      provider: 'Anthropic',
      tier: 'flagship',
      contextWindow: '1M',
      description: '深层代码重构与疑难问题排查',
      source: 'catalog',
    },
    {
      id: 'claude-haiku-5-5',
      label: 'Claude Haiku 5.5',
      provider: 'Anthropic',
      tier: 'fast',
      contextWindow: '1M',
      description: '极速低耗时轻量响应',
      source: 'catalog',
    },
    {
      id: 'sonnet',
      label: 'Claude Sonnet (最新别名)',
      provider: 'Anthropic',
      tier: 'balanced',
      contextWindow: '1M',
      description: '始终自动解析为最新 Sonnet',
      source: 'catalog',
    },
  ],
  codex: [
    {
      id: 'gpt-6.2-sol',
      label: 'GPT-6.2-Sol',
      provider: 'OpenAI',
      tier: 'flagship',
      contextWindow: '500K',
      description: 'Codex 当前默认主力工程模型',
      isDefault: true,
      source: 'catalog',
    },
    {
      id: 'gpt-6.2-astra',
      label: 'GPT-6.2-Astra',
      provider: 'OpenAI',
      tier: 'flagship',
      contextWindow: '272K',
      description: '最强复杂编程与多步专业推理模型',
      source: 'catalog',
    },
    {
      id: 'gpt-6.1-terra',
      label: 'GPT-6.1 Terra',
      provider: 'OpenAI',
      tier: 'flagship',
      contextWindow: '500K',
      description: '高效视觉理解与桌面操作模型',
      source: 'catalog',
    },
    {
      id: 'gpt-6-luna',
      label: 'GPT-6-Luna',
      provider: 'OpenAI',
      tier: 'fast',
      contextWindow: '272K',
      description: '高速轻量高性价比响应',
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
      id: 'gemini-3.5-flash',
      label: 'Gemini 3.5 Flash',
      provider: 'Google',
      tier: 'fast',
      contextWindow: '1M',
      description: '新一代百万上下文高速协作模型',
      source: 'catalog',
    },
    {
      id: 'gemini-3.1-flash-lite',
      label: 'Gemini 3.1 Flash Lite',
      provider: 'Google',
      tier: 'fast',
      contextWindow: '1M',
      description: '轻量极速低延迟响应',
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
      id: 'claude-sonnet-5-5-high',
      label: 'Claude Sonnet 5.5 (High)',
      provider: 'Anthropic',
      tier: 'balanced',
      description: '均衡日常编码推荐',
      source: 'catalog',
    },
    {
      id: 'gemini-4-hydrogen-high',
      label: 'Gemini 4 Hydrogen (High)',
      provider: 'Google',
      tier: 'fast',
      description: '高速低延迟响应',
      source: 'catalog',
    },
  ],
  opencode: [
    {
      id: 'magpie/codex/gpt-6.2-sol',
      label: 'gpt-6.2-sol',
      provider: 'magpie/codex',
      tier: 'flagship',
      source: 'catalog',
    },
    {
      id: 'magpie/devin/claude-opus-5-5',
      label: 'claude-opus-5-5',
      provider: 'magpie/devin',
      tier: 'flagship',
      source: 'catalog',
    },
    {
      id: 'magpie/deepaicode/gemini-4-neon',
      label: 'gemini-4-neon',
      provider: 'magpie/deepaicode',
      tier: 'flagship',
      source: 'catalog',
    },
    {
      id: 'opencode/deepseek-v4.1-flash-free',
      label: 'deepseek-v4.1-flash-free',
      provider: 'opencode',
      tier: 'free',
      source: 'catalog',
    },
  ],
  kiro: [
    {
      id: 'claude-sonnet-5.5',
      label: 'Claude Sonnet 5.5',
      provider: 'Anthropic',
      tier: 'balanced',
      description: '最新主推工程模型',
      isDefault: true,
      source: 'catalog',
    },
    {
      id: 'claude-sonnet-4.5',
      label: 'Claude Sonnet 4.5',
      provider: 'Anthropic',
      tier: 'balanced',
      source: 'catalog',
    },
    {
      id: 'qwen3-coder-next',
      label: 'Qwen3 Coder Next',
      provider: 'Qwen',
      tier: 'flagship',
      source: 'catalog',
    },
  ],
  openclaw: [
    {
      id: 'openai/gpt-6.2-sol',
      label: 'GPT-6.2 Sol',
      provider: 'OpenAI',
      tier: 'flagship',
      contextWindow: '500K',
      source: 'catalog',
    },
    {
      id: 'openai/gpt-5.5',
      label: 'GPT-5.5',
      provider: 'OpenAI',
      tier: 'balanced',
      contextWindow: '195K',
      isDefault: true,
      source: 'catalog',
    },
  ],
  qwen: [
    { id: 'qwen3-coder-next', label: 'Qwen3 Coder Next', provider: 'Qwen', tier: 'flagship', isDefault: true, source: 'catalog' },
    { id: 'qwen-3.8-flash', label: 'Qwen 3.8 Flash', provider: 'Qwen', tier: 'fast', source: 'catalog' },
    { id: 'qwen3-coder-plus', label: 'Qwen3 Coder Plus', provider: 'Qwen', tier: 'balanced', source: 'catalog' },
  ],
  aider: [
    { id: 'sonnet', label: 'Claude Sonnet (alias)', provider: 'Anthropic', tier: 'balanced', isDefault: true, source: 'catalog' },
    { id: 'gpt-6.2-sol', label: 'GPT-6.2 Sol', provider: 'OpenAI', tier: 'flagship', source: 'catalog' },
    { id: 'deepseek/deepseek-v4.1-flash', label: 'DeepSeek V4.1 Flash', provider: 'DeepSeek', tier: 'fast', source: 'catalog' },
  ],
  ollama: [
    { id: 'qwen3:8b', label: 'Qwen 3 (8B)', provider: 'Ollama', tier: 'local', description: '本地离线最新主力推荐', isDefault: true, source: 'catalog' },
    { id: 'deepseek-r1:8b', label: 'DeepSeek R1 (8B)', provider: 'Ollama', tier: 'local', source: 'catalog' },
    { id: 'llama3.3', label: 'Llama 3.3', provider: 'Ollama', tier: 'local', source: 'catalog' },
  ],
  cursor: [
    { id: 'claude-opus-5-5', label: 'Claude Opus 5.5', provider: 'Anthropic', tier: 'flagship', source: 'catalog' },
    { id: 'claude-sonnet-5-5', label: 'Claude Sonnet 5.5', provider: 'Anthropic', tier: 'balanced', isDefault: true, source: 'catalog' },
    { id: 'gpt-6.2-astra', label: 'GPT-6.2 Astra', provider: 'OpenAI', tier: 'flagship', source: 'catalog' },
  ],
  llm: [
    { id: 'gpt-6.2-sol', label: 'GPT-6.2 Sol', provider: 'OpenAI', tier: 'flagship', isDefault: true, source: 'catalog' },
    { id: 'claude-sonnet-5-5', label: 'Claude Sonnet 5.5', provider: 'Anthropic', tier: 'balanced', source: 'catalog' },
    { id: 'gemini-4-hydrogen', label: 'Gemini 4 Hydrogen', provider: 'Google', tier: 'fast', source: 'catalog' },
  ],
};

const modelCache = new Map<string, { value: CliModelsResponse; ts: number }>();
const modelInFlight = new Map<string, Promise<CliModelsResponse>>();
const MODEL_CACHE_TTL_MS = 60_000;
const MAX_MODEL_CACHE_ENTRIES = 64;

function setModelCacheEntry(key: string, value: CliModelsResponse): void {
  const now = Date.now();
  if (modelCache.has(key)) modelCache.delete(key);
  modelCache.set(key, { value, ts: now });
  if (modelCache.size > MAX_MODEL_CACHE_ENTRIES) {
    for (const [k, v] of modelCache) {
      if (now - v.ts >= MODEL_CACHE_TTL_MS) modelCache.delete(k);
    }
    while (modelCache.size > MAX_MODEL_CACHE_ENTRIES) {
      const oldest = modelCache.keys().next().value;
      if (oldest === undefined) break;
      modelCache.delete(oldest);
    }
  }
}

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

function probeCodexLocalModels(): CliModelOption[] {
  const codexDir = path.join(os.homedir(), '.codex');
  const cachePath = path.join(codexDir, 'models_cache.json');
  const cfgPath = path.join(codexDir, 'config.toml');
  try {
    if (!fs.existsSync(cachePath)) return [];
    const rawJson = fs.readFileSync(cachePath, 'utf8');
    let defaultModel: string | null = null;
    if (fs.existsSync(cfgPath)) {
      const cfgRaw = fs.readFileSync(cfgPath, 'utf8').slice(0, 8192);
      const match = cfgRaw.match(/^\s*model\s*=\s*"([^"]+)"/m);
      if (match) defaultModel = match[1].trim();
    }
    return parseCodexModelsCache(rawJson, defaultModel);
  } catch {
    return [];
  }
}

async function probeClaudeLocalModels(binaryPath: string): Promise<CliModelOption[]> {
  const claudeDir = path.join(os.homedir(), '.claude');
  const helpRes = await runModelCmd(binaryPath, ['--help'], 2500);
  let settingsJson: string | undefined;
  let changelogText: string | undefined;
  try {
    const settingsPath = path.join(claudeDir, 'settings.json');
    if (fs.existsSync(settingsPath)) {
      settingsJson = fs.readFileSync(settingsPath, 'utf8').slice(0, 16 * 1024);
    }
  } catch {
    // ignore settings read error
  }
  try {
    const changelogPath = path.join(claudeDir, 'cache', 'changelog.md');
    if (fs.existsSync(changelogPath)) {
      const fd = fs.openSync(changelogPath, 'r');
      try {
        const buf = Buffer.alloc(128 * 1024);
        const bytesRead = fs.readSync(fd, buf, 0, buf.length, 0);
        changelogText = buf.subarray(0, bytesRead).toString('utf8');
      } finally {
        fs.closeSync(fd);
      }
    }
  } catch {
    // ignore changelog read error
  }
  return parseClaudeLocalModels({
    helpOutput: `${helpRes.stdout}\n${helpRes.stderr}`,
    settingsJson,
    changelogText,
  });
}

export async function probeCliModels(
  preset: string,
  opts?: { overrides?: Record<string, string>; forceRefresh?: boolean },
): Promise<CliModelsResponse> {
  await awaitShellPathReady();
  const rawPreset = preset.trim().toLowerCase();
  const knownDriver = getCliDriverSpec(rawPreset);
  const cleanPreset = knownDriver ? knownDriver.id : 'custom';
  const overridePath = knownDriver ? opts?.overrides?.[cleanPreset]?.trim() || '' : '';
  const cacheKey = `${cleanPreset}:${overridePath}`;

  if (!opts?.forceRefresh) {
    const hit = modelCache.get(cacheKey);
    if (hit && Date.now() - hit.ts < MODEL_CACHE_TTL_MS) {
      return hit.value;
    }
  }

  const inFlightKey = `${cacheKey}:${opts?.forceRefresh ? '1' : '0'}`;
  const pending = modelInFlight.get(inFlightKey);
  if (pending) {
    return pending;
  }

  const job = (async (): Promise<CliModelsResponse> => {
    const bin = knownDriver ? findDriverExecutable(cleanPreset, overridePath) : null;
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
      } else if (cleanPreset === 'codex') {
        models = probeCodexLocalModels();
      } else if (cleanPreset === 'claude') {
        models = await probeClaudeLocalModels(bin);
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
    setModelCacheEntry(cacheKey, result);
    return result;
  })().finally(() => {
    modelInFlight.delete(inFlightKey);
  });

  modelInFlight.set(inFlightKey, job);
  return job;
}
