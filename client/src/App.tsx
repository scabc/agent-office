import React, { useEffect } from 'react';
import { AgentInspectorDrawer } from './components/AgentInspectorDrawer';
import { AssetsZoneView } from './components/AssetsZoneView';
import { ChatView } from './components/ChatView';
import { CollabOverviewView } from './components/CollabOverviewView';
import { GlobalSearchModal } from './components/GlobalSearchModal';
import { GovernanceZoneView } from './components/GovernanceZoneView';
import { CloseIcon, SpinnerIcon, WarningIcon } from './components/icons';
import { IconSheetModal } from './components/IconSheetModal';
import { LoginGate } from './components/LoginGate';
import { Office25DView } from './components/Office25DView';
import { PrimaryRail } from './components/PrimaryRail';
import { SettingsModal } from './components/SettingsModal';
import { Sidebar } from './components/Sidebar';
import { TasksZoneView } from './components/TasksZoneView';
import { TopBar } from './components/TopBar';
import { useOfficeStore } from './store/useOfficeStore';

export const App: React.FC = () => {
  const {
    loading,
    error,
    activeZone,
    viewMode,
    settings,
    authStatus,
    init,
    setError,
  } = useOfficeStore();

  useEffect(() => {
    void init();
  }, [init]);

  useEffect(() => {
    const theme = settings.uiTheme || 'crystal';
    document.documentElement.dataset.aoTheme = theme;
    document.documentElement.dataset.aoReduceMotion = settings.reduceMotion ? '1' : '0';
  }, [settings.uiTheme, settings.reduceMotion]);

  const isStandaloneIconSheet =
    typeof window !== 'undefined' &&
    new URLSearchParams(window.location.search).get('icon-sheet') === '1';

  if (isStandaloneIconSheet) {
    return <IconSheetModal standalone />;
  }

  if (loading) {
    return (
      <div className="h-screen w-screen flex flex-col items-center justify-center bg-[var(--ao-shell-bg)] text-gray-600 gap-3">
        <SpinnerIcon size={24} className="text-gray-800" />
        <span className="text-xs font-medium">正在加载 Agent Office…</span>
      </div>
    );
  }

  if (authStatus.passwordEnabled && !authStatus.authenticated) {
    return <LoginGate />;
  }

  return (
    <div className="h-screen w-screen flex flex-col bg-[var(--ao-shell-bg)] overflow-hidden">
      <TopBar />

      {error && (
        <div className="bg-rose-50/95 border-b border-rose-200 px-4 py-2 flex items-center justify-between text-xs text-rose-800">
          <span className="inline-flex items-center gap-1.5">
            <WarningIcon size={14} className="text-rose-600" active />
            {error}
          </span>
          <button
            type="button"
            onClick={() => setError(null)}
            className="p-0.5 hover:bg-rose-100 rounded cursor-pointer"
          >
            <CloseIcon size={14} />
          </button>
        </div>
      )}

      <main className="flex-1 flex min-h-0 overflow-hidden">
        <PrimaryRail />

        {/* Zone 1: 协作 (Rooms + Chat / Split / 2.5D / Overview) */}
        {activeZone === 'collab' && (
          <div key="zone-collab" className="ao-enter-view flex-1 flex min-w-0 h-full overflow-hidden">
            <Sidebar />

            {viewMode === 'chat' && (
              <div key="view-chat" className="ao-enter-view flex-1 min-w-0 h-full">
                <ChatView />
              </div>
            )}

            {viewMode === 'office' && (
              <div key="view-office" className="ao-enter-view flex-1 min-w-0 h-full">
                <Office25DView />
              </div>
            )}

            {viewMode === 'overview' && (
              <div key="view-overview" className="ao-enter-view flex-1 min-w-0 h-full">
                <CollabOverviewView />
              </div>
            )}

            {viewMode === 'split' && (
              <div
                key="view-split"
                className="ao-enter-view flex-1 min-w-0 h-full grid grid-cols-1 grid-rows-[minmax(0,1fr)_minmax(0,1fr)] lg:grid-rows-1 lg:grid-cols-12"
              >
                <div className="lg:col-span-6 h-full min-h-0 border-b lg:border-b-0 lg:border-r border-[var(--ao-border-subtle)]">
                  <ChatView />
                </div>
                <div className="lg:col-span-6 h-full min-h-0">
                  <Office25DView />
                </div>
              </div>
            )}
          </div>
        )}

        {/* Zone 2: 任务 (Plan Kanban / List + Execute Context Panel) */}
        {activeZone === 'tasks' && (
          <div key="zone-tasks" className="ao-enter-view flex-1 flex min-w-0 h-full overflow-hidden">
            <TasksZoneView />
          </div>
        )}

        {/* Zone 3: 治理 (Approvals Queue / Audit / Quotas / System Logs) */}
        {activeZone === 'governance' && (
          <div key="zone-governance" className="ao-enter-view flex-1 flex min-w-0 h-full overflow-hidden">
            <GovernanceZoneView />
          </div>
        )}

        {/* Zone 4: 资产 (Agent Studio / Shared Memory) */}
        {activeZone === 'assets' && (
          <div key="zone-assets" className="ao-enter-view flex-1 flex min-w-0 h-full overflow-hidden">
            <AssetsZoneView />
          </div>
        )}
      </main>

      <AgentInspectorDrawer />
      <SettingsModal />
      <GlobalSearchModal />
      <IconSheetModal />
    </div>
  );
};

export default App;
