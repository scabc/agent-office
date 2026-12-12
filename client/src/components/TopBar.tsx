import React from 'react';
import { useShallow } from 'zustand/react/shallow';
import {
  preloadAssetsZoneView,
  preloadCollabOverviewView,
  preloadGlobalSearchModal,
  preloadGovernanceZoneView,
  preloadOffice25DView,
  preloadSettingsModal,
} from '../lazyViews';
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

export const TopBar: React.FC = React.memo(() => {
  const {
    activeZone,
    connected,
    viewMode,
    tasksViewMode,
    governanceViewMode,
    assetsViewMode,
    pendingCount,
    zoneContextText,
    setViewMode,
    setTasksViewMode,
    setGovernanceViewMode,
    setAssetsViewMode,
    setSearchOpen,
    openApprovalInGovernance,
    openAgentStudio,
    setShowSettings,
  } = useOfficeStore(
    useShallow((s) => {
      const activeRoom = s.rooms.find((r) => r.id === s.activeRoomId);
      const contextText =
        s.activeZone === 'collab'
          ? activeRoom?.type === 'meeting'
            ? activeRoom.name
            : s.settings.roomName
          : s.activeZone === 'tasks'
            ? '任务执行看板'
            : s.activeZone === 'governance'
              ? '治理与审计中心'
              : s.activeZone === 'desk' ? '我的工作台' : '资产与 Agent Studio';
      return {
        activeZone: s.activeZone,
        connected: s.connected,
        viewMode: s.viewMode,
        tasksViewMode: s.tasksViewMode,
        governanceViewMode: s.governanceViewMode,
        assetsViewMode: s.assetsViewMode,
        pendingCount: s.approvals.reduce((n, a) => (a.status === 'pending' ? n + 1 : n), 0),
        zoneContextText: contextText,
        setViewMode: s.setViewMode,
        setTasksViewMode: s.setTasksViewMode,
        setGovernanceViewMode: s.setGovernanceViewMode,
        setAssetsViewMode: s.setAssetsViewMode,
        setSearchOpen: s.setSearchOpen,
        openApprovalInGovernance: s.openApprovalInGovernance,
        openAgentStudio: s.openAgentStudio,
        setShowSettings: s.setShowSettings,
      };
    }),
  );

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
        {activeZone === 'desk' && (
          <div className="ao-segmented" role="group" aria-label="工作台快捷入口">
            <button type="button" className="ao-segmented-item" onClick={() => setViewMode('office')}
              onFocus={() => preloadOffice25DView()} onMouseEnter={() => preloadOffice25DView()}>
              <OfficeViewIcon size={14}/> 像素办公室
            </button>
            <button type="button" className="ao-segmented-item" onClick={() => setViewMode('chat')}>
              <ChatViewIcon size={14}/> 团队聊天
            </button>
          </div>
        )}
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
                  onMouseEnter={() => {
                    if (id === 'split' || id === 'office') preloadOffice25DView();
                    else if (id === 'overview') preloadCollabOverviewView();
                  }}
                  onFocus={() => {
                    if (id === 'split' || id === 'office') preloadOffice25DView();
                    else if (id === 'overview') preloadCollabOverviewView();
                  }}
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
          onMouseEnter={preloadGlobalSearchModal}
          onFocus={preloadGlobalSearchModal}
          onClick={() => {
            preloadGlobalSearchModal();
            setSearchOpen(true);
          }}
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
          onMouseEnter={preloadGovernanceZoneView}
          onFocus={preloadGovernanceZoneView}
          onClick={() => {
            preloadGovernanceZoneView();
            const firstPendingId =
              useOfficeStore.getState().approvals.find((a) => a.status === 'pending')?.id ?? null;
            openApprovalInGovernance(firstPendingId);
          }}
          title="前往治理审批中心"
          className={`ao-btn ao-tabular ${
            pendingCount > 0 ? 'ao-btn-warning' : 'ao-btn-ghost'
          }`}
        >
          <ApprovalsIcon size={14} active={pendingCount > 0} />
          <span className="hidden sm:inline">
            {pendingCount > 0 ? `${pendingCount} 待批准` : '审批 0'}
          </span>
          {pendingCount > 0 && <span className="sm:hidden">{pendingCount}</span>}
        </button>

        <button
          type="button"
          onMouseEnter={preloadAssetsZoneView}
          onFocus={preloadAssetsZoneView}
          onClick={() => {
            preloadAssetsZoneView();
            openAgentStudio('create');
          }}
          className="ao-btn ao-btn-primary"
        >
          <StudioAddIcon size={14} active />
          <span>添加 Agent</span>
        </button>

        <button
          type="button"
          onMouseEnter={preloadSettingsModal}
          onFocus={preloadSettingsModal}
          onClick={() => {
            preloadSettingsModal();
            setShowSettings(true);
          }}
          title="工作区设置"
          aria-label="工作区设置"
          className="ao-btn ao-btn-ghost ao-btn-icon"
        >
          <SettingsIcon size={15} />
        </button>
      </div>
    </header>
  );
});
