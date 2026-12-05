import { lazy, type ComponentType } from 'react';

function createPreloadable<M, P = Record<string, unknown>>(
  importer: () => Promise<M>,
  pick: (mod: M) => ComponentType<P>,
) {
  let cached: Promise<{ default: ComponentType<P> }> | null = null;
  const load = () => {
    if (!cached) {
      cached = importer().then((mod) => ({ default: pick(mod) }));
    }
    return cached;
  };
  return {
    preload: () => {
      void load();
    },
    Lazy: lazy(load),
  };
}

const office25D = createPreloadable(
  () => import('./components/Office25DView'),
  (m) => m.Office25DView,
);
const collabOverview = createPreloadable(
  () => import('./components/CollabOverviewView'),
  (m) => m.CollabOverviewView,
);
const tasksZone = createPreloadable(
  () => import('./components/TasksZoneView'),
  (m) => m.TasksZoneView,
);
const governanceZone = createPreloadable(
  () => import('./components/GovernanceZoneView'),
  (m) => m.GovernanceZoneView,
);
const assetsZone = createPreloadable(
  () => import('./components/AssetsZoneView'),
  (m) => m.AssetsZoneView,
);
const settingsModal = createPreloadable(
  () => import('./components/SettingsModal'),
  (m) => m.SettingsModal,
);
const globalSearchModal = createPreloadable(
  () => import('./components/GlobalSearchModal'),
  (m) => m.GlobalSearchModal,
);
const iconSheetModal = createPreloadable<typeof import('./components/IconSheetModal'), { standalone?: boolean }>(
  () => import('./components/IconSheetModal'),
  (m) => m.IconSheetModal,
);
const agentInspectorDrawer = createPreloadable(
  () => import('./components/AgentInspectorDrawer'),
  (m) => m.AgentInspectorDrawer,
);

export const preloadOffice25DView = office25D.preload;
export const LazyOffice25DView = office25D.Lazy;

export const preloadCollabOverviewView = collabOverview.preload;
export const LazyCollabOverviewView = collabOverview.Lazy;

export const preloadTasksZoneView = tasksZone.preload;
export const LazyTasksZoneView = tasksZone.Lazy;

export const preloadGovernanceZoneView = governanceZone.preload;
export const LazyGovernanceZoneView = governanceZone.Lazy;

export const preloadAssetsZoneView = assetsZone.preload;
export const LazyAssetsZoneView = assetsZone.Lazy;

export const preloadSettingsModal = settingsModal.preload;
export const LazySettingsModal = settingsModal.Lazy;

export const preloadGlobalSearchModal = globalSearchModal.preload;
export const LazyGlobalSearchModal = globalSearchModal.Lazy;

export const preloadIconSheetModal = iconSheetModal.preload;
export const LazyIconSheetModal = iconSheetModal.Lazy;

export const preloadAgentInspectorDrawer = agentInspectorDrawer.preload;
export const LazyAgentInspectorDrawer = agentInspectorDrawer.Lazy;
