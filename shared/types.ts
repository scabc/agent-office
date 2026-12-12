export type RoomType = 'main' | 'meeting';
export type RoomStatus = 'active' | 'idle' | 'archived';

export interface Room {
  id: string;
  name: string;
  type: RoomType;
  parent_room_id: string | null;
  topic: string | null;
  status: RoomStatus;
  member_agent_ids?: string[];
  created_at: string;
}

export interface Department {
  id: string;
  name: string;
  color: string;
  floor_zone_order: number;
  description: string | null;
  created_at: string;
}

export type AgentStatus = 'idle' | 'thinking' | 'working' | 'waiting_approval' | 'offline';

export type AdapterType =
  | 'openai_compat'
  | 'anthropic'
  | 'gemini'
  | 'local_cli'
  | 'mock'
  | 'mcp'
  | 'webhook';

export type CliPresetId =
  | 'claude'
  | 'codex'
  | 'gemini'
  | 'agy'
  | 'opencode'
  | 'kiro'
  | 'openclaw'
  | 'qwen'
  | 'aider'
  | 'ollama'
  | 'cursor'
  | 'goose'
  | 'amp'
  | 'copilot'
  | 'llm'
  | 'custom';

export type CliPermissionMode = 'chat_only' | 'read_repo' | 'workspace_write';
export type CliInputMode = 'stdin' | 'arg_template' | 'temp_file';

export interface AgentConfig {
  // API adapters
  baseUrl?: string;
  apiKey?: string;
  model?: string;
  apiMode?: 'auto' | 'responses' | 'chat_completions';
  reasoningEffort?: 'low' | 'medium' | 'high';
  // Local CLI adapter
  cliPreset?: CliPresetId;
  cliCommand?: string;
  cliArgs?: string[];
  cliExtraArgs?: string[];
  cliInputMode?: CliInputMode;
  cliPermissionMode?: CliPermissionMode;
  cliTimeoutSec?: number;
  cliIdleTimeoutSec?: number;
  cliEnv?: Record<string, string>;
  workingDir?: string;
  cliSessionResume?: boolean;
  // MCP / Webhook adapters
  mcpEndpoint?: string;
  webhookUrl?: string;
}

export interface AgentPublic {
  id: string;
  name: string;
  department_id: string;
  avatar_seed: string;
  color: string;
  role_prompt: string;
  adapter_type: AdapterType;
  config_summary: {
    baseUrl?: string;
    model?: string;
    apiMode?: 'auto' | 'responses' | 'chat_completions';
    reasoningEffort?: 'low' | 'medium' | 'high';
    cliPreset?: CliPresetId;
    cliCommand?: string;
    cliArgs?: string[];
    cliExtraArgs?: string[];
    cliInputMode?: CliInputMode;
    cliPermissionMode?: CliPermissionMode;
    cliTimeoutSec?: number;
    cliIdleTimeoutSec?: number;
    workingDir?: string;
    cliSessionResume?: boolean;
    cliEnvKeys?: string[];
    hasApiKey: boolean;
    apiKeyPreview?: string;
    mcpEndpoint?: string;
    webhookUrl?: string;
  };
  status: AgentStatus;
  quota_limit: number;
  quota_used: number;
  desk_slot: number;
  created_at: string;
}

export type DiscussionStatus = 'active' | 'completed' | 'stopped';

export interface Discussion {
  id: string;
  room_id: string;
  trigger_message_id: string;
  participant_agent_ids: string[];
  summary: string;
  turn_count: number;
  status: DiscussionStatus;
  created_at: string;
  updated_at: string;
}

export type MessageKind = 'text' | 'task_card' | 'approval_card';
export type SenderType = 'user' | 'agent' | 'system';

export interface TaskCardMeta {
  title: string;
  status: 'in_progress' | 'done' | 'blocked';
  summary: string;
  links?: { label: string; url: string }[];
  cost?: number;
}

export interface ApprovalCardMeta {
  approvalId: string;
  actionName: string;
  category: ApprovalCategory;
  estimatedCost: number;
  title: string;
  summary: string;
  payload: Record<string, unknown>;
  status: ApprovalStatus;
  result?: Record<string, unknown> | null;
}

export interface AttachmentRef {
  id: string;
  name: string;
  mimeType: string;
  sizeBytes: number;
  isImage: boolean;
  url: string;
  textPreview?: string;
}

export type TraceStepKind = 'thinking' | 'tool_use' | 'tool_result' | 'status';
export type TraceStepStatus = 'running' | 'done' | 'error';

export interface AgentTraceStep {
  id: string;
  kind: TraceStepKind;
  title: string;
  detail?: string;
  toolName?: string;
  status: TraceStepStatus;
  startedAt: number;
  durationMs?: number;
}

export interface CliSessionInfo {
  room_id: string;
  agent_id: string;
  cli_preset: string;
  session_id: string;
  model?: string | null;
  working_dir?: string | null;
  turn_count: number;
  updated_at: string;
}

export interface CliDiagnosticMeta {
  command: string;
  argsPreview: string;
  exitCode: number | null;
  stderrSnippet?: string;
  workingDir?: string;
  hint?: string;
}

export interface MessageMetadata {
  taskCard?: TaskCardMeta;
  approvalCard?: ApprovalCardMeta;
  attachments?: AttachmentRef[];
  brainPlan?: {
    rationale: string;
    targetAgentIds: string[];
    taskIds?: string[];
  };
  cost?: number;
  adapterType?: AdapterType;
  usedMemoryIds?: string[];
  traceSteps?: AgentTraceStep[];
  cliSessionId?: string;
  cliResumed?: boolean;
  durationMs?: number;
  cliDiagnostic?: CliDiagnosticMeta;
  extensions?: Record<string, unknown>;
}

export type TaskStatus = 'todo' | 'in_progress' | 'review' | 'done';
export interface ImageReviewPin { imageId: string; x: number; y: number; note: string }

export interface CommissionReviewAttempt {
  run_id: string;
  reviewer_agent_id: string;
  status: 'running' | 'reported' | 'blocked';
  report: string | null;
  error: string | null;
  created_at: string;
  finished_at: string | null;
}

export interface CommissionDelivery {
  review_attempts?: CommissionReviewAttempt[];
  pins?: ImageReviewPin[];
  images?: AttachmentRef[];
  origin?: "agent" | "manual";
  receipt_id: string;
  evidence: string;
  requested_changes: string | null;
  decision: 'accept' | 'revise' | null;
  review_note: string | null;
  created_at: string;
}

export type TaskPriority = 'low' | 'medium' | 'high';

export interface TaskItem {
  id: string;
  room_id: string;
  title: string;
  description: string;
  status: TaskStatus;
  priority: TaskPriority;
  assignee_agent_id: string | null;
  department_id: string | null;
  source_message_id: string | null;
  deliverable_summary: string | null;
  acceptance?: string | null;
  requires_images?: number;
  reviewer_agent_id?: string | null;
  auto_review?: number;
  relay_state?: 'ready' | 'running' | 'blocked' | 'reported' | null;
  relay_receipt_id?: string | null;
  relay_report?: string | null;
  receipt_message_id?: string | null;
  waiting_for?: string | null;
  clarification_options?: string | null;
  clarification_reply?: string | null;
  handoff_note?: string | null;
  revision_feedback?: string | null;
  active_run_id?: string | null;
  last_error?: string | null;
  created_at: string;
  updated_at: string;
}

export type MemoryScope = 'company' | 'department' | 'agent';
export type MemoryCategory = 'decision' | 'guideline' | 'fact' | 'preference';

export interface MemoryItem {
  id: string;
  scope: MemoryScope;
  department_id: string | null;
  agent_id: string | null;
  category: MemoryCategory;
  content: string;
  pinned: boolean;
  source_message_id: string | null;
  source_room_id?: string | null;
  superseded_by?: string | null;
  created_at: string;
  updated_at: string;
}

export interface Message {
  id: string;
  room_id: string;
  sender_type: SenderType;
  sender_id: string;
  reply_to_id: string | null;
  discussion_id: string | null;
  kind: MessageKind;
  content: string;
  mentions: string[];
  metadata: MessageMetadata | null;
  created_at: string;
}

export type ApprovalCategory = 'spend' | 'irreversible';
export type ApprovalStatus = 'pending' | 'approved' | 'rejected' | 'executed' | 'failed';

export interface ApprovalRequest {
  id: string;
  room_id: string;
  message_id: string;
  agent_id: string;
  action_name: string;
  category: ApprovalCategory;
  estimated_cost: number;
  title: string;
  summary: string;
  payload: Record<string, unknown>;
  status: ApprovalStatus;
  result: Record<string, unknown> | null;
  decided_at: string | null;
  created_at: string;
}

export type CliAuthStatus = 'authenticated' | 'partial' | 'unauthenticated' | 'offline' | 'unknown';

export interface DiscoveredCli {
  id: CliPresetId;
  name: string;
  command: string;
  binaryPath: string | null;
  installed: boolean;
  version?: string | null;
  category: 'coding_agent' | 'local_model' | 'general_cli' | 'custom';
  recommendedArgs: string[];
  suggestedModels?: string[];
  supportsPermissions?: boolean;
  supportsStreamJson?: boolean;
  supportsWorkingDir?: boolean;
  supportsSessionResume?: boolean;
  loginHint?: string;
  loginCommand?: string;
  authEnvKeys?: string[];
  authStatus?: CliAuthStatus;
  authDetail?: string;
  description: string;
  models?: string[];
}

export interface AgentTestResult {
  ok: boolean;
  message: string;
  version?: string | null;
  binaryPath?: string | null;
  latencyMs?: number;
  sampleOutput?: string;
  hint?: string;
}

export type ModelTier = 'flagship' | 'balanced' | 'fast' | 'reasoning' | 'free' | 'local';

export interface CliModelOption {
  id: string;
  label: string;
  provider?: string;
  tier?: ModelTier;
  contextWindow?: string;
  description?: string;
  isDefault?: boolean;
  source: 'live' | 'catalog';
}

export interface CliModelsResponse {
  preset: string;
  models: CliModelOption[];
  source: 'live' | 'catalog';
  authWarning?: string | null;
  fetchedAt: string;
}

export type ProviderId = 'openai' | 'deepseek' | 'openrouter' | 'anthropic' | 'gemini' | 'custom';

export type BrainSource = 'auto' | 'provider' | 'local_cli';
export type BrainCliPreset = '' | Exclude<CliPresetId, 'ollama' | 'custom'>;
export type UiTheme = 'classic' | 'crystal';

export interface OfficeSettings {
  // Room
  roomName: string;
  welcomeText: string;
  discussionFolding: boolean;
  maxRelayRounds: number;
  showMessageCost: boolean;
  // Agents & Keys
  defaultQuotaLimit: number;
  cliPathOverrides: Record<string, string>;
  // Approvals & Safety
  spendApprovalThreshold: number;
  requireApprovalFor: {
    spend: boolean;
    publish: boolean;
    delete: boolean;
    externalMessage: boolean;
  };
  approvalTimeoutMinutes: number | null;
  passwordEnabled: boolean;
  // Appearance & Motion
  uiTheme: UiTheme;
  animationsEnabled: boolean;
  reduceMotion: boolean;
  defaultOfficeZoom: 1 | 2;
  rememberLastViewMode: boolean;
  // Model-Agnostic Orchestrator Brain
  brainEnabled: boolean;
  brainSource: BrainSource;
  brainProvider: ProviderId;
  brainModel: string;
  brainBaseUrl: string;
  brainCliPreset: BrainCliPreset;
  brainReasoningEffort: 'low' | 'medium' | 'high';
}

export interface ProviderKeyInfo {
  provider: ProviderId;
  label: string;
  defaultBaseUrl: string;
  hasKey: boolean;
  keyPreview?: string;
  updatedAt?: string;
}

export interface BackupFileInfo {
  filename: string;
  kind: 'auto' | 'manual';
  sizeBytes: number;
  createdAt: string;
}

export interface LogEntry {
  ts: string;
  level: 'info' | 'warn' | 'error';
  event: string;
  meta?: Record<string, unknown>;
}

export interface AuthStatus {
  passwordEnabled: boolean;
  authenticated: boolean;
}

export interface SystemInfo {
  version: string;
  uptimeSec: number;
  port: number;
  bindHost: string;
  lanWarning: boolean;
  dataDir: string;
  dbSizeBytes: number;
  schemaVersion: number;
  agentCount: number;
  messageCount: number;
  pendingApprovals: number;
  passwordEnabled: boolean;
  backups: BackupFileInfo[];
}

export interface OfficeSnapshot {
  rooms: Room[];
  departments: Department[];
  agents: AgentPublic[];
  discussions: Discussion[];
  messages: Message[];
  hasMoreMessages?: boolean;
  approvals: ApprovalRequest[];
  tasks: TaskItem[];
  memories: MemoryItem[];
  settings: OfficeSettings;
}

export interface MessagesPageResponse {
  messages: Message[];
  hasMore: boolean;
  nextCursor: number | null;
}

export type WSEvent =
  | { type: 'snapshot'; payload: OfficeSnapshot }
  | { type: 'room:created'; payload: Room }
  | { type: 'room:updated'; payload: Room }
  | { type: 'room:deleted'; payload: { id: string } }
  | { type: 'settings:updated'; payload: OfficeSettings }
  | { type: 'department:created'; payload: Department }
  | { type: 'department:updated'; payload: Department }
  | { type: 'department:deleted'; payload: { id: string } }
  | { type: 'agent:created'; payload: AgentPublic }
  | { type: 'agent:updated'; payload: AgentPublic }
  | { type: 'agent:deleted'; payload: { id: string } }
  | { type: 'agent:status_changed'; payload: { agentId: string; status: AgentStatus } }
  | { type: 'agent:quota_updated'; payload: { agentId: string; quota_used: number; quota_limit: number } }
  | { type: 'message:created'; payload: Message }
  | { type: 'message:updated'; payload: Message }
  | { type: 'message:delta'; payload: { tempId: string; roomId: string; agentId: string; discussionId: string | null; delta: string } }
  | { type: 'message:trace'; payload: { tempId: string; roomId: string; agentId: string; discussionId: string | null; step: AgentTraceStep } }
  | { type: 'message:stream_done'; payload: { tempId: string } }
  | { type: 'discussion:created'; payload: Discussion }
  | { type: 'discussion:updated'; payload: Discussion }
  | { type: 'approval:created'; payload: ApprovalRequest }
  | { type: 'approval:updated'; payload: ApprovalRequest }
  | { type: 'task:created'; payload: TaskItem }
  | { type: 'task:updated'; payload: TaskItem }
  | { type: 'task:deleted'; payload: { id: string } }
  | { type: 'memory:created'; payload: MemoryItem }
  | { type: 'memory:updated'; payload: MemoryItem }
  | { type: 'memory:deleted'; payload: { id: string } }
  | {
      type: 'extension:event';
      payload: {
        extensionId: string;
        eventName: string;
        roomId?: string | null;
        data: Record<string, unknown>;
        ts: string;
      };
    };
