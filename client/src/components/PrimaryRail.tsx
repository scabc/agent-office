import React from 'react';
import { useShallow } from 'zustand/react/shallow';
import {
  preloadAssetsZoneView,
  preloadGovernanceZoneView,
  preloadTasksZoneView,
} from '../lazyViews';
import { useOfficeStore, type PrimaryZone } from '../store/useOfficeStore';
import {
  CollapseIcon,
  ExpandIcon,
  LockIcon,
  OverviewIcon,
  ZoneAssetsIcon,
  ZoneCollabIcon,
  ZoneGovernanceIcon,
  ZoneTasksIcon,
} from './icons';

export const PrimaryRail: React.FC = React.memo(() => {
  const {
    activeZone,
    sidebarCollapsed,
    passwordEnabled,
    openTasksCount,
    pendingApprovalsCount,
    setActiveZone,
    toggleSidebar,
    logout,
  } = useOfficeStore(
    useShallow((s) => ({
      activeZone: s.activeZone,
      sidebarCollapsed: s.sidebarCollapsed,
      passwordEnabled: s.authStatus.passwordEnabled,
      openTasksCount: s.tasks.reduce((n, t) => (t.status !== 'done' ? n + 1 : n), 0),
      pendingApprovalsCount: s.approvals.reduce((n, a) => (a.status === 'pending' ? n + 1 : n), 0),
      setActiveZone: s.setActiveZone,
      toggleSidebar: s.toggleSidebar,
      logout: s.logout,
    })),
  );

  const items: {
    id: PrimaryZone;
    label: string;
    badge?: number;
    badgeTone?: 'amber' | 'neutral';
    Icon: React.FC<{ size?: number; active?: boolean }>;
  }[] = [
    { id: 'desk', label: '工作台', Icon: OverviewIcon },
    { id: 'collab', label: '协作', Icon: ZoneCollabIcon },
    {
      id: 'tasks',
      label: '任务',
      badge: openTasksCount > 0 ? openTasksCount : undefined,
      badgeTone: 'neutral',
      Icon: ZoneTasksIcon,
    },
    {
      id: 'governance',
      label: '治理',
      badge: pendingApprovalsCount > 0 ? pendingApprovalsCount : undefined,
      badgeTone: 'amber',
      Icon: ZoneGovernanceIcon,
    },
    { id: 'assets', label: '资产', Icon: ZoneAssetsIcon },
  ];

  return (
    <nav
      aria-label="一级功能分区"
      className="ao-rail h-full py-3 px-2 flex flex-col items-center justify-between select-none z-10"
    >
      <div className="flex flex-col items-center gap-2">
        {items.map((item) => {
          const isActive = activeZone === item.id;
          const Glyph = item.Icon;
          return (
            <button
              key={item.id}
              type="button"
              data-zone={item.id}
              data-active={isActive}
              onMouseEnter={() => {
                if (item.id === 'tasks') preloadTasksZoneView();
                else if (item.id === 'governance') preloadGovernanceZoneView();
                else if (item.id === 'assets') preloadAssetsZoneView();
              }}
              onFocus={() => {
                if (item.id === 'tasks') preloadTasksZoneView();
                else if (item.id === 'governance') preloadGovernanceZoneView();
                else if (item.id === 'assets') preloadAssetsZoneView();
              }}
              onClick={() => setActiveZone(item.id)}
              title={item.label}
              aria-current={isActive ? 'page' : undefined}
              className="ao-rail-item"
            >
              <Glyph size={18} active={isActive} />
              <span className="text-[10px] font-medium leading-none tracking-[0.01em]">
                {item.label}
              </span>
              {item.badge !== undefined && (
                <span
                  className={`absolute -top-1 -right-1 min-w-[16px] h-4 px-1 rounded-full text-[9.5px] font-semibold flex items-center justify-center ao-tabular shadow-2xs ${
                    item.badgeTone === 'amber'
                      ? 'bg-amber-500 text-white'
                      : isActive
                        ? 'bg-indigo-500 text-white'
                        : 'bg-gray-800 text-white'
                  }`}
                >
                  {item.badge > 99 ? '99+' : item.badge}
                </span>
              )}
            </button>
          );
        })}
      </div>

      <div className="flex flex-col items-center gap-1.5">
        <button
          type="button"
          onClick={toggleSidebar}
          title={sidebarCollapsed ? '展开上下文栏' : '收起上下文栏'}
          aria-label={sidebarCollapsed ? '展开上下文栏' : '收起上下文栏'}
          className="ao-btn ao-btn-ghost ao-btn-icon"
        >
          {sidebarCollapsed ? <ExpandIcon size={15} /> : <CollapseIcon size={15} />}
        </button>

        {passwordEnabled && (
          <button
            type="button"
            onClick={() => void logout()}
            title="锁定并退出登录"
            aria-label="锁定并退出登录"
            className="ao-btn ao-btn-ghost ao-btn-icon hover:text-amber-700"
          >
            <LockIcon size={15} />
          </button>
        )}
      </div>
    </nav>
  );
});
