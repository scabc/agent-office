import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import type {
  AgentTestResult,
  CliModelOption,
  CliPermissionMode,
  CliPresetId,
  CliSessionInfo,
} from '@shared/types';
import { api } from '../api/client';
import { useOfficeStore } from '../store/useOfficeStore';
import { AvatarBadge } from './AvatarBadge';
import { CLI_BRAND_MAP, getCliAuthBadge, TIER_META } from './StudioCliModelPicker';
import {
  ApprovalsIcon,
  ArrowRightIcon,
  CheckIcon,
  ChevronDownIcon,
  CloseIcon,
  CpuIcon,
  EditIcon,
  HistoryIcon,
  MentionIcon,
  PowerIcon,
  RefreshIcon,
  RetryIcon,
  SearchIcon,
  SparkleIcon,
  SpinnerIcon,
  StopIcon,
  StudioAddIcon,
  TerminalIcon,
  TrashIcon,
  WarningIcon,
} from './icons';

const STATUS_TEXT: Record<string, string> = {
  idle: '休息区 · 空闲待命',
  thinking: '工位区 · 思考中',
  working: '工位区 · 执行中',
  waiting_approval: '审批角 · 等待主人批准',
  offline: '离线 · 工位已空置',
};

const PERMISSION_LABELS: { id: CliPermissionMode; label: string }[] = [
  { id: 'chat_only', label: '只读群聊' },
  { id: 'read_repo', label: '只读仓库' },
  { id: 'workspace_write', label: '工作区写' },
];

export const AgentInspectorDrawer: React.FC = () => {
  const {
    agents,
    departments,
    approvals,
    selectedAgentId,
    activeRoomId,
    discoveredClis,
    refreshClis,
    selectAgent,
    appendMentionToComposer,
    openApprovalInGovernance,
    openAgentStudio,
    setError,
  } = useOfficeStore(
    useShallow((s) => ({
      agents: s.agents,
      departments: s.departments,
      approvals: s.approvals,
      selectedAgentId: s.selectedAgentId,
      activeRoomId: s.activeRoomId,
      discoveredClis: s.discoveredClis,
      refreshClis: s.refreshClis,
      selectAgent: s.selectAgent,
      appendMentionToComposer: s.appendMentionToComposer,
      openApprovalInGovernance: s.openApprovalInGovernance,
      openAgentStudio: s.openAgentStudio,
      setError: s.setError,
    })),
  );

  const [busy, setBusy] = useState(false);
  const [models, setModels] = useState<CliModelOption[]>([]);
  const [modelsSource, setModelsSource] = useState<'live' | 'catalog'>('catalog');
  const [modelsAuthWarning, setModelsAuthWarning] = useState<string | null>(null);
  const [loadingModels, setLoadingModels] = useState(false);
  const [modelMenuOpen, setModelMenuOpen] = useState(false);
  const [modelQuery, setModelQuery] = useState('');
  const [manualModel, setManualModel] = useState('');

  const [sessionInfo, setSessionInfo] = useState<CliSessionInfo | null>(null);
  const [supportsSessionResume, setSupportsSessionResume] = useState(false);
  const [resettingSession, setResettingSession] = useState(false);

  const [editingDir, setEditingDir] = useState(false);
  const [dirInput, setDirInput] = useState('');
  const [editingApiModel, setEditingApiModel] = useState(false);
  const [apiModelInput, setApiModelInput] = useState('');

  const [probing, setProbing] = useState<'fast' | 'live' | null>(null);
  const [probeResult, setProbeResult] = useState<AgentTestResult | null>(null);
  const [authActionMsg, setAuthActionMsg] = useState<string | null>(null);
  const [launchingAuth, setLaunchingAuth] = useState(false);
  const [refreshingAuth, setRefreshingAuth] = useState(false);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);

  const agent = agents.find((a) => a.id === selectedAgentId);

  const flashSaved = (msg = '已热切换') => {
    setSavedNotice(msg);
    setTimeout(() => setSavedNotice(null), 1600);
  };

  const loadModels = useCallback(async (preset: string, refresh = false) => {
    if (!preset || preset === 'custom') {
      setModels([]);
      setModelsAuthWarning(null);
      setModelsSource('catalog');
      return;
    }
    setLoadingModels(true);
    try {
      const resp = await api.listCliModels(preset, refresh);
      setModels(resp.models || []);
      setModelsSource(resp.source || 'catalog');
      setModelsAuthWarning(resp.authWarning || null);
    } catch {
      setModels([]);
    } finally {
      setLoadingModels(false);
    }
  }, []);

  const loadSession = useCallback(async (agentId: string, roomId: string) => {
    try {
      const resp = await api.getAgentSession(agentId, roomId);
      setSessionInfo(resp.session);
      setSupportsSessionResume(Boolean(resp.supportsSessionResume));
    } catch {
      setSessionInfo(null);
      setSupportsSessionResume(false);
    }
  }, []);

  const currentPreset = agent?.config_summary.cliPreset || 'custom';

  useEffect(() => {
    if (!agent) return;
    setProbeResult(null);
    setAuthActionMsg(null);
    setModelMenuOpen(false);
    setModelQuery('');
    setManualModel(agent.config_summary.model || '');
    setDirInput(agent.config_summary.workingDir || '');
    setEditingDir(false);
    setApiModelInput(agent.config_summary.model || '');
    setEditingApiModel(false);

    if (agent.adapter_type === 'local_cli') {
      void loadModels(currentPreset, false);
      void loadSession(agent.id, activeRoomId);
    } else {
      setModels([]);
      setSessionInfo(null);
      setSupportsSessionResume(false);
    }
  }, [agent?.id, agent?.adapter_type, currentPreset, activeRoomId, loadModels, loadSession]);

  const filteredModels = useMemo(() => {
    const q = modelQuery.trim().toLowerCase();
    if (!q) return models;
    return models.filter(
      (m) =>
        m.id.toLowerCase().includes(q) ||
        m.label.toLowerCase().includes(q) ||
        (m.provider && m.provider.toLowerCase().includes(q)),
    );
  }, [models, modelQuery]);

  if (!agent) return null;

  const dept = departments.find((d) => d.id === agent.department_id);
  const pendingApprovals = approvals.filter(
    (ap) => ap.agent_id === agent.id && ap.status === 'pending',
  );
  const remainPct = Math.max(
    0,
    Math.min(100, ((agent.quota_limit - agent.quota_used) / Math.max(agent.quota_limit, 0.01)) * 100),
  );

  const activeDriver = discoveredClis.find((c) => c.id === currentPreset);
  const brand = CLI_BRAND_MAP[currentPreset] || CLI_BRAND_MAP.custom;
  const selectableClis = discoveredClis.filter((c) => c.installed || c.id === currentPreset);

  const patchConfig = async (
    patch: Partial<{
      cliPreset: CliPresetId;
      cliCommand: string;
      model: string;
      cliPermissionMode: CliPermissionMode;
      workingDir: string;
      cliSessionResume: boolean;
      cliTimeoutSec: number;
      cliIdleTimeoutSec: number;
    }>,
    notice = '已热切换',
  ) => {
    setBusy(true);
    try {
      await api.updateAgent(agent.id, { config: patch });
      flashSaved(notice);
      if (agent.adapter_type === 'local_cli') {
        void loadSession(agent.id, activeRoomId);
      }
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const handleSwitchPreset = async (nextPreset: CliPresetId) => {
    const driver = discoveredClis.find((c) => c.id === nextPreset);
    await patchConfig(
      {
        cliPreset: nextPreset,
        cliCommand:
          nextPreset === 'custom'
            ? agent.config_summary.cliCommand || ''
            : driver?.command || nextPreset,
        model: '',
      },
      'CLI 已切换',
    );
    setModelMenuOpen(false);
    setManualModel('');
  };

  const handleSelectModel = async (nextModelId: string) => {
    await patchConfig({ model: nextModelId }, nextModelId ? '模型已切换' : '已切为默认模型');
    setManualModel(nextModelId);
    setModelMenuOpen(false);
  };

  const handleResetSession = async () => {
    setResettingSession(true);
    try {
      await api.resetAgentSession(agent.id, activeRoomId);
      setSessionInfo(null);
      flashSaved('会话已重置');
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setResettingSession(false);
    }
  };

  const handleProbe = async (liveProbe: boolean) => {
    setProbing(liveProbe ? 'live' : 'fast');
    setProbeResult(null);
    try {
      const res = await api.probeAgent(agent.id, liveProbe);
      setProbeResult(res);
    } catch (err) {
      setProbeResult({ ok: false, message: (err as Error).message });
    } finally {
      setProbing(null);
    }
  };

  const handleLaunchAuthFromInspector = async () => {
    if (!activeDriver?.loginCommand || launchingAuth) return;
    setLaunchingAuth(true);
    setAuthActionMsg(null);
    try {
      const res = await api.launchCliAuth(activeDriver.id);
      if (!res.launched && navigator.clipboard?.writeText) {
        void navigator.clipboard.writeText(res.command);
      }
      setAuthActionMsg(res.message);
    } catch (err) {
      setAuthActionMsg((err as Error).message);
    } finally {
      setLaunchingAuth(false);
    }
  };

  const handleRefreshAuthFromInspector = async () => {
    setRefreshingAuth(true);
    try {
      await refreshClis(true);
      flashSaved('认证已刷新');
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setRefreshingAuth(false);
    }
  };

  const handleResetQuota = async () => {
    setBusy(true);
    try {
      await api.resetAgentQuota(agent.id);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const handleAbort = async () => {
    setBusy(true);
    try {
      await api.abortAgentTurn(agent.id);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const handleToggleOffline = async () => {
    setBusy(true);
    try {
      const nextStatus = agent.status === 'offline' ? 'idle' : 'offline';
      await api.updateAgent(agent.id, { status: nextStatus });
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async () => {
    setBusy(true);
    try {
      await api.deleteAgent(agent.id);
      selectAgent(null);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const supportsPerms = activeDriver ? activeDriver.supportsPermissions !== false : currentPreset !== 'custom';
  const sessionResumeEnabled = agent.config_summary.cliSessionResume !== false;

  return (
    <aside className="ao-surface-drawer ao-enter-drawer fixed right-3 bottom-3 top-[68px] z-40 lg:static lg:z-auto lg:my-3 lg:mr-3 w-[356px] max-w-[calc(100vw-24px)] shrink-0 flex flex-col overflow-hidden">
      <div className="px-4 py-3 border-b border-[var(--ao-border-subtle)] flex items-center justify-between">
        <div className="flex items-center gap-2">
          <span className="text-[11px] font-semibold text-gray-500 uppercase tracking-[0.04em]">
            实时工位监视
          </span>
          {savedNotice && (
            <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md bg-emerald-50 text-emerald-700 border border-emerald-200/80 text-[10px] font-medium">
              <CheckIcon size={10} />
              {savedNotice}
            </span>
          )}
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => openAgentStudio('edit', agent.id)}
            title="在 Agent Studio 中编辑完整配置"
            className="h-7 px-2 inline-flex items-center gap-1 rounded-[8px] text-[11px] font-medium text-indigo-700 bg-indigo-50 hover:bg-indigo-100 transition-colors cursor-pointer"
          >
            <StudioAddIcon size={12} />
            <span>Studio 编辑</span>
          </button>
          <button
            type="button"
            onClick={() => selectAgent(null)}
            className="w-7 h-7 inline-flex items-center justify-center rounded-[8px] text-gray-400 hover:text-gray-800 hover:bg-[var(--ao-hover-wash)] transition-colors cursor-pointer"
          >
            <CloseIcon size={15} />
          </button>
        </div>
      </div>

      <div className="p-4 space-y-3.5 overflow-y-auto flex-1">
        {/* Identity Header */}
        <div className="flex items-center gap-3">
          <AvatarBadge name={agent.name} color={agent.color} status={agent.status} size="lg" />
          <div className="min-w-0 flex-1">
            <h3 className="text-sm font-semibold text-gray-900 truncate">{agent.name}</h3>
            <div className="flex items-center gap-1.5 mt-0.5 flex-wrap">
              {dept && (
                <span
                  className="text-[11px] px-1.5 py-0.5 rounded-md font-medium"
                  style={{ backgroundColor: `${dept.color}18`, color: dept.color }}
                >
                  {dept.name}
                </span>
              )}
              <span className="text-[11px] text-gray-500">工位 #{agent.desk_slot + 1}</span>
              <span className="text-[11px] text-gray-600 font-medium">{STATUS_TEXT[agent.status]}</span>
            </div>
          </div>
        </div>

        {/* Interactive Kernel Hot-Switch Panel */}
        <div className="ao-kpi-tile p-3 space-y-2.5 text-xs">
          <div className="flex items-center justify-between">
            <span className="font-semibold text-gray-700 flex items-center gap-1.5">
              {agent.adapter_type === 'local_cli' ? (
                <TerminalIcon size={13} className="text-indigo-600" />
              ) : agent.adapter_type === 'mock' ? (
                <SparkleIcon size={13} className="text-amber-500" />
              ) : (
                <CpuIcon size={13} className="text-indigo-600" />
              )}
              <span>内核与运行热切换</span>
            </span>
            <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-black/[0.04] text-gray-500">
              {agent.adapter_type}
            </span>
          </div>

          {agent.adapter_type === 'local_cli' ? (
            <>
              {/* CLI Preset Selector */}
              <div className="flex items-center gap-2">
                <span
                  className={`w-6 h-6 rounded-lg border text-[10px] font-bold inline-flex items-center justify-center shrink-0 ${brand.bg} ${brand.fg} ${brand.border}`}
                >
                  {brand.mono}
                </span>
                <select
                  aria-label="切换本地 CLI 预设"
                  disabled={busy}
                  value={currentPreset}
                  onChange={(e) => void handleSwitchPreset(e.target.value as CliPresetId)}
                  className="flex-1 min-w-0 h-7 px-2 rounded-lg border border-[var(--ao-border-edge)] bg-white text-[11px] font-medium text-gray-800 cursor-pointer"
                >
                  {selectableClis.map((c) => {
                    const shortVer = c.version ? c.version.split(/\s+/)[0] : '';
                    return (
                      <option key={c.id} value={c.id}>
                        {c.name}
                        {shortVer ? ` · ${shortVer}` : ''}
                      </option>
                    );
                  })}
                  <option value="custom">自定义 CLI 命令</option>
                </select>
              </div>

              {/* CLI Auth Status & Quick Terminal Login Entry */}
              {activeDriver && activeDriver.installed && (() => {
                const authBadge = getCliAuthBadge(activeDriver);
                return (
                  <div className="rounded-lg bg-white/80 border border-[var(--ao-border-subtle)] px-2 py-1.5 space-y-1">
                    <div className="flex items-center justify-between gap-1.5">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className={`text-[9.5px] px-1.5 py-0.2 rounded-full font-medium shrink-0 ${authBadge.cls}`}>
                          {authBadge.label}
                        </span>
                        <span className="text-[10.5px] text-gray-600 truncate">
                          {activeDriver.authDetail || activeDriver.loginHint}
                        </span>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        {activeDriver.loginCommand && (
                          <button
                            type="button"
                            disabled={launchingAuth}
                            onClick={() => void handleLaunchAuthFromInspector()}
                            className={`px-1.5 py-0.5 rounded text-[10px] font-medium cursor-pointer ${
                              activeDriver.authStatus === 'authenticated'
                                ? 'bg-gray-100 hover:bg-gray-200 text-gray-700'
                                : 'bg-gray-900 hover:bg-gray-800 text-white'
                            }`}
                          >
                            {launchingAuth
                              ? '打开中…'
                              : activeDriver.id === 'ollama'
                                ? '启动服务'
                                : activeDriver.authStatus === 'authenticated'
                                  ? '终端重登'
                                  : '终端登录'}
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={refreshingAuth}
                          onClick={() => void handleRefreshAuthFromInspector()}
                          title="刷新认证状态"
                          className="p-1 rounded text-gray-400 hover:text-gray-800 hover:bg-black/[0.04] cursor-pointer"
                        >
                          <RefreshIcon size={10.5} className={refreshingAuth ? 'animate-spin' : ''} />
                        </button>
                      </div>
                    </div>
                    {authActionMsg && (
                      <div className="text-[10px] text-indigo-700 truncate">{authActionMsg}</div>
                    )}
                  </div>
                );
              })()}

              {/* Live Model Hot-Switch */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-1.5">
                  <span className="text-[11px] text-gray-500">运行模型</span>
                  <div className="flex items-center gap-1">
                    {currentPreset !== 'custom' && (
                      <button
                        type="button"
                        disabled={loadingModels}
                        onClick={() => void loadModels(currentPreset, true)}
                        title="刷新实时模型列表"
                        className="p-1 rounded-md text-gray-400 hover:text-gray-800 hover:bg-black/[0.04] cursor-pointer"
                      >
                        <RefreshIcon size={11} className={loadingModels ? 'animate-spin' : ''} />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setModelMenuOpen((v) => !v)}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-white border border-[var(--ao-border-edge)] hover:border-indigo-300 text-[11px] font-medium text-gray-800 max-w-[195px] cursor-pointer"
                    >
                      <span className="truncate font-mono">
                        {agent.config_summary.model || '跟随 CLI 默认'}
                      </span>
                      <ChevronDownIcon size={11} className="shrink-0 text-gray-400" />
                    </button>
                  </div>
                </div>

                {modelMenuOpen && (
                  <div className="rounded-xl border border-indigo-200/80 bg-white p-2 space-y-1.5 shadow-sm">
                    <div className="flex items-center justify-between text-[10px] text-gray-500 px-0.5">
                      <span>
                        {modelsSource === 'live'
                          ? `实时探测 · ${models.length} 个`
                          : models.length > 0
                            ? `内置推荐 · ${models.length} 个`
                            : '手动指定模型 ID'}
                      </span>
                      {loadingModels && <SpinnerIcon size={11} className="text-indigo-600" />}
                    </div>

                    {modelsAuthWarning && (
                      <div className="px-2 py-1 rounded-lg bg-amber-50 border border-amber-200 text-[10px] text-amber-800 flex items-start gap-1">
                        <WarningIcon size={11} className="shrink-0 mt-0.5" />
                        <span>{modelsAuthWarning}</span>
                      </div>
                    )}

                    {models.length > 0 && (
                      <div className="relative">
                        <SearchIcon size={11} className="absolute left-2 top-1/2 -translate-y-1/2 text-gray-400" />
                        <input
                          type="text"
                          value={modelQuery}
                          onChange={(e) => setModelQuery(e.target.value)}
                          placeholder="搜索模型名或厂商..."
                          className="w-full h-6.5 pl-6 pr-2 text-[11px] rounded-lg border border-gray-200 bg-gray-50/70 focus:bg-white focus:outline-none focus:border-indigo-400"
                        />
                      </div>
                    )}

                    <div className="max-h-40 overflow-y-auto space-y-1 pr-0.5">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleSelectModel('')}
                        className={`w-full px-2 py-1 rounded-lg text-left text-[11px] flex items-center justify-between cursor-pointer ${
                          !agent.config_summary.model
                            ? 'bg-indigo-50 text-indigo-800 font-medium'
                            : 'hover:bg-gray-50 text-gray-700'
                        }`}
                      >
                        <span>跟随 CLI 默认模型</span>
                        {!agent.config_summary.model && <CheckIcon size={11} className="text-indigo-600" />}
                      </button>
                      {filteredModels.map((opt) => {
                        const active = agent.config_summary.model === opt.id;
                        const tier = opt.tier ? TIER_META[opt.tier] : null;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            disabled={busy}
                            onClick={() => void handleSelectModel(opt.id)}
                            className={`w-full px-2 py-1 rounded-lg text-left text-[11px] flex items-center justify-between gap-1.5 cursor-pointer ${
                              active ? 'bg-indigo-50 text-indigo-900 font-medium' : 'hover:bg-gray-50 text-gray-800'
                            }`}
                          >
                            <div className="min-w-0 flex-1">
                              <div className="truncate">{opt.label}</div>
                              {opt.label !== opt.id && (
                                <div className="truncate font-mono text-[9.5px] text-gray-400">{opt.id}</div>
                              )}
                            </div>
                            <div className="flex items-center gap-1 shrink-0">
                              {tier && (
                                <span className={`text-[9.5px] px-1 py-0.2 rounded border ${tier.cls}`}>
                                  {tier.label}
                                </span>
                              )}
                              {active && <CheckIcon size={11} className="text-indigo-600" />}
                            </div>
                          </button>
                        );
                      })}
                    </div>

                    <div className="flex items-center gap-1 pt-1 border-t border-gray-100">
                      <input
                        type="text"
                        value={manualModel}
                        onChange={(e) => setManualModel(e.target.value)}
                        placeholder="或手动输入模型 ID..."
                        className="flex-1 min-w-0 h-6.5 px-2 text-[11px] font-mono rounded-lg border border-gray-200 bg-white"
                      />
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleSelectModel(manualModel.trim())}
                        className="h-6.5 px-2 rounded-lg bg-gray-900 text-white text-[10.5px] font-medium hover:bg-gray-800 cursor-pointer shrink-0"
                      >
                        应用
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* Permission Tier Segmented Toggle */}
              {supportsPerms && (
                <div className="space-y-1">
                  <span className="text-[11px] text-gray-500">权限档位</span>
                  <div className="ao-segmented !grid grid-cols-3 w-full">
                    {PERMISSION_LABELS.map((opt) => {
                      const active = (agent.config_summary.cliPermissionMode || 'chat_only') === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          disabled={busy}
                          data-active={active}
                          onClick={() => void patchConfig({ cliPermissionMode: opt.id }, '权限已更新')}
                          className="ao-segmented-item !px-1 !text-[10.5px] w-full"
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Working Directory */}
              <div className="space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] text-gray-500">工作目录</span>
                  <button
                    type="button"
                    onClick={() => {
                      setDirInput(agent.config_summary.workingDir || '');
                      setEditingDir((v) => !v);
                    }}
                    className="inline-flex items-center gap-0.5 text-[10.5px] text-indigo-600 hover:text-indigo-800 cursor-pointer"
                  >
                    <EditIcon size={10} />
                    <span>{editingDir ? '收起' : '修改'}</span>
                  </button>
                </div>
                {editingDir ? (
                  <div className="flex items-center gap-1">
                    <input
                      type="text"
                      value={dirInput}
                      onChange={(e) => setDirInput(e.target.value)}
                      placeholder="/path/to/your/project（留空用默认）"
                      className="flex-1 min-w-0 h-7 px-2 text-[11px] font-mono rounded-lg border border-gray-200 bg-white"
                    />
                    <button
                      type="button"
                      disabled={busy}
                      onClick={async () => {
                        await patchConfig({ workingDir: dirInput.trim() }, '工作目录已更新');
                        setEditingDir(false);
                      }}
                      className="h-7 px-2 rounded-lg bg-gray-900 text-white text-[10.5px] font-medium cursor-pointer shrink-0"
                    >
                      保存
                    </button>
                  </div>
                ) : (
                  <div className="font-mono text-[10.5px] text-gray-700 truncate bg-white/75 border border-[var(--ao-border-subtle)] rounded-lg px-2 py-1">
                    {agent.config_summary.workingDir || '默认工作区'}
                  </div>
                )}
              </div>

              {/* Long-Task Timeout Mode */}
              <div className="pt-1.5 border-t border-[var(--ao-border-subtle)] flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-[11px] text-gray-500">长任务超时</div>
                  <div className="text-[10.5px] font-mono text-gray-700 truncate">
                    {agent.config_summary.cliTimeoutSec === 0
                      ? `总时不限 · 空闲 ${agent.config_summary.cliIdleTimeoutSec ?? 180}s`
                      : `总限 ${agent.config_summary.cliTimeoutSec ?? 600}s · 空闲 ${agent.config_summary.cliIdleTimeoutSec ?? 180}s`}
                  </div>
                </div>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    const isUnlimited = agent.config_summary.cliTimeoutSec === 0;
                    void patchConfig(
                      {
                        cliTimeoutSec: isUnlimited ? 600 : 0,
                        cliIdleTimeoutSec: agent.config_summary.cliIdleTimeoutSec ?? 180,
                      },
                      isUnlimited ? '已恢复 600s 总上限' : '已开启长任务不限总时（仅按空闲超时检测）',
                    );
                  }}
                  className={`px-2 py-1 rounded-lg border text-[10px] font-medium cursor-pointer shrink-0 transition-colors ${
                    agent.config_summary.cliTimeoutSec === 0
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-700 hover:bg-emerald-100'
                      : 'bg-white border-gray-200 text-gray-700 hover:bg-gray-50'
                  }`}
                >
                  {agent.config_summary.cliTimeoutSec === 0 ? '总时不限 ✓' : '开启不限时'}
                </button>
              </div>

              {/* Native Session Resume Status & Reset */}
              {supportsSessionResume && (
                <div className="pt-1.5 border-t border-[var(--ao-border-subtle)] space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <label className="inline-flex items-center gap-1.5 text-[11px] font-medium text-gray-700 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        disabled={busy}
                        checked={sessionResumeEnabled}
                        onChange={(e) =>
                          void patchConfig(
                            { cliSessionResume: e.target.checked },
                            e.target.checked ? '已启用续聊' : '已关闭续聊',
                          )
                        }
                        className="rounded border-gray-300 text-indigo-600"
                      />
                      <HistoryIcon size={11} className="text-indigo-600" />
                      <span>自动续聊 (Session)</span>
                    </label>
                    {sessionInfo && (
                      <button
                        type="button"
                        disabled={resettingSession}
                        onClick={() => void handleResetSession()}
                        className="px-2 py-0.5 rounded-md bg-white border border-gray-200 hover:bg-rose-50 hover:text-rose-700 hover:border-rose-200 text-[10px] font-medium text-gray-600 cursor-pointer"
                      >
                        {resettingSession ? '重置中…' : '重置会话'}
                      </button>
                    )}
                  </div>
                  <div className="text-[10.5px] text-gray-500 font-mono truncate">
                    {!sessionResumeEnabled
                      ? '当前关闭：每轮均独立无状态启动'
                      : sessionInfo
                        ? `已连接 · 第 ${sessionInfo.turn_count} 轮 · #${sessionInfo.session_id.slice(0, 8)}`
                        : '待建立：下次发言将自动绑定房间会话'}
                  </div>
                </div>
              )}
            </>
          ) : (
            <>
              {(agent.adapter_type === 'openai_compat' ||
                agent.adapter_type === 'anthropic' ||
                agent.adapter_type === 'gemini') && (
                <div className="space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] text-gray-500">模型</span>
                    <button
                      type="button"
                      onClick={() => {
                        setApiModelInput(agent.config_summary.model || '');
                        setEditingApiModel((v) => !v);
                      }}
                      className="inline-flex items-center gap-0.5 text-[10.5px] text-indigo-600 cursor-pointer"
                    >
                      <EditIcon size={10} />
                      <span>{editingApiModel ? '收起' : '热切换'}</span>
                    </button>
                  </div>
                  {editingApiModel ? (
                    <div className="flex items-center gap-1">
                      <input
                        type="text"
                        value={apiModelInput}
                        onChange={(e) => setApiModelInput(e.target.value)}
                        className="flex-1 min-w-0 h-7 px-2 text-[11px] font-mono rounded-lg border border-gray-200 bg-white"
                      />
                      <button
                        type="button"
                        disabled={busy}
                        onClick={async () => {
                          await patchConfig({ model: apiModelInput.trim() }, '模型已切换');
                          setEditingApiModel(false);
                        }}
                        className="h-7 px-2 rounded-lg bg-gray-900 text-white text-[10.5px] font-medium cursor-pointer shrink-0"
                      >
                        应用
                      </button>
                    </div>
                  ) : (
                    <div className="font-mono text-[11px] text-gray-800 truncate">
                      {agent.config_summary.model || '未指定'}
                    </div>
                  )}
                </div>
              )}
              {agent.config_summary.hasApiKey && (
                <div className="flex items-center justify-between">
                  <span className="text-gray-500">API Key</span>
                  <span className="font-mono text-[11px] text-gray-500">
                    {agent.config_summary.apiKeyPreview}
                  </span>
                </div>
              )}
            </>
          )}

          {/* Fast Probe & Live Probe Actions */}
          {agent.adapter_type !== 'mock' && (
            <div className="pt-1.5 border-t border-[var(--ao-border-subtle)] space-y-1.5">
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  disabled={probing !== null}
                  onClick={() => void handleProbe(false)}
                  className="h-7 px-2 rounded-lg bg-white border border-[var(--ao-border-edge)] hover:bg-gray-50 text-[11px] font-medium text-gray-700 inline-flex items-center justify-center gap-1 cursor-pointer disabled:opacity-50"
                >
                  {probing === 'fast' && <SpinnerIcon size={11} className="text-indigo-600" />}
                  <span>快速检测</span>
                </button>
                {agent.adapter_type === 'local_cli' && (
                  <button
                    type="button"
                    disabled={probing !== null}
                    onClick={() => void handleProbe(true)}
                    className="h-7 px-2 rounded-lg bg-indigo-50 border border-indigo-200/80 hover:bg-indigo-100 text-[11px] font-medium text-indigo-800 inline-flex items-center justify-center gap-1 cursor-pointer disabled:opacity-50"
                  >
                    {probing === 'live' && <SpinnerIcon size={11} className="text-indigo-700" />}
                    <span>实弹探活</span>
                  </button>
                )}
              </div>

              {probeResult && (
                <div
                  className={`rounded-lg p-2 border text-[10.5px] space-y-0.5 ${
                    probeResult.ok
                      ? 'bg-emerald-50/90 border-emerald-200 text-emerald-900'
                      : 'bg-rose-50/90 border-rose-200 text-rose-900'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1 font-medium">
                    <span className="truncate">{probeResult.message}</span>
                    {typeof probeResult.latencyMs === 'number' && (
                      <span className="font-mono shrink-0">{probeResult.latencyMs}ms</span>
                    )}
                  </div>
                  {probeResult.sampleOutput && (
                    <div className="font-mono text-[10px] opacity-85 truncate">
                      回复: {probeResult.sampleOutput}
                    </div>
                  )}
                  {probeResult.hint && (
                    <div className="text-[10px] opacity-85">{probeResult.hint}</div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Powertools numbers-first quota strip */}
        <div className="ao-kpi-tile p-3 space-y-2">
          <div className="flex items-center justify-between text-xs">
            <span className="text-gray-600 font-medium">额度使用率</span>
            <div className="flex items-center gap-1.5">
              <span className="text-[11px] font-mono font-semibold text-gray-900 ao-tabular">
                {(100 - remainPct).toFixed(0)}% 已消耗
              </span>
              {agent.quota_used > 0 && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleResetQuota}
                  title="重置已用额度"
                  className="p-0.5 rounded text-gray-400 hover:text-gray-800 hover:bg-[var(--ao-hover-wash)] cursor-pointer"
                >
                  <RetryIcon size={12} />
                </button>
              )}
            </div>
          </div>
          <div className="grid grid-cols-3 gap-1.5 text-center">
            <div className="rounded-[8px] bg-white/80 border border-[var(--ao-border-subtle)] py-1.5 px-1">
              <div className="text-[10px] text-gray-500">已用</div>
              <div className="text-xs font-mono font-semibold text-gray-900 ao-tabular">
                ${agent.quota_used.toFixed(2)}
              </div>
            </div>
            <div className="rounded-[8px] bg-white/80 border border-[var(--ao-border-subtle)] py-1.5 px-1">
              <div className="text-[10px] text-gray-500">剩余</div>
              <div className="text-xs font-mono font-semibold text-emerald-700 ao-tabular">
                ${Math.max(0, agent.quota_limit - agent.quota_used).toFixed(2)}
              </div>
            </div>
            <div className="rounded-[8px] bg-white/80 border border-[var(--ao-border-subtle)] py-1.5 px-1">
              <div className="text-[10px] text-gray-500">上限</div>
              <div className="text-xs font-mono font-semibold text-gray-800 ao-tabular">
                ${agent.quota_limit.toFixed(0)}
              </div>
            </div>
          </div>
          <div className="h-2 bg-black/[0.07] rounded-full overflow-hidden">
            <div
              className={`h-full transition-all ${
                remainPct > 40 ? 'bg-emerald-500' : remainPct > 15 ? 'bg-amber-500' : 'bg-rose-500'
              }`}
              style={{ width: `${remainPct}%` }}
            />
          </div>
        </div>

        {agent.role_prompt && (
          <div className="space-y-1">
            <div className="text-xs font-medium text-gray-500">职责设定</div>
            <p className="text-xs text-gray-700 leading-relaxed bg-black/[0.03] rounded-xl p-2.5 border border-[var(--ao-border-subtle)]">
              {agent.role_prompt}
            </p>
          </div>
        )}

        {pendingApprovals.length > 0 && (
          <div className="rounded-xl bg-amber-50 border border-amber-200 p-3 space-y-2">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-amber-900">
              <ApprovalsIcon size={14} className="text-amber-600" active />
              <span>{pendingApprovals.length} 项待批准动作</span>
            </div>
            <button
              type="button"
              onClick={() => openApprovalInGovernance(pendingApprovals[0].id)}
              className="w-full py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-medium inline-flex items-center justify-center gap-1 cursor-pointer"
            >
              <span>前往治理审批中心</span>
              <ArrowRightIcon size={12} />
            </button>
          </div>
        )}
      </div>

      <div className="p-3.5 border-t border-[var(--ao-border-subtle)] bg-black/[0.02] space-y-2">
        {(agent.status === 'thinking' || agent.status === 'working') && (
          <button
            type="button"
            disabled={busy}
            onClick={handleAbort}
            className="ao-btn w-full bg-rose-600 hover:bg-rose-700 border border-rose-600 text-white"
          >
            <StopIcon size={12} />
            <span>停止当前输出</span>
          </button>
        )}
        <button
          type="button"
          onClick={() => appendMentionToComposer(agent.name)}
          className="ao-btn ao-btn-primary w-full"
        >
          <MentionIcon size={14} />
          <span>在群聊中 @{agent.name}</span>
        </button>
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={handleToggleOffline}
            className="ao-btn ao-btn-ghost w-full"
          >
            <PowerIcon size={14} />
            <span>{agent.status === 'offline' ? '设为上线' : '设为离线'}</span>
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={handleDelete}
            className="ao-btn ao-btn-ghost w-full border-rose-200 text-rose-600 hover:bg-rose-50 hover:text-rose-700"
          >
            <TrashIcon size={14} />
            <span>移出房间</span>
          </button>
        </div>
      </div>
    </aside>
  );
};
