import { create } from 'zustand';
import type {
  AgentPublic,
  AgentTraceStep,
  ApprovalRequest,
  AuthStatus,
  Department,
  DiscoveredCli,
  Discussion,
  MemoryItem,
  Message,
  OfficeSettings,
  OfficeSnapshot,
  ProviderKeyInfo,
  Room,
  TaskItem,
  WSEvent,
} from '@shared/types';
import { api, setUnauthorizedHandler } from '../api/client';

export type PrimaryZone = 'desk' | 'collab' | 'tasks' | 'governance' | 'assets';
export type ViewMode = 'split' | 'chat' | 'office' | 'overview';
export type TasksViewMode = 'board' | 'list';
export type GovernanceViewMode = 'queue' | 'audit' | 'quotas' | 'logs';
export type AssetsViewMode = 'studio' | 'memory';
export type SettingsSection = 'room' | 'agents' | 'safety' | 'data' | 'appearance';

const LAST_VIEW_STORAGE_KEY = 'agent_office_last_view_mode';

const CLIENT_DEFAULT_SETTINGS: OfficeSettings = {
  roomName: '主办公室',
  welcomeText:
    '这是一个全员开放的工作群。你可以直接发消息、用 @部门 或 @同事 派单；Agent 之间的协作讨论默认折叠，花钱或不可撤销动作需经你点确认。',
  discussionFolding: true,
  maxRelayRounds: 6,
  showMessageCost: false,
  defaultQuotaLimit: 10,
  cliPathOverrides: {},
  spendApprovalThreshold: 0,
  requireApprovalFor: {
    spend: true,
    publish: true,
    delete: true,
    externalMessage: true,
  },
  approvalTimeoutMinutes: null,
  passwordEnabled: false,
  uiTheme: 'crystal',
  animationsEnabled: true,
  reduceMotion: false,
  defaultOfficeZoom: 2,
  rememberLastViewMode: true,
  brainEnabled: true,
  brainSource: 'auto',
  brainProvider: 'openai',
  brainModel: '',
  brainBaseUrl: '',
  brainCliPreset: '',
  brainReasoningEffort: 'medium',
};

export interface StreamingBuffer {
  tempId: string;
  roomId: string;
  agentId: string;
  discussionId: string | null;
  text: string;
  traceSteps: AgentTraceStep[];
}

interface OfficeState {
  loading: boolean;
  connected: boolean;
  error: string | null;
  rooms: Room[];
  activeRoomId: string;
  departments: Department[];
  agents: AgentPublic[];
  discussions: Discussion[];
  messages: Message[];
  tasks: TaskItem[];
  memories: MemoryItem[];
  hasMoreMessages: boolean;
  loadingOlderMessages: boolean;
  approvals: ApprovalRequest[];
  settings: OfficeSettings;
  providerKeys: ProviderKeyInfo[];
  authStatus: AuthStatus;
  discoveredClis: DiscoveredCli[];
  streamingBuffers: Record<string, StreamingBuffer>;
  discussionStreams: Record<string, StreamingBuffer[]>;
  standaloneStreams: Record<string, StreamingBuffer[]>;
  agentLiveAction: Record<string, string>;

  // Reorganised 4-Zone UI state
  activeZone: PrimaryZone;
  viewMode: ViewMode;
  tasksViewMode: TasksViewMode;
  governanceViewMode: GovernanceViewMode;
  assetsViewMode: AssetsViewMode;
  sidebarCollapsed: boolean;
  selectedAgentId: string | null;
  selectedTaskId: string | null;
  focusedApprovalId: string | null;
  studioMode: 'create' | 'edit';
  studioAgentId: string | null;
  highlightedMessageId: string | null;
  replyToMessageId: string | null;
  composerDraft: string;
  expandedDiscussionIds: Record<string, boolean>;
  searchOpen: boolean;
  showMeetingPopover: boolean;
  showSettings: boolean;
  settingsSection: SettingsSection;
  showIconSheet: boolean;

  init: () => Promise<void>;
  loadWorkspace: () => Promise<void>;
  switchRoom: (roomId: string) => Promise<void>;
  loadOlderMessages: () => Promise<void>;
  refreshClis: (forceRefresh?: boolean) => Promise<void>;
  refreshProviderKeys: () => Promise<void>;
  logout: () => Promise<void>;
  applySnapshot: (snap: OfficeSnapshot) => void;
  applyEvent: (ev: WSEvent) => void;

  setActiveZone: (zone: PrimaryZone) => void;
  setViewMode: (mode: ViewMode) => void;
  setTasksViewMode: (mode: TasksViewMode) => void;
  setGovernanceViewMode: (mode: GovernanceViewMode) => void;
  setAssetsViewMode: (mode: AssetsViewMode) => void;
  toggleSidebar: () => void;
  selectAgent: (agentId: string | null) => void;
  setSelectedTaskId: (taskId: string | null) => void;
  commissionSource: { id: string; roomId: string; text: string; agentId?: string } | null;
  openCommissionDraft: (source: { id: string; roomId: string; text: string; agentId?: string } | null) => void;
  openTaskInBoard: (taskId: string) => void;
  openApprovalInGovernance: (approvalId?: string | null) => void;
  openAgentStudio: (mode: 'create' | 'edit', agentId?: string | null) => void;
  openMemoryAssets: () => void;
  setReplyToMessage: (msgId: string | null) => void;
  setComposerDraft: (text: string) => void;
  appendMentionToComposer: (mentionText: string) => void;
  focusMessage: (messageId: string) => void;
  jumpToRoomMessage: (roomId: string, messageId?: string | null) => Promise<void>;
  toggleDiscussionExpanded: (discussionId: string, defaultExpanded?: boolean) => void;
  setSearchOpen: (open: boolean) => void;
  setShowMeetingPopover: (open: boolean) => void;
  setShowSettings: (open: boolean, section?: SettingsSection) => void;
  setShowIconSheet: (open: boolean) => void;
  setError: (err: string | null) => void;
}

const MAX_RETAINED_MESSAGES = 800;

let wsInstance: WebSocket | null = null;
let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
let roomFetchSeq = 0;
let initialWsHandshakePending = true;

interface PendingRoomHydration {
  roomId: string;
  seq: number;
  events: Array<{ type: 'created' | 'updated'; message: Message }>;
}
let pendingRoomHydration: PendingRoomHydration | null = null;

type StreamDeltaPayload = Extract<WSEvent, { type: 'message:delta' }>['payload'];
const pendingDeltaMap = new Map<string, StreamDeltaPayload>();
let deltaFlushHandle: number | ReturnType<typeof setTimeout> | null = null;
let deltaFlushIsRaf = false;

function rebuildStreamIndexes(buffers: Record<string, StreamingBuffer>): {
  discussionStreams: Record<string, StreamingBuffer[]>;
  standaloneStreams: Record<string, StreamingBuffer[]>;
} {
  const discussionStreams: Record<string, StreamingBuffer[]> = {};
  const standaloneStreams: Record<string, StreamingBuffer[]> = {};
  for (const sb of Object.values(buffers)) {
    if (sb.discussionId) {
      const arr = discussionStreams[sb.discussionId];
      if (arr) arr.push(sb);
      else discussionStreams[sb.discussionId] = [sb];
    } else {
      const arr = standaloneStreams[sb.roomId];
      if (arr) arr.push(sb);
      else standaloneStreams[sb.roomId] = [sb];
    }
  }
  return { discussionStreams, standaloneStreams };
}

function mergeHydratedMessages(
  baseMessages: Message[],
  buffered: Array<{ type: 'created' | 'updated'; message: Message }>,
): Message[] {
  if (buffered.length === 0) return baseMessages;
  const result = [...baseMessages];
  const indexById = new Map<string, number>();
  for (let i = 0; i < result.length; i++) {
    indexById.set(result[i].id, i);
  }
  for (const item of buffered) {
    const idx = indexById.get(item.message.id);
    if (idx !== undefined) {
      result[idx] = item.message;
    } else if (item.type === 'created') {
      indexById.set(item.message.id, result.length);
      result.push(item.message);
    }
  }
  return result.length > MAX_RETAINED_MESSAGES
    ? result.slice(result.length - MAX_RETAINED_MESSAGES)
    : result;
}

function clearDeltaSchedule(): void {
  if (deltaFlushHandle === null) return;
  if (deltaFlushIsRaf && typeof cancelAnimationFrame === 'function') {
    cancelAnimationFrame(deltaFlushHandle as number);
  } else {
    clearTimeout(deltaFlushHandle as ReturnType<typeof setTimeout>);
  }
  deltaFlushHandle = null;
  deltaFlushIsRaf = false;
}

export function flushPendingStreamDeltas(): void {
  clearDeltaSchedule();
  if (pendingDeltaMap.size === 0) return;
  const batch = Array.from(pendingDeltaMap.values());
  pendingDeltaMap.clear();
  useOfficeStore.setState((s) => {
    const nextBuffers = { ...s.streamingBuffers };
    for (const payload of batch) {
      const prev = nextBuffers[payload.tempId];
      nextBuffers[payload.tempId] = {
        tempId: payload.tempId,
        roomId: payload.roomId,
        agentId: payload.agentId,
        discussionId: payload.discussionId,
        text: (prev?.text || '') + payload.delta,
        traceSteps: prev?.traceSteps || [],
      };
    }
    return {
      streamingBuffers: nextBuffers,
      ...rebuildStreamIndexes(nextBuffers),
    };
  });
}

function scheduleDeltaFlush(): void {
  if (deltaFlushHandle !== null) return;
  if (typeof requestAnimationFrame === 'function') {
    deltaFlushIsRaf = true;
    deltaFlushHandle = requestAnimationFrame(() => {
      deltaFlushHandle = null;
      deltaFlushIsRaf = false;
      flushPendingStreamDeltas();
    });
  } else {
    deltaFlushIsRaf = false;
    deltaFlushHandle = setTimeout(() => {
      deltaFlushHandle = null;
      flushPendingStreamDeltas();
    }, 16);
  }
}

export function resetOfficeStoreTransientState(): void {
  clearDeltaSchedule();
  pendingDeltaMap.clear();
  pendingRoomHydration = null;
  roomFetchSeq = 0;
  initialWsHandshakePending = true;
}

type WsEventListener = (ev: WSEvent) => void;
const wsListeners = new Set<WsEventListener>();

export function subscribeOfficeWsEvents(fn: WsEventListener): () => void {
  wsListeners.add(fn);
  return () => {
    wsListeners.delete(fn);
  };
}

const INITIAL_ICON_SHEET =
  typeof window !== 'undefined' &&
  new URLSearchParams(window.location.search).get('icon-sheet') === '1';

export const useOfficeStore = create<OfficeState>((set, get) => ({
  loading: true,
  connected: false,
  error: null,
  rooms: [],
  activeRoomId: 'room-main',
  departments: [],
  agents: [],
  discussions: [],
  messages: [],
  tasks: [],
  memories: [],
  hasMoreMessages: false,
  loadingOlderMessages: false,
  approvals: [],
  settings: CLIENT_DEFAULT_SETTINGS,
  providerKeys: [],
  authStatus: { passwordEnabled: false, authenticated: true },
  discoveredClis: [],
  streamingBuffers: {},
  discussionStreams: {},
  standaloneStreams: {},
  agentLiveAction: {},

  activeZone: 'desk',
  commissionSource: null,
  viewMode: 'split',
  tasksViewMode: 'board',
  governanceViewMode: 'queue',
  assetsViewMode: 'studio',
  sidebarCollapsed: false,
  selectedAgentId: null,
  selectedTaskId: null,
  focusedApprovalId: null,
  studioMode: 'create',
  studioAgentId: null,
  highlightedMessageId: null,
  replyToMessageId: null,
  composerDraft: '',
  expandedDiscussionIds: {},
  searchOpen: false,
  showMeetingPopover: false,
  showSettings: false,
  settingsSection: 'room',
  showIconSheet: INITIAL_ICON_SHEET,

  init: async () => {
    setUnauthorizedHandler(() => {
      if (reconnectTimer) {
        clearTimeout(reconnectTimer);
        reconnectTimer = null;
      }
      if (wsInstance) {
        wsInstance.close();
        wsInstance = null;
      }
      set({
        authStatus: { passwordEnabled: true, authenticated: false },
        connected: false,
        showSettings: false,
      });
    });
    try {
      const authStatus = await api.getAuthStatus();
      set({ authStatus });
      if (authStatus.passwordEnabled && !authStatus.authenticated) {
        set({ loading: false });
        return;
      }
      await get().loadWorkspace();
    } catch (err) {
      set({ loading: false, error: (err as Error).message });
    }
  },

  loadWorkspace: async () => {
    try {
      initialWsHandshakePending = true;
      const snapshot = await api.getBootstrap();
      get().applySnapshot(snapshot);
      let nextViewMode = get().viewMode;
      if (snapshot.settings?.rememberLastViewMode) {
        try {
          const saved = localStorage.getItem(LAST_VIEW_STORAGE_KEY) as ViewMode | null;
          if (saved === 'split' || saved === 'chat' || saved === 'office' || saved === 'overview') {
            nextViewMode = saved;
          }
        } catch {
          // ignore localStorage failure
        }
      }
      set({
        viewMode: nextViewMode,
        studioMode: snapshot.agents.length === 0 ? 'create' : 'edit',
        studioAgentId: snapshot.agents[0]?.id ?? null,
        authStatus: {
          passwordEnabled: snapshot.settings?.passwordEnabled ?? false,
          authenticated: true,
        },
        loading: false,
      });

      // Probe local CLIs and provider keys without blocking workspace paint
      void api
        .discoverClis()
        .then((cliResp) => {
          set({ discoveredClis: cliResp.clis });
        })
        .catch(() => {});
      void api
        .listProviderKeys()
        .then((keysResp) => {
          set({ providerKeys: keysResp.providers });
        })
        .catch(() => {});
    } catch (err) {
      set({ loading: false, error: (err as Error).message });
      return;
    }

    const connectWs = () => {
      if (
        wsInstance &&
        (wsInstance.readyState === WebSocket.OPEN || wsInstance.readyState === WebSocket.CONNECTING)
      ) {
        return;
      }
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const wsUrl = `${proto}//${window.location.host}/ws`;
      const ws = new WebSocket(wsUrl);
      wsInstance = ws;

      ws.onopen = () => {
        set({ connected: true });
      };

      ws.onmessage = (event) => {
        try {
          const parsed = JSON.parse(event.data as string) as WSEvent;
          get().applyEvent(parsed);
        } catch {
          // ignore malformed ws payload
        }
      };

      ws.onclose = () => {
        clearDeltaSchedule();
        pendingDeltaMap.clear();
        set({
          connected: false,
          streamingBuffers: {},
          discussionStreams: {},
          standaloneStreams: {},
          agentLiveAction: {},
        });
        wsInstance = null;
        const auth = get().authStatus;
        if (auth.passwordEnabled && !auth.authenticated) return;
        if (reconnectTimer) clearTimeout(reconnectTimer);
        reconnectTimer = setTimeout(connectWs, 1500);
      };

      ws.onerror = () => {
        ws.close();
      };
    };

    connectWs();
  },

  refreshClis: async (forceRefresh = false) => {
    const cliResp = await api.discoverClis(forceRefresh);
    set({ discoveredClis: cliResp.clis });
  },

  refreshProviderKeys: async () => {
    const resp = await api.listProviderKeys();
    set({ providerKeys: resp.providers });
  },

  logout: async () => {
    await api.logout().catch(() => {});
    if (reconnectTimer) {
      clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }
    if (wsInstance) {
      wsInstance.close();
      wsInstance = null;
    }
    set({
      authStatus: { passwordEnabled: true, authenticated: false },
      connected: false,
      showSettings: false,
    });
  },

  applySnapshot: (snap) => {
    clearDeltaSchedule();
    pendingDeltaMap.clear();
    const currentRoomId = get().activeRoomId;
    const validDiscIds = new Set((snap.discussions || []).map((d) => d.id));
    const roomStillExists = snap.rooms.some((r) => r.id === currentRoomId);
    const effectiveRoomId = roomStillExists ? currentRoomId : 'room-main';

    set((state) => {
      let prunedExpanded = state.expandedDiscussionIds;
      for (const id of Object.keys(state.expandedDiscussionIds)) {
        if (!validDiscIds.has(id)) {
          prunedExpanded = {};
          for (const [k, v] of Object.entries(state.expandedDiscussionIds)) {
            if (validDiscIds.has(k)) prunedExpanded[k] = v;
          }
          break;
        }
      }
      return {
        rooms: snap.rooms,
        activeRoomId: effectiveRoomId,
        departments: snap.departments,
        agents: snap.agents,
        discussions: snap.discussions,
        messages: effectiveRoomId === 'room-main' ? snap.messages : state.messages,
        tasks: snap.tasks || [],
        memories: snap.memories || [],
        hasMoreMessages:
          effectiveRoomId === 'room-main'
            ? Boolean(snap.hasMoreMessages)
            : state.hasMoreMessages,
        approvals: snap.approvals,
        settings: snap.settings || state.settings,
        expandedDiscussionIds: prunedExpanded,
        streamingBuffers: {},
        discussionStreams: {},
        standaloneStreams: {},
        agentLiveAction: {},
      };
    });

    if (effectiveRoomId !== 'room-main') {
      const seq = ++roomFetchSeq;
      const targetRoomId = effectiveRoomId;
      pendingRoomHydration = { roomId: targetRoomId, seq, events: [] };
      void api
        .listMessagesPage({ room_id: targetRoomId, limit: 150 })
        .then((page) => {
          if (seq !== roomFetchSeq || get().activeRoomId !== targetRoomId) return;
          const buffered =
            pendingRoomHydration?.seq === seq ? pendingRoomHydration.events : [];
          pendingRoomHydration = null;
          set({
            messages: mergeHydratedMessages(page.messages, buffered),
            hasMoreMessages: page.hasMore,
          });
        })
        .catch(() => {
          if (pendingRoomHydration?.seq === seq) pendingRoomHydration = null;
        });
    }
  },

  switchRoom: async (roomId) => {
    const seq = ++roomFetchSeq;
    pendingRoomHydration = { roomId, seq, events: [] };
    set({
      activeZone: 'collab',
      activeRoomId: roomId,
      replyToMessageId: null,
      messages: [],
      hasMoreMessages: false,
    });
    try {
      const page = await api.listMessagesPage({ room_id: roomId, limit: 150 });
      if (seq !== roomFetchSeq || get().activeRoomId !== roomId) return;
      const buffered =
        pendingRoomHydration?.seq === seq ? pendingRoomHydration.events : [];
      pendingRoomHydration = null;
      set({
        messages: mergeHydratedMessages(page.messages, buffered),
        hasMoreMessages: page.hasMore,
      });
    } catch (err) {
      if (seq === roomFetchSeq && get().activeRoomId === roomId) {
        pendingRoomHydration = null;
        set({ error: (err as Error).message });
      }
    }
  },

  loadOlderMessages: async () => {
    const { messages, loadingOlderMessages, hasMoreMessages, activeRoomId } = get();
    if (loadingOlderMessages || !hasMoreMessages || messages.length === 0) return;
    const seq = roomFetchSeq;
    set({ loadingOlderMessages: true });
    try {
      const oldestId = messages[0].id;
      const page = await api.listMessagesPage({
        room_id: activeRoomId,
        before_id: oldestId,
        limit: 50,
      });
      if (seq !== roomFetchSeq || get().activeRoomId !== activeRoomId) {
        set({ loadingOlderMessages: false });
        return;
      }
      set((s) => {
        const existingIds = new Set(s.messages.map((m) => m.id));
        const older = page.messages.filter((m) => !existingIds.has(m.id));
        return {
          messages: [...older, ...s.messages],
          hasMoreMessages: page.hasMore,
          loadingOlderMessages: false,
        };
      });
    } catch (err) {
      set({ loadingOlderMessages: false, error: (err as Error).message });
    }
  },

  applyEvent: (ev) => {
    switch (ev.type) {
      case 'snapshot':
        get().applySnapshot(ev.payload);
        break;
      case 'room:created':
        set((s) => ({
          rooms: s.rooms.some((r) => r.id === ev.payload.id) ? s.rooms : [...s.rooms, ev.payload],
        }));
        break;
      case 'room:updated':
        set((s) => ({
          rooms: s.rooms.map((r) => (r.id === ev.payload.id ? ev.payload : r)),
        }));
        break;
      case 'room:deleted': {
        const deletedRoomId = ev.payload.id;
        const wasActive = get().activeRoomId === deletedRoomId;
        set((s) => {
          const validDiscIds = new Set(
            s.discussions.filter((d) => d.room_id !== deletedRoomId).map((d) => d.id),
          );
          const nextExpanded: Record<string, boolean> = {};
          for (const [k, v] of Object.entries(s.expandedDiscussionIds)) {
            if (validDiscIds.has(k)) nextExpanded[k] = v;
          }
          return {
            rooms: s.rooms.filter((r) => r.id !== deletedRoomId),
            discussions: s.discussions.filter((d) => d.room_id !== deletedRoomId),
            expandedDiscussionIds: nextExpanded,
          };
        });
        if (wasActive) {
          void get().switchRoom('room-main');
        }
        break;
      }
      case 'settings:updated':
        set((s) => ({
          settings: ev.payload,
          authStatus: {
            ...s.authStatus,
            passwordEnabled: ev.payload.passwordEnabled,
          },
        }));
        break;
      case 'department:created':
        set((s) => ({
          departments: s.departments.some((d) => d.id === ev.payload.id)
            ? s.departments
            : [...s.departments, ev.payload],
        }));
        break;
      case 'department:updated':
        set((s) => ({
          departments: s.departments.map((d) => (d.id === ev.payload.id ? ev.payload : d)),
        }));
        break;
      case 'department:deleted':
        set((s) => ({
          departments: s.departments.filter((d) => d.id !== ev.payload.id),
        }));
        break;
      case 'agent:created':
        set((s) => ({
          agents: s.agents.some((a) => a.id === ev.payload.id) ? s.agents : [...s.agents, ev.payload],
          studioMode: 'edit',
          studioAgentId: ev.payload.id,
        }));
        break;
      case 'agent:updated':
        set((s) => ({
          agents: s.agents.map((a) => (a.id === ev.payload.id ? ev.payload : a)),
        }));
        break;
      case 'agent:deleted':
        set((s) => ({
          agents: s.agents.filter((a) => a.id !== ev.payload.id),
          selectedAgentId: s.selectedAgentId === ev.payload.id ? null : s.selectedAgentId,
          studioAgentId: s.studioAgentId === ev.payload.id ? null : s.studioAgentId,
        }));
        break;
      case 'agent:status_changed':
        set((s) => {
          const target = s.agents.find((a) => a.id === ev.payload.agentId);
          if (!target || target.status === ev.payload.status) return s;
          return {
            agents: s.agents.map((a) =>
              a.id === ev.payload.agentId ? { ...a, status: ev.payload.status } : a,
            ),
          };
        });
        break;
      case 'agent:quota_updated':
        set((s) => ({
          agents: s.agents.map((a) =>
            a.id === ev.payload.agentId
              ? { ...a, quota_used: ev.payload.quota_used, quota_limit: ev.payload.quota_limit }
              : a,
          ),
        }));
        break;
      case 'message:created':
        flushPendingStreamDeltas();
        if (pendingRoomHydration && ev.payload.room_id === pendingRoomHydration.roomId) {
          pendingRoomHydration.events.push({ type: 'created', message: ev.payload });
        }
        set((s) => {
          if (ev.payload.room_id !== s.activeRoomId) return s;
          if (s.messages.some((m) => m.id === ev.payload.id)) return s;
          const next = [...s.messages, ev.payload];
          if (next.length > MAX_RETAINED_MESSAGES) {
            return {
              messages: next.slice(next.length - MAX_RETAINED_MESSAGES),
              hasMoreMessages: true,
            };
          }
          return { messages: next };
        });
        break;
      case 'message:updated':
        if (pendingRoomHydration && ev.payload.room_id === pendingRoomHydration.roomId) {
          pendingRoomHydration.events.push({ type: 'updated', message: ev.payload });
        }
        set((s) => {
          if (!s.messages.some((m) => m.id === ev.payload.id)) return s;
          return {
            messages: s.messages.map((m) => (m.id === ev.payload.id ? ev.payload : m)),
          };
        });
        break;
      case 'message:delta': {
        const payload = ev.payload;
        const alreadyActive = Boolean(get().streamingBuffers[payload.tempId]);
        if (!alreadyActive && pendingDeltaMap.size === 0) {
          set((s) => {
            const prev = s.streamingBuffers[payload.tempId];
            const nextBuffers = {
              ...s.streamingBuffers,
              [payload.tempId]: {
                tempId: payload.tempId,
                roomId: payload.roomId,
                agentId: payload.agentId,
                discussionId: payload.discussionId,
                text: (prev?.text || '') + payload.delta,
                traceSteps: prev?.traceSteps || [],
              },
            };
            return {
              streamingBuffers: nextBuffers,
              ...rebuildStreamIndexes(nextBuffers),
            };
          });
          break;
        }
        const existingPending = pendingDeltaMap.get(payload.tempId);
        if (existingPending) {
          existingPending.delta += payload.delta;
        } else {
          pendingDeltaMap.set(payload.tempId, { ...payload });
        }
        scheduleDeltaFlush();
        break;
      }
      case 'message:trace':
        flushPendingStreamDeltas();
        set((s) => {
          const prev = s.streamingBuffers[ev.payload.tempId];
          const prevSteps = prev?.traceSteps || [];
          const idx = prevSteps.findIndex((st) => st.id === ev.payload.step.id);
          const nextSteps =
            idx >= 0
              ? prevSteps.map((st, i) => (i === idx ? ev.payload.step : st))
              : [...prevSteps, ev.payload.step];
          const actionLabel = ev.payload.step.title;
          const prevAction = s.agentLiveAction[ev.payload.agentId];
          const nextLiveAction =
            actionLabel && actionLabel !== prevAction
              ? { ...s.agentLiveAction, [ev.payload.agentId]: actionLabel }
              : s.agentLiveAction;
          const nextBuffers = {
            ...s.streamingBuffers,
            [ev.payload.tempId]: {
              tempId: ev.payload.tempId,
              roomId: ev.payload.roomId,
              agentId: ev.payload.agentId,
              discussionId: ev.payload.discussionId,
              text: prev?.text || '',
              traceSteps: nextSteps,
            },
          };
          return {
            streamingBuffers: nextBuffers,
            ...rebuildStreamIndexes(nextBuffers),
            agentLiveAction: nextLiveAction,
          };
        });
        break;
      case 'message:stream_done':
        flushPendingStreamDeltas();
        set((s) => {
          const finished = s.streamingBuffers[ev.payload.tempId];
          if (!finished) return s;
          const copy = { ...s.streamingBuffers };
          delete copy[ev.payload.tempId];
          const stillActiveForAgent = Object.values(copy).some(
            (sb) => sb.agentId === finished.agentId,
          );
          let nextLiveAction = s.agentLiveAction;
          if (!stillActiveForAgent && finished.agentId in s.agentLiveAction) {
            nextLiveAction = { ...s.agentLiveAction };
            delete nextLiveAction[finished.agentId];
          }
          return {
            streamingBuffers: copy,
            ...rebuildStreamIndexes(copy),
            agentLiveAction: nextLiveAction,
          };
        });
        break;
      case 'discussion:created':
        set((s) => ({
          discussions: s.discussions.some((d) => d.id === ev.payload.id)
            ? s.discussions
            : [...s.discussions, ev.payload],
        }));
        break;
      case 'discussion:updated':
        set((s) => ({
          discussions: s.discussions.map((d) => (d.id === ev.payload.id ? ev.payload : d)),
        }));
        break;
      case 'approval:created':
        set((s) => ({
          approvals: s.approvals.some((a) => a.id === ev.payload.id)
            ? s.approvals
            : [...s.approvals, ev.payload],
        }));
        break;
      case 'approval:updated':
        set((s) => ({
          approvals: s.approvals.map((a) => (a.id === ev.payload.id ? ev.payload : a)),
        }));
        break;
      case 'task:created':
        set((s) => ({
          tasks: s.tasks.some((t) => t.id === ev.payload.id) ? s.tasks : [ev.payload, ...s.tasks],
        }));
        break;
      case 'task:updated':
        set((s) => ({
          tasks: s.tasks.map((t) => (t.id === ev.payload.id ? ev.payload : t)),
        }));
        break;
      case 'task:deleted':
        set((s) => ({
          tasks: s.tasks.filter((t) => t.id !== ev.payload.id),
          selectedTaskId: s.selectedTaskId === ev.payload.id ? null : s.selectedTaskId,
        }));
        break;
      case 'memory:created':
        set((s) => ({
          memories: s.memories.some((m) => m.id === ev.payload.id)
            ? s.memories
            : [ev.payload, ...s.memories],
        }));
        break;
      case 'memory:updated':
        set((s) => ({
          memories: s.memories.map((m) => (m.id === ev.payload.id ? ev.payload : m)),
        }));
        break;
      case 'memory:deleted':
        set((s) => ({
          memories: s.memories.filter((m) => m.id !== ev.payload.id),
        }));
        break;
      case 'extension:event':
        break;
    }

    for (const listener of wsListeners) {
      try {
        listener(ev);
      } catch {
        // isolate subscriber errors from store updates
      }
    }
  },

  setActiveZone: (zone) =>
    set((s) => ({
      activeZone: zone,
      selectedAgentId: zone === 'collab' ? s.selectedAgentId : null,
      showMeetingPopover: false,
    })),

  setViewMode: (mode) => {
    set({ activeZone: 'collab', viewMode: mode });
    if (get().settings.rememberLastViewMode) {
      try {
        localStorage.setItem(LAST_VIEW_STORAGE_KEY, mode);
      } catch {
        // ignore localStorage failure
      }
    }
  },

  setTasksViewMode: (mode) => set({ activeZone: 'tasks', tasksViewMode: mode }),

  setGovernanceViewMode: (mode) => set({ activeZone: 'governance', governanceViewMode: mode }),

  setAssetsViewMode: (mode) => set({ activeZone: 'assets', assetsViewMode: mode }),

  toggleSidebar: () => set((s) => ({ sidebarCollapsed: !s.sidebarCollapsed })),

  selectAgent: (agentId) => set({ selectedAgentId: agentId }),

  setSelectedTaskId: (taskId) => set({ selectedTaskId: taskId }),

  openCommissionDraft: (source) => set({ activeZone: 'desk', commissionSource: source, selectedAgentId: null }),

  openTaskInBoard: (taskId) =>
    set({
      activeZone: 'tasks',
      tasksViewMode: 'board',
      selectedTaskId: taskId,
      selectedAgentId: null,
    }),

  openApprovalInGovernance: (approvalId) => {
    const approvals = get().approvals;
    const target = approvalId ? approvals.find((a) => a.id === approvalId) : null;
    const isResolved = target && target.status !== 'pending';
    set({
      activeZone: 'governance',
      governanceViewMode: isResolved ? 'audit' : 'queue',
      focusedApprovalId: approvalId ?? null,
      selectedAgentId: null,
    });
  },

  openAgentStudio: (mode, agentId) =>
    set((s) => ({
      activeZone: 'assets',
      assetsViewMode: 'studio',
      studioMode: mode,
      studioAgentId:
        mode === 'create'
          ? null
          : (agentId ?? s.studioAgentId ?? s.agents[0]?.id ?? null),
      selectedAgentId: null,
    })),

  openMemoryAssets: () =>
    set({
      activeZone: 'assets',
      assetsViewMode: 'memory',
      selectedAgentId: null,
    }),

  setReplyToMessage: (msgId) => set({ replyToMessageId: msgId }),

  setComposerDraft: (text) => set({ composerDraft: text }),

  appendMentionToComposer: (mentionText) =>
    set((s) => {
      const token = `@${mentionText} `;
      if (s.composerDraft.includes(token)) {
        return {
          activeZone: 'collab',
          viewMode: s.viewMode === 'office' || s.viewMode === 'overview' ? 'split' : s.viewMode,
        };
      }
      const prefix =
        s.composerDraft && !s.composerDraft.endsWith(' ')
          ? `${s.composerDraft} `
          : s.composerDraft;
      return {
        activeZone: 'collab',
        composerDraft: `${prefix}${token}`,
        viewMode: s.viewMode === 'office' || s.viewMode === 'overview' ? 'split' : s.viewMode,
      };
    }),

  focusMessage: (messageId) => {
    set((s) => ({
      activeZone: 'collab',
      highlightedMessageId: messageId,
      viewMode: s.viewMode === 'office' || s.viewMode === 'overview' ? 'split' : s.viewMode,
    }));
    setTimeout(() => {
      const el = document.getElementById(`msg-${messageId}`);
      if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 80);
    setTimeout(() => {
      set((s) => (s.highlightedMessageId === messageId ? { highlightedMessageId: null } : s));
    }, 2600);
  },

  jumpToRoomMessage: async (roomId, messageId) => {
    if (roomId && roomId !== get().activeRoomId) {
      await get().switchRoom(roomId);
    } else {
      set({ activeZone: 'collab' });
    }
    set((s) => ({
      activeZone: 'collab',
      viewMode: s.viewMode === 'office' || s.viewMode === 'overview' ? 'split' : s.viewMode,
    }));
    if (messageId) {
      get().focusMessage(messageId);
    }
  },

  toggleDiscussionExpanded: (discussionId, defaultExpanded = false) =>
    set((s) => {
      const effective =
        s.expandedDiscussionIds[discussionId] !== undefined
          ? s.expandedDiscussionIds[discussionId]
          : defaultExpanded;
      const nextValue = !effective;
      const copy = { ...s.expandedDiscussionIds };
      if (nextValue === defaultExpanded) {
        delete copy[discussionId];
      } else {
        copy[discussionId] = nextValue;
      }
      return { expandedDiscussionIds: copy };
    }),

  setSearchOpen: (open) => set({ searchOpen: open }),

  setShowMeetingPopover: (open) => set({ showMeetingPopover: open }),

  setShowSettings: (open, section) =>
    set((s) => ({
      showSettings: open,
      settingsSection: section ?? s.settingsSection,
    })),

  setShowIconSheet: (open) => set({ showIconSheet: open }),

  setError: (err) => set({ error: err }),
}));
