import React, { useEffect, useMemo, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import type {
  AdapterType,
  AgentConfig,
  DiscoveredCli,
  MemoryCategory,
  MemoryScope,
} from '@shared/types';
import { api } from '../api/client';
import { useOfficeStore } from '../store/useOfficeStore';
import { AvatarBadge } from './AvatarBadge';
import {
  CheckIcon,
  CpuIcon,
  GlobeIcon,
  GridIcon,
  KeyIcon,
  MemoryIcon,
  PinIcon,
  PinOffIcon,
  PlugIcon,
  PlusIcon,
  PowerIcon,
  RetryIcon,
  SettingsIcon,
  SparkleIcon,
  SpinnerIcon,
  StudioAddIcon,
  TerminalIcon,
  TrashIcon,
  WarningIcon,
} from './icons';

type StudioKind = 'local_cli' | 'api' | 'external' | 'mock';

interface ApiPreset {
  id: string;
  label: string;
  adapterType: AdapterType;
  baseUrl: string;
  defaultModel: string;
  requiresKey: boolean;
}

const API_PRESETS: ApiPreset[] = [
  { id: 'openai', label: 'OpenAI', adapterType: 'openai_compat', baseUrl: 'https://api.openai.com/v1', defaultModel: 'gpt-4o-mini', requiresKey: true },
  { id: 'deepseek', label: 'DeepSeek', adapterType: 'openai_compat', baseUrl: 'https://api.deepseek.com/v1', defaultModel: 'deepseek-chat', requiresKey: true },
  { id: 'openrouter', label: 'OpenRouter', adapterType: 'openai_compat', baseUrl: 'https://openrouter.ai/api/v1', defaultModel: 'openai/gpt-4o-mini', requiresKey: true },
  { id: 'anthropic', label: 'Anthropic Claude', adapterType: 'anthropic', baseUrl: 'https://api.anthropic.com', defaultModel: 'claude-sonnet-4-20250514', requiresKey: true },
  { id: 'gemini', label: 'Google Gemini 4', adapterType: 'gemini', baseUrl: 'https://generativelanguage.googleapis.com/v1beta', defaultModel: 'gemini-4-hydrogen', requiresKey: true },
  { id: 'ollama', label: 'Ollama 本地', adapterType: 'openai_compat', baseUrl: 'http://127.0.0.1:11434/v1', defaultModel: 'qwen2.5:7b', requiresKey: false },
];

const AGENT_COLORS = ['#4A6CF7', '#E86F51', '#16A37A', '#9333EA', '#0EA5E9', '#E11D48'];

const CAT_LABEL: Record<MemoryCategory, string> = {
  decision: '决策',
  guideline: '规范',
  fact: '事实',
  preference: '偏好',
};

export const AssetsZoneView: React.FC = () => {
  const {
    assetsViewMode,
    studioMode,
    studioAgentId,
    agents,
    departments,
    memories,
    settings,
    discoveredClis,
    providerKeys,
    activeRoomId,
    sidebarCollapsed,
    setAssetsViewMode,
    openAgentStudio,
    setShowSettings,
    setShowIconSheet,
    refreshClis,
    setError,
  } = useOfficeStore(
    useShallow((s) => ({
      assetsViewMode: s.assetsViewMode,
      studioMode: s.studioMode,
      studioAgentId: s.studioAgentId,
      agents: s.agents,
      departments: s.departments,
      memories: s.memories,
      settings: s.settings,
      discoveredClis: s.discoveredClis,
      providerKeys: s.providerKeys,
      activeRoomId: s.activeRoomId,
      sidebarCollapsed: s.sidebarCollapsed,
      setAssetsViewMode: s.setAssetsViewMode,
      openAgentStudio: s.openAgentStudio,
      setShowSettings: s.setShowSettings,
      setShowIconSheet: s.setShowIconSheet,
      refreshClis: s.refreshClis,
      setError: s.setError,
    })),
  );

  // ---------------- Agent Studio Form State ----------------
  const editingAgent =
    studioMode === 'edit' ? agents.find((a) => a.id === studioAgentId) ?? agents[0] : undefined;

  const [kind, setKind] = useState<StudioKind>('local_cli');
  const [cliPreset, setCliPreset] = useState<
    'claude' | 'codex' | 'gemini' | 'opencode' | 'qwen' | 'aider' | 'ollama' | 'custom'
  >('claude');
  const [cliCommand, setCliCommand] = useState('claude');
  const [cliArgsText, setCliArgsText] = useState('');
  const [apiPresetId, setApiPresetId] = useState('openai');
  const [baseUrl, setBaseUrl] = useState('https://api.openai.com/v1');
  const [model, setModel] = useState('gpt-4o-mini');
  const [apiKey, setApiKey] = useState('');
  const [reasoningEffort, setReasoningEffort] = useState<'low' | 'medium' | 'high'>('medium');
  const [externalProto, setExternalProto] = useState<'webhook' | 'mcp'>('webhook');
  const [webhookUrl, setWebhookUrl] = useState('');
  const [mcpEndpoint, setMcpEndpoint] = useState('');

  const [name, setName] = useState('');
  const [departmentId, setDepartmentId] = useState(departments[0]?.id || 'dept-eng');
  const [color, setColor] = useState(AGENT_COLORS[0]);
  const [quotaLimit, setQuotaLimit] = useState(String(settings.defaultQuotaLimit || 10));
  const [rolePrompt, setRolePrompt] = useState('');

  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [seeding, setSeeding] = useState(false);
  const [studioNotice, setStudioNotice] = useState<string | null>(null);

  // ---------------- Shared Memory State ----------------
  const [memQuery, setMemQuery] = useState('');
  const [memCategoryFilter, setMemCategoryFilter] = useState<MemoryCategory | 'all'>('all');
  const [memPinnedOnly, setMemPinnedOnly] = useState(false);
  const [newMemScope, setNewMemScope] = useState<MemoryScope>('company');
  const [newMemCat, setNewMemCat] = useState<MemoryCategory>('guideline');
  const [newMemContent, setNewMemContent] = useState('');
  const [extractingMem, setExtractingMem] = useState(false);
  const [extractNotice, setExtractNotice] = useState<string | null>(null);

  const deptMap = useMemo(() => new Map(departments.map((d) => [d.id, d])), [departments]);
  const runnableClis = discoveredClis.filter((c) => c.id !== 'ollama');
  const ollamaInfo = discoveredClis.find((c) => c.id === 'ollama');

  useEffect(() => {
    setTestResult(null);
    setStudioNotice(null);
    if (studioMode === 'create' || !editingAgent) {
      const firstCli = runnableClis.find((c) => c.installed);
      setKind(firstCli ? 'local_cli' : 'mock');
      setCliPreset((firstCli?.id as typeof cliPreset) || 'claude');
      setCliCommand(firstCli?.binaryPath || firstCli?.command || 'claude');
      setCliArgsText('');
      setApiPresetId('openai');
      setBaseUrl('https://api.openai.com/v1');
      setModel('gpt-4o-mini');
      setApiKey('');
      setWebhookUrl('');
      setMcpEndpoint('');
      setName('');
      setDepartmentId(departments[0]?.id || 'dept-eng');
      setColor(AGENT_COLORS[agents.length % AGENT_COLORS.length]);
      setQuotaLimit(String(settings.defaultQuotaLimit || 10));
      setRolePrompt('');
      return;
    }

    setName(editingAgent.name);
    setDepartmentId(editingAgent.department_id);
    setColor(editingAgent.color);
    setQuotaLimit(String(editingAgent.quota_limit));
    setRolePrompt(editingAgent.role_prompt || '');
    setApiKey('');

    if (editingAgent.adapter_type === 'local_cli') {
      setKind('local_cli');
      setCliPreset((editingAgent.config_summary.cliPreset as typeof cliPreset) || 'claude');
      setCliCommand(editingAgent.config_summary.cliCommand || 'claude');
      setModel(editingAgent.config_summary.model || '');
    } else if (editingAgent.adapter_type === 'mock') {
      setKind('mock');
    } else if (editingAgent.adapter_type === 'webhook' || editingAgent.adapter_type === 'mcp') {
      setKind('external');
      setExternalProto(editingAgent.adapter_type);
      setWebhookUrl(editingAgent.config_summary.webhookUrl || '');
      setMcpEndpoint(editingAgent.config_summary.mcpEndpoint || '');
    } else {
      setKind('api');
      const matched = API_PRESETS.find(
        (p) =>
          p.adapterType === editingAgent.adapter_type &&
          (!editingAgent.config_summary.baseUrl ||
            editingAgent.config_summary.baseUrl.includes(p.baseUrl.replace('https://', ''))),
      );
      setApiPresetId(matched?.id || 'openai');
      setBaseUrl(editingAgent.config_summary.baseUrl || matched?.baseUrl || 'https://api.openai.com/v1');
      setModel(editingAgent.config_summary.model || matched?.defaultModel || '');
      setReasoningEffort(editingAgent.config_summary.reasoningEffort || 'medium');
    }
  }, [studioMode, editingAgent?.id]);

  const currentAdapterType = (): AdapterType => {
    if (kind === 'local_cli') return 'local_cli';
    if (kind === 'external') return externalProto;
    if (kind === 'mock') return 'mock';
    return API_PRESETS.find((p) => p.id === apiPresetId)?.adapterType || 'openai_compat';
  };

  const currentConfig = (): AgentConfig => {
    if (kind === 'local_cli') {
      return {
        cliPreset,
        cliCommand: cliCommand.trim(),
        cliArgs: cliPreset === 'custom' && cliArgsText.trim() ? cliArgsText.trim().split(/\s+/) : undefined,
        model: model.trim() || undefined,
      };
    }
    if (kind === 'api') {
      return {
        baseUrl: baseUrl.trim(),
        model: model.trim(),
        ...(apiKey.trim() ? { apiKey: apiKey.trim() } : {}),
        reasoningEffort,
      };
    }
    if (kind === 'external') {
      return {
        webhookUrl: externalProto === 'webhook' ? webhookUrl.trim() : undefined,
        mcpEndpoint: externalProto === 'mcp' ? mcpEndpoint.trim() : undefined,
        ...(apiKey.trim() ? { apiKey: apiKey.trim() } : {}),
      };
    }
    return {};
  };

  const selectCli = (cli: DiscoveredCli) => {
    setCliPreset(cli.id);
    setCliCommand(cli.binaryPath || cli.command);
    setTestResult(null);
    if (studioMode === 'create' && !name) {
      setName(`${cli.name} 专员`);
    }
  };

  const selectApiPreset = (preset: ApiPreset) => {
    setApiPresetId(preset.id);
    setBaseUrl(preset.baseUrl);
    if (preset.id === 'ollama' && ollamaInfo?.models?.length) {
      setModel(ollamaInfo.models[0]);
    } else {
      setModel(preset.defaultModel);
    }
    setTestResult(null);
  };

  const handleTestConnection = async () => {
    setTesting(true);
    setTestResult(null);
    try {
      const res = await api.testAgentConnection({
        adapter_type: currentAdapterType(),
        config: currentConfig(),
      });
      setTestResult(res);
    } catch (err) {
      setTestResult({ ok: false, message: (err as Error).message });
    } finally {
      setTesting(false);
    }
  };

  const handleSubmitAgent = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsedQuota = Math.max(0, Number(quotaLimit) || 10);
    setSaving(true);
    setStudioNotice(null);
    try {
      if (studioMode === 'edit' && editingAgent) {
        await api.updateAgent(editingAgent.id, {
          name: name.trim() || editingAgent.name,
          department_id: departmentId,
          color,
          role_prompt: rolePrompt,
          adapter_type: currentAdapterType(),
          config: currentConfig(),
          quota_limit: parsedQuota,
        });
        setStudioNotice(`已保存「${name.trim() || editingAgent.name}」的 Studio 配置`);
      } else {
        const finalName =
          name.trim() ||
          (kind === 'local_cli'
            ? `${cliPreset.toUpperCase()} 助手`
            : kind === 'api'
              ? `${API_PRESETS.find((p) => p.id === apiPresetId)?.label || 'API'} 助手`
              : '新协作 Agent');
        const created = await api.createAgent({
          name: finalName,
          department_id: departmentId || departments[0]?.id || 'dept-eng',
          color,
          role_prompt: rolePrompt.trim() || '积极参与群聊讨论并主动与部门同事协作交付。',
          adapter_type: currentAdapterType(),
          config: currentConfig(),
          quota_limit: parsedQuota,
        });
        setStudioNotice(`已入驻工作室：「${created.name}」`);
      }
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const handleSeedLocalCliTeam = async () => {
    setSeeding(true);
    try {
      await api.seedLocalCliTeam();
      await refreshClis().catch(() => {});
      setStudioNotice('已批量导入本机可用 CLI 团队');
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSeeding(false);
    }
  };

  const handleCreateMemory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newMemContent.trim()) return;
    try {
      await api.createMemory({
        scope: newMemScope,
        category: newMemCat,
        content: newMemContent.trim(),
        pinned: true,
      });
      setNewMemContent('');
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const handleExtractMemories = async () => {
    setExtractingMem(true);
    setExtractNotice(null);
    try {
      const res = await api.extractMemories(activeRoomId);
      setExtractNotice(
        res.created.length > 0
          ? `已提炼 ${res.created.length} 条新记忆（${res.mode === 'live' ? '大模型提取' : '规则提取'}）`
          : '近期对话暂无可新增的记忆结论',
      );
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setExtractingMem(false);
    }
  };

  const filteredMemories = useMemo(() => {
    const q = memQuery.trim().toLowerCase();
    return memories.filter((m) => {
      if (memPinnedOnly && !m.pinned) return false;
      if (memCategoryFilter !== 'all' && m.category !== memCategoryFilter) return false;
      if (q && !m.content.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [memories, memPinnedOnly, memCategoryFilter, memQuery]);

  return (
    <div className="flex-1 flex min-w-0 h-full overflow-hidden">
      {/* Zone 4 Context Column */}
      {!sidebarCollapsed && (
        <aside className="ao-context-col w-[248px] shrink-0 flex flex-col h-full p-3.5 space-y-4 overflow-y-auto select-none">
          <div className="ao-segmented w-full grid grid-cols-2">
            <button
              type="button"
              data-active={assetsViewMode === 'studio'}
              onClick={() => setAssetsViewMode('studio')}
              className="ao-segmented-item"
            >
              Agent Studio
            </button>
            <button
              type="button"
              data-active={assetsViewMode === 'memory'}
              onClick={() => setAssetsViewMode('memory')}
              className="ao-segmented-item ao-tabular"
            >
              团队记忆 ({memories.length})
            </button>
          </div>

          {assetsViewMode === 'studio' ? (
            <>
              <button
                type="button"
                onClick={() => openAgentStudio('create')}
                className="ao-btn ao-btn-primary w-full"
              >
                <PlusIcon size={14} />
                <span>新建 Agent</span>
              </button>

              {runnableClis.some((c) => c.installed) && (
                <div className="ao-kpi-tile p-2.5 space-y-2">
                  <div className="text-[11px] font-semibold text-emerald-800">
                    本机已探测 {runnableClis.filter((c) => c.installed).length} 个 CLI
                  </div>
                  <div className="text-[10.5px] text-gray-500">
                    {runnableClis
                      .filter((c) => c.installed)
                      .map((c) => c.command)
                      .join(' · ')}
                  </div>
                  <button
                    type="button"
                    disabled={seeding}
                    onClick={() => void handleSeedLocalCliTeam()}
                    className="ao-btn ao-btn-ghost w-full !h-7 text-[11px]"
                  >
                    {seeding ? <SpinnerIcon size={12} /> : <TerminalIcon size={12} />}
                    <span>一键导入本地 CLI</span>
                  </button>
                </div>
              )}

              <div className="space-y-1.5 flex-1">
                <div className="text-[10.5px] font-semibold text-gray-500 uppercase tracking-[0.04em]">
                  成员配置目录 ({agents.length})
                </div>
                {agents.length === 0 ? (
                  <div className="text-xs text-gray-400 italic py-4 text-center">暂无成员</div>
                ) : (
                  <div className="space-y-1">
                    {agents.map((ag) => {
                      const active = studioMode === 'edit' && editingAgent?.id === ag.id;
                      return (
                        <button
                          key={ag.id}
                          type="button"
                          onClick={() => openAgentStudio('edit', ag.id)}
                          className={`w-full px-2.5 py-2 rounded-[10px] flex items-center gap-2 text-left transition-colors cursor-pointer ${
                            active
                              ? 'bg-[#18181B] text-white shadow-xs'
                              : 'hover:bg-[var(--ao-hover-wash)] text-gray-800'
                          }`}
                        >
                          <AvatarBadge name={ag.name} color={ag.color} status={ag.status} size="sm" />
                          <div className="min-w-0 flex-1">
                            <div className="text-xs font-medium truncate">{ag.name}</div>
                            <div
                              className={`text-[10px] truncate ${
                                active ? 'text-gray-300' : 'text-gray-500'
                              }`}
                            >
                              {ag.adapter_type} · {deptMap.get(ag.department_id)?.name || '成员'}
                            </div>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              <div className="pt-2 border-t border-[var(--ao-border-subtle)] space-y-1.5">
                <button
                  type="button"
                  onClick={() => setShowSettings(true, 'agents')}
                  className="ao-btn ao-btn-ghost w-full !h-8 text-[11px]"
                >
                  <KeyIcon size={13} />
                  <span>密钥池与总控调度设置</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowIconSheet(true)}
                  className="ao-btn ao-btn-ghost w-full !h-8 text-[11px]"
                >
                  <GridIcon size={13} />
                  <span>图标系统规范表 (24×24)</span>
                </button>
              </div>
            </>
          ) : (
            <div className="space-y-3">
              <div className="text-[10.5px] font-semibold text-gray-500 uppercase tracking-[0.04em]">
                记忆筛选
              </div>
              <input
                type="text"
                value={memQuery}
                onChange={(e) => setMemQuery(e.target.value)}
                placeholder="检索记忆关键词…"
                className="w-full px-2.5 py-1.5 text-xs bg-white border border-[var(--ao-border-edge)] rounded-[9px] focus:outline-none"
              />
              <select
                value={memCategoryFilter}
                onChange={(e) => setMemCategoryFilter(e.target.value as MemoryCategory | 'all')}
                className="w-full px-2.5 py-1.5 text-xs bg-white border border-[var(--ao-border-edge)] rounded-[9px]"
              >
                <option value="all">全部类别</option>
                <option value="guideline">规范</option>
                <option value="decision">决策</option>
                <option value="fact">事实</option>
                <option value="preference">偏好</option>
              </select>
              <label className="flex items-center gap-2 text-xs text-gray-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={memPinnedOnly}
                  onChange={(e) => setMemPinnedOnly(e.target.checked)}
                  className="w-3.5 h-3.5 accent-gray-900"
                />
                <span>仅看已固定注入记忆</span>
              </label>

              <button
                type="button"
                disabled={extractingMem}
                onClick={() => void handleExtractMemories()}
                className="ao-btn ao-btn-ghost w-full"
              >
                <SparkleIcon size={13} />
                <span>{extractingMem ? '提炼中…' : 'AI 提炼最近共识'}</span>
              </button>
              {extractNotice && (
                <div className="text-[11px] text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-lg px-2.5 py-1.5">
                  {extractNotice}
                </div>
              )}
            </div>
          )}
        </aside>
      )}

      {/* Main Assets Stage */}
      <div className="flex-1 min-w-0 overflow-y-auto bg-[var(--ao-shell-bg)] p-6">
        {assetsViewMode === 'studio' ? (
          <form onSubmit={handleSubmitAgent} className="max-w-3xl space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="flex items-center gap-2">
                  <StudioAddIcon size={18} className="text-gray-900" active />
                  <h2 className="text-base font-semibold text-gray-900">
                    {studioMode === 'edit' && editingAgent
                      ? `Agent Studio · 编辑「${editingAgent.name}」`
                      : 'Agent Studio · 新建数字同事'}
                  </h2>
                </div>
                <p className="text-xs text-gray-500 mt-0.5">
                  统一管理模型接入、本地 CLI 预设、预算配额与职责提示词（全局唯一入口）
                </p>
              </div>
              {studioNotice && (
                <span className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 text-xs font-medium">
                  <CheckIcon size={13} active />
                  <span>{studioNotice}</span>
                </span>
              )}
            </div>

            {/* 1. Adapter Kind Selector */}
            <div className="ao-surface-card p-4 space-y-3">
              <div className="text-xs font-semibold text-gray-900">1. 运行内核与接入方式</div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {([
                  ['local_cli', '本地 CLI', TerminalIcon],
                  ['api', 'API 模型直连', CpuIcon],
                  ['external', 'Webhook / MCP', GlobeIcon],
                  ['mock', '零 Key Mock', SparkleIcon],
                ] as const).map(([id, label, Icon]) => {
                  const active = kind === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      onClick={() => {
                        setKind(id);
                        setTestResult(null);
                      }}
                      className={`p-3 rounded-[12px] border text-left flex items-center gap-2 transition-all cursor-pointer ${
                        active
                          ? 'border-gray-900 bg-gray-900 text-white shadow-xs'
                          : 'border-[var(--ao-border-edge)] bg-white/80 hover:bg-white text-gray-800'
                      }`}
                    >
                      <Icon size={15} />
                      <span className="text-xs font-semibold">{label}</span>
                    </button>
                  );
                })}
              </div>

              {kind === 'local_cli' && (
                <div className="space-y-3 pt-2">
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                    {runnableClis.map((cli) => (
                      <button
                        key={cli.id}
                        type="button"
                        onClick={() => selectCli(cli)}
                        className={`p-2.5 rounded-[10px] border text-left cursor-pointer ${
                          cliPreset === cli.id
                            ? 'border-gray-900 bg-gray-50'
                            : 'border-[var(--ao-border-edge)] bg-white'
                        }`}
                      >
                        <div className="flex items-center justify-between text-xs font-semibold text-gray-900">
                          <span>{cli.name}</span>
                          {cli.installed ? (
                            <span className="text-[10px] text-emerald-700 bg-emerald-50 px-1.5 py-0.5 rounded-full">
                              已探测
                            </span>
                          ) : (
                            <span className="text-[10px] text-gray-400">未安装</span>
                          )}
                        </div>
                        <div className="text-[10.5px] text-gray-500 font-mono truncate mt-0.5">
                          {cli.binaryPath || cli.command}
                        </div>
                      </button>
                    ))}
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] font-medium text-gray-600 mb-1">
                        可执行命令 / 路径
                      </label>
                      <input
                        type="text"
                        value={cliCommand}
                        onChange={(e) => setCliCommand(e.target.value)}
                        className="w-full px-3 py-2 text-xs font-mono border border-[var(--ao-border-edge)] bg-white rounded-xl"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-medium text-gray-600 mb-1">
                        指定模型（可选）
                      </label>
                      <input
                        type="text"
                        value={model}
                        onChange={(e) => setModel(e.target.value)}
                        placeholder="留空则使用 CLI 默认模型"
                        className="w-full px-3 py-2 text-xs font-mono border border-[var(--ao-border-edge)] bg-white rounded-xl"
                      />
                    </div>
                  </div>
                </div>
              )}

              {kind === 'api' && (
                <div className="space-y-3 pt-2">
                  <div className="flex flex-wrap gap-1.5">
                    {API_PRESETS.map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => selectApiPreset(p)}
                        className={`px-2.5 py-1 rounded-[8px] border text-xs font-medium cursor-pointer ${
                          apiPresetId === p.id
                            ? 'bg-indigo-600 border-indigo-600 text-white'
                            : 'bg-white border-[var(--ao-border-edge)] text-gray-700'
                        }`}
                      >
                        {p.label}
                      </button>
                    ))}
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] font-medium text-gray-600 mb-1">Base URL</label>
                      <input
                        type="text"
                        value={baseUrl}
                        onChange={(e) => setBaseUrl(e.target.value)}
                        className="w-full px-3 py-2 text-xs font-mono border border-[var(--ao-border-edge)] bg-white rounded-xl"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-medium text-gray-600 mb-1">模型名</label>
                      <input
                        type="text"
                        value={model}
                        onChange={(e) => setModel(e.target.value)}
                        className="w-full px-3 py-2 text-xs font-mono border border-[var(--ao-border-edge)] bg-white rounded-xl"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-gray-600 mb-1">
                      专属 API Key（可选，留空则回退公共密钥池{' '}
                      {providerKeys.find((k) => k.provider === apiPresetId)?.hasKey ? '· 已配置服务商Key' : ''}
                      ）
                    </label>
                    <input
                      type="password"
                      value={apiKey}
                      onChange={(e) => setApiKey(e.target.value)}
                      placeholder={
                        studioMode === 'edit' && editingAgent?.config_summary.hasApiKey
                          ? `已保存 (${editingAgent.config_summary.apiKeyPreview})，留空保留不变`
                          : 'sk-...'
                      }
                      className="w-full px-3 py-2 text-xs font-mono border border-[var(--ao-border-edge)] bg-white rounded-xl"
                    />
                  </div>
                </div>
              )}

              {kind === 'external' && (
                <div className="space-y-3 pt-2">
                  <div className="ao-segmented">
                    <button
                      type="button"
                      data-active={externalProto === 'webhook'}
                      onClick={() => setExternalProto('webhook')}
                      className="ao-segmented-item"
                    >
                      <GlobeIcon size={13} />
                      <span>Webhook Bot</span>
                    </button>
                    <button
                      type="button"
                      data-active={externalProto === 'mcp'}
                      onClick={() => setExternalProto('mcp')}
                      className="ao-segmented-item"
                    >
                      <PlugIcon size={13} />
                      <span>MCP Streamable HTTP</span>
                    </button>
                  </div>
                  <input
                    type="url"
                    value={externalProto === 'webhook' ? webhookUrl : mcpEndpoint}
                    onChange={(e) =>
                      externalProto === 'webhook'
                        ? setWebhookUrl(e.target.value)
                        : setMcpEndpoint(e.target.value)
                    }
                    placeholder={
                      externalProto === 'webhook'
                        ? 'https://your-bot.example.com/webhook'
                        : 'https://your-mcp.example.com/mcp'
                    }
                    className="w-full px-3 py-2 text-xs font-mono border border-[var(--ao-border-edge)] bg-white rounded-xl"
                  />
                </div>
              )}

              <div className="flex items-center justify-between pt-2">
                <button
                  type="button"
                  disabled={testing}
                  onClick={() => void handleTestConnection()}
                  className="ao-btn ao-btn-ghost"
                >
                  {testing && <SpinnerIcon size={13} />}
                  <span>测试连通性</span>
                </button>
                {testResult && (
                  <span
                    className={`inline-flex items-center gap-1 text-xs ${
                      testResult.ok ? 'text-emerald-700' : 'text-rose-600'
                    }`}
                  >
                    {testResult.ok ? <CheckIcon size={13} active /> : <WarningIcon size={13} />}
                    <span>{testResult.message}</span>
                  </span>
                )}
              </div>
            </div>

            {/* 2. Identity, Dept, Quota & Duties */}
            <div className="ao-surface-card p-4 space-y-3.5">
              <div className="text-xs font-semibold text-gray-900">2. 身份归属、预算配额与职责设定</div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-[11px] font-medium text-gray-600 mb-1">姓名</label>
                  <input
                    type="text"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="如：林可 / 架构师"
                    className="w-full px-3 py-2 text-xs border border-[var(--ao-border-edge)] bg-white rounded-xl"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-gray-600 mb-1">所属部门</label>
                  <select
                    value={departmentId}
                    onChange={(e) => setDepartmentId(e.target.value)}
                    className="w-full px-3 py-2 text-xs border border-[var(--ao-border-edge)] bg-white rounded-xl"
                  >
                    {departments.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-gray-600 mb-1">
                    预算上限 ($)
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="1"
                    value={quotaLimit}
                    onChange={(e) => setQuotaLimit(e.target.value)}
                    className="w-full px-3 py-2 text-xs font-mono border border-[var(--ao-border-edge)] bg-white rounded-xl"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-medium text-gray-600 mb-1.5">代表色</label>
                <div className="flex items-center gap-2">
                  {AGENT_COLORS.map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => setColor(c)}
                      className={`w-6 h-6 rounded-full cursor-pointer transition-transform ${
                        color === c ? 'ring-2 ring-offset-2 ring-gray-900 scale-110' : ''
                      }`}
                      style={{ backgroundColor: c }}
                    />
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-medium text-gray-600 mb-1">职责提示词 (Role Prompt)</label>
                <textarea
                  rows={3}
                  value={rolePrompt}
                  onChange={(e) => setRolePrompt(e.target.value)}
                  placeholder="定义擅长领域、交付风格与跨部门协作边界…"
                  className="w-full px-3 py-2 text-xs border border-[var(--ao-border-edge)] bg-white rounded-xl resize-none"
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                {studioMode === 'edit' && editingAgent ? (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        const next = editingAgent.status === 'offline' ? 'idle' : 'offline';
                        void api.updateAgent(editingAgent.id, { status: next }).catch((e2) => setError((e2 as Error).message));
                      }}
                      className="ao-btn ao-btn-ghost"
                    >
                      <PowerIcon size={13} />
                      <span>{editingAgent.status === 'offline' ? '设为上线' : '设为离线'}</span>
                    </button>
                    {editingAgent.quota_used > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          void api.resetAgentQuota(editingAgent.id).catch((e2) => setError((e2 as Error).message));
                        }}
                        className="ao-btn ao-btn-ghost"
                      >
                        <RetryIcon size={13} />
                        <span>重置已用额度</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        void api
                          .deleteAgent(editingAgent.id)
                          .then(() => openAgentStudio('create'))
                          .catch((e2) => setError((e2 as Error).message));
                      }}
                      className="ao-btn ao-btn-ghost border-rose-200 text-rose-600 hover:bg-rose-50"
                    >
                      <TrashIcon size={13} />
                      <span>删除成员</span>
                    </button>
                  </div>
                ) : (
                  <div />
                )}

                <button
                  type="submit"
                  disabled={saving}
                  className="ao-btn ao-btn-primary"
                >
                  {saving ? <SpinnerIcon size={14} /> : <CheckIcon size={14} active />}
                  <span>{studioMode === 'edit' && editingAgent ? '保存成员配置' : '创建并入驻工作室'}</span>
                </button>
              </div>
            </div>
          </form>
        ) : (
          <div className="max-w-4xl space-y-5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <MemoryIcon size={18} className="text-indigo-600" active />
                <div>
                  <h2 className="text-base font-semibold text-gray-900">团队共享记忆库</h2>
                  <p className="text-xs text-gray-500">
                    已固定（Pinned）条目会自动注入所有 Agent 的协作上下文，保持跨房间决策一致
                  </p>
                </div>
              </div>
              <span className="text-xs text-gray-500 ao-tabular">
                共 {memories.length} 条 · 已固定 {memories.filter((m) => m.pinned).length} 条
              </span>
            </div>

            <form onSubmit={handleCreateMemory} className="ao-surface-card p-4 space-y-3">
              <textarea
                rows={2}
                value={newMemContent}
                onChange={(e) => setNewMemContent(e.target.value)}
                placeholder="新增团队长期规范、品牌调性或工程架构约束（也可在群聊使用 /remember）…"
                className="w-full px-3 py-2 text-xs border border-[var(--ao-border-edge)] bg-white rounded-xl resize-none focus:outline-none focus:ring-2 focus:ring-gray-900/10"
              />
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <select
                    value={newMemScope}
                    onChange={(e) => setNewMemScope(e.target.value as MemoryScope)}
                    className="px-2.5 py-1.5 text-xs border border-[var(--ao-border-edge)] bg-white rounded-lg"
                  >
                    <option value="company">全员共享</option>
                    <option value="department">部门级</option>
                    <option value="agent">个人级</option>
                  </select>
                  <select
                    value={newMemCat}
                    onChange={(e) => setNewMemCat(e.target.value as MemoryCategory)}
                    className="px-2.5 py-1.5 text-xs border border-[var(--ao-border-edge)] bg-white rounded-lg"
                  >
                    <option value="guideline">规范</option>
                    <option value="decision">决策</option>
                    <option value="fact">事实</option>
                    <option value="preference">偏好</option>
                  </select>
                </div>
                <button
                  type="submit"
                  disabled={!newMemContent.trim()}
                  className="ao-btn ao-btn-primary"
                >
                  <PlusIcon size={13} />
                  <span>写入长期记忆</span>
                </button>
              </div>
            </form>

            {filteredMemories.length === 0 ? (
              <div className="ao-surface-card py-14 text-center text-xs text-gray-400">
                暂无匹配的团队共享记忆条目
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {filteredMemories.map((mem) => (
                  <div
                    key={mem.id}
                    className={`ao-surface-card p-3.5 space-y-2 ${
                      mem.pinned ? 'border-indigo-200/90' : ''
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5">
                        <span className="text-[10.5px] px-2 py-0.5 rounded-full bg-black/[0.05] text-gray-700 font-medium">
                          {CAT_LABEL[mem.category]}
                        </span>
                        {mem.pinned && (
                          <span className="text-[10.5px] px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 font-medium">
                            已注入全员上下文
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          title={mem.pinned ? '取消固定' : '固定到系统提示'}
                          onClick={() => void api.updateMemory(mem.id, { pinned: !mem.pinned })}
                          className="p-1 text-gray-400 hover:text-indigo-600 cursor-pointer"
                        >
                          {mem.pinned ? <PinIcon size={14} className="text-indigo-600" active /> : <PinOffIcon size={14} />}
                        </button>
                        <button
                          type="button"
                          onClick={() => void api.deleteMemory(mem.id)}
                          className="p-1 text-gray-300 hover:text-rose-500 cursor-pointer"
                        >
                          <TrashIcon size={14} />
                        </button>
                      </div>
                    </div>
                    <p className="text-xs text-gray-800 leading-relaxed whitespace-pre-wrap">
                      {mem.content}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
