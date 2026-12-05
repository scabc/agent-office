import React, { useEffect, useMemo, useRef, useState } from 'react';
import type {
  AdapterType,
  CliModelOption,
  CliPermissionMode,
  CliPresetId,
  DiscoveredCli,
  ModelTier,
  ProviderKeyInfo,
} from '@shared/types';
import { api } from '../api/client';
import {
  CheckIcon,
  CopyIcon,
  KeyIcon,
  RefreshIcon,
  SearchIcon,
  SpinnerIcon,
  TerminalIcon,
  WarningIcon,
} from './icons';

interface BrandVisual {
  mono: string;
  bg: string;
  fg: string;
  border: string;
}

export const CLI_BRAND_MAP: Record<string, BrandVisual> = {
  claude: { mono: 'CL', bg: 'bg-amber-50', fg: 'text-amber-800', border: 'border-amber-200/80' },
  codex: { mono: 'CX', bg: 'bg-emerald-50', fg: 'text-emerald-800', border: 'border-emerald-200/80' },
  gemini: { mono: 'GM', bg: 'bg-sky-50', fg: 'text-sky-800', border: 'border-sky-200/80' },
  agy: { mono: 'AG', bg: 'bg-indigo-50', fg: 'text-indigo-800', border: 'border-indigo-200/80' },
  opencode: { mono: 'OC', bg: 'bg-violet-50', fg: 'text-violet-800', border: 'border-violet-200/80' },
  kiro: { mono: 'KR', bg: 'bg-purple-50', fg: 'text-purple-800', border: 'border-purple-200/80' },
  openclaw: { mono: 'CW', bg: 'bg-rose-50', fg: 'text-rose-800', border: 'border-rose-200/80' },
  ollama: { mono: 'OL', bg: 'bg-slate-100', fg: 'text-slate-800', border: 'border-slate-300/80' },
  qwen: { mono: 'QW', bg: 'bg-blue-50', fg: 'text-blue-800', border: 'border-blue-200/80' },
  aider: { mono: 'AI', bg: 'bg-teal-50', fg: 'text-teal-800', border: 'border-teal-200/80' },
  cursor: { mono: 'CU', bg: 'bg-zinc-100', fg: 'text-zinc-800', border: 'border-zinc-300/80' },
  goose: { mono: 'GS', bg: 'bg-orange-50', fg: 'text-orange-800', border: 'border-orange-200/80' },
  amp: { mono: 'AM', bg: 'bg-fuchsia-50', fg: 'text-fuchsia-800', border: 'border-fuchsia-200/80' },
  copilot: { mono: 'CP', bg: 'bg-cyan-50', fg: 'text-cyan-800', border: 'border-cyan-200/80' },
  llm: { mono: 'LM', bg: 'bg-stone-100', fg: 'text-stone-800', border: 'border-stone-300/80' },
  custom: { mono: '>_', bg: 'bg-indigo-50/70', fg: 'text-indigo-700', border: 'border-indigo-200' },
};

export const TIER_META: Record<ModelTier, { label: string; cls: string }> = {
  flagship: { label: '旗舰', cls: 'bg-violet-50 text-violet-700 border-violet-200/80' },
  balanced: { label: '均衡', cls: 'bg-blue-50 text-blue-700 border-blue-200/80' },
  fast: { label: '极速', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200/80' },
  reasoning: { label: '推理', cls: 'bg-amber-50 text-amber-800 border-amber-200/80' },
  free: { label: '免费', cls: 'bg-teal-50 text-teal-700 border-teal-200/80' },
  local: { label: '本地', cls: 'bg-slate-100 text-slate-700 border-slate-200' },
};

export function getCliAuthBadge(cli?: DiscoveredCli): { label: string; cls: string } {
  if (!cli || !cli.installed) {
    return { label: '未安装', cls: 'bg-gray-100 text-gray-500 border border-gray-200/70' };
  }
  switch (cli.authStatus) {
    case 'authenticated':
      return {
        label: cli.id === 'ollama' ? '服务运行中' : '已登录',
        cls: 'bg-emerald-50 text-emerald-700 border border-emerald-200/80',
      };
    case 'partial':
      return {
        label: '部分鉴权',
        cls: 'bg-amber-50 text-amber-800 border border-amber-200/80',
      };
    case 'unauthenticated':
      return {
        label: '未登录',
        cls: 'bg-amber-50 text-amber-800 border border-amber-200/80',
      };
    case 'offline':
      return {
        label: '未启动',
        cls: 'bg-rose-50 text-rose-700 border border-rose-200/80',
      };
    default:
      return {
        label: '已安装',
        cls: 'bg-emerald-50 text-emerald-700 border border-emerald-200/70',
      };
  }
}

export interface ApiProviderCardSpec {
  id: string;
  label: string;
  mono: string;
  brandCls: string;
  adapterType: AdapterType;
  baseUrl: string;
  defaultModel: string;
  requiresKey: boolean;
  subtitle: string;
  models: CliModelOption[];
}

export const API_PROVIDER_CARDS: ApiProviderCardSpec[] = [
  {
    id: 'openai',
    label: 'OpenAI',
    mono: 'OA',
    brandCls: 'bg-emerald-50 text-emerald-800 border-emerald-200/80',
    adapterType: 'openai_compat',
    baseUrl: 'https://api.openai.com/v1',
    defaultModel: 'gpt-6.2-sol',
    requiresKey: true,
    subtitle: 'Responses / Chat API',
    models: [
      { id: 'gpt-6.2-sol', label: 'GPT-6.2-Sol', provider: 'OpenAI', tier: 'flagship', contextWindow: '500K', description: '当前主力高速全能工程模型', isDefault: true, source: 'catalog' },
      { id: 'gpt-6.2-astra', label: 'GPT-6.2-Astra', provider: 'OpenAI', tier: 'flagship', contextWindow: '272K', description: '高阶复杂规划与代码旗舰', source: 'catalog' },
      { id: 'gpt-6.1-terra', label: 'GPT-6.1 Terra', provider: 'OpenAI', tier: 'balanced', contextWindow: '500K', description: '均衡视觉与任务执行', source: 'catalog' },
      { id: 'gpt-6-luna', label: 'GPT-6-Luna', provider: 'OpenAI', tier: 'fast', contextWindow: '272K', description: '轻量高频群聊低延迟', source: 'catalog' },
    ],
  },
  {
    id: 'anthropic',
    label: 'Anthropic Claude',
    mono: 'CL',
    brandCls: 'bg-amber-50 text-amber-800 border-amber-200/80',
    adapterType: 'anthropic',
    baseUrl: 'https://api.anthropic.com',
    defaultModel: 'claude-sonnet-5-5',
    requiresKey: true,
    subtitle: 'Messages API',
    models: [
      { id: 'claude-fable-5-2', label: 'Claude Fable 5.2', provider: 'Anthropic', tier: 'flagship', contextWindow: '1M', description: '超长深度思考与架构设计旗舰', source: 'catalog' },
      { id: 'claude-opus-5-5', label: 'Claude Opus 5.5', provider: 'Anthropic', tier: 'flagship', contextWindow: '1M', description: '疑难重构与严谨代码审查', source: 'catalog' },
      { id: 'claude-sonnet-5-5', label: 'Claude Sonnet 5.5', provider: 'Anthropic', tier: 'balanced', contextWindow: '1M', description: '编码与团队协作首选', isDefault: true, source: 'catalog' },
      { id: 'claude-haiku-5-5', label: 'Claude Haiku 5.5', provider: 'Anthropic', tier: 'fast', contextWindow: '1M', description: '极速低耗时轻量响应', source: 'catalog' },
    ],
  },
  {
    id: 'gemini',
    label: 'Google Gemini',
    mono: 'GM',
    brandCls: 'bg-sky-50 text-sky-800 border-sky-200/80',
    adapterType: 'gemini',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    defaultModel: 'gemini-4-hydrogen',
    requiresKey: true,
    subtitle: 'Gemini Developer API',
    models: [
      { id: 'gemini-4-neon', label: 'Gemini 4 Neon', provider: 'Google', tier: 'flagship', contextWindow: '1M', description: '百万上下文强推理旗舰', source: 'catalog' },
      { id: 'gemini-4-carbon', label: 'Gemini 4 Carbon', provider: 'Google', tier: 'balanced', contextWindow: '1M', description: '通用开发与文档均衡', source: 'catalog' },
      { id: 'gemini-4-hydrogen', label: 'Gemini 4 Hydrogen', provider: 'Google', tier: 'fast', contextWindow: '1M', description: '高速低延迟主力', isDefault: true, source: 'catalog' },
      { id: 'gemini-3.5-flash', label: 'Gemini 3.5 Flash', provider: 'Google', tier: 'fast', contextWindow: '1M', description: '高性价比快速响应', source: 'catalog' },
    ],
  },
  {
    id: 'deepseek',
    label: 'DeepSeek',
    mono: 'DS',
    brandCls: 'bg-blue-50 text-blue-800 border-blue-200/80',
    adapterType: 'openai_compat',
    baseUrl: 'https://api.deepseek.com/v1',
    defaultModel: 'deepseek-v4.1-flash',
    requiresKey: true,
    subtitle: 'OpenAI 兼容协议',
    models: [
      { id: 'deepseek-v4.1-flash', label: 'DeepSeek V4.1 Flash', provider: 'DeepSeek', tier: 'fast', contextWindow: '128K', description: '新一代高速编码与问答主力', isDefault: true, source: 'catalog' },
      { id: 'deepseek-chat', label: 'DeepSeek Chat', provider: 'DeepSeek', tier: 'balanced', contextWindow: '128K', description: '中文与日常协作高性价比', source: 'catalog' },
      { id: 'deepseek-reasoner', label: 'DeepSeek Reasoner', provider: 'DeepSeek', tier: 'reasoning', contextWindow: '128K', description: '深度思维链推理', source: 'catalog' },
    ],
  },
  {
    id: 'openrouter',
    label: 'OpenRouter',
    mono: 'OR',
    brandCls: 'bg-purple-50 text-purple-800 border-purple-200/80',
    adapterType: 'openai_compat',
    baseUrl: 'https://openrouter.ai/api/v1',
    defaultModel: 'anthropic/claude-sonnet-5-5',
    requiresKey: true,
    subtitle: '多模型统一聚合网关',
    models: [
      { id: 'anthropic/claude-sonnet-5-5', label: 'Claude Sonnet 5.5', provider: 'Anthropic', tier: 'balanced', contextWindow: '1M', isDefault: true, source: 'catalog' },
      { id: 'anthropic/claude-opus-5-5', label: 'Claude Opus 5.5', provider: 'Anthropic', tier: 'flagship', contextWindow: '1M', source: 'catalog' },
      { id: 'openai/gpt-6.2-sol', label: 'GPT-6.2 Sol', provider: 'OpenAI', tier: 'flagship', contextWindow: '500K', source: 'catalog' },
      { id: 'google/gemini-4-neon', label: 'Gemini 4 Neon', provider: 'Google', tier: 'flagship', contextWindow: '1M', source: 'catalog' },
      { id: 'deepseek/deepseek-v4.1-flash', label: 'DeepSeek V4.1 Flash', provider: 'DeepSeek', tier: 'fast', contextWindow: '128K', source: 'catalog' },
    ],
  },
  {
    id: 'ollama',
    label: 'Ollama HTTP',
    mono: 'OL',
    brandCls: 'bg-slate-100 text-slate-800 border-slate-300/80',
    adapterType: 'openai_compat',
    baseUrl: 'http://127.0.0.1:11434/v1',
    defaultModel: 'qwen3:8b',
    requiresKey: false,
    subtitle: '本机 11434 兼容服务',
    models: [
      { id: 'qwen3:8b', label: 'Qwen 3 (8B)', provider: 'Ollama', tier: 'local', description: '本地离线最新主力推荐', isDefault: true, source: 'catalog' },
      { id: 'llama3.3', label: 'Llama 3.3', provider: 'Ollama', tier: 'local', source: 'catalog' },
      { id: 'deepseek-r1:8b', label: 'DeepSeek R1 (8B)', provider: 'Ollama', tier: 'local', source: 'catalog' },
    ],
  },
];

export const StudioKernelSummaryBanner: React.FC<{
  kind: 'local_cli' | 'api' | 'external' | 'mock';
  cliPreset: CliPresetId;
  cliInfo?: DiscoveredCli;
  cliPermissionMode: CliPermissionMode;
  apiPresetId: string;
  model: string;
  selectedModelMeta?: CliModelOption;
  externalProto: 'webhook' | 'mcp';
}> = React.memo(({
  kind,
  cliPreset,
  cliInfo,
  cliPermissionMode,
  apiPresetId,
  model,
  selectedModelMeta,
  externalProto,
}) => {
  const brand =
    kind === 'local_cli'
      ? CLI_BRAND_MAP[cliPreset] || CLI_BRAND_MAP.custom
      : kind === 'api'
        ? (() => {
            const p = API_PROVIDER_CARDS.find((x) => x.id === apiPresetId);
            return p
              ? { mono: p.mono, bg: p.brandCls.split(' ')[0], fg: p.brandCls.split(' ')[1], border: p.brandCls.split(' ')[2] }
              : CLI_BRAND_MAP.custom;
          })()
        : CLI_BRAND_MAP.custom;

  const kernelLabel =
    kind === 'local_cli'
      ? cliPreset === 'custom'
        ? '自定义命令行'
        : cliInfo?.name || cliPreset
      : kind === 'api'
        ? API_PROVIDER_CARDS.find((x) => x.id === apiPresetId)?.label || 'API'
        : kind === 'external'
          ? externalProto.toUpperCase()
          : '零 Key Mock';

  const modelText =
    kind === 'local_cli' || kind === 'api'
      ? selectedModelMeta?.label || model || '跟随 CLI 默认模型'
      : '内置演练引擎';

  const permLabel =
    cliPermissionMode === 'workspace_write'
      ? '可写代码仓'
      : cliPermissionMode === 'read_repo'
        ? '只读代码仓'
        : '只读群聊';

  return (
    <div
      data-testid="studio-kernel-summary"
      className="rounded-xl bg-black/[0.025] border border-[var(--ao-border-subtle)] px-3 py-2 flex flex-wrap items-center justify-between gap-2"
    >
      <div className="flex items-center gap-2 min-w-0">
        <span
          className={`w-7 h-7 rounded-lg border text-[11px] font-bold font-mono flex items-center justify-center shrink-0 ${brand.bg} ${brand.fg} ${brand.border}`}
        >
          {brand.mono}
        </span>
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="text-xs font-semibold text-gray-900">{kernelLabel}</span>
            {kind === 'local_cli' && cliInfo?.version && (
              <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-white border border-[var(--ao-border-subtle)] text-gray-600">
                {cliInfo.version.split(/\s+/)[0]}
              </span>
            )}
            <span className="text-gray-300 text-xs">→</span>
            <span className="text-xs font-medium text-indigo-700 truncate max-w-[220px]">
              {modelText}
            </span>
            {selectedModelMeta?.tier && (
              <span
                className={`text-[9.5px] px-1.5 py-0.5 rounded-full border font-medium ${TIER_META[selectedModelMeta.tier].cls}`}
              >
                {TIER_META[selectedModelMeta.tier].label}
              </span>
            )}
          </div>
        </div>
      </div>

      {kind === 'local_cli' && (
        <span className="text-[10.5px] px-2 py-0.5 rounded-full bg-white border border-[var(--ao-border-edge)] text-gray-700 font-medium shrink-0">
          {permLabel}
        </span>
      )}
    </div>
  );
});

export const VisualCliGallery: React.FC<{
  discoveredClis: DiscoveredCli[];
  selectedPreset: CliPresetId;
  refreshing: boolean;
  onSelectCli: (cli: DiscoveredCli) => void;
  onSelectCustom: () => void;
  onRescan: () => void;
}> = React.memo(({
  discoveredClis,
  selectedPreset,
  refreshing,
  onSelectCli,
  onSelectCustom,
  onRescan,
}) => {
  const [tab, setTab] = useState<'installed' | 'all' | 'custom'>(
    selectedPreset === 'custom' ? 'custom' : 'installed',
  );
  const prevPresetRef = useRef<CliPresetId>(selectedPreset);

  useEffect(() => {
    if (prevPresetRef.current === selectedPreset) return;
    prevPresetRef.current = selectedPreset;
    if (selectedPreset === 'custom') {
      setTab('custom');
    } else if (selectedPreset) {
      const target = discoveredClis.find((c) => c.id === selectedPreset);
      if (target && !target.installed) {
        setTab('all');
      } else {
        setTab('installed');
      }
    }
  }, [selectedPreset, discoveredClis]);

  const installed = useMemo(() => discoveredClis.filter((c) => c.installed), [discoveredClis]);
  const visibleClis = tab === 'installed' ? installed : tab === 'all' ? discoveredClis : [];

  return (
    <div className="space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="ao-segmented" role="group" aria-label="CLI 筛选视图">
          <button
            type="button"
            data-active={tab === 'installed'}
            onClick={() => setTab('installed')}
            className="ao-segmented-item text-[11px]"
          >
            <span>本机已安装 ({installed.length})</span>
          </button>
          <button
            type="button"
            data-active={tab === 'all'}
            onClick={() => setTab('all')}
            className="ao-segmented-item text-[11px]"
          >
            <span>全部预设 ({discoveredClis.length})</span>
          </button>
          <button
            type="button"
            data-active={tab === 'custom'}
            onClick={() => {
              setTab('custom');
              onSelectCustom();
            }}
            className="ao-segmented-item text-[11px]"
          >
            <span>自定义命令</span>
          </button>
        </div>

        <button
          type="button"
          disabled={refreshing}
          onClick={onRescan}
          className="ao-btn ao-btn-ghost !h-7 px-2.5 text-[11px]"
        >
          {refreshing ? <SpinnerIcon size={12} /> : <RefreshIcon size={12} />}
          <span>重新扫描</span>
        </button>
      </div>

      {tab !== 'custom' && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
          {visibleClis.map((cli) => {
            const brand = CLI_BRAND_MAP[cli.id] || CLI_BRAND_MAP.custom;
            const active = selectedPreset === cli.id;
            const authBadge = getCliAuthBadge(cli);
            return (
              <button
                key={cli.id}
                type="button"
                data-cli-preset={cli.id}
                onClick={() => onSelectCli(cli)}
                className={`p-2.5 rounded-[12px] border text-left cursor-pointer transition-all relative ${
                  active
                    ? 'border-gray-900 bg-white ring-2 ring-gray-900/10 shadow-xs'
                    : cli.installed
                      ? 'border-[var(--ao-border-edge)] bg-white/85 hover:bg-white'
                      : 'border-[var(--ao-border-subtle)] bg-black/[0.015] opacity-75 hover:opacity-100'
                }`}
              >
                <div className="flex items-start gap-2.5">
                  <div
                    className={`w-8 h-8 rounded-[9px] border text-[11px] font-bold font-mono flex items-center justify-center shrink-0 ${brand.bg} ${brand.fg} ${brand.border}`}
                  >
                    {brand.mono}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-1">
                      <span className="text-xs font-semibold text-gray-900 truncate">{cli.name}</span>
                      {active ? (
                        <span className="w-4 h-4 rounded-full bg-gray-900 text-white flex items-center justify-center shrink-0">
                          <CheckIcon size={10} active />
                        </span>
                      ) : (
                        <span className={`text-[9.5px] px-1.5 py-0.5 rounded-full shrink-0 ${authBadge.cls}`}>
                          {authBadge.label}
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5 mt-1">
                      <span className="text-[10px] font-mono text-gray-500 truncate">
                        {cli.version ? cli.version.split(/\s+/)[0] : cli.command}
                      </span>
                      {active && cli.installed && (
                        <span className={`text-[9px] px-1.5 py-0.2 rounded-full shrink-0 ${authBadge.cls}`}>
                          {authBadge.label}
                        </span>
                      )}
                    </div>
                    <div className="flex flex-wrap gap-1 mt-1.5">
                      {cli.supportsStreamJson && (
                        <span className="text-[9px] px-1.5 py-0.5 rounded bg-indigo-50/80 text-indigo-700">
                          流式 JSON
                        </span>
                      )}
                      {cli.supportsSessionResume && (
                        <span className="text-[9px] px-1.5 py-0.5 rounded bg-emerald-50/80 text-emerald-700">
                          会话续聊
                        </span>
                      )}
                      {cli.supportsPermissions && (
                        <span className="text-[9px] px-1.5 py-0.5 rounded bg-black/[0.04] text-gray-600">
                          权限分级
                        </span>
                      )}
                      {cli.supportsWorkingDir && (
                        <span className="text-[9px] px-1.5 py-0.5 rounded bg-black/[0.04] text-gray-600">
                          工作区
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              </button>
            );
          })}

          <button
            type="button"
            data-cli-preset="custom"
            onClick={onSelectCustom}
            className={`p-2.5 rounded-[12px] border text-left cursor-pointer transition-all ${
              selectedPreset === 'custom'
                ? 'border-gray-900 bg-white ring-2 ring-gray-900/10 shadow-xs'
                : 'border-dashed border-gray-300 bg-white/75 hover:bg-white'
            }`}
          >
            <div className="flex items-start gap-2.5">
              <div className="w-8 h-8 rounded-[9px] border border-indigo-200 bg-indigo-50 text-indigo-700 flex items-center justify-center shrink-0">
                <TerminalIcon size={15} />
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-1">
                  <span className="text-xs font-semibold text-gray-900">自定义 CLI</span>
                  <span className="text-[9.5px] px-1.5 py-0.5 rounded-full bg-indigo-50 text-indigo-700">
                    万能接入
                  </span>
                </div>
                <div className="text-[10px] text-gray-500 mt-1 line-clamp-2">
                  粘贴命令行自动解析，支持 stdin / 模板 / 文件
                </div>
              </div>
            </div>
          </button>
        </div>
      )}
    </div>
  );
});

export const CliAuthActionBanner: React.FC<{
  cli: DiscoveredCli;
  refreshing: boolean;
  onRefreshAuth: () => void;
}> = React.memo(({ cli, refreshing, onRefreshAuth }) => {
  const [launching, setLaunching] = useState(false);
  const [copied, setCopied] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  useEffect(() => {
    setFeedback(null);
    setCopied(false);
  }, [cli.id]);

  const badge = getCliAuthBadge(cli);
  const needsAttention =
    cli.authStatus === 'unauthenticated' ||
    cli.authStatus === 'offline' ||
    cli.authStatus === 'partial' ||
    cli.authStatus === 'unknown';

  const handleLaunchLogin = async () => {
    if (!cli.loginCommand || launching) return;
    setLaunching(true);
    setFeedback(null);
    try {
      const res = await api.launchCliAuth(cli.id);
      if (!res.launched && navigator.clipboard?.writeText) {
        void navigator.clipboard.writeText(res.command);
        setCopied(true);
        setTimeout(() => setCopied(false), 1800);
      }
      setFeedback(res.message);
    } catch (err) {
      setFeedback((err as Error).message);
    } finally {
      setLaunching(false);
    }
  };

  const handleCopyCommand = () => {
    if (!cli.loginCommand) return;
    void navigator.clipboard?.writeText(cli.loginCommand).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    });
  };

  const primaryActionLabel =
    cli.id === 'ollama'
      ? '启动 Ollama 服务'
      : cli.authStatus === 'authenticated'
        ? '在终端查状态 / 重登'
        : '在终端打开登录';

  return (
    <div
      data-testid="cli-auth-banner"
      className={`rounded-xl border px-3 py-2.5 space-y-2 ${
        cli.authStatus === 'authenticated'
          ? 'bg-emerald-50/45 border-emerald-200/80'
          : cli.authStatus === 'offline'
            ? 'bg-rose-50/55 border-rose-200/80'
            : 'bg-amber-50/60 border-amber-200/85'
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-start gap-2 min-w-0 flex-1">
          <span className="mt-0.5 shrink-0">
            {cli.authStatus === 'authenticated' ? (
              <CheckIcon size={14} className="text-emerald-600" active />
            ) : needsAttention ? (
              <WarningIcon size={14} className="text-amber-600" />
            ) : (
              <KeyIcon size={14} className="text-gray-600" />
            )}
          </span>
          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="text-[11.5px] font-semibold text-gray-900">本地 CLI 认证</span>
              <span className={`text-[10px] px-1.5 py-0.2 rounded-full font-medium ${badge.cls}`}>
                {badge.label}
              </span>
              {cli.authDetail && (
                <span className="text-[11px] text-gray-700 truncate">{cli.authDetail}</span>
              )}
            </div>
            {(cli.authEnvKeys?.length || cli.loginCommand) && (
              <div className="flex flex-wrap items-center gap-1.5 text-[10px] text-gray-600">
                {cli.loginCommand && (
                  <code className="px-1.5 py-0.5 rounded bg-white/90 border border-black/10 font-mono text-gray-800">
                    {cli.loginCommand}
                  </code>
                )}
                {cli.authEnvKeys?.map((envKey) => (
                  <span
                    key={envKey}
                    className="px-1.5 py-0.5 rounded bg-white/80 border border-black/10 font-mono text-gray-600"
                  >
                    {envKey}
                  </span>
                ))}
              </div>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
          {cli.loginCommand && (
            <>
              <button
                type="button"
                disabled={launching}
                onClick={() => void handleLaunchLogin()}
                className={`ao-btn !h-7 px-2.5 text-[11px] ${
                  cli.authStatus === 'authenticated'
                    ? 'ao-btn-ghost'
                    : 'bg-gray-900 hover:bg-gray-800 text-white border border-gray-900'
                }`}
              >
                {launching ? <SpinnerIcon size={11} /> : <TerminalIcon size={11} />}
                <span>{primaryActionLabel}</span>
              </button>
              <button
                type="button"
                onClick={handleCopyCommand}
                className="ao-btn ao-btn-ghost !h-7 px-2 text-[11px]"
              >
                {copied ? <CheckIcon size={11} className="text-emerald-600" /> : <CopyIcon size={11} />}
                <span>{copied ? '已复制' : '复制命令'}</span>
              </button>
            </>
          )}
          <button
            type="button"
            disabled={refreshing}
            onClick={onRefreshAuth}
            className="ao-btn ao-btn-ghost !h-7 px-2 text-[11px]"
          >
            <RefreshIcon size={11} className={refreshing ? 'animate-spin' : ''} />
            <span>刷新认证</span>
          </button>
        </div>
      </div>

      {feedback && (
        <div className="text-[10.5px] text-indigo-800 bg-white/80 border border-indigo-200/70 rounded-lg px-2.5 py-1">
          {feedback}
        </div>
      )}
    </div>
  );
});

export const VisualModelPicker: React.FC<{
  mode: 'cli' | 'api';
  presetId: string;
  selectedModel: string;
  onSelectModel: (modelId: string) => void;
  models: CliModelOption[];
  source: 'live' | 'catalog';
  loading?: boolean;
  authWarning?: string | null;
  onRefresh?: () => void;
}> = React.memo(({
  mode,
  presetId,
  selectedModel,
  onSelectModel,
  models,
  source,
  loading = false,
  authWarning,
  onRefresh,
}) => {
  const [query, setQuery] = useState('');
  const [tierFilter, setTierFilter] = useState<ModelTier | 'all'>('all');

  useEffect(() => {
    setQuery('');
    setTierFilter('all');
  }, [presetId, mode]);

  const availableTiers = useMemo(() => {
    const set = new Set<ModelTier>();
    for (const m of models) {
      if (m.tier) set.add(m.tier);
    }
    return Array.from(set);
  }, [models]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return models.filter((m) => {
      if (tierFilter !== 'all' && m.tier !== tierFilter) return false;
      if (
        q &&
        !m.id.toLowerCase().includes(q) &&
        !m.label.toLowerCase().includes(q) &&
        !(m.provider || '').toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [models, query, tierFilter]);

  const showToolbar = models.length > 5;

  return (
    <div className="rounded-xl border border-[var(--ao-border-subtle)] bg-black/[0.015] p-3 space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="text-xs font-semibold text-gray-900">选择模型</span>
          {loading ? (
            <span className="inline-flex items-center gap-1 text-[10px] text-indigo-700 bg-indigo-50 px-2 py-0.5 rounded-full">
              <SpinnerIcon size={10} />
              <span>正在探测可用模型…</span>
            </span>
          ) : (
            <span
              className={`text-[10px] px-2 py-0.5 rounded-full font-medium ao-tabular ${
                source === 'live'
                  ? 'bg-emerald-50 text-emerald-700 border border-emerald-200/80'
                  : 'bg-gray-100 text-gray-600'
              }`}
            >
              {source === 'live' ? `实时探测 · ${models.length} 个` : `内置推荐 · ${models.length} 个`}
            </span>
          )}
        </div>

        {mode === 'cli' && onRefresh && (
          <button
            type="button"
            disabled={loading}
            onClick={onRefresh}
            className="ao-btn ao-btn-ghost !h-7 px-2 text-[11px]"
          >
            <RefreshIcon size={11} />
            <span>刷新模型</span>
          </button>
        )}
      </div>

      {authWarning && (
        <div className="rounded-lg bg-amber-50/90 border border-amber-200/80 px-2.5 py-1.5 text-[11px] text-amber-900 flex items-center gap-1.5">
          <WarningIcon size={13} className="text-amber-600 shrink-0" />
          <span>{authWarning}</span>
        </div>
      )}

      {showToolbar && (
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex-1 min-w-[160px]">
            <SearchIcon size={12} className="text-gray-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="搜索模型名或厂商…"
              className="w-full pl-7 pr-2.5 py-1 text-xs bg-white border border-[var(--ao-border-edge)] rounded-lg focus:outline-none"
            />
          </div>
          {availableTiers.length > 1 && (
            <div className="flex flex-wrap items-center gap-1">
              <button
                type="button"
                onClick={() => setTierFilter('all')}
                className={`px-2 py-0.5 rounded-md text-[10.5px] font-medium cursor-pointer border ${
                  tierFilter === 'all'
                    ? 'bg-gray-900 text-white border-gray-900'
                    : 'bg-white text-gray-600 border-[var(--ao-border-edge)]'
                }`}
              >
                全部
              </button>
              {availableTiers.map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setTierFilter(t)}
                  className={`px-2 py-0.5 rounded-md text-[10.5px] font-medium cursor-pointer border ${
                    tierFilter === t
                      ? 'bg-gray-900 text-white border-gray-900'
                      : 'bg-white text-gray-600 border-[var(--ao-border-edge)]'
                  }`}
                >
                  {TIER_META[t].label}
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      <div
        data-testid="visual-model-grid"
        className="max-h-[248px] overflow-y-auto pr-0.5 grid grid-cols-1 sm:grid-cols-2 gap-2"
      >
        {mode === 'cli' && !query.trim() && tierFilter === 'all' && (
          <button
            type="button"
            data-model-id=""
            onClick={() => onSelectModel('')}
            className={`p-2.5 rounded-[10px] border text-left cursor-pointer transition-all ${
              selectedModel === ''
                ? 'border-gray-900 bg-white ring-2 ring-gray-900/10 shadow-2xs'
                : 'border-[var(--ao-border-edge)] bg-white/80 hover:bg-white'
            }`}
          >
            <div className="flex items-center justify-between gap-1.5">
              <span className="text-xs font-semibold text-gray-900">跟随 CLI 默认模型</span>
              {selectedModel === '' && (
                <span className="w-4 h-4 rounded-full bg-gray-900 text-white flex items-center justify-center shrink-0">
                  <CheckIcon size={10} active />
                </span>
              )}
            </div>
            <div className="text-[10.5px] text-gray-500 mt-1">
              留空不覆盖 --model，直接使用 CLI 本机配置
            </div>
          </button>
        )}

        {filtered.map((m) => {
          const active = selectedModel === m.id;
          return (
            <button
              key={m.id}
              type="button"
              data-model-id={m.id}
              onClick={() => onSelectModel(m.id)}
              className={`p-2.5 rounded-[10px] border text-left cursor-pointer transition-all ${
                active
                  ? 'border-gray-900 bg-white ring-2 ring-gray-900/10 shadow-2xs'
                  : 'border-[var(--ao-border-edge)] bg-white/85 hover:bg-white'
              }`}
            >
              <div className="flex items-center justify-between gap-1.5">
                <span className="text-xs font-semibold text-gray-900 truncate">{m.label}</span>
                <div className="flex items-center gap-1 shrink-0">
                  {m.contextWindow && (
                    <span className="text-[9.5px] font-mono px-1.5 py-0.5 rounded bg-black/[0.04] text-gray-600">
                      {m.contextWindow}
                    </span>
                  )}
                  {m.tier && (
                    <span
                      className={`text-[9.5px] px-1.5 py-0.5 rounded-full border font-medium ${TIER_META[m.tier].cls}`}
                    >
                      {TIER_META[m.tier].label}
                    </span>
                  )}
                  {active && (
                    <span className="w-4 h-4 rounded-full bg-gray-900 text-white flex items-center justify-center">
                      <CheckIcon size={10} active />
                    </span>
                  )}
                </div>
              </div>
              <div className="flex items-center justify-between gap-2 mt-1">
                <span className="text-[10px] font-mono text-gray-500 truncate">{m.id}</span>
                {m.provider && (
                  <span className="text-[9.5px] text-gray-400 shrink-0">{m.provider}</span>
                )}
              </div>
              {m.description && (
                <div className="text-[10px] text-gray-500 mt-0.5 truncate">{m.description}</div>
              )}
            </button>
          );
        })}

        {filtered.length === 0 && (
          <div className="col-span-full py-4 text-center text-xs text-gray-400">
            没有匹配的模型，可在下方手动填写任意模型 ID
          </div>
        )}
      </div>

      <div className="flex items-center gap-2 pt-1">
        <span className="text-[11px] text-gray-500 shrink-0">手动模型 ID</span>
        <input
          type="text"
          value={selectedModel}
          onChange={(e) => onSelectModel(e.target.value)}
          placeholder={mode === 'cli' ? '留空用默认，或直接填写任意模型名…' : '输入自定义模型名…'}
          className="flex-1 px-2.5 py-1.5 text-xs font-mono border border-[var(--ao-border-edge)] bg-white rounded-lg"
        />
      </div>
    </div>
  );
});

export const VisualApiProviderGallery: React.FC<{
  selectedProviderId: string;
  providerKeys: ProviderKeyInfo[];
  onSelectProvider: (spec: ApiProviderCardSpec) => void;
}> = React.memo(({ selectedProviderId, providerKeys, onSelectProvider }) => {
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
      {API_PROVIDER_CARDS.map((p) => {
        const active = selectedProviderId === p.id;
        const hasPoolKey = Boolean(providerKeys.find((k) => k.provider === p.id)?.hasKey);
        return (
          <button
            key={p.id}
            type="button"
            data-api-provider={p.id}
            onClick={() => onSelectProvider(p)}
            className={`p-2.5 rounded-[12px] border text-left cursor-pointer transition-all ${
              active
                ? 'border-gray-900 bg-white ring-2 ring-gray-900/10 shadow-xs'
                : 'border-[var(--ao-border-edge)] bg-white/85 hover:bg-white'
            }`}
          >
            <div className="flex items-start gap-2.5">
              <div
                className={`w-8 h-8 rounded-[9px] border text-[11px] font-bold font-mono flex items-center justify-center shrink-0 ${p.brandCls}`}
              >
                {p.mono}
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-1">
                  <span className="text-xs font-semibold text-gray-900 truncate">{p.label}</span>
                  {active && (
                    <span className="w-4 h-4 rounded-full bg-gray-900 text-white flex items-center justify-center shrink-0">
                      <CheckIcon size={10} active />
                    </span>
                  )}
                </div>
                <div className="text-[10px] text-gray-500 mt-0.5 truncate">{p.subtitle}</div>
                <div className="mt-1">
                  <span
                    className={`text-[9.5px] px-1.5 py-0.5 rounded-full ${
                      !p.requiresKey
                        ? 'bg-emerald-50 text-emerald-700'
                        : hasPoolKey
                          ? 'bg-emerald-50 text-emerald-700'
                          : 'bg-gray-100 text-gray-500'
                    }`}
                  >
                    {!p.requiresKey ? '本机免 Key' : hasPoolKey ? '密钥池已配置' : '需配置 Key'}
                  </span>
                </div>
              </div>
            </div>
          </button>
        );
      })}
    </div>
  );
});
