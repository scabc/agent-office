import React, { Suspense, useEffect } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { WorkingDesk } from './components/WorkingDesk';
import { ChatView } from './components/ChatView';
import { CloseIcon, SpinnerIcon, WarningIcon } from './components/icons';
import { LoginGate } from './components/LoginGate';
import { PrimaryRail } from './components/PrimaryRail';
import { Sidebar } from './components/Sidebar';
import { TopBar } from './components/TopBar';
import {
  LazyAgentInspectorDrawer,
  LazyAssetsZoneView,
  LazyCollabOverviewView,
  LazyGlobalSearchModal,
  LazyGovernanceZoneView,
  LazyIconSheetModal,
  LazyOffice25DView,
  LazySettingsModal,
  LazyTasksZoneView,
  preloadGlobalSearchModal,
} from './lazyViews';
import { useOfficeStore } from './store/useOfficeStore';

const ZoneLoadingFallback: React.FC = () => (
  <div className="flex-1 h-full flex items-center justify-center bg-[var(--ao-shell-bg)] text-gray-500 gap-2">
    <SpinnerIcon size={18} className="text-gray-700" />
    <span className="text-xs font-medium">正在加载视图…</span>
  </div>
);

export const App: React.FC = () => {
  const {
    loading,
    error,
    activeZone,
    viewMode,
    uiTheme,
    reduceMotion,
    passwordEnabled,
    authenticated,
    hasSelectedAgent,
    showSettings,
    searchOpen,
    showIconSheet,
    init,
    setError,
    setSearchOpen,
  } = useOfficeStore(
    useShallow((s) => ({
      loading: s.loading,
      error: s.error,
      activeZone: s.activeZone,
      viewMode: s.viewMode,
      uiTheme: s.settings.uiTheme,
      reduceMotion: s.settings.reduceMotion,
      passwordEnabled: s.authStatus.passwordEnabled,
      authenticated: s.authStatus.authenticated,
      hasSelectedAgent: s.selectedAgentId !== null,
      showSettings: s.showSettings,
      searchOpen: s.searchOpen,
      showIconSheet: s.showIconSheet,
      init: s.init,
      setError: s.setError,
      setSearchOpen: s.setSearchOpen,
    })),
  );

  useEffect(() => {
    void init();
  }, [init]);

  useEffect(() => {
    const theme = uiTheme || 'crystal';
    document.documentElement.dataset.aoTheme = theme;
    document.documentElement.dataset.aoReduceMotion = reduceMotion ? '1' : '0';
  }, [uiTheme, reduceMotion]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        preloadGlobalSearchModal();
        setSearchOpen(!useOfficeStore.getState().searchOpen);
      } else if (e.key === 'Escape' && useOfficeStore.getState().searchOpen) {
        e.preventDefault();
        setSearchOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [setSearchOpen]);

  const isStandaloneIconSheet =
    typeof window !== 'undefined' &&
    new URLSearchParams(window.location.search).get('icon-sheet') === '1';

  if (isStandaloneIconSheet) {
    return (
      <Suspense fallback={<ZoneLoadingFallback />}>
        <LazyIconSheetModal standalone />
      </Suspense>
    );
  }

  if (loading) {
    return (
      <div className="h-screen w-screen flex flex-col items-center justify-center bg-[var(--ao-shell-bg)] text-gray-600 gap-3">
        <SpinnerIcon size={24} className="text-gray-800" />
        <span className="text-xs font-medium">正在加载 Agent Office…</span>
      </div>
    );
  }

  if (passwordEnabled && !authenticated) {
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
        {activeZone === 'desk' && <WorkingDesk />}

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
                <Suspense fallback={<ZoneLoadingFallback />}>
                  <LazyOffice25DView />
                </Suspense>
              </div>
            )}

            {viewMode === 'overview' && (
              <div key="view-overview" className="ao-enter-view flex-1 min-w-0 h-full">
                <Suspense fallback={<ZoneLoadingFallback />}>
                  <LazyCollabOverviewView />
                </Suspense>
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
                  <Suspense fallback={<ZoneLoadingFallback />}>
                    <LazyOffice25DView />
                  </Suspense>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Zone 2: 任务 (Plan Kanban / List + Execute Context Panel) */}
        {activeZone === 'tasks' && (
          <div key="zone-tasks" className="ao-enter-view flex-1 flex min-w-0 h-full overflow-hidden">
            <Suspense fallback={<ZoneLoadingFallback />}>
              <LazyTasksZoneView />
            </Suspense>
          </div>
        )}

        {/* Zone 3: 治理 (Approvals Queue / Audit / Quotas / System Logs) */}
        {activeZone === 'governance' && (
          <div key="zone-governance" className="ao-enter-view flex-1 flex min-w-0 h-full overflow-hidden">
            <Suspense fallback={<ZoneLoadingFallback />}>
              <LazyGovernanceZoneView />
            </Suspense>
          </div>
        )}

        {/* Zone 4: 资产 (Agent Studio / Shared Memory) */}
        {activeZone === 'assets' && (
          <div key="zone-assets" className="ao-enter-view flex-1 flex min-w-0 h-full overflow-hidden">
            <Suspense fallback={<ZoneLoadingFallback />}>
              <LazyAssetsZoneView />
            </Suspense>
          </div>
        )}

        {hasSelectedAgent && (
          <Suspense fallback={null}>
            <LazyAgentInspectorDrawer />
          </Suspense>
        )}
      </main>

      {showSettings && (
        <Suspense fallback={null}>
          <LazySettingsModal />
        </Suspense>
      )}
      {searchOpen && (
        <Suspense fallback={null}>
          <LazyGlobalSearchModal />
        </Suspense>
      )}
      {showIconSheet && (
        <Suspense fallback={null}>
          <LazyIconSheetModal />
        </Suspense>
      )}
    </div>
  );
};

export default App;
