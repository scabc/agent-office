import type {
  ApprovalCategory,
  AttachmentRef,
  MemoryCategory,
} from './types.ts';

export const EXTENSION_API_VERSION = 1;

export type CapabilityStatus = 'stable' | 'beta' | 'reserved';

export type CapabilityCategory =
  | 'collaboration'
  | 'adapters'
  | 'governance'
  | 'knowledge'
  | 'automation'
  | 'channels'
  | 'ui'
  | 'desktop';

export interface CapabilityDescriptor {
  id: string;
  name: string;
  category: CapabilityCategory;
  status: CapabilityStatus;
  completenessPct: number;
  description: string;
  endpoints?: string[];
  extensionPoint?: string;
  notes?: string;
}

export interface AdapterDescriptor {
  type: string;
  label: string;
  builtin: boolean;
  status: CapabilityStatus;
  capabilities: {
    streaming: boolean;
    vision: boolean;
    tools: boolean;
    sessionResume: boolean;
    liveProbe: boolean;
  };
  description: string;
}

export interface SlashCommandDescriptor {
  command: string;
  usage: string;
  description: string;
  source: 'builtin' | 'extension';
  extensionId?: string;
}

export interface ActionDescriptor {
  name: string;
  title: string;
  category: ApprovalCategory;
  reversible: boolean;
  defaultCost: number;
  builtin: boolean;
  simulated: boolean;
  description: string;
}

export interface ExtensionManifest {
  id: string;
  name: string;
  version: string;
  apiVersion: number;
  description?: string;
  capabilities?: string[];
}

export interface SystemCapabilitiesResponse {
  apiVersion: number;
  schemaVersion: number;
  features: CapabilityDescriptor[];
  adapters: AdapterDescriptor[];
  actions: ActionDescriptor[];
  slashCommands: SlashCommandDescriptor[];
  extensions: ExtensionManifest[];
  reservedSlots: {
    channels: string[];
    triggers: string[];
    workflows: string[];
    toolProviders: string[];
    memoryProviders: string[];
  };
}

export interface InboundChannelMessage {
  externalMessageId?: string;
  senderName: string;
  senderExternalId?: string;
  roomId?: string;
  content: string;
  attachments?: AttachmentRef[];
  metadata?: Record<string, unknown>;
}

export interface OutboundChannelEvent {
  channelId: string;
  roomId: string;
  kind: 'message' | 'approval' | 'task';
  content: string;
  metadata?: Record<string, unknown>;
}

export interface TriggerSpec {
  id: string;
  name: string;
  schedule: string;
  roomId: string;
  prompt: string;
  enabled: boolean;
  nextRunAt?: string | null;
}

export interface WorkflowStepSpec {
  id: string;
  title: string;
  prompt: string;
  assigneeAgentId?: string | null;
  departmentId?: string | null;
  dependsOn?: string[];
  condition?: string;
}

export interface WorkflowSpec {
  id: string;
  name: string;
  description?: string;
  steps: WorkflowStepSpec[];
}

export interface ExternalToolSpec {
  providerId: string;
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  requiresApproval?: boolean;
}

export interface MemorySearchHit {
  id: string;
  source: string;
  content: string;
  score: number;
  category?: MemoryCategory;
  metadata?: Record<string, unknown>;
}

export interface DesktopNativeBridge {
  isDesktop: boolean;
  platform: string;
  bridgeVersion: number;
  capabilities: {
    pickDirectory: boolean;
    notify: boolean;
    openPath: boolean;
  };
  pickDirectory?: () => Promise<string | null>;
  notify?: (opts: { title: string; body: string }) => Promise<boolean>;
  openPath?: (targetPath: string) => Promise<boolean>;
}
