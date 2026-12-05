import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import type { Message } from '@shared/types';
import { api } from '../api/client';
import { useOfficeStore } from '../store/useOfficeStore';
import {
  ApprovalsIcon,
  CloseIcon,
  GridIcon,
  MeetingRoomIcon,
  MemberIcon,
  MemoryIcon,
  RoomIcon,
  SearchIcon,
  SettingsIcon,
  StudioAddIcon,
  TaskBoardIcon,
} from './icons';

interface SearchResultItem {
  id: string;
  zoneLabel: string;
  title: string;
  subtitle: string;
  Icon: React.FC<{ size?: number; active?: boolean; className?: string }>;
  onSelect: () => void;
}

export const GlobalSearchModal: React.FC = () => {
  const {
    searchOpen,
    setSearchOpen,
    rooms,
    agents,
    departments,
    tasks,
    approvals,
    memories,
    switchRoom,
    setViewMode,
    selectAgent,
    openTaskInBoard,
    openApprovalInGovernance,
    openAgentStudio,
    openMemoryAssets,
    setShowSettings,
    setShowIconSheet,
    jumpToRoomMessage,
  } = useOfficeStore(
    useShallow((s) => ({
      searchOpen: s.searchOpen,
      setSearchOpen: s.setSearchOpen,
      rooms: s.rooms,
      agents: s.agents,
      departments: s.departments,
      tasks: s.tasks,
      approvals: s.approvals,
      memories: s.memories,
      switchRoom: s.switchRoom,
      setViewMode: s.setViewMode,
      selectAgent: s.selectAgent,
      openTaskInBoard: s.openTaskInBoard,
      openApprovalInGovernance: s.openApprovalInGovernance,
      openAgentStudio: s.openAgentStudio,
      openMemoryAssets: s.openMemoryAssets,
      setShowSettings: s.setShowSettings,
      setShowIconSheet: s.setShowIconSheet,
      jumpToRoomMessage: s.jumpToRoomMessage,
    })),
  );

  const [query, setQuery] = useState('');
  const [activeIdx, setActiveIdx] = useState(0);
  const [remoteMessages, setRemoteMessages] = useState<Message[]>([]);
  const [searchingMsgs, setSearchingMsgs] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (searchOpen) {
      setQuery('');
      setActiveIdx(0);
      setRemoteMessages([]);
      setTimeout(() => inputRef.current?.focus(), 20);
    }
  }, [searchOpen]);

  useEffect(() => {
    const q = query.trim();
    if (!searchOpen || q.length < 1) {
      setRemoteMessages([]);
      setSearchingMsgs(false);
      return;
    }
    let cancelled = false;
    setSearchingMsgs(true);
    const timer = setTimeout(() => {
      void api
        .listMessagesPage({ room_id: 'all', q, limit: 12 })
        .then((res) => {
          if (!cancelled) setRemoteMessages(res.messages);
        })
        .catch(() => {
          if (!cancelled) setRemoteMessages([]);
        })
        .finally(() => {
          if (!cancelled) setSearchingMsgs(false);
        });
    }, 140);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [searchOpen, query]);

  const deptMap = useMemo(() => new Map(departments.map((d) => [d.id, d.name])), [departments]);
  const roomMap = useMemo(() => new Map(rooms.map((r) => [r.id, r.name])), [rooms]);
  const agentMap = useMemo(() => new Map(agents.map((a) => [a.id, a.name])), [agents]);

  const results = useMemo<SearchResultItem[]>(() => {
    const q = query.trim().toLowerCase();
    const list: SearchResultItem[] = [];

    if (!q) {
      list.push(
        {
          id: 'quick-studio',
          zoneLabel: '资产 · Agent Studio',
          title: '打开 Agent Studio 新建 / 管理成员',
          subtitle: '配置模型、本地 CLI、配额与职责设定',
          Icon: StudioAddIcon,
          onSelect: () => {
            openAgentStudio('create');
            setSearchOpen(false);
          },
        },
        {
          id: 'quick-gov',
          zoneLabel: '治理 · 审批中心',
          title: `查看审批队列（${approvals.filter((a) => a.status === 'pending').length} 项待处理）`,
          subtitle: '审批花钱/高危操作，查看历史审计与运行日志',
          Icon: ApprovalsIcon,
          onSelect: () => {
            openApprovalInGovernance(approvals.find((a) => a.status === 'pending')?.id ?? null);
            setSearchOpen(false);
          },
        },
        {
          id: 'quick-tasks',
          zoneLabel: '任务 · 看板',
          title: `打开任务看板（${tasks.filter((t) => t.status !== 'done').length} 项进行中）`,
          subtitle: '在 待办 → 进行中 → 待审查 → 完成 间协同推进',
          Icon: TaskBoardIcon,
          onSelect: () => {
            useOfficeStore.getState().setTasksViewMode('board');
            setSearchOpen(false);
          },
        },
        {
          id: 'quick-memory',
          zoneLabel: '资产 · 记忆',
          title: `浏览团队共享记忆（${memories.length} 条）`,
          subtitle: '检索长期规则、设计规范与已固定决策',
          Icon: MemoryIcon,
          onSelect: () => {
            openMemoryAssets();
            setSearchOpen(false);
          },
        },
        {
          id: 'quick-icons',
          zoneLabel: '设计系统',
          title: '查看 24×24 自定义图标规范表 (Icon Sheet)',
          subtitle: '全量线框与激活态矢量图标及光学对齐网格',
          Icon: GridIcon,
          onSelect: () => {
            setShowIconSheet(true);
            setSearchOpen(false);
          },
        },
        {
          id: 'quick-settings',
          zoneLabel: '设置',
          title: '打开工作区设置（主题切换 Crystal/Classic、密钥与备份）',
          subtitle: '支持实时切换视觉材质，无需重启服务',
          Icon: SettingsIcon,
          onSelect: () => {
            setShowSettings(true, 'room');
            setSearchOpen(false);
          },
        },
      );
      return list;
    }

    // 1. Rooms
    for (const r of rooms) {
      if (r.name.toLowerCase().includes(q) || (r.topic || '').toLowerCase().includes(q)) {
        list.push({
          id: `room-${r.id}`,
          zoneLabel: '协作 · 房间',
          title: r.name,
          subtitle: r.topic || (r.type === 'main' ? '全员开放主房间' : '分房讨论室'),
          Icon: r.type === 'meeting' ? MeetingRoomIcon : RoomIcon,
          onSelect: () => {
            void switchRoom(r.id);
            setSearchOpen(false);
          },
        });
      }
    }

    // 2. Agents
    for (const a of agents) {
      const deptName = deptMap.get(a.department_id) || '成员';
      if (
        a.name.toLowerCase().includes(q) ||
        deptName.toLowerCase().includes(q) ||
        a.role_prompt.toLowerCase().includes(q)
      ) {
        list.push({
          id: `agent-${a.id}`,
          zoneLabel: `协作 · ${deptName}`,
          title: a.name,
          subtitle: `${a.adapter_type} · ${a.role_prompt.slice(0, 48)}`,
          Icon: MemberIcon,
          onSelect: () => {
            useOfficeStore.getState().setActiveZone('collab');
            setViewMode('split');
            selectAgent(a.id);
            setSearchOpen(false);
          },
        });
      }
    }

    // 3. Tasks
    for (const t of tasks) {
      if (t.title.toLowerCase().includes(q) || t.description.toLowerCase().includes(q)) {
        list.push({
          id: `task-${t.id}`,
          zoneLabel: '任务 · 看板',
          title: t.title,
          subtitle: `状态：${t.status} · 房间：${roomMap.get(t.room_id) || '主办公室'}`,
          Icon: TaskBoardIcon,
          onSelect: () => {
            openTaskInBoard(t.id);
            setSearchOpen(false);
          },
        });
      }
    }

    // 4. Approvals
    for (const ap of approvals) {
      const owner = agentMap.get(ap.agent_id) || 'Agent';
      if (
        ap.title.toLowerCase().includes(q) ||
        ap.summary.toLowerCase().includes(q) ||
        owner.toLowerCase().includes(q)
      ) {
        list.push({
          id: `ap-${ap.id}`,
          zoneLabel: '治理 · 审批',
          title: ap.title,
          subtitle: `${owner} · ${ap.status === 'pending' ? '待批准' : ap.status} · ${ap.summary.slice(0, 40)}`,
          Icon: ApprovalsIcon,
          onSelect: () => {
            openApprovalInGovernance(ap.id);
            setSearchOpen(false);
          },
        });
      }
    }

    // 5. Memories
    for (const m of memories) {
      if (m.content.toLowerCase().includes(q)) {
        list.push({
          id: `mem-${m.id}`,
          zoneLabel: '资产 · 记忆',
          title: m.content.slice(0, 64),
          subtitle: `${m.category} · ${m.pinned ? '已固定注入' : '归档记忆'}`,
          Icon: MemoryIcon,
          onSelect: () => {
            openMemoryAssets();
            setSearchOpen(false);
          },
        });
      }
    }

    // 6. Cross-room Messages
    for (const msg of remoteMessages) {
      const sender =
        msg.sender_type === 'user'
          ? '我'
          : msg.sender_type === 'system'
            ? '系统'
            : agentMap.get(msg.sender_id) || 'Agent';
      list.push({
        id: `msg-${msg.id}`,
        zoneLabel: `消息 · ${roomMap.get(msg.room_id) || '主办公室'}`,
        title: `${sender}: ${msg.content.replace(/\s+/g, ' ').slice(0, 68)}`,
        subtitle: new Date(msg.created_at).toLocaleString('zh-CN'),
        Icon: RoomIcon,
        onSelect: () => {
          void jumpToRoomMessage(msg.room_id, msg.id);
          setSearchOpen(false);
        },
      });
    }

    return list.slice(0, 24);
  }, [
    query,
    rooms,
    agents,
    tasks,
    approvals,
    memories,
    remoteMessages,
    deptMap,
    roomMap,
    agentMap,
    openAgentStudio,
    openApprovalInGovernance,
    openMemoryAssets,
    openTaskInBoard,
    selectAgent,
    setSearchOpen,
    setShowIconSheet,
    setShowSettings,
    setViewMode,
    switchRoom,
    jumpToRoomMessage,
  ]);

  useEffect(() => {
    setActiveIdx(0);
  }, [query, results.length]);

  if (!searchOpen) return null;

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (results.length === 0) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIdx((i) => (i + 1) % results.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIdx((i) => (i - 1 + results.length) % results.length);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      results[activeIdx]?.onSelect();
    }
  };

  return (
    <div
      onClick={() => setSearchOpen(false)}
      className="fixed inset-0 z-50 bg-[var(--ao-scrim)] backdrop-blur-[3px] flex items-start justify-center pt-[12vh] px-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        onKeyDown={handleKeyDown}
        className="ao-surface-modal ao-enter-modal w-full max-w-2xl overflow-hidden flex flex-col"
      >
        <div className="px-4 py-3 border-b border-[var(--ao-border-subtle)] flex items-center gap-3">
          <SearchIcon size={17} className="text-gray-400" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="跨区搜索全部房间消息、成员、任务、审批或团队记忆…"
            className="flex-1 min-w-0 bg-transparent text-sm text-gray-900 placeholder:text-gray-400 focus:outline-none"
          />
          {searchingMsgs && (
            <span className="text-[11px] text-gray-400">搜索消息中…</span>
          )}
          <button
            type="button"
            onClick={() => setSearchOpen(false)}
            className="ao-btn ao-btn-ghost ao-btn-icon"
          >
            <CloseIcon size={15} />
          </button>
        </div>

        <div className="max-h-[56vh] overflow-y-auto p-2 space-y-1">
          {results.length === 0 ? (
            <div className="py-12 text-center text-xs text-gray-400">
              未找到匹配「{query}」的房间、成员、任务、审批或消息
            </div>
          ) : (
            results.map((item, idx) => {
              const Glyph = item.Icon;
              const isHighlighted = idx === activeIdx;
              return (
                <button
                  key={item.id}
                  type="button"
                  onMouseEnter={() => setActiveIdx(idx)}
                  onClick={item.onSelect}
                  className={`w-full px-3 py-2.5 rounded-[12px] flex items-center gap-3 text-left transition-colors cursor-pointer ${
                    isHighlighted
                      ? 'bg-[#18181B] text-white'
                      : 'hover:bg-[var(--ao-hover-wash)] text-gray-900'
                  }`}
                >
                  <div
                    className={`w-8 h-8 rounded-[9px] flex items-center justify-center shrink-0 ${
                      isHighlighted ? 'bg-white/15 text-white' : 'bg-black/[0.05] text-gray-600'
                    }`}
                  >
                    <Glyph size={16} active={isHighlighted} />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="text-xs font-semibold truncate">{item.title}</div>
                    <div
                      className={`text-[11px] truncate mt-0.5 ${
                        isHighlighted ? 'text-gray-300' : 'text-gray-500'
                      }`}
                    >
                      {item.subtitle}
                    </div>
                  </div>
                  <span
                    className={`px-2 py-0.5 rounded-full text-[10px] font-medium shrink-0 ${
                      isHighlighted
                        ? 'bg-white/15 text-white'
                        : 'bg-black/[0.045] text-gray-500'
                    }`}
                  >
                    {item.zoneLabel}
                  </span>
                </button>
              );
            })
          )}
        </div>

        <div className="px-4 py-2 border-t border-[var(--ao-border-subtle)] bg-black/[0.02] flex items-center justify-between text-[11px] text-gray-400">
          <span>↑↓ 选择 · Enter 跳转对应分区</span>
          <span>Esc 关闭</span>
        </div>
      </div>
    </div>
  );
};
