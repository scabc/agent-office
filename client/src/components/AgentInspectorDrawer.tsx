import React, { useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { api } from '../api/client';
import { useOfficeStore } from '../store/useOfficeStore';
import { AvatarBadge } from './AvatarBadge';
import {
  ApprovalsIcon,
  ArrowRightIcon,
  CloseIcon,
  CpuIcon,
  MentionIcon,
  PowerIcon,
  RetryIcon,
  SparkleIcon,
  StopIcon,
  StudioAddIcon,
  TerminalIcon,
  TrashIcon,
} from './icons';

const STATUS_TEXT: Record<string, string> = {
  idle: '休息区 · 空闲待命',
  thinking: '工位区 · 思考中',
  working: '工位区 · 执行中',
  waiting_approval: '审批角 · 等待主人批准',
  offline: '离线 · 工位已空置',
};

export const AgentInspectorDrawer: React.FC = () => {
  const {
    agents,
    departments,
    approvals,
    selectedAgentId,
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
      selectAgent: s.selectAgent,
      appendMentionToComposer: s.appendMentionToComposer,
      openApprovalInGovernance: s.openApprovalInGovernance,
      openAgentStudio: s.openAgentStudio,
      setError: s.setError,
    })),
  );

  const [busy, setBusy] = useState(false);

  const agent = agents.find((a) => a.id === selectedAgentId);
  if (!agent) return null;

  const dept = departments.find((d) => d.id === agent.department_id);
  const pendingApprovals = approvals.filter(
    (ap) => ap.agent_id === agent.id && ap.status === 'pending',
  );
  const remainPct = Math.max(
    0,
    Math.min(100, ((agent.quota_limit - agent.quota_used) / Math.max(agent.quota_limit, 0.01)) * 100),
  );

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

  return (
    <div className="ao-surface-drawer ao-enter-drawer fixed right-3 bottom-3 top-[68px] w-80 z-40 flex flex-col overflow-hidden">
      <div className="px-4 py-3 border-b border-[var(--ao-border-subtle)] flex items-center justify-between">
        <span className="text-[11px] font-semibold text-gray-500 uppercase tracking-[0.04em]">
          实时工位监视
        </span>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => openAgentStudio('edit', agent.id)}
            title="在 Agent Studio 中编辑配置"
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

      <div className="p-4 space-y-4 overflow-y-auto flex-1">
        <div className="flex items-center gap-3">
          <AvatarBadge name={agent.name} color={agent.color} status={agent.status} size="lg" />
          <div className="min-w-0">
            <h3 className="text-sm font-semibold text-gray-900 truncate">{agent.name}</h3>
            <div className="flex items-center gap-1.5 mt-0.5">
              {dept && (
                <span
                  className="text-[11px] px-1.5 py-0.5 rounded-md font-medium"
                  style={{ backgroundColor: `${dept.color}18`, color: dept.color }}
                >
                  {dept.name}
                </span>
              )}
              <span className="text-[11px] text-gray-500">工位 #{agent.desk_slot + 1}</span>
            </div>
          </div>
        </div>

        <div className="ao-kpi-tile p-3 space-y-2 text-xs">
          <div className="flex items-center justify-between">
            <span className="text-gray-500">当前位置与状态</span>
            <span className="font-medium text-gray-900">{STATUS_TEXT[agent.status]}</span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-gray-500">接入适配器</span>
            <span className="inline-flex items-center gap-1 font-medium text-gray-800">
              {agent.adapter_type === 'local_cli' ? (
                <TerminalIcon size={12} />
              ) : agent.adapter_type === 'mock' ? (
                <SparkleIcon size={12} />
              ) : (
                <CpuIcon size={12} />
              )}
              {agent.adapter_type}
            </span>
          </div>
          {agent.config_summary.model && (
            <div className="flex items-center justify-between">
              <span className="text-gray-500">模型</span>
              <span className="font-mono text-[11px] text-gray-800 truncate max-w-[150px]">
                {agent.config_summary.model}
              </span>
            </div>
          )}
          {agent.config_summary.cliCommand && (
            <div className="flex items-center justify-between">
              <span className="text-gray-500">CLI 命令</span>
              <span className="font-mono text-[11px] text-gray-800 truncate max-w-[150px]">
                {agent.config_summary.cliCommand}
              </span>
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
    </div>
  );
};
