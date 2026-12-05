import React from 'react';
import {
  useOfficeStore,
  type AssetsViewMode,
  type GovernanceViewMode,
  type TasksViewMode,
  type ViewMode,
} from '../store/useOfficeStore';
import {
  ActivityIcon,
  ApprovalsIcon,
  BoardViewIcon,
  ChatViewIcon,
  CoinsIcon,
  HistoryIcon,
  ListViewIcon,
  LogoMarkIcon,
  MemoryIcon,
  OfficeViewIcon,
  OverviewIcon,
  SearchIcon,
  SettingsIcon,
  SplitViewIcon,
  StudioAddIcon,
} from './icons';

export const TopBar: React.FC = () => {
  const {
    activeZone,
    rooms,
    activeRoomId,
    approvals,
    settings,
    connected,
    viewMode,
    tasksViewMode,
    governanceViewMode,
    assetsViewMode,
    setViewMode,
    setTasksViewMode,
    setGovernanceViewMode,
    setAssetsViewMode,
    setSearchOpen,
    openApprovalInGovernance,
    openAgentStudio,
    setShowSettings,
  } = useOfficeStore();

  const pendingApprovals = approvals.filter((a) => a.status === 'pending');
  const activeRoom = rooms.find((r) => r.id === activeRoomId);

  const zoneContextText =
    activeZone === 'collab'
      ? activeRoom?.type === 'meeting'
        ? activeRoom.name
        : settings.roomName
      : activeZone === 'tasks'
        ? '任务执行看板'
        : activeZone === 'governance'
          ? '治理与审计中心'
          : '资产与 Agent Studio';

  const collabViews: { id: ViewMode; label: string; Icon: React.FC<{ size?: number; active?: boolean }> }[] = [
    { id: 'chat', label: '聊天', Icon: ChatViewIcon },
    { id: 'split', label: '双栏', Icon: SplitViewIcon },
    { id: 'office', label: '2.5D', Icon: OfficeViewIcon },
    { id: 'overview', label: '总览', Icon: OverviewIcon },
  ];

  const taskViews: { id: TasksViewMode; label: string; Icon: React.FC<{ size?: number; active?: boolean }> }[] = [
    { id: 'board', label: '看板', Icon: BoardViewIcon },
    { id: 'list', label: '列表', Icon: ListViewIcon },
  ];

  const governanceViews: {
    id: GovernanceViewMode;
    label: string;
    Icon: React.FC<{ size?: number; active?: boolean }>;
  }[] = [
    { id: 'queue', label: '审批队列', Icon: ApprovalsIcon },
    { id: 'audit', label: '审计历史', Icon: HistoryIcon },
    { id: 'quotas', label: '额度监控', Icon: CoinsIcon },
    { id: 'logs', label: '运行日志', Icon: ActivityIcon },
  ];

  const assetsViews: { id: AssetsViewMode; label: string; Icon: React.FC<{ size?: number; active?: boolean }> }[] = [
    { id: 'studio', label: 'Agent Studio', Icon: StudioAddIcon },
    { id: 'memory', label: '团队记忆', Icon: MemoryIcon },
  ];

  return (
    <header
      data-testid="ao-topbar"
      className="ao-topbar h-14 shrink-0 px-4 grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-3 z-20"
    >
      {/* Left: Brand Block */}
      <div className="flex items-center gap-2.5 min-w-0">
        <div
          className="w-8 h-8 rounded-[10px] bg-[#18181B] text-white flex items-center justify-center shrink-0"
          style={{
            boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.18), 0 2px 6px -1px rgba(24,24,27,0.28)',
          }}
        >
          <LogoMarkIcon size={17} active />
        </div>
        <div className="flex items-center gap-2 min-w-0">
          <span className="text-[13.5px] font-semibold text-gray-900 tracking-[-0.015em] whitespace-nowrap">
            Agent Office
          </span>
          <span className="text-gray-300 text-xs select-none">/</span>
          <span className="inline-flex items-center gap-1.5 h-6 px-2.5 rounded-full bg-black/[0.04] border border-[var(--ao-border-subtle)] text-[11.5px] font-medium text-gray-700 min-w-0">
            <span
              title={connected ? '实时同步中' : '重连中'}
              className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                connected ? 'bg-emerald-500' : 'bg-gray-400'
              }`}
            />
            <span className="truncate">{zoneContextText}</span>
          </span>
        </div>
      </div>

      {/* Centre: Current Zone View Switcher */}
      <div className="flex items-center justify-center">
        {activeZone === 'collab' && (
          <div className="ao-segmented" role="group" aria-label="协作视图切换">
            {collabViews.map(({ id, label, Icon }) => {
              const active = viewMode === id;
              return (
                <button
                  key={id}
                  type="button"
                  data-view={id}
                  data-active={active}
                  onClick={() => setViewMode(id)}
                  className="ao-segmented-item"
                >
                  <Icon size={14} active={active} />
                  <span className="hidden md:inline">{label}</span>
                </button>
              );
            })}
          </div>
        )}

        {activeZone === 'tasks' && (
          <div className="ao-segmented" role="group" aria-label="任务视图切换">
            {taskViews.map(({ id, label, Icon }) => {
              const active = tasksViewMode === id;
              return (
                <button
                  key={id}
                  type="button"
                  data-view={id}
                  data-active={active}
                  onClick={() => setTasksViewMode(id)}
                  className="ao-segmented-item"
                >
                  <Icon size={14} active={active} />
                  <span>{label}</span>
                </button>
              );
            })}
          </div>
        )}

        {activeZone === 'governance' && (
          <div className="ao-segmented" role="group" aria-label="治理视图切换">
            {governanceViews.map(({ id, label, Icon }) => {
              const active = governanceViewMode === id;
              return (
                <button
                  key={id}
                  type="button"
                  data-view={id}
                  data-active={active}
                  onClick={() => setGovernanceViewMode(id)}
                  className="ao-segmented-item"
                >
                  <Icon size={14} active={active} />
                  <span className="hidden md:inline">{label}</span>
                </button>
              );
            })}
          </div>
        )}

        {activeZone === 'assets' && (
          <div className="ao-segmented" role="group" aria-label="资产视图切换">
            {assetsViews.map(({ id, label, Icon }) => {
              const active = assetsViewMode === id;
              return (
                <button
                  key={id}
                  type="button"
                  data-view={id}
                  data-active={active}
                  onClick={() => setAssetsViewMode(id)}
                  className="ao-segmented-item"
                >
                  <Icon size={14} active={active} />
                  <span>{label}</span>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Right: Global Actions Only (Search, Approvals Badge, Agent Studio, Settings) */}
      <div className="flex items-center justify-end gap-2 shrink-0">
        <button
          type="button"
          onClick={() => setSearchOpen(true)}
          title="全局搜索（⌘K）"
          className="ao-btn ao-btn-ghost"
        >
          <SearchIcon size={14} />
          <span className="hidden lg:inline text-gray-600">搜索</span>
          <kbd className="hidden sm:inline-flex items-center px-1.5 py-0.5 rounded-[5px] bg-black/[0.05] text-[10px] font-mono text-gray-500 leading-none">
            ⌘K
          </kbd>
        </button>

        <button
          type="button"
          onClick={() => openApprovalInGovernance(pendingApprovals[0]?.id ?? null)}
          title="前往治理审批中心"
          className={`ao-btn ao-tabular ${
            pendingApprovals.length > 0 ? 'ao-btn-warning' : 'ao-btn-ghost'
          }`}
        >
          <ApprovalsIcon size={14} active={pendingApprovals.length > 0} />
          <span className="hidden sm:inline">
            {pendingApprovals.length > 0 ? `${pendingApprovals.length} 待批准` : '审批 0'}
          </span>
          {pendingApprovals.length > 0 && (
            <span className="sm:hidden">{pendingApprovals.length}</span>
          )}
        </button>

        <button
          type="button"
          onClick={() => openAgentStudio('create')}
          className="ao-btn ao-btn-primary"
        >
          <StudioAddIcon size={14} active />
          <span>添加 Agent</span>
        </button>

        <button
          type="button"
          onClick={() => setShowSettings(true)}
          title="工作区设置"
          aria-label="工作区设置"
          className="ao-btn ao-btn-ghost ao-btn-icon"
        >
          <SettingsIcon size={15} />
        </button>
      </div>
    </header>
  );
};
