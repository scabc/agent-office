import React, { useMemo, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import type { AgentStatus } from '@shared/types';
import { api } from '../api/client';
import { useOfficeStore } from '../store/useOfficeStore';
import { AvatarBadge } from './AvatarBadge';
import {
  ApprovalsIcon,
  CheckIcon,
  MentionIcon,
  PlayIcon,
  PowerIcon,
  StatusApprovalIcon,
  StatusOfflineIcon,
  StatusThinkingIcon,
  StopIcon,
  StudioAddIcon,
  TaskBoardIcon,
} from './icons';

type StatusFilter = 'all' | 'active' | 'waiting_approval' | 'idle' | 'offline';

const AREA_BY_STATUS: Record<AgentStatus, { label: string; cls: string }> = {
  idle: { label: '休息区', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200/70' },
  thinking: { label: '部门工位 · 思考中', cls: 'bg-indigo-50 text-indigo-700 border-indigo-200/70' },
  working: { label: '部门工位 · 执行中', cls: 'bg-blue-50 text-blue-700 border-blue-200/70' },
  waiting_approval: { label: '审批角 · 待批准', cls: 'bg-amber-50 text-amber-800 border-amber-200/80' },
  offline: { label: '离线', cls: 'bg-gray-100 text-gray-500 border-gray-200' },
};

export const CollabOverviewView: React.FC = () => {
  const {
    agents,
    departments,
    tasks,
    messages,
    approvals,
    activeRoomId,
    selectAgent,
    appendMentionToComposer,
    openApprovalInGovernance,
    openTaskInBoard,
    openAgentStudio,
    focusMessage,
    setError,
  } = useOfficeStore(
    useShallow((s) => ({
      agents: s.agents,
      departments: s.departments,
      tasks: s.tasks,
      messages: s.messages,
      approvals: s.approvals,
      activeRoomId: s.activeRoomId,
      selectAgent: s.selectAgent,
      appendMentionToComposer: s.appendMentionToComposer,
      openApprovalInGovernance: s.openApprovalInGovernance,
      openTaskInBoard: s.openTaskInBoard,
      openAgentStudio: s.openAgentStudio,
      focusMessage: s.focusMessage,
      setError: s.setError,
    })),
  );

  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [deptFilter, setDeptFilter] = useState<string>('all');

  const deptMap = useMemo(() => new Map(departments.map((d) => [d.id, d])), [departments]);
  const agentMap = useMemo(() => new Map(agents.map((a) => [a.id, a])), [agents]);

  const filteredAgents = useMemo(() => {
    return agents.filter((a) => {
      if (deptFilter !== 'all' && a.department_id !== deptFilter) return false;
      if (statusFilter === 'active') return a.status === 'thinking' || a.status === 'working';
      if (statusFilter === 'waiting_approval') return a.status === 'waiting_approval';
      if (statusFilter === 'idle') return a.status === 'idle';
      if (statusFilter === 'offline') return a.status === 'offline';
      return true;
    });
  }, [agents, deptFilter, statusFilter]);

  const roomTasks = useMemo(
    () => tasks.filter((t) => t.room_id === activeRoomId).slice(0, 8),
    [tasks, activeRoomId],
  );

  const eventTimeline = useMemo(() => {
    return [...messages]
      .slice(-18)
      .reverse()
      .map((m) => {
        const who =
          m.sender_type === 'user'
            ? '老板（我）'
            : m.sender_type === 'system'
              ? '系统事件'
              : agentMap.get(m.sender_id)?.name || 'Agent';
        return {
          id: m.id,
          kind: m.kind,
          who,
          content: m.content.replace(/\s+/g, ' ').slice(0, 88),
          ts: m.created_at,
          approvalId: m.metadata?.approvalCard?.approvalId,
        };
      });
  }, [messages, agentMap]);

  const onlineCount = agents.filter((a) => a.status !== 'offline').length;
  const activeCount = agents.filter((a) => a.status === 'thinking' || a.status === 'working').length;
  const pendingApprovals = approvals.filter((a) => a.status === 'pending');
  const openTasks = tasks.filter((t) => t.status !== 'done');
  const totalQuotaUsed = agents.reduce((sum, a) => sum + a.quota_used, 0);

  return (
    <section className="h-full w-full overflow-y-auto bg-[var(--ao-shell-bg)] p-5 space-y-5">
      {/* Powertools-style KPI Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
        <div className="ao-kpi-tile p-3.5">
          <div className="text-[11px] font-medium text-gray-500">在线成员</div>
          <div className="text-lg font-semibold text-gray-900 mt-1 ao-tabular">
            {onlineCount} <span className="text-xs font-normal text-gray-400">/ {agents.length}</span>
          </div>
        </div>
        <div className="ao-kpi-tile p-3.5">
          <div className="text-[11px] font-medium text-gray-500">工位执行中</div>
          <div className="text-lg font-semibold text-blue-700 mt-1 ao-tabular">{activeCount}</div>
        </div>
        <div className="ao-kpi-tile p-3.5">
          <div className="text-[11px] font-medium text-gray-500">待审批队列</div>
          <div className="text-lg font-semibold text-amber-700 mt-1 ao-tabular">
            {pendingApprovals.length}
          </div>
        </div>
        <div className="ao-kpi-tile p-3.5">
          <div className="text-[11px] font-medium text-gray-500">进行中任务</div>
          <div className="text-lg font-semibold text-gray-900 mt-1 ao-tabular">{openTasks.length}</div>
        </div>
        <div className="ao-kpi-tile p-3.5">
          <div className="text-[11px] font-medium text-gray-500">累计预算消耗</div>
          <div className="text-lg font-semibold font-mono text-gray-900 mt-1 ao-tabular">
            ${totalQuotaUsed.toFixed(2)}
          </div>
        </div>
      </div>

      {/* Filters Bar */}
      <div className="ao-surface-card px-4 py-2.5 flex flex-wrap items-center justify-between gap-3">
        <div className="ao-segmented">
          {([
            ['all', '全部'],
            ['active', '思考/干活'],
            ['waiting_approval', '待批准'],
            ['idle', '空闲休息'],
            ['offline', '离线'],
          ] as [StatusFilter, string][]).map(([id, label]) => (
            <button
              key={id}
              type="button"
              data-active={statusFilter === id}
              onClick={() => setStatusFilter(id)}
              className="ao-segmented-item"
            >
              {label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          <select
            value={deptFilter}
            onChange={(e) => setDeptFilter(e.target.value)}
            className="h-8 px-2.5 rounded-[10px] border border-[var(--ao-border-edge)] bg-white text-xs text-gray-700 focus:outline-none"
          >
            <option value="all">全部部门 ({departments.length})</option>
            {departments.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={() => openAgentStudio('create')}
            className="ao-btn ao-btn-ghost"
          >
            <StudioAddIcon size={14} />
            <span>Studio 管理</span>
          </button>
        </div>
      </div>

      {/* Member Status Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3.5">
        {filteredAgents.map((agent) => {
          const dept = deptMap.get(agent.department_id);
          const areaMeta = AREA_BY_STATUS[agent.status];
          const remainPct = Math.max(
            0,
            Math.min(100, ((agent.quota_limit - agent.quota_used) / Math.max(agent.quota_limit, 0.01)) * 100),
          );
          const barColor = remainPct > 40 ? 'bg-emerald-500' : remainPct > 15 ? 'bg-amber-500' : 'bg-rose-500';
          const isBusy = agent.status === 'thinking' || agent.status === 'working';
          const pendingAp = pendingApprovals.find((a) => a.agent_id === agent.id);

          return (
            <div key={agent.id} className="ao-surface-card p-4 flex flex-col justify-between gap-3">
              <div className="flex items-start justify-between gap-2.5">
                <div className="flex items-center gap-2.5 min-w-0">
                  <AvatarBadge name={agent.name} color={agent.color} status={agent.status} size="md" />
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="text-sm font-semibold text-gray-900 truncate">{agent.name}</span>
                      {dept && (
                        <span
                          className="text-[10px] px-1.5 py-0.5 rounded-[6px] font-medium shrink-0"
                          style={{ backgroundColor: `${dept.color}18`, color: dept.color }}
                        >
                          {dept.name}
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-gray-500 truncate mt-0.5">
                      {agent.config_summary.model || agent.config_summary.cliPreset || agent.adapter_type}
                    </div>
                  </div>
                </div>

                <span
                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10.5px] font-medium border shrink-0 ${areaMeta.cls}`}
                >
                  {isBusy ? (
                    <StatusThinkingIcon size={12} active />
                  ) : agent.status === 'waiting_approval' ? (
                    <StatusApprovalIcon size={12} active />
                  ) : agent.status === 'offline' ? (
                    <StatusOfflineIcon size={12} />
                  ) : (
                    <CheckIcon size={11} active />
                  )}
                  <span>{areaMeta.label}</span>
                </span>
              </div>

              {agent.role_prompt && (
                <p className="text-xs text-gray-600 line-clamp-2 leading-relaxed">{agent.role_prompt}</p>
              )}

              {/* Quota Baseline */}
              <div className="space-y-1">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="text-gray-500">额度使用</span>
                  <span className="font-mono font-semibold text-gray-800 ao-tabular">
                    ${agent.quota_used.toFixed(2)} / ${agent.quota_limit.toFixed(0)}
                  </span>
                </div>
                <div className="h-1.5 bg-black/[0.06] rounded-full overflow-hidden">
                  <div className={`h-full ${barColor}`} style={{ width: `${remainPct}%` }} />
                </div>
              </div>

              {/* Quick Actions */}
              <div className="pt-1 border-t border-[var(--ao-border-subtle)] flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => appendMentionToComposer(agent.name)}
                    className="ao-btn ao-btn-ghost !h-7 px-2.5 text-[11px]"
                  >
                    <MentionIcon size={12} />
                    <span>派单</span>
                  </button>
                  {pendingAp && (
                    <button
                      type="button"
                      onClick={() => openApprovalInGovernance(pendingAp.id)}
                      className="ao-btn ao-btn-warning !h-7 px-2.5 text-[11px]"
                    >
                      <ApprovalsIcon size={12} active />
                      <span>审批</span>
                    </button>
                  )}
                  {isBusy && (
                    <button
                      type="button"
                      onClick={() => {
                        void api.abortAgentTurn(agent.id).catch((err) => setError((err as Error).message));
                      }}
                      className="ao-btn !h-7 px-2.5 bg-rose-50 border border-rose-200 text-rose-700 hover:bg-rose-100 text-[11px]"
                    >
                      <StopIcon size={11} />
                      <span>中断</span>
                    </button>
                  )}
                </div>

                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => selectAgent(agent.id)}
                    className="h-7 px-2 rounded-[7px] text-[11px] text-gray-500 hover:text-gray-900 hover:bg-[var(--ao-hover-wash)] cursor-pointer"
                  >
                    详情
                  </button>
                  <button
                    type="button"
                    title={agent.status === 'offline' ? '设为上线' : '设为离线'}
                    onClick={() => {
                      const next = agent.status === 'offline' ? 'idle' : 'offline';
                      void api.updateAgent(agent.id, { status: next }).catch((err) => setError((err as Error).message));
                    }}
                    className="w-7 h-7 rounded-[7px] inline-flex items-center justify-center text-gray-400 hover:text-gray-900 hover:bg-[var(--ao-hover-wash)] cursor-pointer"
                  >
                    <PowerIcon size={13} />
                  </button>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Lower Split: Task List + Live Event Timeline */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="ao-surface-card p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-semibold text-gray-900 inline-flex items-center gap-1.5">
              <TaskBoardIcon size={14} className="text-indigo-600" />
              <span>当前房间任务队列 ({roomTasks.length})</span>
            </h3>
            <button
              type="button"
              onClick={() => useOfficeStore.getState().setTasksViewMode('board')}
              className="text-[11px] font-medium text-indigo-600 hover:underline cursor-pointer"
            >
              前往任务看板 →
            </button>
          </div>
          {roomTasks.length === 0 ? (
            <div className="py-8 text-center text-xs text-gray-400">
              当前房间暂无关联任务，可在聊天发 <code className="bg-black/[0.05] px-1 rounded">/task 标题</code> 快速创建
            </div>
          ) : (
            <div className="space-y-2">
              {roomTasks.map((task) => {
                const owner = task.assignee_agent_id ? agentMap.get(task.assignee_agent_id) : undefined;
                return (
                  <div
                    key={task.id}
                    onClick={() => openTaskInBoard(task.id)}
                    className="ao-kpi-tile p-2.5 flex items-center justify-between gap-2 hover:bg-white cursor-pointer transition-colors"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-medium text-gray-900 truncate">{task.title}</div>
                      <div className="text-[10.5px] text-gray-500 mt-0.5">
                        {owner ? `@${owner.name}` : '待认领'} · {task.status}
                      </div>
                    </div>
                    {task.status !== 'done' && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          void api.dispatchTask(task.id).catch((err) => setError((err as Error).message));
                        }}
                        className="h-6 px-2 rounded-[7px] bg-indigo-50 hover:bg-indigo-100 text-indigo-700 text-[10.5px] font-medium inline-flex items-center gap-1 shrink-0 cursor-pointer"
                      >
                        <PlayIcon size={10} />
                        <span>执行</span>
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="ao-surface-card p-4 space-y-3">
          <h3 className="text-xs font-semibold text-gray-900">实时事件时间线</h3>
          {eventTimeline.length === 0 ? (
            <div className="py-8 text-center text-xs text-gray-400">暂无对话事件记录</div>
          ) : (
            <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
              {eventTimeline.map((ev) => (
                <button
                  key={ev.id}
                  type="button"
                  onClick={() => {
                    if (ev.approvalId) {
                      openApprovalInGovernance(ev.approvalId);
                    } else {
                      focusMessage(ev.id);
                    }
                  }}
                  className="w-full text-left ao-kpi-tile px-3 py-2 hover:bg-white transition-colors cursor-pointer"
                >
                  <div className="flex items-center justify-between gap-2 text-[10.5px]">
                    <span className="font-semibold text-gray-800">{ev.who}</span>
                    <span className="text-gray-400 ao-tabular">
                      {new Date(ev.ts).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })}
                    </span>
                  </div>
                  <div className="text-[11px] text-gray-600 truncate mt-0.5">{ev.content}</div>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </section>
  );
};
