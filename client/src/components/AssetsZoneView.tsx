import React, { useEffect, useMemo, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import type {
  AdapterType,
  AgentConfig,
  AgentTestResult,
  CliInputMode,
  CliModelOption,
  CliPermissionMode,
  CliPresetId,
  DiscoveredCli,
  MemoryCategory,
  MemoryScope,
} from '@shared/types';
import { api } from '../api/client';
import { useOfficeStore } from '../store/useOfficeStore';
import { AvatarBadge } from './AvatarBadge';
import {
  API_PROVIDER_CARDS,
  CliAuthActionBanner,
  getCliAuthBadge,
  StudioKernelSummaryBanner,
  VisualApiProviderGallery,
  VisualCliGallery,
  VisualModelPicker,
  type ApiProviderCardSpec,
} from './StudioCliModelPicker';
import {
  CheckIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  CpuIcon,
  GlobeIcon,
  GridIcon,
  KeyIcon,
  MemoryIcon,
  PinIcon,
  PinOffIcon,
  PlayIcon,
  PlugIcon,
  PlusIcon,
  PowerIcon,
  RefreshIcon,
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

const AGENT_COLORS = ['#4A6CF7', '#E86F51', '#16A37A', '#9333EA', '#0EA5E9', '#E11D48'];

const CAT_LABEL: Record<MemoryCategory, string> = {
  decision: '决策',
  guideline: '规范',
  fact: '事实',
  preference: '偏好',
};

const PERM_OPTIONS: { id: CliPermissionMode; label: string; desc: string }[] = [
  { id: 'chat_only', label: '只读群聊', desc: '仅限纯文本问答，禁用文件/Shell 工具' },
  { id: 'read_repo', label: '只读代码仓', desc: '可读取分析工作目录，禁止修改文件' },
  { id: 'workspace_write', label: '可写代码仓', desc: '允许修改工作区代码（高危动作仍受审批拦截）' },
];

function parseClientCommandLine(raw: string): {
  command: string;
  args: string[];
  inputMode: CliInputMode;
} {
  const tokens: string[] = [];
  let cur = '';
  let quote: '"' | "'" | null = null;
  let escaping = false;
  for (const ch of raw.trim()) {
    if (escaping) {
      cur += ch;
      escaping = false;
      continue;
    }
    if (ch === '\\' && quote !== "'") {
      escaping = true;
      continue;
    }
    if (quote) {
      if (ch === quote) quote = null;
      else cur += ch;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (/\s/.test(ch)) {
      if (cur) {
        tokens.push(cur);
        cur = '';
      }
      continue;
    }
    cur += ch;
  }
  if (cur) tokens.push(cur);
  const [command = '', ...args] = tokens;
  const inputMode: CliInputMode = args.some((a) => a.includes('{{prompt_file}}'))
    ? 'temp_file'
    : args.some((a) => a.includes('{{prompt}}'))
      ? 'arg_template'
      : 'stdin';
  return { command, args, inputMode };
}

function parseEnvLines(raw: string): Record<string, string> {
  const env: Record<string, string> = {};
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq <= 0) continue;
    const key = trimmed.slice(0, eq).trim();
    const val = trimmed.slice(eq + 1).trim();
    if (key) env[key] = val;
  }
  return env;
}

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
  const [cliPreset, setCliPreset] = useState<CliPresetId>('claude');
  const [cliCommand, setCliCommand] = useState('claude');
  const [cliArgsText, setCliArgsText] = useState('');
  const [cliExtraArgsText, setCliExtraArgsText] = useState('');
  const [cliInputMode, setCliInputMode] = useState<CliInputMode>('stdin');
  const [cliPermissionMode, setCliPermissionMode] = useState<CliPermissionMode>('chat_only');
  const [workingDir, setWorkingDir] = useState('');
  const [cliTimeoutSec, setCliTimeoutSec] = useState('600');
  const [cliIdleTimeoutSec, setCliIdleTimeoutSec] = useState('180');
  const [cliSessionResume, setCliSessionResume] = useState(true);
  const [cliEnvText, setCliEnvText] = useState('');
  const [cliEnvDirty, setCliEnvDirty] = useState(false);
  const [rawPasteCmd, setRawPasteCmd] = useState('');
  const [showAdvancedCli, setShowAdvancedCli] = useState(false);
  const [refreshingClis, setRefreshingClis] = useState(false);

  const [activeCliModels, setActiveCliModels] = useState<CliModelOption[]>([]);
  const [modelsSource, setModelsSource] = useState<'live' | 'catalog'>('catalog');
  const [modelsAuthWarning, setModelsAuthWarning] = useState<string | null>(null);
  const [loadingModels, setLoadingModels] = useState(false);

  const [batchImportOpen, setBatchImportOpen] = useState(false);
  const [selectedImportIds, setSelectedImportIds] = useState<string[]>([]);
  const [batchWorkingDir, setBatchWorkingDir] = useState('');
  const [batchPermMode, setBatchPermMode] = useState<CliPermissionMode>('chat_only');

  const [apiPresetId, setApiPresetId] = useState('openai');
  const [baseUrl, setBaseUrl] = useState('https://api.openai.com/v1');
  const [model, setModel] = useState('gpt-6.2-sol');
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

  const [testing, setTesting] = useState<'fast' | 'live' | null>(null);
  const [testResult, setTestResult] = useState<AgentTestResult | null>(null);
  const [saving, setSaving] = useState(false);
  const [seeding, setSeeding] = useState(false);
  const [studioNotice, setStudioNotice] = useState<string | null>(null);

  // ---------------- Shared Memory State ----------------
  const [memQuery, setMemQuery] = useState('');
  const [memCategoryFilter, setMemCategoryFilter] = useState<MemoryCategory | 'all'>('all');
  const [memPinnedOnly, setMemPinnedOnly] = useState(false);
  const [newMemScope, setNewMemScope] = useState<MemoryScope>('company');
  const [newMemDeptId, setNewMemDeptId] = useState<string>('');
  const [newMemAgentId, setNewMemAgentId] = useState<string>('');
  const [newMemCat, setNewMemCat] = useState<MemoryCategory>('guideline');
  const [newMemContent, setNewMemContent] = useState('');
  const [extractingMem, setExtractingMem] = useState(false);
  const [extractNotice, setExtractNotice] = useState<string | null>(null);

  const deptMap = useMemo(() => new Map(departments.map((d) => [d.id, d])), [departments]);
  const installedClis = useMemo(() => discoveredClis.filter((c) => c.installed), [discoveredClis]);
  const ollamaInfo = discoveredClis.find((c) => c.id === 'ollama');
  const activeCliInfo = discoveredClis.find((c) => c.id === cliPreset);
  const activeApiCard = useMemo(
    () => API_PROVIDER_CARDS.find((p) => p.id === apiPresetId) || API_PROVIDER_CARDS[0],
    [apiPresetId],
  );
  const selectedModelMeta = useMemo(() => {
    if (kind === 'local_cli') {
      return activeCliModels.find((m) => m.id === model);
    }
    if (kind === 'api') {
      return activeApiCard.models.find((m) => m.id === model);
    }
    return undefined;
  }, [kind, activeCliModels, activeApiCard, model]);
  const importedCliPresetSet = useMemo(
    () =>
      new Set(
        agents
          .filter((a) => a.adapter_type === 'local_cli' && a.config_summary.cliPreset)
          .map((a) => a.config_summary.cliPreset!),
      ),
    [agents],
  );

  useEffect(() => {
    setTestResult(null);
    setStudioNotice(null);
    if (studioMode === 'create' || !editingAgent) {
      const firstCli = installedClis[0];
      setKind(firstCli ? 'local_cli' : 'mock');
      setCliPreset(firstCli?.id || 'claude');
      setCliCommand(firstCli?.binaryPath || firstCli?.command || 'claude');
      setCliArgsText('');
      setCliExtraArgsText('');
      setCliInputMode('stdin');
      setCliPermissionMode('chat_only');
      setWorkingDir('');
      setCliTimeoutSec('600');
      setCliIdleTimeoutSec('180');
      setCliEnvText('');
      setCliEnvDirty(false);
      setRawPasteCmd('');
      setApiPresetId('openai');
      setBaseUrl('https://api.openai.com/v1');
      setModel('');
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
      setCliPreset(editingAgent.config_summary.cliPreset || 'claude');
      setCliCommand(editingAgent.config_summary.cliCommand || 'claude');
      setCliArgsText((editingAgent.config_summary.cliArgs || []).join(' '));
      setCliExtraArgsText((editingAgent.config_summary.cliExtraArgs || []).join(' '));
      setCliInputMode(editingAgent.config_summary.cliInputMode || 'stdin');
      setCliPermissionMode(editingAgent.config_summary.cliPermissionMode || 'chat_only');
      setWorkingDir(editingAgent.config_summary.workingDir || '');
      setCliTimeoutSec(
        editingAgent.config_summary.cliTimeoutSec !== undefined
          ? String(editingAgent.config_summary.cliTimeoutSec)
          : '600',
      );
      setCliIdleTimeoutSec(
        editingAgent.config_summary.cliIdleTimeoutSec !== undefined
          ? String(editingAgent.config_summary.cliIdleTimeoutSec)
          : '180',
      );
      setCliSessionResume(editingAgent.config_summary.cliSessionResume !== false);
      setCliEnvText('');
      setCliEnvDirty(false);
      setRawPasteCmd('');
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
      const matched = API_PROVIDER_CARDS.find(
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
    return API_PROVIDER_CARDS.find((p) => p.id === apiPresetId)?.adapterType || 'openai_compat';
  };

  const currentConfig = (): AgentConfig => {
    if (kind === 'local_cli') {
      const parsedTimeout = Number(cliTimeoutSec);
      const parsedIdleTimeout = Number(cliIdleTimeoutSec);
      const normalizedTimeout =
        cliTimeoutSec.trim() !== '' && Number.isFinite(parsedTimeout)
          ? parsedTimeout <= 0
            ? 0
            : Math.max(15, Math.min(3600, Math.round(parsedTimeout)))
          : undefined;
      const normalizedIdleTimeout =
        cliIdleTimeoutSec.trim() !== '' && Number.isFinite(parsedIdleTimeout)
          ? parsedIdleTimeout <= 0
            ? 0
            : Math.max(15, Math.min(1800, Math.round(parsedIdleTimeout)))
          : undefined;
      return {
        cliPreset,
        cliCommand: cliCommand.trim(),
        cliArgs: cliPreset === 'custom' && cliArgsText.trim() ? cliArgsText.trim().split(/\s+/) : undefined,
        cliExtraArgs: cliExtraArgsText.trim() ? cliExtraArgsText.trim().split(/\s+/) : undefined,
        cliInputMode: cliPreset === 'custom' ? cliInputMode : undefined,
        cliPermissionMode,
        workingDir: workingDir.trim() || undefined,
        cliSessionResume,
        cliTimeoutSec: normalizedTimeout,
        cliIdleTimeoutSec: normalizedIdleTimeout,
        ...(cliEnvDirty ? { cliEnv: parseEnvLines(cliEnvText) } : {}),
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

  useEffect(() => {
    if (kind !== 'local_cli' || cliPreset === 'custom') {
      setActiveCliModels([]);
      setModelsAuthWarning(null);
      setModelsSource('catalog');
      return;
    }
    let cancelled = false;
    setLoadingModels(true);
    void api
      .listCliModels(cliPreset)
      .then((res) => {
        if (cancelled) return;
        setActiveCliModels(res.models);
        setModelsSource(res.source);
        setModelsAuthWarning(res.authWarning ?? null);
      })
      .catch(() => {
        if (!cancelled) {
          setActiveCliModels([]);
          setModelsSource('catalog');
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingModels(false);
      });
    return () => {
      cancelled = true;
    };
  }, [kind, cliPreset]);

  const handleRefreshCliModels = async () => {
    if (cliPreset === 'custom') return;
    setLoadingModels(true);
    try {
      const res = await api.listCliModels(cliPreset, true);
      setActiveCliModels(res.models);
      setModelsSource(res.source);
      setModelsAuthWarning(res.authWarning ?? null);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoadingModels(false);
    }
  };

  const selectCli = (cli: DiscoveredCli) => {
    const switchingPreset = cli.id !== cliPreset;
    setCliPreset(cli.id);
    setCliCommand(cli.binaryPath || cli.command);
    setTestResult(null);
    if (switchingPreset) {
      setModel(cli.id === 'ollama' && cli.models?.[0] ? cli.models[0] : '');
    }
    if (studioMode === 'create' && !name) {
      setName(`${cli.name} 专员`);
    }
  };

  const selectCustomCli = () => {
    const switchingPreset = cliPreset !== 'custom';
    setCliPreset('custom');
    if (!cliCommand || installedClis.some((c) => c.binaryPath === cliCommand || c.command === cliCommand)) {
      setCliCommand('');
    }
    if (switchingPreset) setModel('');
    setTestResult(null);
  };

  const handleParseRawCommand = () => {
    const parsed = parseClientCommandLine(rawPasteCmd);
    if (!parsed.command) return;
    setCliPreset('custom');
    setCliCommand(parsed.command);
    setCliArgsText(parsed.args.join(' '));
    setCliInputMode(parsed.inputMode);
    setTestResult(null);
  };

  const handleRescanClis = async () => {
    setRefreshingClis(true);
    try {
      await refreshClis(true);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setRefreshingClis(false);
    }
  };

  const handleRefreshCliAuth = async () => {
    await handleRescanClis();
    if (cliPreset && cliPreset !== 'custom') {
      await handleRefreshCliModels();
    }
  };

  const selectApiProviderCard = (preset: ApiProviderCardSpec) => {
    setApiPresetId(preset.id);
    setBaseUrl(preset.baseUrl);
    if (preset.id === 'ollama' && ollamaInfo?.models?.length) {
      setModel(ollamaInfo.models[0]);
    } else {
      setModel(preset.defaultModel);
    }
    setTestResult(null);
  };

  const handleTestConnection = async (liveProbe = false) => {
    setTesting(liveProbe ? 'live' : 'fast');
    setTestResult(null);
    try {
      const res = await api.testAgentConnection({
        adapter_type: currentAdapterType(),
        config: currentConfig(),
        liveProbe,
      });
      setTestResult(res);
    } catch (err) {
      setTestResult({ ok: false, message: (err as Error).message });
    } finally {
      setTesting(null);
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
            ? `${cliPreset === 'custom' ? cliCommand.split('/').pop() || 'Custom CLI' : cliPreset.toUpperCase()} 助手`
            : kind === 'api'
              ? `${API_PROVIDER_CARDS.find((p) => p.id === apiPresetId)?.label || 'API'} 助手`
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

  const openBatchImportPanel = () => {
    const nextOpen = !batchImportOpen;
    setBatchImportOpen(nextOpen);
    if (nextOpen) {
      const defaults = installedClis
        .filter((c) => !importedCliPresetSet.has(c.id) && c.id !== 'ollama')
        .map((c) => c.id);
      setSelectedImportIds(defaults.length > 0 ? defaults : installedClis.map((c) => c.id));
    }
  };

  const handleSeedLocalCliTeam = async () => {
    if (selectedImportIds.length === 0) return;
    setSeeding(true);
    try {
      const res = await api.seedLocalCliTeam({
        presetIds: selectedImportIds,
        workingDir: batchWorkingDir.trim() || undefined,
        permissionMode: batchPermMode,
      });
      await refreshClis().catch(() => {});
      setBatchImportOpen(false);
      setStudioNotice(
        res.agents.length > 0
          ? `已批量导入 ${res.agents.length} 位本地 CLI 同事`
          : '所选 CLI 均已存在于团队中',
      );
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
      const targetDeptId =
        newMemScope === 'department' ? newMemDeptId || departments[0]?.id || null : null;
      const targetAgentId =
        newMemScope === 'agent' ? newMemAgentId || agents[0]?.id || null : null;
      await api.createMemory({
        scope: newMemScope,
        department_id: targetDeptId,
        agent_id: targetAgentId,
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

              {installedClis.length > 0 && (
                <div className="ao-kpi-tile p-2.5 space-y-2">
                  <div className="flex items-center justify-between gap-1.5">
                    <div className="text-[11px] font-semibold text-emerald-800 whitespace-nowrap truncate">
                      已探测 {installedClis.length} 个 CLI ·{' '}
                      {installedClis.filter((c) => c.authStatus === 'authenticated').length} 个就绪
                    </div>
                    <button
                      type="button"
                      disabled={refreshingClis}
                      onClick={() => void handleRescanClis()}
                      title="重新扫描本机 CLI"
                      className="text-[10.5px] text-gray-500 hover:text-gray-900 inline-flex items-center gap-0.5 whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <RefreshIcon size={11} />
                      <span>刷新</span>
                    </button>
                  </div>
                  <div className="text-[10.5px] text-gray-500 leading-snug">
                    {installedClis.map((c) => c.command).join(' · ')}
                  </div>
                  <button
                    type="button"
                    onClick={openBatchImportPanel}
                    className="ao-btn ao-btn-ghost w-full !h-7 text-[11px]"
                  >
                    <TerminalIcon size={12} />
                    <span>{batchImportOpen ? '收起批量导入面板' : '勾选批量导入本地 CLI'}</span>
                  </button>

                  {batchImportOpen && (
                    <div className="pt-2 border-t border-gray-200/70 space-y-2">
                      <div className="max-h-36 overflow-y-auto space-y-1 pr-0.5">
                        {installedClis.map((cli) => {
                          const checked = selectedImportIds.includes(cli.id);
                          const alreadyAdded = importedCliPresetSet.has(cli.id);
                          return (
                            <label
                              key={cli.id}
                              className="flex items-center justify-between gap-1.5 text-[11px] text-gray-700 cursor-pointer py-0.5"
                            >
                              <span className="inline-flex items-center gap-1.5 min-w-0">
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={(e) => {
                                    setSelectedImportIds((prev) =>
                                      e.target.checked
                                        ? [...prev, cli.id]
                                        : prev.filter((id) => id !== cli.id),
                                    );
                                  }}
                                  className="w-3.5 h-3.5 accent-gray-900 shrink-0"
                                />
                                <span className="truncate font-medium">{cli.command}</span>
                              </span>
                              <span className="text-[9.5px] text-gray-400 shrink-0">
                                {alreadyAdded
                                  ? '已接入'
                                  : cli.authStatus === 'unauthenticated'
                                    ? '未登录'
                                    : cli.authStatus === 'offline'
                                      ? '未启动'
                                      : cli.version?.split(' ')[0] || '可用'}
                              </span>
                            </label>
                          );
                        })}
                      </div>
                      <input
                        type="text"
                        value={batchWorkingDir}
                        onChange={(e) => setBatchWorkingDir(e.target.value)}
                        placeholder="统一项目目录（可选）"
                        className="w-full px-2 py-1 text-[10.5px] font-mono bg-white border border-[var(--ao-border-edge)] rounded-lg"
                      />
                      <select
                        value={batchPermMode}
                        onChange={(e) => setBatchPermMode(e.target.value as CliPermissionMode)}
                        className="w-full px-2 py-1 text-[10.5px] bg-white border border-[var(--ao-border-edge)] rounded-lg"
                      >
                        {PERM_OPTIONS.map((p) => (
                          <option key={p.id} value={p.id}>
                            权限：{p.label}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        disabled={seeding || selectedImportIds.length === 0}
                        onClick={() => void handleSeedLocalCliTeam()}
                        className="ao-btn ao-btn-primary w-full !h-7 text-[11px]"
                      >
                        {seeding ? <SpinnerIcon size={12} /> : <CheckIcon size={12} />}
                        <span>确认导入已选 ({selectedImportIds.length})</span>
                      </button>
                    </div>
                  )}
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

              <StudioKernelSummaryBanner
                kind={kind}
                cliPreset={cliPreset}
                cliInfo={activeCliInfo}
                cliPermissionMode={cliPermissionMode}
                apiPresetId={apiPresetId}
                model={model}
                selectedModelMeta={selectedModelMeta}
                externalProto={externalProto}
              />

              {kind === 'local_cli' && (
                <div className="space-y-3.5 pt-1">
                  <VisualCliGallery
                    discoveredClis={discoveredClis}
                    selectedPreset={cliPreset}
                    refreshing={refreshingClis}
                    onSelectCli={selectCli}
                    onSelectCustom={selectCustomCli}
                    onRescan={() => void handleRescanClis()}
                  />

                  {/* Live CLI Auth Status & One-Click Terminal Login Entry */}
                  {cliPreset !== 'custom' && activeCliInfo?.installed && (
                    <CliAuthActionBanner
                      cli={activeCliInfo}
                      refreshing={refreshingClis}
                      onRefreshAuth={() => void handleRefreshCliAuth()}
                    />
                  )}

                  {/* Active CLI Description */}
                  {activeCliInfo && (
                    <div className="text-[11px] text-gray-600 bg-black/[0.025] border border-[var(--ao-border-subtle)] rounded-xl px-3 py-2">
                      {activeCliInfo.description}
                    </div>
                  )}

                  {/* Custom CLI Parser + Input Mode */}
                  {cliPreset === 'custom' && (
                    <div className="rounded-xl border border-indigo-200/80 bg-indigo-50/40 p-3 space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="text-[11px] font-semibold text-indigo-950">
                          粘贴完整命令行自动解析（支持带引号参数、{'{{prompt}}'} 或 {'{{prompt_file}}'}）
                        </div>
                        {(installedClis.length > 0 || discoveredClis.length > 0) && (
                          <button
                            type="button"
                            onClick={() => selectCli(installedClis[0] || discoveredClis[0])}
                            className="ao-btn ao-btn-ghost !h-6.5 px-2.5 text-[11px]"
                          >
                            返回本机预设 CLI
                          </button>
                        )}
                      </div>
                      <div className="flex items-center gap-2">
                        <input
                          type="text"
                          value={rawPasteCmd}
                          onChange={(e) => setRawPasteCmd(e.target.value)}
                          placeholder='示例：my-cli --model fast -p "{{prompt}}"'
                          className="flex-1 px-2.5 py-1.5 text-xs font-mono border border-indigo-200 bg-white rounded-lg"
                        />
                        <button
                          type="button"
                          onClick={handleParseRawCommand}
                          className="ao-btn ao-btn-ghost !h-8 px-3 text-xs shrink-0"
                        >
                          解析填入
                        </button>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        <div>
                          <label className="block text-[10.5px] font-medium text-gray-600 mb-1">
                            Prompt 传参方式
                          </label>
                          <select
                            value={cliInputMode}
                            onChange={(e) => setCliInputMode(e.target.value as CliInputMode)}
                            className="w-full px-2.5 py-1.5 text-xs border border-[var(--ao-border-edge)] bg-white rounded-lg"
                          >
                            <option value="stdin">标准输入 (stdin 管道，推荐防截断)</option>
                            <option value="arg_template">命令行参数模板 ({'{{prompt}}'})</option>
                            <option value="temp_file">临时文件注入 ({'{{prompt_file}}'})</option>
                          </select>
                        </div>
                        <div>
                          <label className="block text-[10.5px] font-medium text-gray-600 mb-1">
                            参数列表（空格分隔）
                          </label>
                          <input
                            type="text"
                            value={cliArgsText}
                            onChange={(e) => setCliArgsText(e.target.value)}
                            placeholder="如 run --quiet {{prompt}}"
                            className="w-full px-2.5 py-1.5 text-xs font-mono border border-[var(--ao-border-edge)] bg-white rounded-lg"
                          />
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Visual Model Selector (Live + Curated + Search + Tier Filter) */}
                  {cliPreset !== 'custom' && (
                    <VisualModelPicker
                      mode="cli"
                      presetId={cliPreset}
                      selectedModel={model}
                      onSelectModel={setModel}
                      models={activeCliModels}
                      source={modelsSource}
                      loading={loadingModels}
                      authWarning={modelsAuthWarning}
                      onRefresh={() => void handleRefreshCliModels()}
                    />
                  )}

                  {/* Permission Mode Selector */}
                  {(activeCliInfo?.supportsPermissions || cliPreset === 'custom') && (
                    <div className="space-y-1.5">
                      <label className="block text-[11px] font-medium text-gray-600">
                        安全与权限档位
                      </label>
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                        {PERM_OPTIONS.map((opt) => {
                          const selected = cliPermissionMode === opt.id;
                          return (
                            <button
                              key={opt.id}
                              type="button"
                              data-perm-mode={opt.id}
                              onClick={() => setCliPermissionMode(opt.id)}
                              className={`p-2 rounded-[10px] border text-left cursor-pointer transition-all ${
                                selected
                                  ? 'border-gray-900 bg-gray-900/5'
                                  : 'border-[var(--ao-border-edge)] bg-white hover:bg-gray-50'
                              }`}
                            >
                              <div className="text-xs font-semibold text-gray-900">{opt.label}</div>
                              <div className="text-[10px] text-gray-500 mt-0.5 leading-snug">{opt.desc}</div>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* Command & Workspace Dir */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] font-medium text-gray-600 mb-1">
                        可执行命令 / 绝对路径
                      </label>
                      <input
                        type="text"
                        value={cliCommand}
                        onChange={(e) => setCliCommand(e.target.value)}
                        placeholder="如 /opt/homebrew/bin/claude"
                        className="w-full px-3 py-2 text-xs font-mono border border-[var(--ao-border-edge)] bg-white rounded-xl"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-medium text-gray-600 mb-1">
                        绑定项目工作目录（可选）
                      </label>
                      <input
                        type="text"
                        value={workingDir}
                        onChange={(e) => setWorkingDir(e.target.value)}
                        placeholder="/path/to/your/project（留空用默认目录）"
                        className="w-full px-3 py-2 text-xs font-mono border border-[var(--ao-border-edge)] bg-white rounded-xl"
                      />
                    </div>
                  </div>

                  {/* Collapsible Advanced CLI Options */}
                  <div className="pt-1">
                    <button
                      type="button"
                      onClick={() => setShowAdvancedCli((v) => !v)}
                      className="inline-flex items-center gap-1 text-[11px] font-medium text-gray-500 hover:text-gray-900 cursor-pointer"
                    >
                      {showAdvancedCli ? <ChevronDownIcon size={13} /> : <ChevronRightIcon size={13} />}
                      <span>高级 CLI 选项（超时、附加参数、代理/环境变量）</span>
                    </button>
                    {showAdvancedCli && (
                      <div className="mt-2 p-3 rounded-xl bg-black/[0.02] border border-[var(--ao-border-subtle)] space-y-3">
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <div>
                            <label className="block text-[11px] font-medium text-gray-600 mb-1">
                              总超时上限（秒，0=不限，最大 3600）
                            </label>
                            <input
                              type="number"
                              min="0"
                              max="3600"
                              value={cliTimeoutSec}
                              onChange={(e) => setCliTimeoutSec(e.target.value)}
                              className="w-full px-3 py-1.5 text-xs font-mono border border-[var(--ao-border-edge)] bg-white rounded-lg"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] font-medium text-gray-600 mb-1">
                              无输出空闲超时（秒，有输出续期，0=关闭）
                            </label>
                            <input
                              type="number"
                              min="0"
                              max="1800"
                              value={cliIdleTimeoutSec}
                              onChange={(e) => setCliIdleTimeoutSec(e.target.value)}
                              className="w-full px-3 py-1.5 text-xs font-mono border border-[var(--ao-border-edge)] bg-white rounded-lg"
                            />
                          </div>
                        </div>
                        <div>
                          <label className="block text-[11px] font-medium text-gray-600 mb-1">
                            附加参数（追加到末尾，可选）
                          </label>
                          <input
                            type="text"
                            value={cliExtraArgsText}
                            onChange={(e) => setCliExtraArgsText(e.target.value)}
                            placeholder="如 --effort high"
                            className="w-full px-3 py-1.5 text-xs font-mono border border-[var(--ao-border-edge)] bg-white rounded-lg"
                          />
                        </div>
                        {activeCliInfo?.supportsSessionResume && (
                          <label className="flex items-center gap-2 text-[11px] text-gray-700 cursor-pointer select-none">
                            <input
                              type="checkbox"
                              checked={cliSessionResume}
                              onChange={(e) => setCliSessionResume(e.target.checked)}
                              className="rounded border-gray-300 text-indigo-600"
                            />
                            <span>
                              开启原生会话续聊（Claude / Codex / Gemini / Agy / OpenCode 自动复用 Session，可用 <code className="font-mono bg-white px-1 rounded">/new</code> 重置）
                            </span>
                          </label>
                        )}
                        <div>
                          <div className="flex items-center justify-between gap-2 mb-1">
                            <label className="text-[11px] font-medium text-gray-600">
                              专属环境变量 / 代理覆盖（每行 KEY=VALUE）
                            </label>
                            {studioMode === 'edit' && editingAgent?.config_summary.cliEnvKeys?.length ? (
                              <span className="text-[10px] text-indigo-700 font-mono">
                                已存键：{editingAgent.config_summary.cliEnvKeys.join(', ')}（不改请留空）
                              </span>
                            ) : null}
                          </div>
                          <textarea
                            rows={2}
                            value={cliEnvText}
                            onChange={(e) => {
                              setCliEnvText(e.target.value);
                              setCliEnvDirty(true);
                            }}
                            placeholder="HTTPS_PROXY=http://127.0.0.1:7890"
                            className="w-full px-3 py-1.5 text-xs font-mono border border-[var(--ao-border-edge)] bg-white rounded-lg"
                          />
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              )}

              {kind === 'api' && (
                <div className="space-y-3 pt-1">
                  <VisualApiProviderGallery
                    selectedProviderId={apiPresetId}
                    providerKeys={providerKeys}
                    onSelectProvider={selectApiProviderCard}
                  />
                  <VisualModelPicker
                    mode="api"
                    presetId={apiPresetId}
                    selectedModel={model}
                    onSelectModel={setModel}
                    models={activeApiCard.models}
                    source="catalog"
                  />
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

              <div className="space-y-2 pt-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={testing !== null}
                      onClick={() => void handleTestConnection(false)}
                      className="ao-btn ao-btn-ghost"
                    >
                      {testing === 'fast' && <SpinnerIcon size={13} />}
                      <span>快速检测</span>
                    </button>
                    {kind === 'local_cli' && (
                      <button
                        type="button"
                        disabled={testing !== null}
                        onClick={() => void handleTestConnection(true)}
                        className="ao-btn ao-btn-ghost text-indigo-700 border-indigo-200 hover:bg-indigo-50"
                      >
                        {testing === 'live' ? <SpinnerIcon size={13} /> : <PlayIcon size={12} />}
                        <span>真实对话试跑</span>
                      </button>
                    )}
                  </div>
                  {testResult && (
                    <div
                      className={`inline-flex items-center gap-1.5 text-xs ${
                        testResult.ok ? 'text-emerald-700' : 'text-rose-600'
                      }`}
                    >
                      {testResult.ok ? <CheckIcon size={13} active /> : <WarningIcon size={13} />}
                      <span>{testResult.message}</span>
                      {typeof testResult.latencyMs === 'number' && (
                        <span className="text-[10.5px] font-mono px-1.5 py-0.5 rounded bg-black/[0.04] text-gray-600">
                          {testResult.latencyMs}ms
                        </span>
                      )}
                    </div>
                  )}
                </div>

                {testResult && (testResult.sampleOutput || testResult.hint) && (
                  <div
                    className={`rounded-xl px-3 py-2 text-[11px] space-y-1 border ${
                      testResult.ok
                        ? 'bg-emerald-50/60 border-emerald-200/70 text-emerald-900'
                        : 'bg-amber-50/70 border-amber-200/80 text-amber-900'
                    }`}
                  >
                    {testResult.sampleOutput && (
                      <div className="font-mono break-all">
                        试跑回复：{testResult.sampleOutput}
                      </div>
                    )}
                    {testResult.hint && (
                      <div className="text-amber-800">排查建议：{testResult.hint}</div>
                    )}
                  </div>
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
                    onChange={(e) => {
                      const next = e.target.value as MemoryScope;
                      setNewMemScope(next);
                      if (next === 'department' && !newMemDeptId && departments[0]) {
                        setNewMemDeptId(departments[0].id);
                      } else if (next === 'agent' && !newMemAgentId && agents[0]) {
                        setNewMemAgentId(agents[0].id);
                      }
                    }}
                    className="px-2.5 py-1.5 text-xs border border-[var(--ao-border-edge)] bg-white rounded-lg"
                  >
                    <option value="company">全员共享</option>
                    <option value="department">部门级</option>
                    <option value="agent">个人级</option>
                  </select>
                  {newMemScope === 'department' && (
                    <select
                      value={newMemDeptId || departments[0]?.id || ''}
                      onChange={(e) => setNewMemDeptId(e.target.value)}
                      className="px-2.5 py-1.5 text-xs border border-[var(--ao-border-edge)] bg-white rounded-lg"
                    >
                      {departments.map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.name}
                        </option>
                      ))}
                    </select>
                  )}
                  {newMemScope === 'agent' && (
                    <select
                      value={newMemAgentId || agents[0]?.id || ''}
                      onChange={(e) => setNewMemAgentId(e.target.value)}
                      disabled={agents.length === 0}
                      className="px-2.5 py-1.5 text-xs border border-[var(--ao-border-edge)] bg-white rounded-lg"
                    >
                      {agents.length === 0 ? (
                        <option value="">暂无成员</option>
                      ) : (
                        agents.map((a) => (
                          <option key={a.id} value={a.id}>
                            @{a.name}
                          </option>
                        ))
                      )}
                    </select>
                  )}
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
                        {mem.scope === 'department' && (
                          <span className="text-[10.5px] px-2 py-0.5 rounded-full bg-sky-50 text-sky-700 font-medium">
                            {deptMap.get(mem.department_id || '')?.name || '部门'}
                          </span>
                        )}
                        {mem.scope === 'agent' && (
                          <span className="text-[10.5px] px-2 py-0.5 rounded-full bg-violet-50 text-violet-700 font-medium">
                            @{agents.find((a) => a.id === mem.agent_id)?.name || '成员'}
                          </span>
                        )}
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
