import { Router } from 'express';
import type {
  ActionDescriptor,
  AdapterDescriptor,
  CapabilityDescriptor,
  ExtensionManifest,
  ExternalToolSpec,
  MemorySearchHit,
  OutboundChannelEvent,
  SlashCommandDescriptor,
  SystemCapabilitiesResponse,
  TriggerSpec,
  WorkflowSpec,
  InboundChannelMessage,
} from '../../shared/extensions.ts';
import { EXTENSION_API_VERSION } from '../../shared/extensions.ts';
import type { AgentPublic, Message, TaskCardMeta } from '../../shared/types.ts';
import { listAdapterDescriptors } from '../adapters/index.ts';
import type { OfficeRepo } from '../db/repo.ts';
import { CURRENT_SCHEMA_VERSION } from '../db/schema.ts';
import { listActionDescriptors } from './actions.ts';
import type { OfficeHub } from './hub.ts';
import type { EventLogger } from './logger.ts';
import type { FlowOutcome, Orchestrator } from './orchestrator.ts';
import type { PolicyGate } from './policyGate.ts';

export interface SlashCommandContext {
  roomId: string;
  rawInput: string;
  argsText: string;
  userMessage: Message;
  repo: OfficeRepo;
  hub: OfficeHub;
  orchestrator: Orchestrator;
}

export interface SlashCommandResult {
  handled: boolean;
  systemReply?: string;
  taskCard?: TaskCardMeta;
}

export interface SlashCommandExtension {
  command: string;
  usage: string;
  description: string;
  extensionId?: string;
  execute: (
    ctx: SlashCommandContext,
  ) => Promise<SlashCommandResult | void> | SlashCommandResult | void;
}

export interface OrchestratorHooks {
  beforeUserMessage?: (ctx: {
    roomId: string;
    content: string;
    userMessage: Message;
  }) => void | Promise<void>;
  afterAgentTurn?: (ctx: {
    roomId: string;
    agent: AgentPublic;
    message: Message;
    hop: number;
    status: 'ok' | 'error';
  }) => void | Promise<void>;
  onFlowCompleted?: (ctx: {
    roomId: string;
    triggerMessageId: string;
    outcome: FlowOutcome;
  }) => void | Promise<void>;
  onMeetingConcluded?: (ctx: {
    roomId: string;
    conclusionCard: Message;
  }) => void | Promise<void>;
}

export interface ChannelBridgeAdapter {
  id: string;
  name: string;
  handleInbound: (
    body: unknown,
    headers: Record<string, string | string[] | undefined>,
  ) => Promise<InboundChannelMessage> | InboundChannelMessage;
  sendOutbound?: (event: OutboundChannelEvent) => Promise<void>;
}

export interface TriggerProvider {
  id: string;
  name: string;
  listTriggers: () => Promise<TriggerSpec[]> | TriggerSpec[];
  triggerNow?: (triggerId: string) => Promise<void>;
}

export interface WorkflowRunner {
  id: string;
  name: string;
  listWorkflows: () => Promise<WorkflowSpec[]> | WorkflowSpec[];
  startWorkflow?: (workflowId: string, input: Record<string, unknown>) => Promise<{ runId: string }>;
}

export interface ToolProvider {
  id: string;
  name: string;
  transport: 'http' | 'stdio' | 'in_process';
  listTools: () => Promise<ExternalToolSpec[]> | ExternalToolSpec[];
  invokeTool: (
    toolName: string,
    args: Record<string, unknown>,
    ctx: { roomId: string; agentId: string },
  ) => Promise<unknown>;
}

export interface MemorySearchProvider {
  id: string;
  name: string;
  search: (query: {
    roomId: string;
    agentId: string;
    departmentId: string;
    prompt: string;
    limit: number;
  }) => Promise<MemorySearchHit[]> | MemorySearchHit[];
}

export interface ExtensionRuntimeContext {
  repo: OfficeRepo;
  hub: OfficeHub;
  policyGate: PolicyGate;
  orchestrator?: Orchestrator;
  logger?: EventLogger;
  dataDir: string;
}

export interface OfficeExtension {
  manifest: ExtensionManifest;
  setup: (
    host: ExtensionHost,
    ctx: ExtensionRuntimeContext,
  ) => void | (() => void | Promise<void>) | Promise<void | (() => void | Promise<void>)>;
}

const BUILTIN_SLASH_COMMANDS: SlashCommandDescriptor[] = [
  { command: '/plan', usage: '/plan <复杂需求>', description: '由总控大脑智能拆解任务并并行派发', source: 'builtin' },
  { command: '/task', usage: '/task <标题> [@成员]', description: '创建任务板事项并可选直接派单', source: 'builtin' },
  { command: '/meeting', usage: '/meeting <主题> [@成员]', description: '开启分房玻璃会议室开展专题讨论', source: 'builtin' },
  { command: '/remember', usage: '/remember <规范或决策>', description: '写入长期团队共享记忆（全员生效）', source: 'builtin' },
  { command: '/new', usage: '/new [@成员]', description: '重置本房间本地 CLI 会话上下文，开启全新续聊', source: 'builtin' },
];

export class ExtensionHost {
  private repo: OfficeRepo;
  private hub: OfficeHub;
  private policyGate: PolicyGate;
  private orchestrator?: Orchestrator;
  private logger?: EventLogger;
  private dataDir: string;

  private extensions = new Map<string, ExtensionManifest>();
  private slashCommands = new Map<string, SlashCommandExtension>();
  private hooks: OrchestratorHooks[] = [];
  private channels = new Map<string, ChannelBridgeAdapter>();
  private triggers = new Map<string, TriggerProvider>();
  private workflows = new Map<string, WorkflowRunner>();
  private toolProviders = new Map<string, ToolProvider>();
  private memoryProviders = new Map<string, MemorySearchProvider>();
  private disposers: Array<() => void | Promise<void>> = [];

  constructor(ctx: ExtensionRuntimeContext) {
    this.repo = ctx.repo;
    this.hub = ctx.hub;
    this.policyGate = ctx.policyGate;
    this.orchestrator = ctx.orchestrator;
    this.logger = ctx.logger;
    this.dataDir = ctx.dataDir;
  }

  attachOrchestrator(orchestrator: Orchestrator): void {
    this.orchestrator = orchestrator;
  }

  hasHooks(): boolean {
    return this.hooks.length > 0;
  }

  hasMemoryProviders(): boolean {
    return this.memoryProviders.size > 0;
  }

  async registerExtension(ext: OfficeExtension): Promise<() => Promise<void>> {
    const { manifest } = ext;
    if (!manifest?.id?.trim()) {
      throw new Error('Extension manifest.id 不能为空');
    }
    if (manifest.apiVersion > EXTENSION_API_VERSION) {
      throw new Error(
        `扩展「${manifest.id}」要求 apiVersion=${manifest.apiVersion}，高于当前宿主版本 (${EXTENSION_API_VERSION})`,
      );
    }
    this.extensions.set(manifest.id, manifest);
    const maybeDispose = await ext.setup(this, {
      repo: this.repo,
      hub: this.hub,
      policyGate: this.policyGate,
      orchestrator: this.orchestrator,
      logger: this.logger,
      dataDir: this.dataDir,
    });
    if (typeof maybeDispose === 'function') {
      this.disposers.push(maybeDispose);
    }
    this.logger?.log('extension.registered', {
      id: manifest.id,
      version: manifest.version,
      apiVersion: manifest.apiVersion,
    });

    let disposed = false;
    return async () => {
      if (disposed) return;
      disposed = true;
      this.extensions.delete(manifest.id);
      if (typeof maybeDispose === 'function') {
        await maybeDispose();
      }
    };
  }

  registerSlashCommand(spec: SlashCommandExtension): () => void {
    const normalized = spec.command.startsWith('/') ? spec.command.trim() : `/${spec.command.trim()}`;
    if (!normalized || normalized === '/') {
      throw new Error('Slash command 不能为空');
    }
    const clean: SlashCommandExtension = { ...spec, command: normalized };
    this.slashCommands.set(normalized.toLowerCase(), clean);
    return () => {
      if (this.slashCommands.get(normalized.toLowerCase()) === clean) {
        this.slashCommands.delete(normalized.toLowerCase());
      }
    };
  }

  findSlashCommand(
    trimmedText: string,
  ): { spec: SlashCommandExtension; argsText: string } | undefined {
    if (this.slashCommands.size === 0 || !trimmedText.startsWith('/')) return undefined;
    const spaceIdx = trimmedText.search(/\s/);
    const cmdToken = (spaceIdx >= 0 ? trimmedText.slice(0, spaceIdx) : trimmedText).toLowerCase();
    const spec = this.slashCommands.get(cmdToken);
    if (!spec) return undefined;
    const argsText = spaceIdx >= 0 ? trimmedText.slice(spaceIdx + 1).trim() : '';
    return { spec, argsText };
  }

  registerHook(hooks: OrchestratorHooks): () => void {
    this.hooks.push(hooks);
    return () => {
      const idx = this.hooks.indexOf(hooks);
      if (idx >= 0) this.hooks.splice(idx, 1);
    };
  }

  registerChannelBridge(bridge: ChannelBridgeAdapter): () => void {
    this.channels.set(bridge.id, bridge);
    return () => {
      if (this.channels.get(bridge.id) === bridge) {
        this.channels.delete(bridge.id);
      }
    };
  }

  getChannelBridge(channelId: string): ChannelBridgeAdapter | undefined {
    return this.channels.get(channelId);
  }

  registerTriggerProvider(provider: TriggerProvider): () => void {
    this.triggers.set(provider.id, provider);
    return () => {
      if (this.triggers.get(provider.id) === provider) {
        this.triggers.delete(provider.id);
      }
    };
  }

  registerWorkflowRunner(runner: WorkflowRunner): () => void {
    this.workflows.set(runner.id, runner);
    return () => {
      if (this.workflows.get(runner.id) === runner) {
        this.workflows.delete(runner.id);
      }
    };
  }

  registerToolProvider(provider: ToolProvider): () => void {
    this.toolProviders.set(provider.id, provider);
    return () => {
      if (this.toolProviders.get(provider.id) === provider) {
        this.toolProviders.delete(provider.id);
      }
    };
  }

  registerMemoryProvider(provider: MemorySearchProvider): () => void {
    this.memoryProviders.set(provider.id, provider);
    return () => {
      if (this.memoryProviders.get(provider.id) === provider) {
        this.memoryProviders.delete(provider.id);
      }
    };
  }

  emitExtensionEvent(
    extensionId: string,
    eventName: string,
    data: Record<string, unknown>,
    roomId?: string | null,
  ): void {
    this.hub.broadcast({
      type: 'extension:event',
      payload: {
        extensionId,
        eventName,
        roomId: roomId ?? null,
        data,
        ts: new Date().toISOString(),
      },
    });
  }

  async searchExternalMemories(query: {
    roomId: string;
    agentId: string;
    departmentId: string;
    prompt: string;
    limit: number;
  }): Promise<MemorySearchHit[]> {
    if (this.memoryProviders.size === 0) return [];
    const results = await Promise.all(
      Array.from(this.memoryProviders.values()).map(async (provider) => {
        try {
          return await provider.search(query);
        } catch (err) {
          this.logger?.log(
            'extension.memory_provider_error',
            { providerId: provider.id, error: (err as Error).message },
            'warn',
          );
          return [];
        }
      }),
    );
    return results
      .flat()
      .sort((a, b) => b.score - a.score)
      .slice(0, Math.max(1, query.limit));
  }

  async runBeforeUserMessage(ctx: {
    roomId: string;
    content: string;
    userMessage: Message;
  }): Promise<void> {
    if (this.hooks.length === 0) return;
    for (const h of [...this.hooks]) {
      if (!h.beforeUserMessage) continue;
      try {
        await h.beforeUserMessage(ctx);
      } catch (err) {
        this.logger?.log('extension.hook_error', { hook: 'beforeUserMessage', error: (err as Error).message }, 'warn');
      }
    }
  }

  async runAfterAgentTurn(ctx: {
    roomId: string;
    agent: AgentPublic;
    message: Message;
    hop: number;
    status: 'ok' | 'error';
  }): Promise<void> {
    if (this.hooks.length === 0) return;
    for (const h of [...this.hooks]) {
      if (!h.afterAgentTurn) continue;
      try {
        await h.afterAgentTurn(ctx);
      } catch (err) {
        this.logger?.log('extension.hook_error', { hook: 'afterAgentTurn', error: (err as Error).message }, 'warn');
      }
    }
  }

  async runFlowCompleted(ctx: {
    roomId: string;
    triggerMessageId: string;
    outcome: FlowOutcome;
  }): Promise<void> {
    if (this.hooks.length === 0) return;
    for (const h of [...this.hooks]) {
      if (!h.onFlowCompleted) continue;
      try {
        await h.onFlowCompleted(ctx);
      } catch (err) {
        this.logger?.log('extension.hook_error', { hook: 'onFlowCompleted', error: (err as Error).message }, 'warn');
      }
    }
  }

  async runMeetingConcluded(ctx: { roomId: string; conclusionCard: Message }): Promise<void> {
    if (this.hooks.length === 0) return;
    for (const h of [...this.hooks]) {
      if (!h.onMeetingConcluded) continue;
      try {
        await h.onMeetingConcluded(ctx);
      } catch (err) {
        this.logger?.log('extension.hook_error', { hook: 'onMeetingConcluded', error: (err as Error).message }, 'warn');
      }
    }
  }

  async disposeAll(): Promise<void> {
    for (const dispose of this.disposers.splice(0).reverse()) {
      try {
        await dispose();
      } catch (err) {
        this.logger?.log('extension.dispose_error', { error: (err as Error).message }, 'warn');
      }
    }
    this.extensions.clear();
    this.slashCommands.clear();
    this.hooks.length = 0;
    this.channels.clear();
    this.triggers.clear();
    this.workflows.clear();
    this.toolProviders.clear();
    this.memoryProviders.clear();
  }

  listSlashCommandDescriptors(): SlashCommandDescriptor[] {
    const extCmds: SlashCommandDescriptor[] = Array.from(this.slashCommands.values()).map((c) => ({
      command: c.command,
      usage: c.usage,
      description: c.description,
      source: 'extension',
      extensionId: c.extensionId,
    }));
    return [...BUILTIN_SLASH_COMMANDS, ...extCmds];
  }

  listExtensionSummary(): {
    apiVersion: number;
    extensions: ExtensionManifest[];
    reservedSlots: SystemCapabilitiesResponse['reservedSlots'];
  } {
    return {
      apiVersion: EXTENSION_API_VERSION,
      extensions: Array.from(this.extensions.values()),
      reservedSlots: {
        channels: Array.from(this.channels.keys()),
        triggers: Array.from(this.triggers.keys()),
        workflows: Array.from(this.workflows.keys()),
        toolProviders: Array.from(this.toolProviders.keys()),
        memoryProviders: Array.from(this.memoryProviders.keys()),
      },
    };
  }

  getCapabilities(): SystemCapabilitiesResponse {
    const adapters: AdapterDescriptor[] = listAdapterDescriptors();
    const actions: ActionDescriptor[] = listActionDescriptors();
    const slashCommands = this.listSlashCommandDescriptors();

    const features: CapabilityDescriptor[] = [
      {
        id: 'collab_chat',
        name: '全员群聊与 @接力编排',
        category: 'collaboration',
        status: 'stable',
        completenessPct: 95,
        description: '支持 @同事 / @部门 / 总控大脑路由、多轮防环接力、流式输出与失败重试',
        endpoints: ['/api/messages', '/api/messages/:id/retry', '/api/discussions/:id/stop'],
        extensionPoint: 'ExtensionHost.registerHook / registerSlashCommand',
      },
      {
        id: 'local_cli_runtime',
        name: '本地 CLI Agent 运行时与鉴权',
        category: 'adapters',
        status: 'stable',
        completenessPct: 95,
        description: '支持 15+ 本地 CLI 自动探测、2026 模型列表嗅探、原生续聊会话与一键拉起终端登录',
        endpoints: ['/api/adapters/discover', '/api/adapters/models', '/api/adapters/auth/launch', '/api/agents/:id/session'],
        extensionPoint: 'server/adapters/cliDrivers.ts',
      },
      {
        id: 'api_adapters',
        name: '云端 API / Webhook / MCP 适配器',
        category: 'adapters',
        status: 'stable',
        completenessPct: 90,
        description: '支持 OpenAI (Chat/Responses)、Anthropic、Gemini、HTTP MCP 与 Webhook Bot',
        endpoints: ['/api/agents', '/api/agents/test', '/api/secrets/providers'],
        extensionPoint: 'server/adapters/index.ts#registerAdapter',
      },
      {
        id: 'breakout_meetings',
        name: '分房玻璃会议室',
        category: 'collaboration',
        status: 'stable',
        completenessPct: 92,
        description: '隔离参会成员上下文并阻止跨房误派单，支持结会生成汇报卡片、任务与记忆沉淀',
        endpoints: ['/api/rooms', '/api/rooms/:id/conclude'],
        extensionPoint: 'OrchestratorHooks.onMeetingConcluded',
      },
      {
        id: 'task_board',
        name: '任务看板与一键派单闭环',
        category: 'collaboration',
        status: 'stable',
        completenessPct: 90,
        description: '四状态看板/列表、原子 run claim、基于 hop-1 回执的自动结单与错误回写',
        endpoints: ['/api/tasks', '/api/tasks/:id/dispatch'],
      },
      {
        id: 'shared_memory',
        name: '三级共享记忆（公司/部门/个人）',
        category: 'knowledge',
        status: 'stable',
        completenessPct: 90,
        description: '支持全员/部门/Agent 三级隔离注入、AI 共识提炼与 superseded_by 版本取代审计',
        endpoints: ['/api/memories', '/api/memories/extract'],
        extensionPoint: 'ExtensionHost.registerMemoryProvider',
      },
      {
        id: 'policy_governance',
        name: '宪法级审批网关与配额审计',
        category: 'governance',
        status: 'beta',
        completenessPct: 80,
        description: '审批流、预算控制与日志审计已完备；内置 5 类受控动作为模拟回执演示，支持外部注册真实执行器',
        endpoints: ['/api/approvals/:id/decide', '/api/system/logs'],
        extensionPoint: 'actions.ts#registerOfficeAction & PolicyGate.registerPolicyRule',
        notes: '内置 5 项动作以 simulated: true 模式写入收据文件，可通过 registerOfficeAction 接入真实业务动作',
      },
      {
        id: 'office_25d_canvas',
        name: '2.5D 像素工作室实时同步',
        category: 'ui',
        status: 'stable',
        completenessPct: 92,
        description: 'A* 寻路、会议室落座、60 秒自动打盹、离屏静态底图缓存与 RLE 精灵绘制',
        extensionPoint: 'client/src/office/sceneExtensions.ts#registerSceneOverlay',
      },
      {
        id: 'backup_security',
        name: '本地安全密钥池、流式导出与备份恢复',
        category: 'governance',
        status: 'stable',
        completenessPct: 95,
        description: 'Origin 绑定 SecretsStore (0600)、WAL 只读快照流式 JSON/Markdown 导出、自动差异备份',
        endpoints: ['/api/data/export', '/api/data/backup', '/api/data/restore', '/api/auth/password'],
      },
      {
        id: 'mcp_tool_bridge',
        name: '全局动态工具与外部 MCP Bridge',
        category: 'automation',
        status: this.toolProviders.size > 0 ? 'beta' : 'reserved',
        completenessPct: this.toolProviders.size > 0 ? 70 : 25,
        description: '已预留 ToolProvider 与 registerOfficeAction 接口，待按需挂载本地 stdio/HTTP MCP 工具集',
        extensionPoint: 'ExtensionHost.registerToolProvider / registerOfficeAction',
      },
      {
        id: 'channel_bridges',
        name: '外部 IM 渠道双向网桥 (Slack/飞书/企微)',
        category: 'channels',
        status: this.channels.size > 0 ? 'beta' : 'reserved',
        completenessPct: this.channels.size > 0 ? 65 : 25,
        description: '已预留标准入站路由与 ChannelBridgeAdapter 契约，接入渠道签名验证后即可收发消息',
        endpoints: ['/api/extensions/channels/:channelId/inbound'],
        extensionPoint: 'ExtensionHost.registerChannelBridge',
      },
      {
        id: 'scheduled_triggers',
        name: '定时巡检与事件触发器 (Cron / Webhook)',
        category: 'automation',
        status: this.triggers.size > 0 ? 'beta' : 'reserved',
        completenessPct: this.triggers.size > 0 ? 60 : 20,
        description: '已预留 TriggerProvider 与 extension_kv 持久化存储，等待接入调度器 UI 与触发引擎',
        extensionPoint: 'ExtensionHost.registerTriggerProvider + /api/extensions/kv/:namespace',
      },
      {
        id: 'workflow_dag',
        name: '确定性多步骤工作流编排 (DAG / 条件分支)',
        category: 'automation',
        status: this.workflows.size > 0 ? 'beta' : 'reserved',
        completenessPct: this.workflows.size > 0 ? 60 : 20,
        description: '已预留 WorkflowRunner 与 WorkflowSpec 契约，支持后续接入可视化流程编排',
        extensionPoint: 'ExtensionHost.registerWorkflowRunner',
      },
      {
        id: 'rag_memory_provider',
        name: '外部向量检索 / 知识库增强注入',
        category: 'knowledge',
        status: this.memoryProviders.size > 0 ? 'beta' : 'reserved',
        completenessPct: this.memoryProviders.size > 0 ? 75 : 30,
        description: '已接入 Orchestrator 回合上下文检索管线，注册 MemorySearchProvider 后自动混入记忆列表',
        extensionPoint: 'ExtensionHost.registerMemoryProvider',
      },
      {
        id: 'desktop_native_bridge',
        name: 'Electron 桌面原生能力桥接',
        category: 'desktop',
        status: 'beta',
        completenessPct: 65,
        description: '已升级 DesktopNativeBridge v1（含目录选择器 IPC 通道），预留系统通知与路径直开能力槽位',
        extensionPoint: 'desktop/preload.ts & desktop/main.ts',
      },
    ];

    return {
      apiVersion: EXTENSION_API_VERSION,
      schemaVersion: CURRENT_SCHEMA_VERSION,
      features,
      adapters,
      actions,
      slashCommands,
      extensions: Array.from(this.extensions.values()),
      reservedSlots: {
        channels: Array.from(this.channels.keys()),
        triggers: Array.from(this.triggers.keys()),
        workflows: Array.from(this.workflows.keys()),
        toolProviders: Array.from(this.toolProviders.keys()),
        memoryProviders: Array.from(this.memoryProviders.keys()),
      },
    };
  }
}

export function createExtensionsRouter(
  repo: OfficeRepo,
  extensions: ExtensionHost,
  orchestrator: Orchestrator,
): Router {
  const router = Router();
  const VALID_NS = /^[a-z0-9][a-z0-9._-]{0,63}$/i;
  const VALID_KEY = /^[a-z0-9][a-z0-9._:-]{0,127}$/i;

  router.get('/capabilities', (_req, res) => {
    res.json(extensions.getCapabilities());
  });

  router.get('/extensions', (_req, res) => {
    res.json(extensions.listExtensionSummary());
  });

  router.post('/extensions/channels/:channelId/inbound', async (req, res) => {
    const channelId = String(req.params.channelId || '').trim();
    const bridge = extensions.getChannelBridge(channelId);
    if (!bridge) {
      res.status(501).json({
        ok: false,
        reserved: true,
        channelId,
        error: '该外部渠道网桥尚未注册，接口已预留（ChannelBridgeAdapter）',
      });
      return;
    }

    try {
      const inbound = await bridge.handleInbound(
        req.body,
        req.headers as Record<string, string | string[] | undefined>,
      );
      const roomId = inbound.roomId?.trim() || 'room-main';
      if (!repo.getRoom(roomId)) {
        res.status(404).json({ error: `目标房间不存在：${roomId}` });
        return;
      }
      const content = (inbound.content || '').trim();
      if (!content) {
        res.status(400).json({ error: '入站消息内容不能为空' });
        return;
      }
      const formattedContent = inbound.senderName
        ? `[${bridge.name} · ${inbound.senderName}] ${content}`
        : content;
      const { userMessage } = orchestrator.handleUserMessage({
        roomId,
        content: formattedContent,
        attachments: inbound.attachments,
      });
      res.status(202).json({
        ok: true,
        channelId,
        message: userMessage,
      });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  router.get('/extensions/kv/:namespace', (req, res) => {
    const ns = String(req.params.namespace || '').trim();
    if (!VALID_NS.test(ns)) {
      res.status(400).json({ error: '无效的扩展命名空间（仅允许字母/数字/._-，最长 64 字符）' });
      return;
    }
    res.json({ namespace: ns, items: repo.listExtensionValues(ns) });
  });

  router.put('/extensions/kv/:namespace/:key', (req, res) => {
    const ns = String(req.params.namespace || '').trim();
    const key = String(req.params.key || '').trim();
    if (!VALID_NS.test(ns) || !VALID_KEY.test(key)) {
      res.status(400).json({ error: '无效的扩展命名空间或键名格式' });
      return;
    }
    const body = req.body as { value?: unknown } | undefined;
    if (!body || !('value' in body)) {
      res.status(400).json({ error: '请求体必须包含 value 字段' });
      return;
    }
    const serialized = JSON.stringify(body.value === undefined ? null : body.value);
    if (Buffer.byteLength(serialized, 'utf8') > 65_536) {
      res.status(400).json({ error: '单条扩展 KV 数据不能超过 64 KB' });
      return;
    }
    const item = repo.setExtensionValue(ns, key, body.value);
    res.json({ namespace: ns, item });
  });

  router.delete('/extensions/kv/:namespace/:key', (req, res) => {
    const ns = String(req.params.namespace || '').trim();
    const key = String(req.params.key || '').trim();
    if (!VALID_NS.test(ns) || !VALID_KEY.test(key)) {
      res.status(400).json({ error: '无效的扩展命名空间或键名格式' });
      return;
    }
    const deleted = repo.deleteExtensionValue(ns, key);
    res.json({ ok: deleted });
  });

  return router;
}
