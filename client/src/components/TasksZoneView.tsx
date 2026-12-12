import React, { useMemo, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import type { TaskItem, TaskPriority, TaskStatus } from '@shared/types';
import { api } from '../api/client';
import { useOfficeStore } from '../store/useOfficeStore';
import { AvatarBadge } from './AvatarBadge';
import {
  ArrowRightIcon,
  CheckIcon,
  ClockIcon,
  CloseIcon,
  PlayIcon,
  PlusIcon,
  RoomIcon,
  StopIcon,
  TaskBoardIcon,
  TrashIcon,
  WarningIcon,
} from './icons';

const COLUMNS: { id: TaskStatus; label: string; dot: string; badgeCls: string }[] = [
  { id: 'todo', label: '待办', dot: 'bg-gray-400', badgeCls: 'bg-gray-100 text-gray-700' },
  { id: 'in_progress', label: '进行中', dot: 'bg-blue-500', badgeCls: 'bg-blue-50 text-blue-700' },
  { id: 'review', label: '待审查', dot: 'bg-amber-500', badgeCls: 'bg-amber-50 text-amber-800' },
  { id: 'done', label: '完成', dot: 'bg-emerald-500', badgeCls: 'bg-emerald-50 text-emerald-700' },
];

const PRIORITY_META: Record<TaskPriority, { label: string; cls: string }> = {
  high: { label: '高优', cls: 'bg-rose-50 text-rose-700 border-rose-200' },
  medium: { label: '常规', cls: 'bg-gray-50 text-gray-600 border-gray-200' },
  low: { label: '低优', cls: 'bg-slate-50 text-slate-500 border-slate-200' },
};

const TaskStreamNotice: React.FC<{ agentId: string; agentName?: string }> = React.memo(
  ({ agentId, agentName }) => {
    const selectedStream = useOfficeStore((s) =>
      Object.values(s.streamingBuffers).find((b) => b.agentId === agentId),
    );
    if (!selectedStream) return null;
    return (
      <div className="rounded-xl bg-blue-50/80 border border-blue-200 p-3 space-y-1">
        <div className="text-[11px] font-semibold text-blue-800 inline-flex items-center gap-1">
          <ClockIcon size={12} />
          <span>{agentName} 正在实时输出…</span>
        </div>
        <p className="text-xs text-blue-950 whitespace-pre-wrap line-clamp-5">
          {selectedStream.text}
        </p>
      </div>
    );
  },
);

export const TasksZoneView: React.FC = () => {
  const {
    tasks,
    agents,
    departments,
    rooms,
    activeRoomId,
    tasksViewMode,
    selectedTaskId,
    sidebarCollapsed,
    setSelectedTaskId,
    jumpToRoomMessage,
    setError,
  } = useOfficeStore(
    useShallow((s) => ({
      tasks: s.tasks,
      agents: s.agents,
      departments: s.departments,
      rooms: s.rooms,
      activeRoomId: s.activeRoomId,
      tasksViewMode: s.tasksViewMode,
      selectedTaskId: s.selectedTaskId,
      sidebarCollapsed: s.sidebarCollapsed,
      setSelectedTaskId: s.setSelectedTaskId,
      jumpToRoomMessage: s.jumpToRoomMessage,
      setError: s.setError,
    })),
  );

  const [newTitle, setNewTitle] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [newAssignee, setNewAssignee] = useState('');
  const [newPriority, setNewPriority] = useState<TaskPriority>('medium');
  const [creating, setCreating] = useState(false);

  const [filterAgent, setFilterAgent] = useState<string>('all');
  const [filterDept, setFilterDept] = useState<string>('all');
  const [filterPriority, setFilterPriority] = useState<string>('all');
  const [handoffs, setHandoffs] = useState<Record<string, { target: string; note: string }>>({});
  const [reviewNotes, setReviewNotes] = useState<Record<string, string>>({});
  const [busyTaskId, setBusyTaskId] = useState<string | null>(null);

  const agentMap = useMemo(() => new Map(agents.map((a) => [a.id, a])), [agents]);
  const deptMap = useMemo(() => new Map(departments.map((d) => [d.id, d])), [departments]);
  const roomMap = useMemo(() => new Map(rooms.map((r) => [r.id, r])), [rooms]);

  const filteredTasks = useMemo(() => {
    return tasks.filter((t) => {
      if (filterAgent !== 'all' && t.assignee_agent_id !== filterAgent) return false;
      if (filterDept !== 'all' && t.department_id !== filterDept) return false;
      if (filterPriority !== 'all' && t.priority !== filterPriority) return false;
      return true;
    });
  }, [tasks, filterAgent, filterDept, filterPriority]);

  const selectedTask: TaskItem | undefined = tasks.find((t) => t.id === selectedTaskId);
  const selectedAssignee = selectedTask?.assignee_agent_id
    ? agentMap.get(selectedTask.assignee_agent_id)
    : undefined;
  const selectedDept = selectedTask?.department_id
    ? deptMap.get(selectedTask.department_id)
    : selectedAssignee
      ? deptMap.get(selectedAssignee.department_id)
      : undefined;
  const selectedRoom = selectedTask ? roomMap.get(selectedTask.room_id) : undefined;

  const handleCreateTask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim()) return;
    setCreating(true);
    try {
      const ag = newAssignee ? agentMap.get(newAssignee) : undefined;
      const res = await api.createTask({
        room_id: activeRoomId,
        title: newTitle.trim(),
        description: newDesc.trim() || undefined,
        priority: newPriority,
        assignee_agent_id: ag?.id ?? null,
        department_id: ag?.department_id ?? null,
      });
      setNewTitle('');
      setNewDesc('');
      setNewAssignee('');
      setSelectedTaskId(res.task.id);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setCreating(false);
    }
  };

  const handleDispatch = async (task: TaskItem) => {
    setBusyTaskId(task.id);
    try {
      await api.dispatchTask(task.id);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusyTaskId(null);
    }
  };

  const handleUpdateTask = async (id: string, patch: Parameters<typeof api.updateTask>[1]) => {
    setBusyTaskId(id);
    try {
      await api.updateTask(id, patch);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusyTaskId(null);
    }
  };

  const handleReview = async (task: TaskItem, decision: 'accept' | 'revise') => {
    if (!task.receipt_message_id) return;
    setBusyTaskId(task.id);
    try {
      await api.reviewTask(task.id, { receiptId: task.receipt_message_id, decision, note: reviewNotes[task.id] });
      setReviewNotes((prev) => ({ ...prev, [task.id]: '' }));
    } catch (err) { setError((err as Error).message); }
    finally { setBusyTaskId(null); }
  };

  const handleHandoff = async (task: TaskItem) => {
    const form = handoffs[task.id];
    if (!task.assignee_agent_id || !form?.target || !form.note.trim()) return;
    setBusyTaskId(task.id);
    try {
      await api.handoffTask(task.id, { fromAgent: task.assignee_agent_id, toAgent: form.target, note: form.note });
      setHandoffs((prev) => ({ ...prev, [task.id]: { target: '', note: '' } }));
    } catch (err) { setError((err as Error).message); }
    finally { setBusyTaskId(null); }
  };
  const handleDeleteTask = async (id: string) => {
    setBusyTaskId(id);
    try {
      await api.deleteTask(id);
      if (selectedTaskId === id) setSelectedTaskId(null);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusyTaskId(null);
    }
  };

  return (
    <div className="flex-1 flex min-w-0 h-full overflow-hidden">
      {/* Zone 2 Context Column: Create + Plan Filters */}
      {!sidebarCollapsed && (
        <aside className="ao-context-col w-[248px] shrink-0 flex flex-col h-full select-none">
          <div className="p-3.5 border-b border-[var(--ao-border-subtle)] space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-[10.5px] font-semibold text-gray-500 uppercase tracking-[0.04em]">
                规划新建任务
              </span>
              <span className="text-[10.5px] text-gray-400 ao-tabular">{tasks.length} 项</span>
            </div>
            <form onSubmit={handleCreateTask} className="space-y-2">
              <input
                type="text"
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                placeholder="任务标题（或聊天发 /task）"
                className="w-full px-2.5 py-1.5 text-xs bg-white/90 border border-[var(--ao-border-edge)] rounded-[9px] focus:outline-none focus:ring-2 focus:ring-gray-900/10"
              />
              <textarea
                rows={2}
                value={newDesc}
                onChange={(e) => setNewDesc(e.target.value)}
                placeholder="补充执行验收说明（可选）…"
                className="w-full px-2.5 py-1.5 text-xs bg-white/90 border border-[var(--ao-border-edge)] rounded-[9px] resize-none focus:outline-none focus:ring-2 focus:ring-gray-900/10"
              />
              <div className="grid grid-cols-2 gap-1.5">
                <select
                  value={newAssignee}
                  onChange={(e) => setNewAssignee(e.target.value)}
                  className="px-2 py-1 text-[11px] border border-[var(--ao-border-edge)] rounded-[8px] bg-white"
                >
                  <option value="">待分配</option>
                  {agents.map((a) => (
                    <option key={a.id} value={a.id}>
                      @{a.name}
                    </option>
                  ))}
                </select>
                <select
                  value={newPriority}
                  onChange={(e) => setNewPriority(e.target.value as TaskPriority)}
                  className="px-2 py-1 text-[11px] border border-[var(--ao-border-edge)] rounded-[8px] bg-white"
                >
                  <option value="high">高优先级</option>
                  <option value="medium">常规</option>
                  <option value="low">低优先级</option>
                </select>
              </div>
              <button
                type="submit"
                disabled={creating || !newTitle.trim()}
                className="ao-btn ao-btn-primary w-full"
              >
                <PlusIcon size={13} />
                <span>加入待办队列</span>
              </button>
            </form>
          </div>

          {/* Filters */}
          <div className="p-3.5 space-y-3 overflow-y-auto flex-1">
            <div className="text-[10.5px] font-semibold text-gray-500 uppercase tracking-[0.04em]">
              看板筛选
            </div>
            <div>
              <label className="block text-[11px] text-gray-500 mb-1">负责人</label>
              <select
                value={filterAgent}
                onChange={(e) => setFilterAgent(e.target.value)}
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
            <div>
              <label className="block text-[11px] text-gray-500 mb-1">部门</label>
              <select
                value={filterDept}
                onChange={(e) => setFilterDept(e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs border border-[var(--ao-border-edge)] rounded-[9px] bg-white"
              >
                <option value="all">全部部门</option>
                {departments.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[11px] text-gray-500 mb-1">优先级</label>
              <select
                value={filterPriority}
                onChange={(e) => setFilterPriority(e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs border border-[var(--ao-border-edge)] rounded-[9px] bg-white"
              >
                <option value="all">全部优先级</option>
                <option value="high">高优</option>
                <option value="medium">常规</option>
                <option value="low">低优</option>
              </select>
            </div>

            <div className="ao-kpi-tile p-3 space-y-1.5 text-[11px] text-gray-600">
              <div className="font-semibold text-gray-800">规划 / 执行分离（Vibe Kanban）</div>
              <p className="leading-relaxed text-gray-500">
                左侧看板用于拆解与排序任务；点击任意卡片在右侧「执行上下文」直接派单给 Agent 并一键跳转关联房间讨论。
              </p>
            </div>
          </div>
        </aside>
      )}

      {/* Main Plan Stage + Right Execute Context Panel */}
      <div className="flex-1 flex min-w-0 h-full overflow-hidden bg-[var(--ao-shell-bg)]">
        <div className="flex-1 min-w-0 overflow-auto p-5">
          {tasksViewMode === 'board' ? (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3.5 min-h-full items-start">
              {COLUMNS.map((col) => {
                const colTasks = filteredTasks.filter((t) => t.status === col.id);
                return (
                  <div
                    key={col.id}
                    className="ao-surface-card p-3 flex flex-col gap-2.5 min-h-[260px]"
                  >
                    <div className="flex items-center justify-between px-1 pb-1 border-b border-[var(--ao-border-subtle)]">
                      <div className="flex items-center gap-2">
                        <span className={`w-2 h-2 rounded-full ${col.dot}`} />
                        <span className="text-xs font-semibold text-gray-900">{col.label}</span>
                      </div>
                      <span className="px-1.5 py-0.5 rounded-full text-[10.5px] font-semibold bg-black/[0.05] text-gray-600 ao-tabular">
                        {colTasks.length}
                      </span>
                    </div>

                    {colTasks.length === 0 ? (
                      <div className="py-10 text-center text-[11px] text-gray-400">
                        暂无{col.label}任务
                      </div>
                    ) : (
                      <div className="space-y-2">
                        {colTasks.map((task) => {
                          const owner = task.assignee_agent_id
                            ? agentMap.get(task.assignee_agent_id)
                            : undefined;
                          const dept = task.department_id
                            ? deptMap.get(task.department_id)
                            : owner
                              ? deptMap.get(owner.department_id)
                              : undefined;
                          const room = roomMap.get(task.room_id);
                          const isSelected = selectedTaskId === task.id;
                          const pri = PRIORITY_META[task.priority];

                          return (
                            <div
                              key={task.id}
                              data-task-card={task.id}
                              onClick={() => setSelectedTaskId(task.id)}
                              className={`p-3 rounded-[12px] border bg-white/95 cursor-pointer transition-all space-y-2 ${
                                isSelected
                                  ? 'border-gray-900 ring-1 ring-gray-900 shadow-sm'
                                  : 'border-[var(--ao-border-edge)] hover:border-gray-400'
                              }`}
                            >
                              <div className="flex items-start justify-between gap-2">
                                <span
                                  className={`text-xs font-semibold leading-snug ${
                                    task.status === 'done' ? 'line-through text-gray-400' : 'text-gray-900'
                                  }`}
                                >
                                  {task.title}
                                </span>
                                {task.active_run_id && (
                                  <span
                                    title="执行中"
                                    className="w-2 h-2 rounded-full bg-blue-500 animate-pulse shrink-0 mt-1"
                                  />
                                )}
                              </div>

                              {task.description && task.description !== task.title && (
                                <p className="text-[11px] text-gray-500 line-clamp-2 leading-relaxed">
                                  {task.description}
                                </p>
                              )}

                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className={`text-[10px] px-1.5 py-0.5 rounded border ${pri.cls}`}>
                                  {pri.label}
                                </span>
                                {owner && (
                                  <span className="inline-flex items-center gap-1 text-[10px] px-1.5 py-0.5 rounded bg-black/[0.045] text-gray-800 font-medium">
                                    <span
                                      className="w-1.5 h-1.5 rounded-full"
                                      style={{ backgroundColor: owner.color }}
                                    />
                                    @{owner.name}
                                  </span>
                                )}
                                {dept && (
                                  <span
                                    className="text-[10px] px-1.5 py-0.5 rounded font-medium"
                                    style={{ backgroundColor: `${dept.color}18`, color: dept.color }}
                                  >
                                    {dept.name}
                                  </span>
                                )}
                              </div>

                              <div className="pt-1 border-t border-black/[0.05] flex items-center justify-between text-[10.5px] text-gray-500">
                                <span className="inline-flex items-center gap-1 truncate">
                                  <RoomIcon size={11} />
                                  <span className="truncate">{room?.name || '主办公室'}</span>
                                </span>
                                {task.status !== 'done' && (!task.acceptance || task.status === 'todo') && (!task.acceptance || task.status === 'todo') && !task.active_run_id && (
                                  <button
                                    type="button"
                                    disabled={busyTaskId === task.id}
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      void handleDispatch(task);
                                    }}
                                    className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-indigo-50 hover:bg-indigo-100 text-indigo-700 font-medium cursor-pointer shrink-0"
                                  >
                                    <PlayIcon size={10} />
                                    <span>派单</span>
                                  </button>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="ao-surface-card overflow-hidden">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-[var(--ao-border-subtle)] bg-black/[0.02] text-[11px] text-gray-500">
                    <th className="py-2.5 px-4 font-semibold">任务标题</th>
                    <th className="py-2.5 px-3 font-semibold">阶段</th>
                    <th className="py-2.5 px-3 font-semibold">优先级</th>
                    <th className="py-2.5 px-3 font-semibold">负责成员 / 部门</th>
                    <th className="py-2.5 px-3 font-semibold">关联房间</th>
                    <th className="py-2.5 px-4 font-semibold text-right">操作</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--ao-border-subtle)]">
                  {filteredTasks.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-12 text-center text-gray-400">
                        暂无符合条件的任务
                      </td>
                    </tr>
                  ) : (
                    filteredTasks.map((task) => {
                      const col = COLUMNS.find((c) => c.id === task.status)!;
                      const owner = task.assignee_agent_id ? agentMap.get(task.assignee_agent_id) : undefined;
                      const dept = task.department_id ? deptMap.get(task.department_id) : undefined;
                      const room = roomMap.get(task.room_id);
                      const pri = PRIORITY_META[task.priority];
                      return (
                        <tr
                          key={task.id}
                          onClick={() => setSelectedTaskId(task.id)}
                          className={`hover:bg-[var(--ao-hover-wash)] cursor-pointer ${
                            selectedTaskId === task.id ? 'bg-indigo-50/40' : ''
                          }`}
                        >
                          <td className="py-2.5 px-4 font-medium text-gray-900">
                            <div className="flex items-center gap-2">
                              {task.active_run_id && (
                                <span className="w-1.5 h-1.5 rounded-full bg-blue-500 animate-pulse" />
                              )}
                              <span>{task.title}</span>
                            </div>
                          </td>
                          <td className="py-2.5 px-3">
                            <span className={`px-2 py-0.5 rounded-full text-[10.5px] font-medium ${col.badgeCls}`}>
                              {col.label}
                            </span>
                          </td>
                          <td className="py-2.5 px-3">
                            <span className={`px-1.5 py-0.5 rounded border text-[10.5px] ${pri.cls}`}>
                              {pri.label}
                            </span>
                          </td>
                          <td className="py-2.5 px-3 text-gray-600">
                            {owner ? `@${owner.name}` : '待认领'}
                            {dept ? ` · ${dept.name}` : ''}
                          </td>
                          <td className="py-2.5 px-3 text-gray-500">{room?.name || '主办公室'}</td>
                          <td className="py-2.5 px-4 text-right">
                            {task.status !== 'done' && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  void handleDispatch(task);
                                }}
                                className="text-[11px] font-medium text-indigo-600 hover:underline cursor-pointer"
                              >
                                派单执行
                              </button>
                            )}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Execute Layer: Right Execution Context Panel */}
        {selectedTask && (
          <aside
            data-testid="task-exec-panel"
            className="ao-surface-drawer ao-enter-drawer w-[360px] shrink-0 m-3 ml-0 flex flex-col overflow-hidden"
          >
            <div className="px-4 py-3 border-b border-[var(--ao-border-subtle)] flex items-center justify-between">
              <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-gray-900">
                <TaskBoardIcon size={15} className="text-indigo-600" />
                <span>执行上下文 (Execute Layer)</span>
              </div>
              <button
                type="button"
                onClick={() => setSelectedTaskId(null)}
                className="w-7 h-7 rounded-[8px] inline-flex items-center justify-center text-gray-400 hover:text-gray-800 hover:bg-[var(--ao-hover-wash)] cursor-pointer"
              >
                <CloseIcon size={15} />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-4 space-y-4">
              <div>
                <div className="text-[10.5px] text-gray-400 font-mono mb-1">#{selectedTask.id}</div>
                <h3 className="text-sm font-semibold text-gray-900 leading-snug">
                  {selectedTask.title}
                </h3>
                {selectedTask.description && (
                  <p className="text-xs text-gray-600 mt-1.5 leading-relaxed whitespace-pre-wrap">
                    {selectedTask.description}
                  </p>
                )}
              </div>

              {selectedTask.acceptance && <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs space-y-2">
                <h4 className="font-semibold">验收条件</h4>
                <p className="whitespace-pre-wrap break-words">{selectedTask.acceptance}</p>
                {selectedTask.waiting_for && <p className="text-amber-900">待补充：{selectedTask.waiting_for}</p>}
                {selectedTask.revision_feedback && <p>本轮返工：{selectedTask.revision_feedback}</p>}
              </div>}
              {/* Phase Selector */}
              {!selectedTask.acceptance && <div className="space-y-1.5">
                <label className="block text-[11px] font-medium text-gray-500">阶段状态</label>
                <div className="grid grid-cols-4 gap-1 ao-segmented !h-auto p-1">
                  {COLUMNS.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      data-active={selectedTask.status === c.id}
                      onClick={() => void handleUpdateTask(selectedTask.id, { status: c.id })}
                      className="ao-segmented-item !h-7 !px-1 text-[11px]"
                    >
                      {c.label}
                    </button>
                  ))}
                </div>
              </div>}

              {selectedTask.handoff_note && <p className="rounded-lg bg-blue-50 p-3 text-xs">交接事项：{selectedTask.handoff_note}</p>}
              {selectedTask.acceptance && selectedTask.assignee_agent_id && selectedTask.status === 'todo' &&
                <details className="rounded-lg border border-gray-200 p-3 text-xs space-y-2">
                  <summary className="cursor-pointer font-semibold">把这一步交给另一位</summary>
                  <select className="ao-input w-full" aria-label="下一位负责人"
                    value={handoffs[selectedTask.id]?.target || ''}
                    onChange={(e) => setHandoffs((prev) => ({ ...prev, [selectedTask.id]: { target: e.target.value, note: prev[selectedTask.id]?.note || '' } }))}>
                    <option value="">选择下一位负责人</option>
                    {agents.filter((a) => a.id !== selectedTask.assignee_agent_id && a.status !== 'offline' &&
                      (selectedRoom?.type !== 'meeting' || selectedRoom.member_agent_ids?.includes(a.id)))
                      .map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
                  </select>
                  <textarea className="ao-input w-full" aria-label="还需要做什么" placeholder="还需要做什么？" maxLength={2000}
                    value={handoffs[selectedTask.id]?.note || ''}
                    onChange={(e) => setHandoffs((prev) => ({ ...prev, [selectedTask.id]: { target: prev[selectedTask.id]?.target || '', note: e.target.value } }))}/>
                  <button type="button" className="ao-btn ao-btn-ghost" disabled={busyTaskId === selectedTask.id ||
                    !handoffs[selectedTask.id]?.target || !handoffs[selectedTask.id]?.note.trim()}
                    onClick={() => void handleHandoff(selectedTask)}>确认交接，不自动运行</button>
                </details>}
              {/* Owner & Department Assignment */}
              <div className="ao-kpi-tile p-3 space-y-2.5">
                <div className="text-[11px] font-medium text-gray-500">执行负责人</div>
                {selectedAssignee ? (
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <AvatarBadge
                        name={selectedAssignee.name}
                        color={selectedAssignee.color}
                        status={selectedAssignee.status}
                        size="sm"
                      />
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-gray-900 truncate">
                          {selectedAssignee.name}
                        </div>
                        <div className="text-[10.5px] text-gray-500">
                          {selectedDept?.name || '成员'} · 状态：{selectedAssignee.status}
                        </div>
                      </div>
                    </div>
                    {(selectedAssignee.status === 'thinking' || selectedAssignee.status === 'working') && (
                      <button
                        type="button"
                        onClick={() => {
                          void api.abortAgentTurn(selectedAssignee.id).catch((err) => setError((err as Error).message));
                        }}
                        className="ao-btn !h-7 px-2 bg-rose-50 border border-rose-200 text-rose-700 text-[11px]"
                      >
                        <StopIcon size={11} />
                        <span>中断</span>
                      </button>
                    )}
                  </div>
                ) : (
                  <div className="text-xs text-gray-400">尚未指定执行人</div>
                )}

                <select
                  disabled={Boolean(selectedTask.acceptance && selectedTask.assignee_agent_id)}
                  value={selectedTask.assignee_agent_id || ''}
                  onChange={(e) => {
                    const aid = e.target.value || null;
                    const ag = aid ? agentMap.get(aid) : undefined;
                    void handleUpdateTask(selectedTask.id, {
                      assignee_agent_id: aid,
                      department_id: ag?.department_id ?? selectedTask.department_id,
                    });
                  }}
                  className="w-full px-2.5 py-1.5 text-xs border border-[var(--ao-border-edge)] rounded-[8px] bg-white"
                >
                  <option value="">切换指派负责人…</option>
                  {agents.map((a) => (
                    <option key={a.id} value={a.id}>
                      @{a.name} ({deptMap.get(a.department_id)?.name || '成员'})
                    </option>
                  ))}
                </select>
              </div>

              {/* Live Streaming / Error / Deliverable */}
              {selectedAssignee && (
                <TaskStreamNotice agentId={selectedAssignee.id} agentName={selectedAssignee.name} />
              )}

              {selectedTask.last_error && (
                <div className="rounded-xl bg-rose-50 border border-rose-200 p-3 text-xs text-rose-800 flex items-start gap-2">
                  <WarningIcon size={14} className="text-rose-600 mt-0.5" />
                  <span>{selectedTask.last_error}</span>
                </div>
              )}

              {selectedTask.deliverable_summary && (
                <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-3 space-y-1">
                  <div className="text-[11px] font-semibold text-emerald-800 inline-flex items-center gap-1">
                    <CheckIcon size={12} active />
                    <span>{selectedTask.acceptance ? selectedTask.status === 'todo' ? '上一版交付' : 'Agent 提交的证据' : '最新交付摘要'}</span>
                  </div>
                  <p className="text-xs text-emerald-950 leading-relaxed whitespace-pre-wrap">
                    {selectedTask.deliverable_summary}
                  </p>
                </div>
              )}

              {selectedTask.receipt_message_id && <button type="button" className="ao-btn ao-btn-ghost w-full"
                onClick={() => void jumpToRoomMessage(selectedTask.room_id, selectedTask.receipt_message_id)}>查看 agent 原始回执</button>}
              {selectedTask.acceptance && selectedTask.status === 'review' && selectedTask.receipt_message_id && (
                <div className="space-y-2 rounded-lg border border-gray-200 p-3">
                  <label className="block text-xs" htmlFor="commission-note">不通过时，指定只改什么</label>
                  <textarea id="commission-note" className="ao-input w-full" rows={3} maxLength={2000}
                    value={reviewNotes[selectedTask.id] || ''}
                    onChange={(e) => setReviewNotes((prev) => ({ ...prev, [selectedTask.id]: e.target.value }))}/>
                  <div className="flex gap-2">
                    <button type="button" className="ao-btn ao-btn-primary" disabled={busyTaskId === selectedTask.id} onClick={() => void handleReview(selectedTask, 'accept')}>验收通过</button>
                    <button type="button" className="ao-btn ao-btn-ghost" disabled={busyTaskId === selectedTask.id || !reviewNotes[selectedTask.id]?.trim()} onClick={() => void handleReview(selectedTask, 'revise')}>退回修改</button>
                  </div>
                </div>)}
              {/* Room / Discussion Link */}
              <div className="ao-kpi-tile p-3 space-y-2">
                <div className="text-[11px] font-medium text-gray-500">关联协作房间</div>
                <div className="text-xs font-semibold text-gray-900">
                  {selectedRoom?.name || '主办公室'}
                </div>
                <button
                  type="button"
                  onClick={() =>
                    void jumpToRoomMessage(selectedTask.room_id, selectedTask.source_message_id)
                  }
                  className="ao-btn ao-btn-ghost w-full"
                >
                  <RoomIcon size={13} />
                  <span>跳转到关联房间讨论</span>
                  <ArrowRightIcon size={13} />
                </button>
              </div>
            </div>

            <div className="p-3.5 border-t border-[var(--ao-border-subtle)] bg-black/[0.02] flex items-center gap-2">
              {selectedTask.status !== 'done' && (!selectedTask.acceptance || selectedTask.status === 'todo' || selectedTask.active_run_id) && (
                <button
                  type="button"
                  disabled={Boolean(selectedTask.active_run_id) || busyTaskId === selectedTask.id}
                  onClick={() => void handleDispatch(selectedTask)}
                  className="ao-btn ao-btn-primary flex-1"
                >
                  <PlayIcon size={12} />
                  <span>{selectedTask.active_run_id ? '运行中…' : '立即派单执行'}</span>
                </button>
              )}
              <button
                type="button"
                disabled={busyTaskId === selectedTask.id}
                onClick={() => void handleDeleteTask(selectedTask.id)}
                className="ao-btn ao-btn-ghost border-rose-200 text-rose-600 hover:bg-rose-50"
              >
                <TrashIcon size={14} />
                <span>删除</span>
              </button>
            </div>
          </aside>
        )}
      </div>
    </div>
  );
};
