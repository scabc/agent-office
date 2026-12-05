import React, { useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { api } from '../api/client';
import { preloadAgentInspectorDrawer } from '../lazyViews';
import { useOfficeStore } from '../store/useOfficeStore';
import { AvatarBadge } from './AvatarBadge';
import {
  CheckIcon,
  CloseIcon,
  CpuIcon,
  DepartmentIcon,
  EditIcon,
  GlobeIcon,
  MeetingRoomIcon,
  PlugIcon,
  PlusIcon,
  RoomIcon,
  SparkleIcon,
  TerminalIcon,
  TrashIcon,
} from './icons';

const ADAPTER_BADGE: Record<string, { label: string; icon: React.ReactNode }> = {
  local_cli: { label: 'CLI', icon: <TerminalIcon size={10} /> },
  openai_compat: { label: 'API', icon: <CpuIcon size={10} /> },
  anthropic: { label: 'Claude', icon: <CpuIcon size={10} /> },
  gemini: { label: 'Gemini', icon: <CpuIcon size={10} /> },
  webhook: { label: 'Bot', icon: <GlobeIcon size={10} /> },
  mcp: { label: 'MCP', icon: <PlugIcon size={10} /> },
  mock: { label: 'Mock', icon: <SparkleIcon size={10} /> },
};

const STATUS_LABEL: Record<string, string> = {
  idle: '空闲',
  thinking: '思考中',
  working: '干活中',
  waiting_approval: '等批准',
  offline: '离线',
};

const DEPT_COLORS = ['#E86F51', '#4A6CF7', '#16A37A', '#9333EA', '#0EA5E9', '#D97706'];

export const Sidebar: React.FC = React.memo(() => {
  const {
    rooms,
    activeRoomId,
    departments,
    agents,
    selectedAgentId,
    sidebarCollapsed,
    switchRoom,
    selectAgent,
    appendMentionToComposer,
    setError,
  } = useOfficeStore(
    useShallow((s) => ({
      rooms: s.rooms,
      activeRoomId: s.activeRoomId,
      departments: s.departments,
      agents: s.agents,
      selectedAgentId: s.selectedAgentId,
      sidebarCollapsed: s.sidebarCollapsed,
      switchRoom: s.switchRoom,
      selectAgent: s.selectAgent,
      appendMentionToComposer: s.appendMentionToComposer,
      setError: s.setError,
    })),
  );

  const [addingDept, setAddingDept] = useState(false);
  const [deptName, setDeptName] = useState('');
  const [deptColor, setDeptColor] = useState(DEPT_COLORS[3]);
  const [editingDeptId, setEditingDeptId] = useState<string | null>(null);
  const [editDeptName, setEditDeptName] = useState('');
  const [editDeptColor, setEditDeptColor] = useState(DEPT_COLORS[0]);
  const [addingMeeting, setAddingMeeting] = useState(false);
  const [meetingTopic, setMeetingTopic] = useState('');

  if (sidebarCollapsed) return null;

  const visibleRooms = rooms.filter((r) => r.status !== 'archived' || r.id === activeRoomId);

  const handleCreateMeeting = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!meetingTopic.trim()) return;
    try {
      const onlineIds = agents.filter((a) => a.status !== 'offline').map((a) => a.id);
      const res = await api.createRoom({
        topic: meetingTopic.trim(),
        memberAgentIds: onlineIds,
      });
      setMeetingTopic('');
      setAddingMeeting(false);
      await switchRoom(res.room.id);
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const handleSaveDept = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingDeptId || !editDeptName.trim()) return;
    try {
      await api.updateDepartment(editingDeptId, {
        name: editDeptName.trim(),
        color: editDeptColor,
      });
      setEditingDeptId(null);
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const handleDeleteDept = async (deptId: string, count: number) => {
    if (count > 0) {
      setError('请先将部门成员移至其他部门或移除后再删除部门');
      return;
    }
    try {
      await api.deleteDepartment(deptId);
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const handleCreateDept = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!deptName.trim()) return;
    try {
      await api.createDepartment({ name: deptName.trim(), color: deptColor });
      setDeptName('');
      setAddingDept(false);
    } catch (err) {
      setError((err as Error).message);
    }
  };

  return (
    <aside className="ao-sidebar w-[248px] shrink-0 flex flex-col h-full select-none">
      {/* Rooms & Breakout Meeting Rooms */}
      <div className="px-3 py-2.5 border-b border-[var(--ao-border-subtle)] space-y-1.5">
        <div className="flex items-center justify-between px-1">
          <span className="text-[10.5px] font-semibold text-gray-500 uppercase tracking-[0.04em]">
            房间与会议室
          </span>
          <button
            type="button"
            onClick={() => setAddingMeeting((v) => !v)}
            title="新建专题会议室"
            className="w-6 h-6 inline-flex items-center justify-center rounded-[6px] text-gray-400 hover:text-gray-900 hover:bg-[var(--ao-hover-wash)] transition-colors cursor-pointer"
          >
            <PlusIcon size={14} />
          </button>
        </div>

        {addingMeeting && (
          <form onSubmit={handleCreateMeeting} className="mb-1 flex items-center gap-1">
            <input
              type="text"
              value={meetingTopic}
              onChange={(e) => setMeetingTopic(e.target.value)}
              placeholder="输入会议主题…"
              className="flex-1 min-w-0 px-2 py-1 text-xs border border-[var(--ao-border-edge)] rounded-[8px] bg-white/80 focus:bg-white focus:outline-none"
              autoFocus
            />
            <button
              type="submit"
              className="px-2.5 py-1 rounded-[8px] bg-sky-600 text-white text-[11px] font-medium cursor-pointer shrink-0"
            >
              开启
            </button>
          </form>
        )}

        <div className="space-y-0.5 max-h-32 overflow-y-auto">
          {visibleRooms.map((r) => {
            const isActive = r.id === activeRoomId;
            return (
              <div key={r.id} className="group flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => void switchRoom(r.id)}
                  className={`flex-1 min-w-0 h-8 flex items-center gap-2 px-2.5 rounded-[10px] text-[12px] text-left transition-all cursor-pointer ${
                    isActive
                      ? 'bg-[#18181B] text-white font-medium shadow-xs'
                      : 'text-gray-700 hover:bg-[var(--ao-hover-wash)]'
                  }`}
                >
                  {r.type === 'main' ? (
                    <RoomIcon size={14} className="opacity-75" active={isActive} />
                  ) : (
                    <MeetingRoomIcon size={14} className={isActive ? 'text-sky-300' : 'text-sky-500'} active={isActive} />
                  )}
                  <span className="truncate">{r.name}</span>
                </button>
              </div>
            );
          })}
        </div>
      </div>

      <div className="px-4 py-2 border-b border-[var(--ao-border-subtle)] flex items-center justify-between">
        <span className="text-[10.5px] font-semibold text-gray-500 uppercase tracking-[0.04em]">
          部门与成员
        </span>
        <button
          type="button"
          onClick={() => setAddingDept((v) => !v)}
          title="新建部门"
          className="w-6 h-6 inline-flex items-center justify-center rounded-[6px] text-gray-400 hover:text-gray-900 hover:bg-[var(--ao-hover-wash)] transition-colors cursor-pointer"
        >
          <DepartmentIcon size={14} />
        </button>
      </div>

      {addingDept && (
        <form onSubmit={handleCreateDept} className="p-3 bg-gray-50/90 border-b border-gray-200/70 space-y-2">
          <input
            type="text"
            value={deptName}
            onChange={(e) => setDeptName(e.target.value)}
            placeholder="输入部门名称（如：产品部）"
            className="w-full px-2.5 py-1.5 text-xs bg-white border border-gray-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-gray-900/10"
            autoFocus
          />
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-1.5">
              {DEPT_COLORS.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setDeptColor(c)}
                  className={`w-4 h-4 rounded-full transition-transform cursor-pointer ${
                    deptColor === c ? 'ring-2 ring-offset-1 ring-gray-800 scale-110' : ''
                  }`}
                  style={{ backgroundColor: c }}
                />
              ))}
            </div>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setAddingDept(false)}
                className="p-1 text-gray-500 hover:text-gray-800 rounded cursor-pointer"
              >
                <CloseIcon size={14} />
              </button>
              <button
                type="submit"
                className="p-1 text-emerald-600 hover:text-emerald-700 rounded cursor-pointer"
              >
                <CheckIcon size={14} />
              </button>
            </div>
          </div>
        </form>
      )}

      <div className="flex-1 overflow-y-auto px-2.5 py-2.5 space-y-3">
        {departments.map((dept) => {
          const deptAgents = agents.filter((a) => a.department_id === dept.id);
          return (
            <div key={dept.id} className="space-y-1">
              <div className="h-6 flex items-center justify-between px-1.5 group">
                <button
                  type="button"
                  onClick={() => appendMentionToComposer(dept.name)}
                  title={`点击在输入框插入 @${dept.name}`}
                  className="flex items-center gap-1.5 text-left cursor-pointer hover:opacity-80 min-w-0"
                >
                  <span
                    className="w-2 h-2 rounded-full shrink-0"
                    style={{ backgroundColor: dept.color }}
                  />
                  <span className="text-[11.5px] font-semibold text-gray-700 truncate">{dept.name}</span>
                  <span className="text-[10.5px] font-medium text-gray-400 ao-tabular px-1.5 py-0.2 rounded-full bg-black/[0.04]">
                    {deptAgents.length}
                  </span>
                </button>
                <div className="opacity-0 group-hover:opacity-100 flex items-center gap-0.5 transition-opacity">
                  <button
                    type="button"
                    onClick={() => appendMentionToComposer(dept.name)}
                    className="text-[10px] px-1.5 py-0.5 rounded-[6px] bg-black/[0.05] text-gray-600 hover:bg-black/[0.09] cursor-pointer"
                  >
                    @部门
                  </button>
                  <button
                    type="button"
                    title="重命名或改色"
                    onClick={() => {
                      setEditingDeptId(dept.id);
                      setEditDeptName(dept.name);
                      setEditDeptColor(dept.color);
                    }}
                    className="p-1 text-gray-400 hover:text-gray-700 rounded cursor-pointer"
                  >
                    <EditIcon size={12} />
                  </button>
                  <button
                    type="button"
                    title="删除部门"
                    onClick={() => void handleDeleteDept(dept.id, deptAgents.length)}
                    className="p-1 text-gray-400 hover:text-rose-600 rounded cursor-pointer"
                  >
                    <TrashIcon size={12} />
                  </button>
                </div>
              </div>

              {editingDeptId === dept.id && (
                <form onSubmit={handleSaveDept} className="mb-2 p-2 rounded-xl bg-gray-50 border border-gray-200 space-y-1.5">
                  <input
                    type="text"
                    value={editDeptName}
                    onChange={(e) => setEditDeptName(e.target.value)}
                    className="w-full px-2 py-1 text-xs bg-white border border-gray-200 rounded-md"
                  />
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-1">
                      {DEPT_COLORS.map((c) => (
                        <button
                          key={c}
                          type="button"
                          onClick={() => setEditDeptColor(c)}
                          className={`w-3.5 h-3.5 rounded-full cursor-pointer ${
                            editDeptColor === c ? 'ring-2 ring-offset-1 ring-gray-800' : ''
                          }`}
                          style={{ backgroundColor: c }}
                        />
                      ))}
                    </div>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => setEditingDeptId(null)}
                        className="p-1 text-gray-400 hover:text-gray-700 cursor-pointer"
                      >
                        <CloseIcon size={12} />
                      </button>
                      <button type="submit" className="p-1 text-emerald-600 hover:text-emerald-700 cursor-pointer">
                        <CheckIcon size={12} />
                      </button>
                    </div>
                  </div>
                </form>
              )}

              {deptAgents.length === 0 ? (
                <div className="px-2.5 py-1.5 text-[11px] text-gray-400 italic">暂无成员</div>
              ) : (
                <div className="space-y-1">
                  {deptAgents.map((agent) => {
                    const isSelected = selectedAgentId === agent.id;
                    const badge = ADAPTER_BADGE[agent.adapter_type] || {
                      label: agent.adapter_type,
                      icon: null,
                    };
                    const pct = Math.max(
                      0,
                      Math.min(100, ((agent.quota_limit - agent.quota_used) / Math.max(agent.quota_limit, 0.01)) * 100),
                    );
                    const barColor =
                      pct > 40 ? 'bg-emerald-500' : pct > 15 ? 'bg-amber-500' : 'bg-rose-500';

                    return (
                      <div
                        key={agent.id}
                        data-agent-row={agent.id}
                        onMouseEnter={preloadAgentInspectorDrawer}
                        onFocus={preloadAgentInspectorDrawer}
                        onClick={() => {
                          preloadAgentInspectorDrawer();
                          selectAgent(isSelected ? null : agent.id);
                        }}
                        className={`group flex items-center gap-2.5 px-2.5 py-2 rounded-[10px] cursor-pointer border transition-all ${
                          isSelected
                            ? 'bg-white/95 border-[var(--ao-border-edge)] shadow-2xs'
                            : 'border-transparent hover:bg-[var(--ao-hover-wash)]'
                        }`}
                      >
                        <AvatarBadge
                          name={agent.name}
                          color={agent.color}
                          status={agent.status}
                          size="sm"
                        />
                        <div className="flex-1 min-w-0 space-y-1">
                          <div className="flex items-center justify-between gap-1.5">
                            <span className="text-[12.5px] font-medium text-gray-900 truncate leading-none">
                              {agent.name}
                            </span>
                            <span
                              className={`inline-flex items-center gap-1 h-4.5 px-1.5 rounded-full text-[10px] font-medium shrink-0 leading-none ${
                                agent.status === 'waiting_approval'
                                  ? 'bg-amber-100/90 text-amber-800'
                                  : agent.status === 'working' || agent.status === 'thinking'
                                    ? 'bg-blue-50 text-blue-700'
                                    : agent.status === 'offline'
                                      ? 'bg-gray-100 text-gray-400'
                                      : 'bg-black/[0.045] text-gray-600'
                              }`}
                            >
                              {STATUS_LABEL[agent.status]}
                            </span>
                          </div>
                          <div
                            className="flex items-center justify-between gap-2"
                            title={`已用 $${agent.quota_used.toFixed(2)} / 上限 $${agent.quota_limit.toFixed(2)}（剩余 ${pct.toFixed(0)}%）`}
                          >
                            <span className="inline-flex items-center gap-1 text-[10px] text-gray-500 leading-none">
                              {badge.icon}
                              <span>{badge.label}</span>
                            </span>
                            <div className="flex items-center gap-1.5 shrink-0">
                              <span className="text-[10px] font-mono text-gray-500 ao-tabular leading-none">
                                ${agent.quota_used.toFixed(1)}/{agent.quota_limit.toFixed(0)}
                              </span>
                              <div className="w-11 h-1 bg-black/[0.07] rounded-full overflow-hidden">
                                <div
                                  className={`h-full ${barColor} transition-all`}
                                  style={{ width: `${pct}%` }}
                                />
                              </div>
                            </div>
                          </div>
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
    </aside>
  );
});
