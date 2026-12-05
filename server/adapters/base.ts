import type {
  AdapterType,
  AgentTestResult,
  AgentTraceStep,
  Department,
  MemoryItem,
  Message,
  TaskCardMeta,
  TaskItem,
} from '../../shared/types.ts';
import type { AgentInternal } from '../db/repo.ts';
import { OFFICE_ACTIONS } from '../engine/actions.ts';
import type { ResolvedAttachment } from '../engine/uploads.ts';

export interface ProposedAction {
  actionName: string;
  title?: string;
  summary: string;
  estimatedCost?: number;
  payload: Record<string, unknown>;
}

export interface TurnContext {
  agent: AgentInternal;
  department: Department | undefined;
  allAgents: AgentInternal[];
  allDepartments: Department[];
  recentMessages: Message[];
  triggerPrompt: string;
  isPeerTurn: boolean;
  hop: number;
  maxHops: number;
  cliPathOverrides?: Record<string, string>;
  attachments?: ResolvedAttachment[];
  memories?: MemoryItem[];
  assignedTasks?: TaskItem[];
  signal?: AbortSignal;
  resumeSessionId?: string;
  onDelta?: (delta: string) => void;
  onTrace?: (step: AgentTraceStep) => void;
  onSessionInvalidated?: () => void;
}

export interface TurnResult {
  text: string;
  proposedActions: ProposedAction[];
  taskCard?: TaskCardMeta;
  usageCost?: number;
  traceSteps?: AgentTraceStep[];
  cliSessionId?: string;
  cliResumed?: boolean;
  sessionInvalidated?: boolean;
  durationMs?: number;
}

export type HealthCheckResult = AgentTestResult;

export interface AgentAdapter {
  readonly type: AdapterType;
  runTurn(ctx: TurnContext): Promise<TurnResult>;
  healthCheck?(
    agent: AgentInternal,
    cliPathOverrides?: Record<string, string>,
    opts?: { liveProbe?: boolean },
  ): Promise<HealthCheckResult>;
}

export function buildOfficeSystemPrompt(ctx: TurnContext): string {
  const deptMap = new Map(ctx.allDepartments.map((d) => [d.id, d.name]));
  const rosterLines = ctx.allAgents
    .map((a) => {
      const dName = deptMap.get(a.department_id) || '未分配';
      const selfTag = a.id === ctx.agent.id ? '（你自己）' : '';
      const statusLabel = a.status === 'offline' ? '离线' : '在线';
      return `- @${a.name}${selfTag} [${dName} · ${statusLabel}]: ${a.role_prompt || '通用协作助手'}`;
    })
    .join('\n');

  const deptList = ctx.allDepartments.map((d) => `@${d.name}`).join('、');
  const actionList = Object.values(OFFICE_ACTIONS)
    .map((a) => `- ${a.name} (${a.category === 'spend' ? `花钱/约$${a.defaultCost}` : '不可撤销'}): ${a.description}`)
    .join('\n');

  const memoryLines = (ctx.memories || [])
    .slice(0, 10)
    .map((m) => `- [${m.category}] ${m.content}`)
    .join('\n');

  const taskLines = (ctx.assignedTasks || [])
    .filter((t) => t.status !== 'done')
    .slice(0, 6)
    .map((t) => `- (${t.priority}/${t.status}) ${t.title}${t.description ? `：${t.description}` : ''}`)
    .join('\n');

  return [
    `你是「${ctx.agent.name}」，所在部门「${ctx.department?.name || '通用部'}」。`,
    ctx.agent.role_prompt ? `你的职责设定：${ctx.agent.role_prompt}` : '',
    '',
    '【Agent Office 群聊规则】',
    '1. 这是人类老板与所有 AI 同事同处的开放工作群，所有人互相可见。',
    '2. 你可以自由主动找任何在线同事或部门协作：只需在回复中直接写出 `@同事名` 或 `@部门名`（例如 `@程墨`、`@设计部`），系统会自动让对方接力回复，无需向老板提前请示。',
    `3. 当前这是第 ${ctx.hop}/${ctx.maxHops} 轮对话。如果问题已经解决或达成一致，请直接给出明确结论并停止继续 @ 其他人，避免冗余刷屏。`,
    '4. 回复保持简洁、务实、中文为主，像消费级 IM 工作群里的专业同事。',
    '',
    '【当前房间同事名册】',
    rosterLines || '（暂无其他同事）',
    `可按部门派单：${deptList}`,
    ...(memoryLines ? ['', '【公司与团队共享记忆（长期约束/共识）】', memoryLines] : []),
    ...(taskLines ? ['', '【当前指派给你的任务板事项】', taskLines] : []),
    '',
    '【宪法级权限底线】',
    '凡是涉及「花钱」或「不可撤销动作（对外发布、发送外部消息、删除资源）」，严禁声称已自行完成，必须通过受控动作申报等待老板在群聊卡片上批准：',
    actionList,
    ...(ctx.agent.adapter_type === 'local_cli'
      ? [
          '',
          '若需触发受控动作，请在回复末尾单独另起一行输出标记（不要放进代码块）：',
          '<<<OFFICE_ACTION {"actionName":"purchase_asset_or_ad","summary":"一句话说明目的","estimatedCost":3.5,"payload":{"item":"...","reason":"..."}}>>>',
        ]
      : []),
  ]
    .filter(Boolean)
    .join('\n');
}

export function formatConversationTranscript(ctx: TurnContext): string {
  const agentMap = new Map(ctx.allAgents.map((a) => [a.id, a.name]));
  const lines = ctx.recentMessages.slice(-16).map((m) => {
    const who =
      m.sender_type === 'user'
        ? '老板(用户)'
        : m.sender_type === 'system'
          ? '系统'
          : agentMap.get(m.sender_id) || m.sender_id;
    const atts = m.metadata?.attachments?.length
      ? ` [附带文件: ${m.metadata.attachments.map((a) => a.name).join(', ')}]`
      : '';
    return `[${who}]: ${m.content}${atts}`;
  });
  return lines.join('\n');
}

export function formatTriggerWithAttachments(ctx: TurnContext): string {
  const textAtts = (ctx.attachments || []).filter((a) => !a.isImage && a.textContent);
  if (textAtts.length === 0) return ctx.triggerPrompt;
  const blocks = textAtts.map((a) => `\n--- 附件文件: ${a.name} ---\n${a.textContent}`);
  return `${ctx.triggerPrompt}\n${blocks.join('\n')}`;
}

export function extractActionAndTaskMarkers(rawText: string): {
  cleanText: string;
  proposedActions: ProposedAction[];
  taskCard?: TaskCardMeta;
} {
  const proposedActions: ProposedAction[] = [];
  let taskCard: TaskCardMeta | undefined;

  let cleanText = rawText.replace(/<<<OFFICE_ACTION\s+([\s\S]*?)>>>/g, (_m, jsonStr: string) => {
    try {
      const parsed = JSON.parse(jsonStr.trim()) as Partial<ProposedAction>;
      if (parsed.actionName) {
        proposedActions.push({
          actionName: parsed.actionName,
          title: parsed.title,
          summary: parsed.summary || parsed.actionName,
          estimatedCost: typeof parsed.estimatedCost === 'number' ? parsed.estimatedCost : undefined,
          payload: parsed.payload && typeof parsed.payload === 'object' ? parsed.payload : {},
        });
      }
    } catch {
      // ignore malformed marker
    }
    return '';
  });

  cleanText = cleanText.replace(/<<<TASK_CARD\s+([\s\S]*?)>>>/g, (_m, jsonStr: string) => {
    try {
      const parsed = JSON.parse(jsonStr.trim()) as TaskCardMeta;
      if (parsed.title) taskCard = parsed;
    } catch {
      // ignore malformed marker
    }
    return '';
  });

  return {
    cleanText: cleanText.trim(),
    proposedActions,
    taskCard,
  };
}

// Reserved adapter stubs for v2/extension protocols
export class ReservedMcpAdapter implements AgentAdapter {
  readonly type = 'mcp' as const;
  async runTurn(): Promise<TurnResult> {
    return {
      text: 'MCP 通用协议适配器已预留数据结构与注册入口（v1 暂未启用远程 MCP 工具桥接）。',
      proposedActions: [],
    };
  }
}

export class ReservedWebhookAdapter implements AgentAdapter {
  readonly type = 'webhook' as const;
  async runTurn(): Promise<TurnResult> {
    return {
      text: '第三方 Bot Webhook 适配器已预留注册入口（v1 暂未启用外部入站网关）。',
      proposedActions: [],
    };
  }
}
