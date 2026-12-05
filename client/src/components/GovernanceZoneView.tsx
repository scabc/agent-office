import React, { useEffect, useMemo, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import type { ApprovalRequest, LogEntry, SystemInfo } from '@shared/types';
import { api } from '../api/client';
import { useOfficeStore } from '../store/useOfficeStore';
import { AvatarBadge } from './AvatarBadge';
import {
  ActivityIcon,
  ApprovalsIcon,
  ArrowRightIcon,
  CheckIcon,
  CloseIcon,
  CoinsIcon,
  HistoryIcon,
  RefreshIcon,
  RetryIcon,
  RoomIcon,
  SettingsIcon,
  SpinnerIcon,
  WarningIcon,
} from './icons';

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatUptime(sec: number): string {
  if (sec < 60) return `${sec}s`;
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  if (m < 60) return `${m}m ${s}s`;
  const h = Math.floor(m / 60);
  return `${h}h ${m % 60}m`;
}

export const GovernanceZoneView: React.FC = () => {
  const {
    approvals,
    agents,
    departments,
    rooms,
    settings,
    governanceViewMode,
    focusedApprovalId,
    sidebarCollapsed,
    setGovernanceViewMode,
    setShowSettings,
    jumpToRoomMessage,
    setError,
  } = useOfficeStore(
    useShallow((s) => ({
      approvals: s.approvals,
      agents: s.agents,
      departments: s.departments,
      rooms: s.rooms,
      settings: s.settings,
      governanceViewMode: s.governanceViewMode,
      focusedApprovalId: s.focusedApprovalId,
      sidebarCollapsed: s.sidebarCollapsed,
      setGovernanceViewMode: s.setGovernanceViewMode,
      setShowSettings: s.setShowSettings,
      jumpToRoomMessage: s.jumpToRoomMessage,
      setError: s.setError,
    })),
  );

  const [submittingId, setSubmittingId] = useState<string | null>(null);
  const [auditFilter, setAuditFilter] = useState<string>('all');
  const [requesterFilter, setRequesterFilter] = useState<string>('all');
  const [systemInfo, setSystemInfo] = useState<SystemInfo | null>(null);
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [logsLoading, setLogsLoading] = useState(false);
  const [quotaEdits, setQuotaEdits] = useState<Record<string, string>>({});

  const agentMap = useMemo(() => new Map(agents.map((a) => [a.id, a])), [agents]);
  const deptMap = useMemo(() => new Map(departments.map((d) => [d.id, d])), [departments]);
  const roomMap = useMemo(() => new Map(rooms.map((r) => [r.id, r])), [rooms]);

  const pendingQueue = useMemo(
    () =>
      approvals
        .filter((a) => a.status === 'pending')
        .filter((a) => (requesterFilter === 'all' ? true : a.agent_id === requesterFilter)),
    [approvals, requesterFilter],
  );

  const historyList = useMemo(
    () =>
      approvals
        .filter((a) => a.status !== 'pending')
        .filter((a) => (requesterFilter === 'all' ? true : a.agent_id === requesterFilter))
        .filter((a) => (auditFilter === 'all' ? true : a.status === auditFilter))
        .slice()
        .reverse(),
    [approvals, requesterFilter, auditFilter],
  );

  const loadSystemAndLogs = async () => {
    setLogsLoading(true);
    try {
      const [sys, logResp] = await Promise.all([api.getSystemInfo(), api.getSystemLogs(200)]);
      setSystemInfo(sys);
      setLogs(logResp.logs);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLogsLoading(false);
    }
  };

  useEffect(() => {
    if (governanceViewMode === 'logs') {
      void loadSystemAndLogs();
    }
  }, [governanceViewMode]);

  useEffect(() => {
    if (focusedApprovalId) {
      setTimeout(() => {
        const el = document.getElementById(`gov-ap-${focusedApprovalId}`);
        if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }, 60);
    }
  }, [focusedApprovalId, governanceViewMode]);

  const handleDecide = async (ap: ApprovalRequest, decision: 'approve' | 'reject') => {
    setSubmittingId(`${ap.id}:${decision}`);
    try {
      await api.decideApproval(ap.id, decision);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSubmittingId(null);
    }
  };

  const handleUpdateQuotaLimit = async (agentId: string) => {
    const val = Number(quotaEdits[agentId]);
    if (!Number.isFinite(val) || val < 0) {
      setError('请输入有效的非负预算上限');
      return;
    }
    try {
      await api.updateAgent(agentId, { quota_limit: val });
      setQuotaEdits((prev) => {
        const next = { ...prev };
        delete next[agentId];
        return next;
      });
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const totalPendingSpend = pendingQueue.reduce((s, a) => s + a.estimated_cost, 0);

  return (
    <div className="flex-1 flex min-w-0 h-full overflow-hidden">
      {/* Zone 3 Context Column: Governance Summary & Safety Rules */}
      {!sidebarCollapsed && (
        <aside className="ao-context-col w-[248px] shrink-0 flex flex-col h-full p-3.5 space-y-4 overflow-y-auto select-none">
          <div className="space-y-2">
            <div className="text-[10.5px] font-semibold text-gray-500 uppercase tracking-[0.04em]">
              治理导航
            </div>
            <div className="space-y-1">
              {[
                { id: 'queue' as const, label: `审批队列 (${approvals.filter((a) => a.status === 'pending').length})`, Icon: ApprovalsIcon },
                { id: 'audit' as const, label: `审计历史 (${approvals.filter((a) => a.status !== 'pending').length})`, Icon: HistoryIcon },
                { id: 'quotas' as const, label: `额度监控 (${agents.length})`, Icon: CoinsIcon },
                { id: 'logs' as const, label: '运行日志与健康状态', Icon: ActivityIcon },
              ].map(({ id, label, Icon }) => {
                const active = governanceViewMode === id;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setGovernanceViewMode(id)}
                    className={`w-full h-8 px-2.5 rounded-[10px] text-xs font-medium flex items-center gap-2 transition-colors cursor-pointer ${
                      active
                        ? 'bg-[#18181B] text-white shadow-xs'
                        : 'text-gray-700 hover:bg-[var(--ao-hover-wash)]'
                    }`}
                  >
                    <Icon size={14} active={active} />
                    <span className="truncate ao-tabular">{label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="ao-kpi-tile p-3 space-y-2">
            <div className="text-[11px] font-semibold text-gray-800">当前生效审批策略</div>
            <div className="space-y-1 text-[11px] text-gray-600">
              <div className="flex justify-between">
                <span>花钱拦截阈值</span>
                <span className="font-mono font-semibold text-gray-900 ao-tabular">
                  {settings.spendApprovalThreshold <= 0
                    ? '任意金额'
                    : `>$${settings.spendApprovalThreshold}`}
                </span>
              </div>
              <div className="flex justify-between">
                <span>审批超时</span>
                <span className="font-medium text-gray-900">
                  {settings.approvalTimeoutMinutes ? `${settings.approvalTimeoutMinutes} 分钟` : '永久等待'}
                </span>
              </div>
              <div className="flex flex-wrap gap-1 pt-1">
                {settings.requireApprovalFor.spend && (
                  <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 text-[10px]">
                    支出
                  </span>
                )}
                {settings.requireApprovalFor.publish && (
                  <span className="px-1.5 py-0.5 rounded bg-orange-100 text-orange-800 text-[10px]">
                    对外发布
                  </span>
                )}
                {settings.requireApprovalFor.delete && (
                  <span className="px-1.5 py-0.5 rounded bg-rose-100 text-rose-800 text-[10px]">
                    删除
                  </span>
                )}
                {settings.requireApprovalFor.externalMessage && (
                  <span className="px-1.5 py-0.5 rounded bg-indigo-100 text-indigo-800 text-[10px]">
                    外部通信
                  </span>
                )}
              </div>
            </div>
            <button
              type="button"
              onClick={() => setShowSettings(true, 'safety')}
              className="ao-btn ao-btn-ghost w-full !h-7 text-[11px] mt-1"
            >
              <SettingsIcon size={13} />
              <span>配置审批规则</span>
            </button>
          </div>

          <div className="space-y-1.5">
            <label className="block text-[10.5px] font-semibold text-gray-500 uppercase tracking-[0.04em]">
              按发起成员筛选
            </label>
            <select
              value={requesterFilter}
              onChange={(e) => setRequesterFilter(e.target.value)}
              className="w-full px-2.5 py-1.5 text-xs border border-[var(--ao-border-edge)] rounded-[9px] bg-white"
            >
              <option value="all">全部成员</option>
              {agents.map((a) => (
                <option key={a.id} value={a.id}>
                  @{a.name}
                </option>
              ))}
            </select>
          </div>
        </aside>
      )}

      {/* Main Governance Stage */}
      <div className="flex-1 min-w-0 overflow-y-auto bg-[var(--ao-shell-bg)] p-5 space-y-5">
        {governanceViewMode === 'queue' && (
          <>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="ao-kpi-tile p-3.5">
                <div className="text-[11px] text-gray-500 font-medium">待批准请求</div>
                <div className="text-lg font-semibold text-amber-700 mt-1 ao-tabular">
                  {pendingQueue.length} 项
                </div>
              </div>
              <div className="ao-kpi-tile p-3.5">
                <div className="text-[11px] text-gray-500 font-medium">涉及预估费用</div>
                <div className="text-lg font-semibold font-mono text-gray-900 mt-1 ao-tabular">
                  ${totalPendingSpend.toFixed(2)}
                </div>
              </div>
              <div className="ao-kpi-tile p-3.5">
                <div className="text-[11px] text-gray-500 font-medium">已归档审计记录</div>
                <div className="text-lg font-semibold text-gray-900 mt-1 ao-tabular">
                  {approvals.filter((a) => a.status !== 'pending').length} 条
                </div>
              </div>
            </div>

            {pendingQueue.length === 0 ? (
              <div className="ao-surface-card py-16 text-center space-y-2">
                <div className="w-11 h-11 rounded-2xl bg-emerald-50 text-emerald-600 flex items-center justify-center mx-auto">
                  <CheckIcon size={20} active />
                </div>
                <div className="text-sm font-semibold text-gray-900">审批队列已清空</div>
                <p className="text-xs text-gray-500">
                  所有涉及花钱或不可撤销的操作均须经过此处批准才会实际执行。
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                {pendingQueue.map((ap) => {
                  const ag = agentMap.get(ap.agent_id);
                  const dept = ag ? deptMap.get(ag.department_id) : undefined;
                  const room = roomMap.get(ap.room_id);
                  const payloadEntries = Object.entries(ap.payload || {});
                  const isFocused = focusedApprovalId === ap.id;

                  return (
                    <div
                      key={ap.id}
                      id={`gov-ap-${ap.id}`}
                      className={`ao-surface-card relative overflow-hidden p-4 pl-5 space-y-3 border-amber-300/90 ${
                        isFocused ? 'ring-2 ring-amber-400 ring-offset-2' : ''
                      }`}
                    >
                      <div className="absolute left-0 top-0 bottom-0 w-1.5 bg-amber-500" />
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="flex items-center gap-3 min-w-0">
                          {ag && (
                            <AvatarBadge
                              name={ag.name}
                              color={ag.color}
                              status={ag.status}
                              size="md"
                            />
                          )}
                          <div className="min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="text-sm font-semibold text-gray-900">
                                {ap.title}
                              </span>
                              <span
                                className={`inline-flex items-center gap-1 text-[11px] px-2 py-0.5 rounded-full font-medium ${
                                  ap.category === 'spend'
                                    ? 'bg-amber-100 text-amber-900'
                                    : 'bg-orange-100 text-orange-900'
                                }`}
                              >
                                {ap.category === 'spend' ? (
                                  <>
                                    <CoinsIcon size={12} />
                                    <span>花钱动作 · ${ap.estimated_cost.toFixed(2)}</span>
                                  </>
                                ) : (
                                  <>
                                    <WarningIcon size={12} />
                                    <span>不可撤销动作</span>
                                  </>
                                )}
                              </span>
                            </div>
                            <div className="text-[11.5px] text-gray-500 mt-0.5 flex flex-wrap items-center gap-2">
                              <span className="font-mono text-[10.5px] text-gray-400">#{ap.id}</span>
                              <span>·</span>
                              <span>
                                申请人：@{ag?.name || ap.agent_id}
                                {dept ? `（${dept.name}）` : ''}
                              </span>
                              <span>·</span>
                              <span>动作名：{ap.action_name}</span>
                              <span>·</span>
                              <span>
                                {new Date(ap.created_at).toLocaleString('zh-CN')}
                              </span>
                            </div>
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={() => void jumpToRoomMessage(ap.room_id, ap.message_id)}
                          className="ao-btn ao-btn-ghost !h-7 px-2.5 text-[11px]"
                        >
                          <RoomIcon size={12} />
                          <span>{room?.name || '查看源对话'}</span>
                          <ArrowRightIcon size={11} />
                        </button>
                      </div>

                      <p className="text-xs text-gray-700 leading-relaxed">{ap.summary}</p>

                      {payloadEntries.length > 0 && (
                        <div className="ao-kpi-tile px-3 py-2.5 text-[11px] space-y-1">
                          {payloadEntries.map(([k, v]) => (
                            <div key={k} className="flex items-start gap-2">
                              <span className="text-gray-400 font-mono shrink-0">{k}:</span>
                              <span className="text-gray-800 break-all">
                                {typeof v === 'string' ? v : JSON.stringify(v)}
                              </span>
                            </div>
                          ))}
                        </div>
                      )}

                      <div className="flex items-center justify-between gap-3 pt-1">
                        <span className="text-[11px] text-amber-700 font-medium">
                          等待批准 · {ag?.name || 'Agent'} 当前在办公室「审批角」候命
                        </span>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            disabled={submittingId !== null}
                            onClick={() => void handleDecide(ap, 'reject')}
                            className="ao-btn ao-btn-ghost"
                          >
                            {submittingId === `${ap.id}:reject` ? (
                              <SpinnerIcon size={14} />
                            ) : (
                              <CloseIcon size={14} />
                            )}
                            <span>拒绝并拦截</span>
                          </button>
                          <button
                            type="button"
                            disabled={submittingId !== null}
                            onClick={() => void handleDecide(ap, 'approve')}
                            className="ao-btn ao-btn-primary"
                          >
                            {submittingId === `${ap.id}:approve` ? (
                              <SpinnerIcon size={14} />
                            ) : (
                              <CheckIcon size={14} active />
                            )}
                            <span>批准并执行</span>
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </>
        )}

        {governanceViewMode === 'audit' && (
          <div className="space-y-4">
            <div className="ao-surface-card px-4 py-2.5 flex items-center justify-between gap-3">
              <div className="ao-segmented">
                {[
                  ['all', '全部审计'],
                  ['executed', '已执行'],
                  ['rejected', '已拒绝'],
                  ['failed', '失败'],
                ].map(([val, label]) => (
                  <button
                    key={val}
                    type="button"
                    data-active={auditFilter === val}
                    onClick={() => setAuditFilter(val)}
                    className="ao-segmented-item"
                  >
                    {label}
                  </button>
                ))}
              </div>
              <span className="text-xs text-gray-500 ao-tabular">共 {historyList.length} 条历史记录</span>
            </div>

            {historyList.length === 0 ? (
              <div className="ao-surface-card py-14 text-center text-xs text-gray-400">
                暂无已处理的审批审计历史
              </div>
            ) : (
              <div className="space-y-2.5">
                {historyList.map((ap) => {
                  const ag = agentMap.get(ap.agent_id);
                  const ok = ap.status === 'executed' || ap.status === 'approved';
                  return (
                    <div
                      key={ap.id}
                      id={`gov-ap-${ap.id}`}
                      className={`ao-surface-card p-3.5 flex flex-wrap items-center justify-between gap-3 ${
                        focusedApprovalId === ap.id ? 'ring-2 ring-gray-900' : ''
                      }`}
                    >
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10.5px] font-medium ${
                              ok
                                ? 'bg-emerald-100 text-emerald-800'
                                : ap.status === 'rejected'
                                  ? 'bg-gray-200 text-gray-700'
                                  : 'bg-rose-100 text-rose-800'
                            }`}
                          >
                            {ok ? '已批准并执行' : ap.status === 'rejected' ? '已拒绝' : '执行失败'}
                          </span>
                          <span className="text-xs font-semibold text-gray-900">{ap.title}</span>
                          <span className="text-[11px] text-gray-500">
                            @{ag?.name || ap.agent_id} · ${ap.estimated_cost.toFixed(2)}
                          </span>
                        </div>
                        <p className="text-[11px] text-gray-600 truncate">{ap.summary}</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => void jumpToRoomMessage(ap.room_id, ap.message_id)}
                        className="ao-btn ao-btn-ghost !h-7 px-2.5 text-[11px] shrink-0"
                      >
                        <span>回看对话</span>
                        <ArrowRightIcon size={11} />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {governanceViewMode === 'quotas' && (
          <div className="ao-surface-card overflow-hidden">
            <div className="px-4 py-3 border-b border-[var(--ao-border-subtle)] flex items-center justify-between">
              <span className="text-xs font-semibold text-gray-900">
                Powertools · 成员配额监控与预算基线
              </span>
              <span className="text-[11px] text-gray-500 ao-tabular">
                总上限 ${agents.reduce((s, a) => s + a.quota_limit, 0).toFixed(0)} · 已消耗 $
                {agents.reduce((s, a) => s + a.quota_used, 0).toFixed(2)}
              </span>
            </div>
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-[var(--ao-border-subtle)] bg-black/[0.02] text-[11px] text-gray-500">
                  <th className="py-2.5 px-4 font-semibold">成员</th>
                  <th className="py-2.5 px-3 font-semibold">已用额度</th>
                  <th className="py-2.5 px-3 font-semibold">剩余可用</th>
                  <th className="py-2.5 px-3 font-semibold">配额上限 ($)</th>
                  <th className="py-2.5 px-3 font-semibold">水位</th>
                  <th className="py-2.5 px-4 font-semibold text-right">操作</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--ao-border-subtle)]">
                {agents.map((ag) => {
                  const remain = Math.max(0, ag.quota_limit - ag.quota_used);
                  const remainPct = Math.max(
                    0,
                    Math.min(100, (remain / Math.max(ag.quota_limit, 0.01)) * 100),
                  );
                  const barCls =
                    remainPct >= 20 ? 'bg-emerald-500' : remainPct >= 10 ? 'bg-amber-500' : 'bg-rose-500';
                  const draftLimit = quotaEdits[ag.id] ?? String(ag.quota_limit);
                  return (
                    <tr key={ag.id}>
                      <td className="py-2.5 px-4">
                        <div className="flex items-center gap-2">
                          <AvatarBadge name={ag.name} color={ag.color} status={ag.status} size="sm" />
                          <div>
                            <div className="font-semibold text-gray-900">{ag.name}</div>
                            <div className="text-[10.5px] text-gray-500">
                              {deptMap.get(ag.department_id)?.name || '成员'}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="py-2.5 px-3 font-mono font-semibold text-gray-900 ao-tabular">
                        ${ag.quota_used.toFixed(2)}
                      </td>
                      <td className="py-2.5 px-3 font-mono font-semibold text-emerald-700 ao-tabular">
                        ${remain.toFixed(2)}
                      </td>
                      <td className="py-2.5 px-3">
                        <div className="inline-flex items-center gap-1">
                          <input
                            type="number"
                            min="0"
                            step="1"
                            value={draftLimit}
                            onChange={(e) =>
                              setQuotaEdits((p) => ({ ...p, [ag.id]: e.target.value }))
                            }
                            className="w-18 px-2 py-1 text-xs font-mono border border-[var(--ao-border-edge)] rounded-[7px] bg-white"
                          />
                          {quotaEdits[ag.id] !== undefined && (
                            <button
                              type="button"
                              onClick={() => void handleUpdateQuotaLimit(ag.id)}
                              className="h-6 px-2 rounded bg-gray-900 text-white text-[10.5px] cursor-pointer"
                            >
                              保存
                            </button>
                          )}
                        </div>
                      </td>
                      <td className="py-2.5 px-3">
                        <div className="flex items-center gap-2">
                          <div className="w-20 h-1.5 bg-black/[0.07] rounded-full overflow-hidden">
                            <div className={`h-full ${barCls}`} style={{ width: `${remainPct}%` }} />
                          </div>
                          <span className="text-[10.5px] font-mono text-gray-500 ao-tabular">
                            {remainPct.toFixed(0)}%
                          </span>
                        </div>
                      </td>
                      <td className="py-2.5 px-4 text-right">
                        <button
                          type="button"
                          disabled={ag.quota_used <= 0}
                          onClick={() => {
                            void api.resetAgentQuota(ag.id).catch((err) => setError((err as Error).message));
                          }}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-[7px] border border-[var(--ao-border-edge)] text-[11px] text-gray-700 hover:bg-white disabled:opacity-40 cursor-pointer"
                        >
                          <RetryIcon size={11} />
                          <span>清零已用</span>
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {governanceViewMode === 'logs' && (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-sm font-semibold text-gray-900">运行状态与服务器审计日志</h3>
                <p className="text-xs text-gray-500 mt-0.5">
                  仅记录结构化事件（按天轮转保留 7 天，绝不记录 API 密钥或消息正文）
                </p>
              </div>
              <button
                type="button"
                disabled={logsLoading}
                onClick={() => void loadSystemAndLogs()}
                className="ao-btn ao-btn-ghost"
              >
                <RefreshIcon size={13} className={logsLoading ? 'animate-spin' : ''} />
                <span>刷新状态</span>
              </button>
            </div>

            {systemInfo && (
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs">
                {[
                  ['版本 / Schema', `v${systemInfo.version} (DB v${systemInfo.schemaVersion})`],
                  ['运行时长', formatUptime(systemInfo.uptimeSec)],
                  ['监听地址', `${systemInfo.bindHost}:${systemInfo.port}`],
                  ['成员 / 消息数', `${systemInfo.agentCount} Agent · ${systemInfo.messageCount} 消息`],
                  ['待审批数', `${systemInfo.pendingApprovals} 项`],
                  ['数据库大小', formatBytes(systemInfo.dbSizeBytes)],
                ].map(([k, v]) => (
                  <div key={k} className="ao-kpi-tile p-3.5">
                    <div className="text-[10.5px] font-medium text-gray-500">{k}</div>
                    <div className="text-[13px] font-semibold text-gray-900 mt-1 truncate ao-tabular">
                      {v}
                    </div>
                  </div>
                ))}
              </div>
            )}

            <div className="rounded-2xl border border-gray-800 bg-gray-950 text-gray-100 p-3.5 font-mono text-[11px] h-[420px] overflow-y-auto space-y-1">
              {logs.length === 0 ? (
                <div className="text-gray-500">暂无服务器事件日志</div>
              ) : (
                logs
                  .slice()
                  .reverse()
                  .map((entry, idx) => (
                    <div key={idx} className="flex items-start gap-2 leading-relaxed">
                      <span className="text-gray-500 shrink-0">{entry.ts.slice(11, 19)}</span>
                      <span
                        className={`shrink-0 uppercase ${
                          entry.level === 'warn'
                            ? 'text-amber-400'
                            : entry.level === 'error'
                              ? 'text-rose-400'
                              : 'text-emerald-400'
                        }`}
                      >
                        {entry.level}
                      </span>
                      <span className="text-sky-300 shrink-0">{entry.event}</span>
                      {entry.meta && (
                        <span className="text-gray-400 break-all">{JSON.stringify(entry.meta)}</span>
                      )}
                    </div>
                  ))
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
