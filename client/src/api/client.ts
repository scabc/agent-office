import type { SystemCapabilitiesResponse } from '@shared/extensions';
import type {
  AdapterType,
  AgentConfig,
  AgentPublic,
  AgentStatus,
  AgentTestResult,
  ApprovalRequest,
  AttachmentRef,
  AuthStatus,
  BackupFileInfo,
  BrainCliPreset,
  BrainSource,
  CliModelsResponse,
  CliPermissionMode,
  CliSessionInfo,
  Department,
  DiscoveredCli,
  LogEntry,
  MemoryCategory,
  MemoryItem,
  Message,
  MessagesPageResponse,
  OfficeSettings,
  OfficeSnapshot,
  ProviderId,
  ProviderKeyInfo,
  Room,
  RoomStatus,
  SystemInfo,
  CommissionDelivery,
  ImageReviewPin,
  TaskItem,
  TaskPriority,
  TaskStatus,
} from '@shared/types';

let unauthorizedHandler: (() => void) | null = null;

export function setUnauthorizedHandler(fn: (() => void) | null): void {
  unauthorizedHandler = fn;
}

async function request<T>(url: string, options?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json', ...(options?.headers || {}) },
    ...options,
  });
  const data = (await res.json().catch(() => ({}))) as T & { error?: string; authRequired?: boolean };
  if (!res.ok) {
    if (res.status === 401 && data.authRequired && unauthorizedHandler) {
      unauthorizedHandler();
    }
    const err = new Error(data.error || `请求失败 (${res.status})`) as Error & {
      status?: number;
      authRequired?: boolean;
    };
    err.status = res.status;
    err.authRequired = data.authRequired;
    throw err;
  }
  return data;
}

export const api = {
  // Auth
  getAuthStatus: () => request<AuthStatus>('/api/auth/status'),
  login: (password: string) =>
    request<{ ok: boolean; passwordEnabled: boolean; authenticated: boolean }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ password }),
    }),
  logout: () => request<{ ok: boolean }>('/api/auth/logout', { method: 'POST' }),
  updatePassword: (body: { enabled: boolean; currentPassword?: string; newPassword?: string }) =>
    request<{ ok: boolean; settings: OfficeSettings }>('/api/auth/password', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  // Bootstrap & Discovery
  getBootstrap: () => request<OfficeSnapshot>('/api/bootstrap'),
  discoverClis: (refresh = false) =>
    request<{ clis: DiscoveredCli[] }>(`/api/adapters/discover${refresh ? '?refresh=1' : ''}`),
  listCliModels: (preset: string, refresh = false) =>
    request<CliModelsResponse>(
      `/api/adapters/models?preset=${encodeURIComponent(preset)}${refresh ? '&refresh=1' : ''}`,
    ),
  launchCliAuth: (preset: string) =>
    request<{ ok: boolean; launched: boolean; command: string; message: string }>(
      '/api/adapters/auth/launch',
      {
        method: 'POST',
        body: JSON.stringify({ preset }),
      },
    ),

  // Settings & Provider Secrets
  getSettings: () => request<{ settings: OfficeSettings }>('/api/settings'),
  updateSettings: (patch: Partial<OfficeSettings>) =>
    request<{ settings: OfficeSettings }>('/api/settings', {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),
  listProviderKeys: () => request<{ providers: ProviderKeyInfo[] }>('/api/secrets/providers'),
  setProviderKey: (provider: ProviderId, apiKey: string) =>
    request<{ provider: ProviderKeyInfo }>(`/api/secrets/providers/${provider}`, {
      method: 'PUT',
      body: JSON.stringify({ apiKey }),
    }),
  deleteProviderKey: (provider: ProviderId) =>
    request<{ ok: boolean; providers: ProviderKeyInfo[] }>(`/api/secrets/providers/${provider}`, {
      method: 'DELETE',
    }),
  testProviderKey: (provider: ProviderId, body?: { baseUrl?: string; apiKey?: string }) =>
    request<{ ok: boolean; message: string }>(`/api/secrets/providers/${provider}/test`, {
      method: 'POST',
      body: JSON.stringify(body || {}),
    }),

  // Departments & Agents
  createDepartment: (body: { name: string; color: string; description?: string }) =>
    request<Department>('/api/departments', { method: 'POST', body: JSON.stringify(body) }),
  updateDepartment: (id: string, body: { name?: string; color?: string; description?: string }) =>
    request<Department>(`/api/departments/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
  deleteDepartment: (id: string) =>
    request<{ ok: boolean }>(`/api/departments/${id}`, { method: 'DELETE' }),
  testAgentConnection: (body: {
    adapter_type: AdapterType;
    config: AgentConfig;
    liveProbe?: boolean;
  }) =>
    request<AgentTestResult>('/api/agents/test', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  createAgent: (body: {
    name: string;
    department_id: string;
    color: string;
    role_prompt: string;
    adapter_type: AdapterType;
    config: AgentConfig;
    quota_limit: number;
  }) => request<AgentPublic>('/api/agents', { method: 'POST', body: JSON.stringify(body) }),
  updateAgent: (
    id: string,
    body: Partial<{
      name: string;
      department_id: string;
      color: string;
      role_prompt: string;
      adapter_type: AdapterType;
      config: AgentConfig;
      status: AgentStatus;
      quota_limit: number;
    }>,
  ) => request<AgentPublic>(`/api/agents/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
  deleteAgent: (id: string) =>
    request<{ ok: boolean }>(`/api/agents/${id}`, { method: 'DELETE' }),
  abortAgentTurn: (id: string) =>
    request<{ ok: boolean; aborted: boolean }>(`/api/agents/${id}/abort`, { method: 'POST' }),
  resetAgentQuota: (id: string) =>
    request<{ agent: AgentPublic }>(`/api/agents/${id}/reset-quota`, { method: 'POST' }),
  getAgentSession: (id: string, roomId: string) =>
    request<{ session: CliSessionInfo | null; supportsSessionResume: boolean }>(
      `/api/agents/${id}/session?room_id=${encodeURIComponent(roomId)}`,
    ),
  resetAgentSession: (id: string, roomId?: string) =>
    request<{ ok: boolean; cleared: number }>(
      `/api/agents/${id}/session${roomId ? `?room_id=${encodeURIComponent(roomId)}` : ''}`,
      { method: 'DELETE' },
    ),
  probeAgent: (id: string, liveProbe = false) =>
    request<AgentTestResult>(`/api/agents/${id}/probe`, {
      method: 'POST',
      body: JSON.stringify({ liveProbe }),
    }),
  seedDemoTeam: () =>
    request<{ agents: AgentPublic[]; seeded: boolean }>('/api/demo/seed-team', { method: 'POST' }),
  seedLocalCliTeam: (body?: {
    presetIds?: string[];
    workingDir?: string;
    permissionMode?: CliPermissionMode;
    departmentId?: string;
  }) =>
    request<{ agents: AgentPublic[]; totalInstalled: number }>('/api/local-cli/seed-team', {
      method: 'POST',
      body: JSON.stringify(body || {}),
    }),

  // Messages & Approvals
  listMessagesPage: (params: {
    room_id?: string;
    before?: string | number;
    before_id?: string;
    limit?: number;
    q?: string;
    sender_id?: string;
  }) => {
    const qs = new URLSearchParams();
    if (params.room_id) qs.set('room_id', params.room_id);
    if (params.before !== undefined) qs.set('before', String(params.before));
    if (params.before_id) qs.set('before_id', params.before_id);
    if (params.limit !== undefined) qs.set('limit', String(params.limit));
    if (params.q) qs.set('q', params.q);
    if (params.sender_id) qs.set('sender_id', params.sender_id);
    return request<MessagesPageResponse>(`/api/messages?${qs.toString()}`);
  },
  sendMessage: (body: {
    room_id?: string;
    content: string;
    reply_to_id?: string | null;
    attachments?: AttachmentRef[];
  }) => request<{ message: Message }>('/api/messages', { method: 'POST', body: JSON.stringify(body) }),
  retryMessage: (messageId: string) =>
    request<{ ok: boolean; started: boolean; targetAgentIds: string[] }>(
      `/api/messages/${messageId}/retry`,
      { method: 'POST' },
    ),
  stopDiscussion: (discussionId: string) =>
    request<{ discussion: unknown }>(`/api/discussions/${discussionId}/stop`, { method: 'POST' }),
  decideApproval: (approvalId: string, decision: 'approve' | 'reject') =>
    request<{ approval: ApprovalRequest }>(`/api/approvals/${approvalId}/decide`, {
      method: 'POST',
      body: JSON.stringify({ decision }),
    }),

  // Breakout Meeting Rooms
  createRoom: (body: { name?: string; topic: string; memberAgentIds?: string[] }) =>
    request<{ room: Room }>('/api/rooms', { method: 'POST', body: JSON.stringify(body) }),
  updateRoom: (
    id: string,
    body: { name?: string; topic?: string; status?: RoomStatus; memberAgentIds?: string[] },
  ) => request<{ room: Room }>(`/api/rooms/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
  concludeRoom: (id: string) =>
    request<{ room: Room; conclusionCard: Message }>(`/api/rooms/${id}/conclude`, { method: 'POST' }),
  deleteRoom: (id: string) => request<{ ok: boolean }>(`/api/rooms/${id}`, { method: 'DELETE' }),

  // Tasks
  createTask: (body: {
    acceptance?: string;
    referenceImageIds?: string[];
    requiresImages?: boolean;
    reviewerAgentId?: string;
    autoReview?: boolean;
    room_id?: string;
    title: string;
    description?: string;
    status?: TaskStatus;
    priority?: TaskPriority;
    assignee_agent_id?: string | null;
    department_id?: string | null;
    source_message_id?: string | null;
  }) => request<{ task: TaskItem }>('/api/tasks', { method: 'POST', body: JSON.stringify(body) }),
  updateTask: (
    id: string,
    body: Partial<{
      title: string;
      description: string;
      status: TaskStatus;
      priority: TaskPriority;
      assignee_agent_id: string | null;
      department_id: string | null;
    }>,
  ) => request<{ task: TaskItem }>(`/api/tasks/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
  deleteTask: (id: string) => request<{ ok: boolean }>(`/api/tasks/${id}`, { method: 'DELETE' }),
  handoffTask: (id: string, body: { fromAgent: string; toAgent: string; note: string }) =>
    request<{ task: TaskItem }>(`/api/tasks/${id}/handoff`, { method: 'POST', body: JSON.stringify(body) }),
  listDeliveries: (id: string, signal?: AbortSignal) =>
    request<{ deliveries: CommissionDelivery[]; references: AttachmentRef[] }>(`/api/tasks/${encodeURIComponent(id)}/deliveries`, { signal }),
  submitDeliveryImages: (id: string, body: { imageIds: string[]; evidence: string }) =>
    request<{ task: TaskItem }>(`/api/tasks/${encodeURIComponent(id)}/deliveries`, { method: 'POST', body: JSON.stringify(body) }),
  runRelayReview: (id: string, receiptId: string, reviewerAgentId: string) =>
    request<{ task: TaskItem }>(`/api/tasks/${encodeURIComponent(id)}/relay-review`, { method: 'POST', body: JSON.stringify({receiptId,reviewerAgentId}) }),
  replaceReviewer: (id: string, body: { receiptId: string; reviewerAgentId: string; authorize: true }) =>
    request<{ task: TaskItem }>(`/api/tasks/${encodeURIComponent(id)}/reviewer`, { method: 'POST', body: JSON.stringify(body) }),
  reviewTask: (id: string, body: { receiptId: string; decision: 'accept' | 'revise'; note?: string; pins?: ImageReviewPin[] }) =>
    request<{ task: TaskItem }>(`/api/tasks/${id}/review`, { method: 'POST', body: JSON.stringify(body) }),
  answerCommission: (id: string, body: { receiptId: string; answer: string }) =>
    request<{ task: TaskItem }>(`/api/tasks/${encodeURIComponent(id)}/answer`, { method: 'POST', body: JSON.stringify(body) }),
  dispatchTask: (id: string) =>
    request<{ ok: boolean; task: TaskItem; message: Message }>(`/api/tasks/${id}/dispatch`, {
      method: 'POST',
    }),

  // Shared Memories
  createMemory: (body: {
    scope?: 'company' | 'department' | 'agent';
    department_id?: string | null;
    agent_id?: string | null;
    category?: MemoryCategory;
    content: string;
    pinned?: boolean;
    source_message_id?: string | null;
  }) => request<{ memory: MemoryItem }>('/api/memories', { method: 'POST', body: JSON.stringify(body) }),
  updateMemory: (
    id: string,
    body: Partial<{
      content: string;
      category: MemoryCategory;
      pinned: boolean;
      superseded_by: string | null;
    }>,
  ) => request<{ memory: MemoryItem }>(`/api/memories/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
  deleteMemory: (id: string) => request<{ ok: boolean }>(`/api/memories/${id}`, { method: 'DELETE' }),
  extractMemories: (roomId?: string) =>
    request<{ created: MemoryItem[]; mode: 'live' | 'heuristic' }>('/api/memories/extract', {
      method: 'POST',
      body: JSON.stringify({ roomId }),
    }),

  // Uploads & Orchestrator Brain
  uploadAttachment: (body: { name: string; mimeType: string; base64Data: string }) =>
    request<{ attachment: AttachmentRef }>('/api/uploads', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  getBrainStatus: () =>
    request<{
      enabled: boolean;
      source: BrainSource;
      resolvedSource?: 'local_cli' | 'provider' | 'heuristic';
      provider: ProviderId;
      model: string;
      cliPreset: BrainCliPreset;
      reasoningEffort: 'low' | 'medium' | 'high';
      baseUrl: string;
      hasLiveKey: boolean;
      mode: 'live' | 'heuristic';
      detectedClis?: Array<{ id: string; name: string; binaryPath: string }>;
    }>('/api/brain/status'),
  testBrain: () =>
    request<{
      ok: boolean;
      mode: 'live' | 'heuristic';
      source: BrainSource;
      resolvedSource?: 'local_cli' | 'provider' | 'heuristic';
      provider: ProviderId;
      model: string;
      cliPreset?: BrainCliPreset;
      detectedClis?: Array<{ id: string; name: string; binaryPath: string }>;
      latencyMs: number;
      message: string;
    }>('/api/brain/test', { method: 'POST' }),

  // Data & Backups
  exportHistoryUrl: (format: 'json' | 'markdown') => `/api/data/export?format=${format}`,
  backupNow: () =>
    request<{ backup: BackupFileInfo; backups: BackupFileInfo[] }>('/api/data/backup', {
      method: 'POST',
    }),
  restoreBackup: (body: { filename?: string; base64Db?: string }) =>
    request<{ ok: boolean; snapshot: OfficeSnapshot }>('/api/data/restore', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  removeDemoTeam: (confirmRoomName: string) =>
    request<{ ok: boolean; deletedIds: string[] }>('/api/data/remove-demo-team', {
      method: 'POST',
      body: JSON.stringify({ confirmRoomName }),
    }),
  resetAllData: (confirmRoomName: string) =>
    request<{ ok: boolean; snapshot: OfficeSnapshot }>('/api/data/reset', {
      method: 'POST',
      body: JSON.stringify({ confirmRoomName }),
    }),

  // System & Logs
  getHealth: () =>
    request<{ ok: boolean; service: string; version: string; uptimeSec: number; dbOk: boolean }>(
      '/api/health',
    ),
  getSystemInfo: () => request<SystemInfo>('/api/system'),
  getSystemLogs: (limit = 200) =>
    request<{ logs: LogEntry[] }>(`/api/system/logs?limit=${limit}`),

  // Capabilities & Extension SPI
  getCapabilities: () => request<SystemCapabilitiesResponse>('/api/capabilities'),
  getExtensions: () =>
    request<{
      apiVersion: number;
      extensions: SystemCapabilitiesResponse['extensions'];
      reservedSlots: SystemCapabilitiesResponse['reservedSlots'];
    }>('/api/extensions'),
  getExtensionKv: (namespace: string) =>
    request<{ namespace: string; items: Array<{ key: string; value: unknown; updated_at: string }> }>(
      `/api/extensions/kv/${encodeURIComponent(namespace)}`,
    ),
  setExtensionKv: (namespace: string, key: string, value: unknown) =>
    request<{ namespace: string; item: { key: string; value: unknown; updated_at: string } }>(
      `/api/extensions/kv/${encodeURIComponent(namespace)}/${encodeURIComponent(key)}`,
      {
        method: 'PUT',
        body: JSON.stringify({ value }),
      },
    ),
  deleteExtensionKv: (namespace: string, key: string) =>
    request<{ ok: boolean }>(
      `/api/extensions/kv/${encodeURIComponent(namespace)}/${encodeURIComponent(key)}`,
      { method: 'DELETE' },
    ),
};
