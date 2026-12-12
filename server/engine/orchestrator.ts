import crypto from 'node:crypto';
import type { AgentPublic, AttachmentRef, CliDiagnosticMeta, Department, Discussion, Message, Room, TaskItem } from '../../shared/types.ts';
import { getAdapter } from '../adapters/index.ts';
import { CliExecutionError, resolveCliTimeoutPolicy } from '../adapters/localCli.ts';
import type { AgentInternal, OfficeRepo } from '../db/repo.ts';
import { collectCommissionImages, createCommissionImageDrop, removeCommissionImageDrop } from './commissionImageDrop.ts';
import { parseCommissionReceipt } from './commissionReceipt.ts';
import { BrainEngine } from './brain.ts';
import type { ExtensionHost } from './extensions.ts';
import type { OfficeHub } from './hub.ts';
import type { EventLogger } from './logger.ts';
import type { PolicyGate } from './policyGate.ts';
import type { ResolvedAttachment, UploadManager } from './uploads.ts';

interface MentionResolution {
  mentionNames: string[];
  agents: AgentInternal[];
  departments: Department[];
}

export interface FlowTurnOutcome {
  messageId: string;
  agentId: string;
  content: string;
  replyToId: string | null;
  hop: number;
  status: 'ok' | 'error' | 'quota_exceeded' | 'aborted';
  waitingApproval?: boolean;
}

export interface FlowOutcome {
  turns: FlowTurnOutcome[];
  aborted: boolean;
}

const MAX_PENDING_PER_AGENT = 16;
const SERVER_DELTA_COALESCE_MS = 32;
const DEFAULT_CLOUD_TURN_ACTIVITY_MS = 300_000;

export function computeTurnDeadlineMs(agent: AgentInternal): number | null {
  if (agent.adapter_type === 'local_cli') {
    const { totalMs } = resolveCliTimeoutPolicy(agent.config);
    return totalMs === 0 ? null : totalMs + 15_000;
  }
  return DEFAULT_CLOUD_TURN_ACTIVITY_MS;
}

export class Orchestrator {
  private repo: OfficeRepo;
  private hub: OfficeHub;
  private policyGate: PolicyGate;
  private logger?: EventLogger;
  private brain: BrainEngine;
  private uploads?: UploadManager;
  private extensions?: ExtensionHost;
  private activeDiscussions = new Map<string, AbortController>();
  private activeFlows = new Set<AbortController>();
  private activePromises = new Set<Promise<unknown>>();
  private agentTurnLocks = new Map<string, Promise<void>>();
  private agentPendingCounts = new Map<string, number>();
  private activeAgentAborts = new Map<string, AbortController>();
  private concludingRooms = new Set<string>();
  private sessionGenerations = new Map<string, number>();
  private runGeneration = 0;
  private admissionPaused = false;
  private fixedMaxHops?: number;

  constructor(
    repo: OfficeRepo,
    hub: OfficeHub,
    policyGate: PolicyGate,
    maxHops?: number,
    logger?: EventLogger,
    brain?: BrainEngine,
    uploads?: UploadManager,
    extensions?: ExtensionHost,
  ) {
    this.repo = repo;
    this.hub = hub;
    this.policyGate = policyGate;
    this.fixedMaxHops = maxHops;
    this.logger = logger;
    this.brain = brain ?? new BrainEngine(repo, logger);
    this.uploads = uploads;
    this.extensions = extensions;
  }

  private getMaxHops(): number {
    return this.fixedMaxHops ?? this.repo.getSettings().maxRelayRounds;
  }

  private getEligibleRoomAgents(
    roomId: string,
    allAgents: AgentInternal[],
    requireOnline = true,
  ): { room?: Room; eligible: AgentInternal[]; scopedToMeeting: boolean } {
    const room = this.repo.getRoom(roomId);
    const scopedToMeeting = Boolean(
      room?.type === 'meeting' && Array.isArray(room.member_agent_ids) && room.member_agent_ids.length > 0,
    );
    let pool = allAgents;
    if (scopedToMeeting && room?.member_agent_ids) {
      const memberSet = new Set(room.member_agent_ids);
      pool = pool.filter((a) => memberSet.has(a.id));
    }
    const eligible = requireOnline ? pool.filter((a) => a.status !== 'offline') : pool;
    return { room, eligible, scopedToMeeting };
  }

  bumpSessionGeneration(roomId?: string, agentId?: string): void {
    const key =
      roomId && agentId
        ? `ra:${roomId}:${agentId}`
        : roomId
          ? `r:${roomId}`
          : agentId
            ? `a:${agentId}`
            : 'global';
    this.sessionGenerations.set(key, (this.sessionGenerations.get(key) ?? 0) + 1);
  }

  private getSessionGeneration(roomId: string, agentId: string): number {
    return (
      (this.sessionGenerations.get('global') ?? 0) +
      (this.sessionGenerations.get(`r:${roomId}`) ?? 0) +
      (this.sessionGenerations.get(`a:${agentId}`) ?? 0) +
      (this.sessionGenerations.get(`ra:${roomId}:${agentId}`) ?? 0)
    );
  }

  private trackFlowPromise<T>(p: Promise<T>): Promise<T> {
    const tracked = p.then(
      () => undefined,
      () => undefined,
    );
    this.activePromises.add(tracked);
    void tracked.finally(() => {
      this.activePromises.delete(tracked);
    });
    return p;
  }

  abortAllActiveTurns(): void {
    this.runGeneration += 1;
    for (const controller of this.activeFlows) {
      controller.abort();
    }
    this.activeFlows.clear();
    for (const controller of this.activeDiscussions.values()) {
      controller.abort();
    }
    this.activeDiscussions.clear();
    for (const controller of this.activeAgentAborts.values()) {
      controller.abort();
    }
    this.activeAgentAborts.clear();
    try {
      this.repo.recoverStaleAgentStatuses();
    } catch {
      // ignore if DB already swapped/closed
    }
  }

  setAdmissionPaused(paused: boolean): void {
    this.admissionPaused = paused;
  }

  async drainAndAbortAllTurns(opts?: { keepPaused?: boolean; timeoutMs?: number }): Promise<void> {
    this.admissionPaused = true;
    this.abortAllActiveTurns();
    const pending = [...this.activePromises, ...this.agentTurnLocks.values()];
    if (pending.length > 0) {
      const waitMs = Math.max(50, opts?.timeoutMs ?? 8000);
      let timeoutHandle: ReturnType<typeof setTimeout> | null = null;
      await Promise.race([
        Promise.allSettled(pending),
        new Promise<void>((resolve) => {
          timeoutHandle = setTimeout(resolve, waitMs);
          timeoutHandle.unref();
        }),
      ]);
      if (timeoutHandle) clearTimeout(timeoutHandle);
    }
    try {
      this.repo.recoverStaleAgentStatuses();
    } catch {
      // ignore if DB already swapped/closed
    }
    if (!opts?.keepPaused) {
      this.admissionPaused = false;
    }
  }

  resolveMentions(text: string, agents: AgentInternal[], departments: Department[]): MentionResolution {
    const matchedAgents: AgentInternal[] = [];
    const matchedDepts: Department[] = [];
    const mentionNames: string[] = [];

    // Sort longest names first to avoid prefix shadowing
    const sortedAgents = [...agents].sort((a, b) => b.name.length - a.name.length);
    const sortedDepts = [...departments].sort((a, b) => b.name.length - a.name.length);

    for (const ag of sortedAgents) {
      const token = `@${ag.name}`;
      if (text.includes(token)) {
        matchedAgents.push(ag);
        mentionNames.push(ag.name);
      }
    }

    for (const dept of sortedDepts) {
      const token = `@${dept.name}`;
      if (text.includes(token)) {
        matchedDepts.push(dept);
        mentionNames.push(dept.name);
      }
    }

    return { mentionNames, agents: matchedAgents, departments: matchedDepts };
  }

  handleUserMessage(input: {
    roomId: string;
    content: string;
    replyToId?: string | null;
    attachments?: AttachmentRef[];
    targetAgentId?: string;
    imageDrop?: string;
    reviewOnly?: boolean;
  }): { userMessage: Message; processingPromise: Promise<void>; outcomePromise: Promise<FlowOutcome> } {
    const allAgents = this.repo.listAgentsInternal();
    const allDepartments = this.repo.listDepartments();
    const { mentionNames, agents: mentionedAgents, departments: mentionedDepts } = this.resolveMentions(
      input.content,
      allAgents,
      allDepartments,
    );

    const userMessage = this.repo.createMessage({
      room_id: input.roomId,
      sender_type: 'user',
      sender_id: 'user',
      reply_to_id: input.replyToId ?? null,
      kind: 'text',
      content: input.content,
      mentions: mentionNames,
      metadata:
        input.attachments && input.attachments.length > 0
          ? { attachments: input.attachments }
          : null,
    });
    this.hub.broadcast({ type: 'message:created', payload: userMessage });

    if (this.admissionPaused) {
      const pausedOutcome: FlowOutcome = { turns: [], aborted: true };
      return {
        userMessage,
        processingPromise: Promise.resolve(),
        outcomePromise: Promise.resolve(pausedOutcome),
      };
    }

    if (this.extensions?.hasHooks()) {
      void this.extensions.runBeforeUserMessage({
        roomId: input.roomId,
        content: input.content,
        userMessage,
      });
    }

    // A commission is addressed by stable ID, not an @ string in its content.
    if (input.targetAgentId) {
      const target = this.getEligibleRoomAgents(input.roomId, allAgents, true).eligible
        .find((a) => a.id === input.targetAgentId);
      const outcomePromise = target
        ? this.trackFlowPromise(this.runCollaborationFlow(input.roomId, userMessage, [target], input.attachments, { directOnly: true, imageDrop: input.imageDrop, reviewOnly: input.reviewOnly }))
        : Promise.resolve({ turns: [], aborted: false });
      return { userMessage, processingPromise: outcomePromise.then(() => undefined), outcomePromise };
    }

    const trimmed = input.content.trim();

    // Slash command: /remember <content>
    if (trimmed.startsWith('/remember ')) {
      const memText = trimmed.slice('/remember '.length).trim();
      if (memText) {
        const mem = this.repo.createMemory({
          scope: 'company',
          category: 'guideline',
          content: memText,
          pinned: true,
          source_message_id: userMessage.id,
          source_room_id: input.roomId,
        });
        this.hub.broadcast({ type: 'memory:created', payload: mem });
        const sysMsg = this.repo.createMessage({
          room_id: input.roomId,
          sender_type: 'system',
          sender_id: 'system',
          kind: 'text',
          content: `已将「${mem.content}」写入团队长期共享记忆，后续所有 Agent 对话都会自动遵循。`,
        });
        this.hub.broadcast({ type: 'message:created', payload: sysMsg });
      }
      return {
        userMessage,
        processingPromise: Promise.resolve(),
        outcomePromise: Promise.resolve({ turns: [], aborted: false }),
      };
    }

    // Slash command: /new [@member] -> reset CLI session context for room/agents
    if (trimmed === '/new' || trimmed.startsWith('/new ')) {
      const { eligible: roomAgents } = this.getEligibleRoomAgents(input.roomId, allAgents, false);
      const roomAgentIds = new Set(roomAgents.map((a) => a.id));
      const targetIds = new Set<string>();
      for (const ag of mentionedAgents) {
        if (roomAgentIds.has(ag.id)) targetIds.add(ag.id);
      }
      for (const dept of mentionedDepts) {
        for (const ag of roomAgents.filter((a) => a.department_id === dept.id)) {
          targetIds.add(ag.id);
        }
      }
      let cleared = 0;
      if (targetIds.size > 0) {
        for (const aid of targetIds) {
          this.bumpSessionGeneration(input.roomId, aid);
          if (this.repo.clearCliSession(input.roomId, aid)) cleared += 1;
        }
      } else {
        this.bumpSessionGeneration(input.roomId);
        cleared = this.repo.clearAllCliSessionsForRoom(input.roomId);
      }
      const sysMsg = this.repo.createMessage({
        room_id: input.roomId,
        sender_type: 'system',
        sender_id: 'system',
        kind: 'text',
        content:
          cleared > 0
            ? `已重置当前房间 CLI 会话上下文（共 ${cleared} 条），下一轮对话将开启全新会话。`
            : '当前房间暂无活跃的 CLI 续聊会话，下一轮将直接开启新会话。',
      });
      this.hub.broadcast({ type: 'message:created', payload: sysMsg });
      return {
        userMessage,
        processingPromise: Promise.resolve(),
        outcomePromise: Promise.resolve({ turns: [], aborted: false }),
      };
    }

    // Check strictly room-scoped online members
    const { eligible: onlineAgents, scopedToMeeting } = this.getEligibleRoomAgents(
      input.roomId,
      allAgents,
      true,
    );
    const eligibleSet = new Set(onlineAgents.map((a) => a.id));

    // Slash command: /task <title>
    if (trimmed.startsWith('/task ')) {
      const rawBody = trimmed.slice('/task '.length).trim();
      const cleanTitle = rawBody.replace(/@[^\s@]+/g, '').trim() || rawBody;
      const explicitAssignee = mentionedAgents.find((a) => eligibleSet.has(a.id)) ?? null;
      const explicitDept =
        mentionedDepts[0] ??
        (explicitAssignee ? allDepartments.find((d) => d.id === explicitAssignee.department_id) : undefined) ??
        null;
      const task = this.repo.createTask({
        room_id: input.roomId,
        title: cleanTitle.slice(0, 80),
        description: rawBody,
        status: explicitAssignee ? 'in_progress' : 'todo',
        priority: 'medium',
        assignee_agent_id: explicitAssignee?.id ?? null,
        department_id: explicitDept?.id ?? null,
        source_message_id: userMessage.id,
      });
      this.hub.broadcast({ type: 'task:created', payload: task });
      const card = this.repo.createMessage({
        room_id: input.roomId,
        sender_type: 'system',
        sender_id: 'system',
        kind: 'task_card',
        content: `已创建任务板事项：${task.title}`,
        metadata: {
          taskCard: {
            title: `任务板 · ${task.title}`,
            status: explicitAssignee ? 'in_progress' : 'done',
            summary: explicitAssignee
              ? `已指派给 @${explicitAssignee.name}，正在同步触发执行…`
              : '已加入任务板（可在右上角「任务板」随时派单执行）',
          },
        },
      });
      this.hub.broadcast({ type: 'message:created', payload: card });
      if (explicitAssignee) {
        const outcomePromise = this.trackFlowPromise(
          this.runCollaborationFlow(
            input.roomId,
            userMessage,
            [explicitAssignee],
            input.attachments,
          ),
        ).catch((err): FlowOutcome => {
          console.error('[Orchestrator] /task flow error:', err);
          return { turns: [], aborted: false };
        });
        return {
          userMessage,
          processingPromise: outcomePromise.then(() => undefined),
          outcomePromise,
        };
      }
      return {
        userMessage,
        processingPromise: Promise.resolve(),
        outcomePromise: Promise.resolve({ turns: [], aborted: false }),
      };
    }

    // Slash command: /meeting <topic>
    if (trimmed.startsWith('/meeting ')) {
      const rawTopic = trimmed.slice('/meeting '.length).trim();
      const cleanTopic = rawTopic.replace(/@[^\s@]+/g, '').trim() || '专题研讨会';
      const globalOnlineAgents = allAgents.filter((a) => a.status !== 'offline');
      const participants = new Map<string, AgentInternal>();
      for (const ag of mentionedAgents) {
        if (ag.status !== 'offline') participants.set(ag.id, ag);
      }
      for (const dept of mentionedDepts) {
        for (const ag of globalOnlineAgents.filter((a) => a.department_id === dept.id)) {
          participants.set(ag.id, ag);
        }
      }
      const chosen =
        participants.size > 0
          ? Array.from(participants.values())
          : globalOnlineAgents.slice(0, Math.min(4, globalOnlineAgents.length));
      const newRoom = this.repo.createMeetingRoom({
        name: cleanTopic.slice(0, 24),
        topic: cleanTopic,
        memberAgentIds: chosen.map((a) => a.id),
      });
      this.hub.broadcast({ type: 'room:created', payload: newRoom });
      const notice = this.repo.createMessage({
        room_id: input.roomId,
        sender_type: 'system',
        sender_id: 'system',
        kind: 'task_card',
        content: `已开启分房会议室「${newRoom.name}」`,
        metadata: {
          taskCard: {
            title: `新会议室 · ${newRoom.name}`,
            status: 'in_progress',
            summary: `参会成员：${chosen.map((a) => a.name).join('、') || '暂无'}。可在左侧「房间与会议室」点击进入并讨论。`,
          },
        },
      });
      this.hub.broadcast({ type: 'message:created', payload: notice });

      const starterMsg = this.repo.createMessage({
        room_id: newRoom.id,
        sender_type: 'user',
        sender_id: 'user',
        kind: 'text',
        content: `【会议主题】${cleanTopic}\n请各位结合职责简洁给出核心观点与下一步建议。`,
        mentions: chosen.map((a) => a.name),
      });
      this.hub.broadcast({ type: 'message:created', payload: starterMsg });

      const outcomePromise =
        chosen.length > 0
          ? this.trackFlowPromise(
              this.runCollaborationFlow(newRoom.id, starterMsg, chosen, input.attachments),
            ).catch((err): FlowOutcome => {
              console.error('[Orchestrator] /meeting flow error:', err);
              return { turns: [], aborted: false };
            })
          : Promise.resolve({ turns: [], aborted: false });
      return {
        userMessage,
        processingPromise: outcomePromise.then(() => undefined),
        outcomePromise,
      };
    }

    const matchedExtCmd = this.extensions?.findSlashCommand(trimmed);
    if (matchedExtCmd) {
      const outcomePromise = this.trackFlowPromise(
        (async (): Promise<FlowOutcome> => {
          const result = await matchedExtCmd.spec.execute({
            roomId: input.roomId,
            rawInput: input.content,
            argsText: matchedExtCmd.argsText,
            userMessage,
            repo: this.repo,
            hub: this.hub,
            orchestrator: this,
          });
          if (result && (result.systemReply || result.taskCard)) {
            const replyMsg = this.repo.createMessage({
              room_id: input.roomId,
              sender_type: 'system',
              sender_id: 'system',
              reply_to_id: userMessage.id,
              kind: result.taskCard ? 'task_card' : 'text',
              content: result.systemReply || result.taskCard?.summary || result.taskCard?.title || '',
              metadata: result.taskCard ? { taskCard: result.taskCard } : null,
            });
            this.hub.broadcast({ type: 'message:created', payload: replyMsg });
          }
          return { turns: [], aborted: false };
        })(),
      ).catch((err): FlowOutcome => {
        const errMsg = this.repo.createMessage({
          room_id: input.roomId,
          sender_type: 'system',
          sender_id: 'system',
          reply_to_id: userMessage.id,
          kind: 'text',
          content: `扩展指令 ${matchedExtCmd.spec.command} 执行失败：${(err as Error).message}`,
        });
        this.hub.broadcast({ type: 'message:created', payload: errMsg });
        return { turns: [], aborted: false };
      });
      return {
        userMessage,
        processingPromise: outcomePromise.then(() => undefined),
        outcomePromise,
      };
    }

    if (onlineAgents.length === 0) {
      const sysMsg = this.repo.createMessage({
        room_id: input.roomId,
        sender_type: 'system',
        sender_id: 'system',
        kind: 'text',
        content: scopedToMeeting
          ? '当前会议室成员全部离线，无法响应消息；不会跨房间调度室外部门成员。请将成员切换为在线后再试。'
          : '当前房间暂无在线 Agent。请先通过右上角「+ 添加 Agent」接入成员，或将离线成员切换为在线。',
      });
      this.hub.broadcast({ type: 'message:created', payload: sysMsg });
      return {
        userMessage,
        processingPromise: Promise.resolve(),
        outcomePromise: Promise.resolve({ turns: [], aborted: false }),
      };
    }

    // Slash command: /plan <complex goal> -> Brain Executive Decomposition & Parallel Fan-Out
    if (trimmed.startsWith('/plan ')) {
      const goal = trimmed.slice('/plan '.length).trim();
      const outcomePromise = this.trackFlowPromise(
        this.runBrainPlannedFlow(
          input.roomId,
          userMessage,
          goal,
          onlineAgents,
          allDepartments,
          input.attachments,
        ),
      ).catch((err): FlowOutcome => {
        console.error('[Orchestrator] /plan flow error:', err);
        return { turns: [], aborted: false };
      });
      return {
        userMessage,
        processingPromise: outcomePromise.then(() => undefined),
        outcomePromise,
      };
    }

    // Select initial targets strictly within the eligible room members
    const targetMap = new Map<string, AgentInternal>();
    for (const ag of mentionedAgents) {
      if (eligibleSet.has(ag.id)) targetMap.set(ag.id, ag);
    }
    for (const dept of mentionedDepts) {
      const deptOnline = onlineAgents.filter((a) => a.department_id === dept.id);
      if (deptOnline.length > 0) {
        targetMap.set(deptOnline[0].id, deptOnline[0]);
      }
    }

    if (
      scopedToMeeting &&
      targetMap.size === 0 &&
      (mentionedAgents.length > 0 || mentionedDepts.length > 0)
    ) {
      const sysMsg = this.repo.createMessage({
        room_id: input.roomId,
        sender_type: 'system',
        sender_id: 'system',
        kind: 'text',
        content: '所选成员或部门不在当前会议室参会范围内，已阻止跨房间派单。',
      });
      this.hub.broadcast({ type: 'message:created', payload: sysMsg });
      return {
        userMessage,
        processingPromise: Promise.resolve(),
        outcomePromise: Promise.resolve({ turns: [], aborted: false }),
      };
    }

    // If replying directly to an agent's message without explicit @
    if (targetMap.size === 0 && input.replyToId) {
      const parent = this.repo.getMessage(input.replyToId);
      if (parent && parent.sender_type === 'agent') {
        const ag = onlineAgents.find((a) => a.id === parent.sender_id);
        if (ag) targetMap.set(ag.id, ag);
      }
    }

    // Brain routing when live key available & no explicit mention
    if (targetMap.size === 0 && this.brain.getStatus().mode === 'live' && onlineAgents.length > 1) {
      const flowAbort = new AbortController();
      const flowGen = this.runGeneration;
      this.activeFlows.add(flowAbort);
      const outcomePromise = this.trackFlowPromise(
        (async (): Promise<FlowOutcome> => {
          const plan = await this.brain.routeAndPlan({
            content: input.content,
            onlineAgents,
            departments: allDepartments,
            memories: this.repo
              .listMemories({ scope: 'company' })
              .filter((m) => m.pinned && !m.superseded_by)
              .slice(0, 8),
            forcePlan: false,
            signal: flowAbort.signal,
          });
          if (this.admissionPaused || flowAbort.signal.aborted || flowGen !== this.runGeneration) {
            return { turns: [], aborted: true };
          }
          const targets = plan.targetAgentIds
            .map((id) => onlineAgents.find((a) => a.id === id))
            .filter((x): x is AgentInternal => Boolean(x));
          const finalTargets = targets.length > 0 ? targets : [onlineAgents[0]];
          return this.runCollaborationFlow(input.roomId, userMessage, finalTargets, input.attachments, {
            flowAbort,
            flowGeneration: flowGen,
          });
        })().finally(() => {
          this.activeFlows.delete(flowAbort);
        }),
      ).catch((err): FlowOutcome => {
        if (!flowAbort.signal.aborted) {
          console.error('[Orchestrator] brain routing error:', err);
        }
        return { turns: [], aborted: flowAbort.signal.aborted };
      });
      return {
        userMessage,
        processingPromise: outcomePromise.then(() => undefined),
        outcomePromise,
      };
    }

    // Heuristic routing fallback when no explicit @mention
    if (targetMap.size === 0) {
      const best = this.pickDefaultAgent(input.content, onlineAgents, allDepartments);
      if (best) targetMap.set(best.id, best);
    }

    const initialTargets = Array.from(targetMap.values());

    const outcomePromise = this.trackFlowPromise(
      this.runCollaborationFlow(
        input.roomId,
        userMessage,
        initialTargets,
        input.attachments,
      ),
    ).catch((err): FlowOutcome => {
      console.error('[Orchestrator] unhandled flow error:', err);
      return { turns: [], aborted: false };
    });

    return {
      userMessage,
      processingPromise: outcomePromise.then(() => undefined),
      outcomePromise,
    };
  }

  private async runBrainPlannedFlow(
    roomId: string,
    triggerMessage: Message,
    goal: string,
    onlineAgents: AgentInternal[],
    departments: Department[],
    attachments?: AttachmentRef[],
  ): Promise<FlowOutcome> {
    const flowAbort = new AbortController();
    const flowGen = this.runGeneration;
    this.activeFlows.add(flowAbort);
    try {
      const plan = await this.brain.routeAndPlan({
        content: goal,
        onlineAgents,
        departments,
        memories: this.repo
          .listMemories({ scope: 'company' })
          .filter((m) => m.pinned && !m.superseded_by)
          .slice(0, 10),
        forcePlan: true,
        signal: flowAbort.signal,
      });

      if (this.admissionPaused || flowAbort.signal.aborted || flowGen !== this.runGeneration) {
        return { turns: [], aborted: true };
      }

      const createdTaskIds: string[] = [];
      for (const pt of plan.tasks) {
        const task = this.repo.createTask({
          room_id: roomId,
          title: pt.title,
          description: pt.description,
          status: 'in_progress',
          priority: pt.priority,
          assignee_agent_id: pt.assigneeAgentId,
          department_id: pt.departmentId,
          source_message_id: triggerMessage.id,
        });
        createdTaskIds.push(task.id);
        this.hub.broadcast({ type: 'task:created', payload: task });
      }

      const targets = plan.targetAgentIds
        .map((id) => onlineAgents.find((a) => a.id === id))
        .filter((x): x is AgentInternal => Boolean(x));
      const finalTargets = targets.length > 0 ? targets : [onlineAgents[0]];

      const nameMap = new Map(onlineAgents.map((a) => [a.id, a.name]));
      const taskListSummary =
        plan.tasks.length > 0
          ? plan.tasks
              .map((t) => `- **${t.title}** → @${t.assigneeAgentId ? nameMap.get(t.assigneeAgentId) || '成员' : '待定'}`)
              .join('\n')
          : `并行指派给：${finalTargets.map((a) => `@${a.name}`).join('、')}`;

      const planCard = this.repo.createMessage({
        room_id: roomId,
        sender_type: 'system',
        sender_id: 'system',
        reply_to_id: triggerMessage.id,
        kind: 'task_card',
        content: `${plan.rationale}\n${taskListSummary}`,
        metadata: {
          taskCard: {
            title: `总控大脑拆解派单（${plan.mode === 'live' ? this.brain.getStatus().model : '智能启发式'}）`,
            status: 'in_progress',
            summary: `${plan.rationale} · 已拆解 ${plan.tasks.length} 项并行任务并派发执行`,
          },
          brainPlan: {
            rationale: plan.rationale,
            targetAgentIds: finalTargets.map((a) => a.id),
            taskIds: createdTaskIds,
          },
        },
      });
      this.hub.broadcast({ type: 'message:created', payload: planCard });

      return await this.runCollaborationFlow(roomId, triggerMessage, finalTargets, attachments, {
        flowAbort,
        flowGeneration: flowGen,
      });
    } finally {
      this.activeFlows.delete(flowAbort);
    }
  }

  async concludeMeetingRoom(roomId: string): Promise<{
    room: ReturnType<OfficeRepo['updateRoom']>;
    conclusionCard: Message;
  }> {
    if (this.concludingRooms.has(roomId)) {
      throw Object.assign(new Error('该会议室正在结会中，请勿重复提交'), { statusCode: 409 });
    }
    const room = this.repo.getRoom(roomId);
    if (!room || room.type !== 'meeting') {
      throw Object.assign(new Error('目标会议室不存在或为主办公室'), { statusCode: 404 });
    }
    if (room.status === 'archived') {
      throw Object.assign(new Error('该会议室已结会归档，无需重复结会'), { statusCode: 409 });
    }

    if (this.admissionPaused) {
      throw Object.assign(new Error('系统正在维护或恢复，请稍后再试'), { statusCode: 409 });
    }
    this.concludingRooms.add(roomId);
    const flowAbort = new AbortController();
    const startGen = this.runGeneration;
    this.activeFlows.add(flowAbort);

    const runWork = async () => {
      const roomMsgs = this.repo.listMessages(roomId, 120);
      const allAgents = this.repo.listAgentsInternal();
      const conclusion = await this.brain.concludeMeeting(
        room.topic || room.name,
        roomMsgs,
        allAgents,
        flowAbort.signal,
      );

      if (this.admissionPaused || flowAbort.signal.aborted || startGen !== this.runGeneration) {
        throw Object.assign(new Error('结会操作已被取消'), { statusCode: 409 });
      }

      const nextStatus = room.id === 'room-meeting-a' ? 'idle' : 'archived';
      const decisionLines = conclusion.decisions.length
        ? `\n\n**关键结论：**\n${conclusion.decisions.map((d) => `- ${d}`).join('\n')}`
        : '';
      const actionLines = conclusion.actionItems.length
        ? `\n\n**后续待办（已同步任务板）：**\n${conclusion.actionItems.map((a) => `- ${a.title}`).join('\n')}`
        : '';

      const { updatedRoom, createdMemories, createdTasks, conclusionCard } = this.repo.transaction(() => {
        if (this.admissionPaused || flowAbort.signal.aborted || startGen !== this.runGeneration) {
          throw Object.assign(new Error('结会操作已被取消'), { statusCode: 409 });
        }
        const freshRoom = this.repo.getRoom(room.id);
        if (!freshRoom || (freshRoom.id !== 'room-meeting-a' && freshRoom.status === 'archived')) {
          throw Object.assign(new Error('该会议室已结会归档，无需重复结会'), { statusCode: 409 });
        }

        const nextRoom = this.repo.updateRoom(room.id, { status: nextStatus });

        const mems = conclusion.memoriesToSave.map((memInput) =>
          this.repo.createMemory({
            scope: 'company',
            category: memInput.category,
            content: memInput.content,
            pinned: false,
            source_room_id: room.id,
          }),
        );

        const tasks = conclusion.actionItems.map((act) => {
          const assignee = act.assigneeAgentId ? this.repo.getAgentInternal(act.assigneeAgentId) : undefined;
          return this.repo.createTask({
            room_id: 'room-main',
            title: act.title,
            description: `来自会议室「${room.name}」结会待办`,
            status: 'todo',
            priority: 'medium',
            assignee_agent_id: assignee?.id ?? null,
            department_id: assignee?.department_id ?? null,
          });
        });

        const card = this.repo.createMessage({
          room_id: 'room-main',
          sender_type: 'system',
          sender_id: 'system',
          kind: 'task_card',
          content: `${conclusion.summary}${decisionLines}${actionLines}`,
          metadata: {
            taskCard: {
              title: `会议室结会汇报 · ${room.name}`,
              status: 'done',
              summary: `${conclusion.summary}${decisionLines}${actionLines}`.slice(0, 600),
            },
          },
        });

        return {
          updatedRoom: nextRoom,
          createdMemories: mems,
          createdTasks: tasks,
          conclusionCard: card,
        };
      });

      if (updatedRoom) {
        this.hub.broadcast({ type: 'room:updated', payload: updatedRoom });
      }
      for (const mem of createdMemories) {
        this.hub.broadcast({ type: 'memory:created', payload: mem });
      }
      for (const task of createdTasks) {
        this.hub.broadcast({ type: 'task:created', payload: task });
      }
      this.hub.broadcast({ type: 'message:created', payload: conclusionCard });

      if (this.extensions?.hasHooks()) {
        void this.extensions.runMeetingConcluded({
          roomId: room.id,
          conclusionCard,
        });
      }

      this.logger?.log('meeting.concluded', {
        roomId: room.id,
        decisions: conclusion.decisions.length,
        actionItems: conclusion.actionItems.length,
      });

      return { room: updatedRoom, conclusionCard };
    };

    try {
      return await this.trackFlowPromise(runWork());
    } finally {
      this.activeFlows.delete(flowAbort);
      this.concludingRooms.delete(roomId);
    }
  }

  stopDiscussion(discussionId: string): Discussion | undefined {
    const controller = this.activeDiscussions.get(discussionId);
    if (controller) {
      controller.abort();
      this.activeDiscussions.delete(discussionId);
    }
    const existing = this.repo.getDiscussion(discussionId);
    if (!existing) return undefined;
    if (existing.status !== 'active') {
      return existing;
    }
    const nextSummary = existing.summary.endsWith('（已人工暂停）')
      ? existing.summary
      : `${existing.summary}（已人工暂停）`;
    const updated = this.repo.updateDiscussion(discussionId, {
      status: 'stopped',
      summary: nextSummary,
      expectedStatus: 'active',
    });
    if (updated) {
      this.hub.broadcast({ type: 'discussion:updated', payload: updated });
      return updated;
    }
    return this.repo.getDiscussion(discussionId);
  }

  abortAgentTurn(agentId: string): boolean {
    const controller = this.activeAgentAborts.get(agentId);
    if (!controller) return false;
    controller.abort();
    return true;
  }

  retryMessage(messageId: string): { started: boolean; targetAgentIds: string[] } {
    if (this.admissionPaused) {
      throw new Error('系统正在维护或恢复，请稍后再试');
    }
    const msg = this.repo.getMessage(messageId);
    if (!msg) {
      throw new Error('消息不存在');
    }
    const allAgents = this.repo.listAgentsInternal();
    const allDepartments = this.repo.listDepartments();
    const { eligible: onlineAgents } = this.getEligibleRoomAgents(msg.room_id, allAgents, true);
    const eligibleSet = new Set(onlineAgents.map((a) => a.id));
    if (onlineAgents.length === 0) {
      throw new Error('当前房间暂无在线 Agent');
    }

    let triggerMessage = msg;
    let initialTargets: AgentInternal[] = [];

    if (msg.sender_type === 'agent') {
      const target = onlineAgents.find((a) => a.id === msg.sender_id);
      if (!target) {
        throw new Error('原执行 Agent 当前离线、已删除或不在当前房间范围内');
      }
      const parent = msg.reply_to_id ? this.repo.getMessage(msg.reply_to_id) : undefined;
      triggerMessage =
        parent ?? {
          ...msg,
          content: msg.content.replace(/^（执行出错：[\s\S]*?）$/, '').trim() || msg.content,
        };
      initialTargets = [target];
    } else {
      const { agents: mentionedAgents, departments: mentionedDepts } = this.resolveMentions(
        msg.content,
        allAgents,
        allDepartments,
      );
      const targetMap = new Map<string, AgentInternal>();
      for (const ag of mentionedAgents) {
        if (eligibleSet.has(ag.id)) targetMap.set(ag.id, ag);
      }
      for (const dept of mentionedDepts) {
        const deptOnline = onlineAgents.filter((a) => a.department_id === dept.id);
        if (deptOnline[0]) targetMap.set(deptOnline[0].id, deptOnline[0]);
      }
      if (targetMap.size === 0) {
        const best = this.pickDefaultAgent(msg.content, onlineAgents, allDepartments);
        if (best) targetMap.set(best.id, best);
      }
      initialTargets = Array.from(targetMap.values());
    }

    void this.trackFlowPromise(
      this.runCollaborationFlow(msg.room_id, triggerMessage, initialTargets),
    ).catch((err) => {
      console.error('[Orchestrator] retry flow error:', err);
    });

    return {
      started: true,
      targetAgentIds: initialTargets.map((a) => a.id),
    };
  }

  dispatchRelayReview(task: TaskItem, runId: string, prompt: string, attachments: AttachmentRef[]): void {
    const receiptId = task.relay_receipt_id!;
    const settle = (result: {report?: string; error?: string}) => {
      const row = this.repo.finishRelayReview(task.id, runId, receiptId, result);
      if (row) this.hub.broadcast({type:'task:updated',payload:row});
    };
    try {
      const {userMessage, outcomePromise} = this.handleUserMessage({
        roomId: task.room_id, content: prompt, attachments,
        targetAgentId: task.reviewer_agent_id!, reviewOnly: true,
      });
      void outcomePromise.then((o) => {
        const reply = !o.aborted && o.turns.find(t => t.agentId === task.reviewer_agent_id &&
          t.replyToId === userMessage.id && t.status === 'ok' && !t.waitingApproval);
        const line = reply ? reply.content.trim().split('\n').at(-1) : '';
        if (line?.startsWith('OFFICE_REVIEW:')) {
          try {
            const v = JSON.parse(line.slice('OFFICE_REVIEW:'.length));
            if (['pass','changes'].includes(v?.verdict) && typeof v?.findings === 'string' && v.findings.trim())
              return settle({report: (v.verdict === 'pass' ? '建议通过：' : '建议修改：') + v.findings.trim().slice(0, 8000)});
          } catch { /* Free text is not a review receipt. */ }
        }
        settle({error:'复核未返回有效回执；制作交付已保留，可只重试复核'});
      }).catch(() => {
        try { settle({error:'复核运行中断；制作交付已保留'}); } catch { /* Database may already be closed. */ }
      });
    } catch { settle({error:'复核未能启动，制作交付已保留'}); }
  }

  dispatchTaskRun(
    task: TaskItem,
    runId: string,
    dispatchPrompt: string,
    attachments?: AttachmentRef[],
  ): { userMessage: Message; processingPromise: Promise<void> } {
    const roomId = task.room_id || 'room-main';
    let imageDrop: string | undefined;
    let setupError = false;
    if (task.requires_images) {
      try { imageDrop = createCommissionImageDrop(); }
      catch { setupError = true; }
    }
    const { userMessage, outcomePromise } = this.handleUserMessage({
      roomId,
      content: dispatchPrompt,
      attachments,
      replyToId: task.source_message_id ?? null,
      ...(task.acceptance && task.assignee_agent_id ? { targetAgentId: setupError ? 'unavailable-image-drop' : task.assignee_agent_id } : {}),
      imageDrop,
    });

    const settledPromise = outcomePromise.then(
      (outcome) => {
        try {
          if (outcome.aborted) {
            const updated = this.repo.finishTaskRun(task.id, runId, {
              ok: false,
              error: '任务执行已被取消或中断',
            });
            if (updated) {
              this.hub.broadcast({ type: 'task:updated', payload: updated });
            }
            return;
          }
          // Evaluate only direct dispatch replies (hop 1 replying to trigger userMessage),
          // so downstream peer collaboration hops never overwrite direct deliverable success.
          const directTurns = outcome.turns.filter(
            (t) => t.hop === 1 && t.replyToId === userMessage.id,
          );
          const evaluated = task.acceptance || directTurns.length > 0 ? directTurns : outcome.turns;
          const okTurns = evaluated.filter((t) => t.status === 'ok');
          const failedTurn = evaluated.find(
            (t) => t.status === 'error' || t.status === 'quota_exceeded',
          );
          const lastOk = okTurns[okTurns.length - 1];

          let updated: TaskItem | undefined;
          if (task.acceptance && lastOk && !failedTurn) {
            const receipt = parseCommissionReceipt(lastOk.content);
            let evidence = lastOk.waitingApproval ? undefined : receipt?.kind === 'deliver' ? receipt.evidence : undefined;
            let reason = lastOk.waitingApproval ? '等待审批，尚不可验收' : receipt?.kind === 'wait' ? receipt.reason : undefined;
            let images: AttachmentRef[] = [];
            if (task.requires_images && evidence && receipt?.kind === 'deliver') {
              try {
                if (!imageDrop || !this.uploads) throw new Error('交付目录不可用');
                images = collectCommissionImages(imageDrop, receipt.files, this.uploads);
              } catch {
                evidence = undefined;
                reason = '交付图缺失或未通过校验；请在本次交付目录写入图片并列出文件名';
              }
            }
            updated = this.repo.finishCommissionRun(task.id, runId, {
              receiptId: lastOk.messageId, summary: evidence || undefined, images,
              options: !lastOk.waitingApproval && receipt?.kind === 'wait' ? receipt.options : undefined,
              wait: evidence ? undefined : reason || '已回复，尚无明确交付证据',
            });
          } else if (lastOk && !failedTurn) {
            updated = this.repo.finishTaskRun(task.id, runId, {
              ok: true,
              deliverableSummary: lastOk.content.slice(0, 280),
            });
          } else {
            updated = this.repo.finishTaskRun(task.id, runId, {
              ok: false,
              error: setupError ? '无法建立本次图片交付目录' : failedTurn ? failedTurn.content.slice(0, 240) : '未能产生有效 Agent 执行结果',
            });
          }
          if (updated) {
            this.hub.broadcast({ type: 'task:updated', payload: updated });
          }
        } catch {
          // ignore if database was closed during shutdown/restore
        }
      },
      (err) => {
        try {
          const updated = this.repo.finishTaskRun(task.id, runId, {
            ok: false,
            error: (err as Error).message || '任务派单执行异常',
          });
          if (updated) {
            this.hub.broadcast({ type: 'task:updated', payload: updated });
          }
        } catch {
          // ignore if database was closed during shutdown/restore
        }
      },
    );

    return { userMessage, processingPromise: settledPromise.finally(() => removeCommissionImageDrop(imageDrop)) };
  }

  private enqueueAgentExecution<T>(
    agentId: string,
    fn: () => Promise<T>,
    opts?: { signal?: AbortSignal; generation?: number },
  ): Promise<T | undefined> {
    if (
      this.admissionPaused ||
      opts?.signal?.aborted ||
      (opts?.generation !== undefined && opts.generation !== this.runGeneration)
    ) {
      return Promise.resolve(undefined);
    }
    const pendingCount = this.agentPendingCounts.get(agentId) ?? 0;
    if (pendingCount >= MAX_PENDING_PER_AGENT) {
      return Promise.resolve(undefined);
    }
    this.agentPendingCounts.set(agentId, pendingCount + 1);

    const prev = this.agentTurnLocks.get(agentId) ?? Promise.resolve();
    const runGuarded = async (): Promise<T | undefined> => {
      if (
        this.admissionPaused ||
        opts?.signal?.aborted ||
        (opts?.generation !== undefined && opts.generation !== this.runGeneration)
      ) {
        return undefined;
      }
      return fn();
    };
    const next = prev.then(runGuarded, runGuarded);
    const settled = next
      .then(
        () => undefined,
        () => undefined,
      )
      .finally(() => {
        const cur = this.agentPendingCounts.get(agentId) ?? 0;
        if (cur <= 1) this.agentPendingCounts.delete(agentId);
        else this.agentPendingCounts.set(agentId, cur - 1);
      });
    this.agentTurnLocks.set(agentId, settled);
    void settled.finally(() => {
      if (this.agentTurnLocks.get(agentId) === settled) {
        this.agentTurnLocks.delete(agentId);
      }
    });
    return next;
  }

  private pickDefaultAgent(
    content: string,
    onlineAgents: AgentInternal[],
    departments: Department[],
  ): AgentInternal | undefined {
    if (onlineAgents.length <= 1) return onlineAgents[0];
    const deptMap = new Map(departments.map((d) => [d.id, d]));
    let best = onlineAgents[0];
    let bestScore = -1;

    for (const ag of onlineAgents) {
      let score = 0;
      const dept = deptMap.get(ag.department_id);
      if (dept?.name.includes('设计') && /(设计|ui|ux|图|视觉|配色|海报|logo|页面|风格)/i.test(content)) {
        score += 3;
      }
      if (dept?.name.includes('工程') && /(代码|开发|架构|接口|bug|部署|实现|测试|cli|技术)/i.test(content)) {
        score += 3;
      }
      if (dept?.name.includes('运营') && /(运营|推广|文案|活动|增长|发布|用户|文章|预算)/i.test(content)) {
        score += 3;
      }
      if (score > bestScore) {
        bestScore = score;
        best = ag;
      }
    }
    return best;
  }

  private async runCollaborationFlow(
    roomId: string,
    triggerMessage: Message,
    initialTargets: AgentInternal[],
    attachments?: AttachmentRef[],
    opts?: { flowAbort?: AbortController; flowGeneration?: number; directOnly?: boolean; imageDrop?: string; reviewOnly?: boolean },
  ): Promise<FlowOutcome> {
    interface QueueItem {
      agent: AgentInternal;
      prompt: string;
      replyToId: string;
      isPeerTurn: boolean;
      hop: number;
    }

    const ownsFlowAbort = !opts?.flowAbort;
    const flowAbort = opts?.flowAbort ?? new AbortController();
    const flowGen = opts?.flowGeneration ?? this.runGeneration;
    if (ownsFlowAbort) {
      this.activeFlows.add(flowAbort);
    }

    const queue: QueueItem[] = initialTargets.map((ag) => ({
      agent: ag,
      prompt: opts?.imageDrop ? triggerMessage.content + '\n' +
        `本次图片交付目录为 ${opts.imageDrop} 。在此目录内写入 1–4 张成品图。回执结尾使用 OFFICE_RECEIPT: {"kind":"deliver","evidence":"交付说明","files":["cover.png"]}。files 只写文件名。不能写入时用 wait 说明原因，不要请求放宽权限。`
        : triggerMessage.content,
      replyToId: triggerMessage.id,
      isPeerTurn: false,
      hop: 1,
    }));

    let resolvedAttachments: ResolvedAttachment[] | null = null;
    let discussion: Discussion | undefined;
    const maxHops = opts?.directOnly ? 1 : this.getMaxHops();
    const maxFlowTurns = Math.min(Math.max(maxHops * Math.max(initialTargets.length, 3), maxHops), 24);
    let executedTurns = 0;
    const turnOutcomes: FlowTurnOutcome[] = [];

    try {
      while (queue.length > 0) {
        if (this.admissionPaused || flowAbort.signal.aborted || flowGen !== this.runGeneration) break;
        if (executedTurns >= maxFlowTurns) break;
        if (discussion && this.repo.getDiscussion(discussion.id)?.status !== 'active') break;

        const wave = queue.splice(0, queue.length);
        const waveAllAgents = this.repo.listAgentsInternal();
        const waveAllDepartments = this.repo.listDepartments();
        const waveCliPathOverrides = this.repo.getSettings().cliPathOverrides;

        if (
          attachments &&
          attachments.length > 0 &&
          resolvedAttachments === null &&
          this.uploads &&
          wave.some((item) => !item.isPeerTurn && item.agent.adapter_type !== 'mock')
        ) {
          resolvedAttachments = this.uploads.loadAttachmentPayloads(attachments);
        }

        const nextWavePeers = new Map<
          string,
          { agent: AgentInternal; prompts: string[]; replyToId: string; hop: number }
        >();

        await Promise.all(
          wave.map((task) =>
            this.enqueueAgentExecution(
              task.agent.id,
              async () => {
                if (this.admissionPaused || flowAbort.signal.aborted || flowGen !== this.runGeneration) return;
                if (executedTurns >= maxFlowTurns) return;
                if (discussion && this.repo.getDiscussion(discussion.id)?.status !== 'active') return;

                const freshAgent = this.repo.getAgentInternal(task.agent.id);
                if (!freshAgent || freshAgent.status === 'offline') return;

                if (freshAgent.quota_used >= freshAgent.quota_limit) {
                  const limitNotice = this.repo.createMessage({
                    room_id: roomId,
                    sender_type: 'agent',
                    sender_id: freshAgent.id,
                    reply_to_id: task.replyToId,
                    discussion_id: discussion?.id ?? null,
                    kind: 'text',
                    content: `（配额已用尽：当前已用 $${freshAgent.quota_used.toFixed(2)} / 上限 $${freshAgent.quota_limit.toFixed(2)}。请在成员检查抽屉重置已用额度或上调配额上限后再试。）`,
                  });
                  this.hub.broadcast({ type: 'message:created', payload: limitNotice });
                  turnOutcomes.push({
                    messageId: limitNotice.id,
                    agentId: freshAgent.id,
                    content: limitNotice.content,
                    replyToId: task.replyToId,
                    hop: task.hop,
                    status: 'quota_exceeded',
                  });
                  this.restoreStatus(freshAgent.id);
                  this.logger?.log('agent.quota_exceeded', {
                    agentId: freshAgent.id,
                    quotaUsed: freshAgent.quota_used,
                    quotaLimit: freshAgent.quota_limit,
                  });
                  return;
                }

                executedTurns += 1;

                const allAgents = waveAllAgents;
                const allDepartments = waveAllDepartments;
                const dept = allDepartments.find((d) => d.id === freshAgent.department_id);
                const recentMessages = opts?.reviewOnly ? [] : this.repo.listMessages(roomId, 30);
                const cliPathOverrides = waveCliPathOverrides;
                const memories = opts?.reviewOnly ? [] : this.repo.getRelevantMemoriesForAgent(
                  freshAgent.id,
                  freshAgent.department_id,
                  12,
                  { roomId, maxChars: 2400 },
                );
                if (!opts?.reviewOnly && this.extensions?.hasMemoryProviders()) {
                  const extHits = await this.extensions.searchExternalMemories({
                    roomId,
                    agentId: freshAgent.id,
                    departmentId: freshAgent.department_id,
                    prompt: task.prompt,
                    limit: 4,
                  });
                  const nowIso = new Date().toISOString();
                  for (const hit of extHits) {
                    if (!hit.content?.trim()) continue;
                    memories.push({
                      id: `ext-mem-${hit.id}`,
                      scope: 'company',
                      department_id: null,
                      agent_id: null,
                      category: hit.category || 'fact',
                      content: `[${hit.source}] ${hit.content.trim()}`,
                      pinned: true,
                      source_message_id: null,
                      source_room_id: roomId,
                      superseded_by: null,
                      created_at: nowIso,
                      updated_at: nowIso,
                    });
                  }
                }
                const assignedTasks = opts?.reviewOnly ? [] : this.repo.listOpenTasksForAgent(freshAgent.id, 6);

                this.setAndBroadcastStatus(freshAgent.id, 'thinking');

                const tempId = `stream-${crypto.randomUUID().slice(0, 8)}`;
                const adapter = getAdapter(freshAgent.adapter_type);
                const expectedPreset = freshAgent.config.cliPreset || 'custom';
                const expectedModel = freshAgent.config.model || null;
                const expectedDir = freshAgent.config.workingDir || null;
                const startSessionGen = this.getSessionGeneration(roomId, freshAgent.id);
                const storedSession =
                  !opts?.reviewOnly && freshAgent.adapter_type === 'local_cli' && freshAgent.config.cliSessionResume !== false
                    ? this.repo.getCliSession(roomId, freshAgent.id)
                    : undefined;
                const resumeSessionId =
                  storedSession &&
                  storedSession.cli_preset === expectedPreset &&
                  (storedSession.model ?? null) === expectedModel &&
                  (storedSession.working_dir ?? null) === expectedDir
                    ? storedSession.session_id
                    : undefined;

                const turnAbort = new AbortController();
                const onFlowAbort = () => turnAbort.abort();
                flowAbort.signal.addEventListener('abort', onFlowAbort, { once: true });
                if (flowAbort.signal.aborted) {
                  turnAbort.abort();
                }

                const turnDeadlineMs = computeTurnDeadlineMs(freshAgent);
                const isActivityExtendedTurn = freshAgent.adapter_type !== 'local_cli';
                let deadlineExpired = false;
                let deadlineTimer: ReturnType<typeof setTimeout> | null = null;
                const scheduleTurnDeadline = () => {
                  if (turnDeadlineMs === null) return;
                  if (deadlineTimer) clearTimeout(deadlineTimer);
                  deadlineTimer = setTimeout(() => {
                    deadlineExpired = true;
                    turnAbort.abort();
                  }, turnDeadlineMs);
                  deadlineTimer.unref();
                };
                scheduleTurnDeadline();
                this.activeAgentAborts.set(freshAgent.id, turnAbort);

                let pendingDelta = '';
                let sentFirstDelta = false;
                let deltaTimer: ReturnType<typeof setTimeout> | null = null;
                const flushDelta = () => {
                  if (deltaTimer) {
                    clearTimeout(deltaTimer);
                    deltaTimer = null;
                  }
                  if (!pendingDelta) return;
                  const chunk = pendingDelta;
                  pendingDelta = '';
                  this.hub.broadcast({
                    type: 'message:delta',
                    payload: {
                      tempId,
                      roomId,
                      agentId: freshAgent.id,
                      discussionId: discussion?.id ?? null,
                      delta: chunk,
                    },
                  });
                };

                let resultText = '';
                let turnStatus: 'ok' | 'error' = 'ok';
                let aborted = false;
                let turnResult;
                let turnCliDiagnostic: CliDiagnosticMeta | undefined;
                try {
                  this.setAndBroadcastStatus(freshAgent.id, 'working');
                  turnResult = await adapter.runTurn({
                    agent: freshAgent,
                    department: dept,
                    allAgents,
                    allDepartments,
                    recentMessages,
                    triggerPrompt: task.prompt,
                    isPeerTurn: task.isPeerTurn,
                    hop: task.hop,
                    maxHops,
                    cliPathOverrides,
                    attachments:
                      task.isPeerTurn || freshAgent.adapter_type === 'mock'
                        ? []
                        : (resolvedAttachments ?? []),
                    memories,
                    assignedTasks,
                    signal: turnAbort.signal,
                    resumeSessionId,
                    onSessionInvalidated: () => {
                      if (
                        !opts?.reviewOnly && !this.admissionPaused &&
                        flowGen === this.runGeneration &&
                        this.getSessionGeneration(roomId, freshAgent.id) === startSessionGen
                      ) {
                        this.repo.clearCliSession(roomId, freshAgent.id);
                      }
                    },
                    onDelta: (delta) => {
                      if (!delta) return;
                      if (isActivityExtendedTurn) scheduleTurnDeadline();
                      if (!sentFirstDelta) {
                        sentFirstDelta = true;
                        this.hub.broadcast({
                          type: 'message:delta',
                          payload: {
                            tempId,
                            roomId,
                            agentId: freshAgent.id,
                            discussionId: discussion?.id ?? null,
                            delta,
                          },
                        });
                        return;
                      }
                      pendingDelta += delta;
                      if (!deltaTimer) {
                        deltaTimer = setTimeout(flushDelta, SERVER_DELTA_COALESCE_MS);
                        deltaTimer.unref();
                      }
                    },
                    onTrace: (step) => {
                      if (isActivityExtendedTurn) scheduleTurnDeadline();
                      flushDelta();
                      this.hub.broadcast({
                        type: 'message:trace',
                        payload: {
                          tempId,
                          roomId,
                          agentId: freshAgent.id,
                          discussionId: discussion?.id ?? null,
                          step,
                        },
                      });
                    },
                  });
                  resultText = turnResult.text;
                } catch (err) {
                  const msg = (err as Error).message;
                  if (
                    !deadlineExpired &&
                    (turnAbort.signal.aborted || flowAbort.signal.aborted || msg.includes('操作已取消'))
                  ) {
                    aborted = true;
                    flushDelta();
                    this.hub.broadcast({ type: 'message:stream_done', payload: { tempId } });
                    this.restoreStatusSafe(freshAgent.id);
                    return;
                  }
                  if (err instanceof CliExecutionError) {
                    turnCliDiagnostic = err.diagnostic;
                  }
                  turnStatus = 'error';
                  resultText = deadlineExpired
                    ? `（执行出错：Agent 响应超过 ${Math.round((turnDeadlineMs ?? DEFAULT_CLOUD_TURN_ACTIVITY_MS) / 1000)} 秒上限，已自动中止本轮执行）`
                    : `（执行出错：${msg}）`;
                  turnResult = { text: resultText, proposedActions: [], usageCost: 0 };
                } finally {
                  if (deadlineTimer) {
                    clearTimeout(deadlineTimer);
                    deadlineTimer = null;
                  }
                  if (deltaTimer) {
                    clearTimeout(deltaTimer);
                    deltaTimer = null;
                  }
                  flowAbort.signal.removeEventListener('abort', onFlowAbort);
                  if (this.activeAgentAborts.get(freshAgent.id) === turnAbort) {
                    this.activeAgentAborts.delete(freshAgent.id);
                  }
                }

                flushDelta();

                if (
                  aborted ||
                  this.admissionPaused ||
                  flowAbort.signal.aborted ||
                  flowGen !== this.runGeneration ||
                  (discussion && this.repo.getDiscussion(discussion.id)?.status !== 'active')
                ) {
                  if (!aborted) {
                    this.hub.broadcast({ type: 'message:stream_done', payload: { tempId } });
                    this.restoreStatusSafe(freshAgent.id);
                  }
                  return;
                }

                this.hub.broadcast({ type: 'message:stream_done', payload: { tempId } });

                if (
                  !opts?.reviewOnly && freshAgent.adapter_type === 'local_cli' &&
                  freshAgent.config.cliSessionResume !== false &&
                  this.getSessionGeneration(roomId, freshAgent.id) === startSessionGen
                ) {
                  if (turnResult.cliSessionId) {
                    this.repo.upsertCliSession({
                      roomId,
                      agentId: freshAgent.id,
                      cliPreset: expectedPreset,
                      sessionId: turnResult.cliSessionId,
                      model: expectedModel,
                      workingDir: expectedDir,
                    });
                  } else if (turnResult.sessionInvalidated) {
                    this.repo.clearCliSession(roomId, freshAgent.id);
                  }
                }

                if (turnResult.usageCost && turnResult.usageCost > 0) {
                  const updatedAgent = this.repo.addAgentQuotaUsed(freshAgent.id, turnResult.usageCost);
                  if (updatedAgent) {
                    this.hub.broadcast({
                      type: 'agent:quota_updated',
                      payload: {
                        agentId: updatedAgent.id,
                        quota_used: updatedAgent.quota_used,
                        quota_limit: updatedAgent.quota_limit,
                      },
                    });
                  }
                }

                const outgoingMentions = this.resolveMentions(resultText, allAgents, allDepartments);
                const savedMessage = this.repo.createMessage({
                  room_id: roomId,
                  sender_type: 'agent',
                  sender_id: freshAgent.id,
                  reply_to_id: task.replyToId,
                  discussion_id: discussion?.id ?? null,
                  kind: turnResult.taskCard ? 'task_card' : 'text',
                  content: resultText,
                  mentions: outgoingMentions.mentionNames,
                  metadata: {
                    adapterType: freshAgent.adapter_type,
                    cost: turnResult.usageCost,
                    ...(memories.length > 0 ? { usedMemoryIds: memories.map((m) => m.id) } : {}),
                    ...(turnResult.taskCard ? { taskCard: turnResult.taskCard } : {}),
                    ...(turnResult.traceSteps && turnResult.traceSteps.length > 0
                      ? { traceSteps: turnResult.traceSteps }
                      : {}),
                    ...(turnResult.cliSessionId ? { cliSessionId: turnResult.cliSessionId } : {}),
                    ...(turnResult.cliResumed ? { cliResumed: true } : {}),
                    ...(typeof turnResult.durationMs === 'number'
                      ? { durationMs: turnResult.durationMs }
                      : {}),
                    ...(turnCliDiagnostic ? { cliDiagnostic: turnCliDiagnostic } : {}),
                  },
                });
                this.hub.broadcast({ type: 'message:created', payload: savedMessage });
                const turnOutcome: FlowTurnOutcome = {
                  messageId: savedMessage.id,
                  agentId: freshAgent.id,
                  content: savedMessage.content,
                  replyToId: task.replyToId,
                  hop: task.hop,
                  status: turnStatus,
                };
                turnOutcomes.push(turnOutcome);

                if (discussion) {
                  const latestDisc = this.repo.getDiscussion(discussion.id) ?? discussion;
                  const participants = Array.from(
                    new Set([...latestDisc.participant_agent_ids, freshAgent.id]),
                  );
                  const nextCount = latestDisc.turn_count + 1;
                  const summaryLine = this.buildDiscussionSummary(participants, allAgents, resultText);
                  discussion = this.repo.updateDiscussion(discussion.id, {
                    participant_agent_ids: participants,
                    turn_count: nextCount,
                    summary: summaryLine,
                    expectedStatus: 'active',
                  });
                  if (discussion) {
                    this.hub.broadcast({ type: 'discussion:updated', payload: discussion });
                  }
                }

                // Check Permission Gate for any proposed controlled actions
                let intercepted = false;
                if (opts?.reviewOnly && turnResult.proposedActions.length) turnOutcome.waitingApproval = true;
                for (const proposed of opts?.reviewOnly ? [] : turnResult.proposedActions) {
                  const gateCheck = this.policyGate.requiresApproval(proposed, freshAgent);
                  if (gateCheck.required) {
                    intercepted = true;
                    this.policyGate.interceptAction({
                      roomId,
                      agent: freshAgent,
                      proposed,
                      discussionId: discussion?.id ?? null,
                    });
                  } else {
                    await this.policyGate.executeWithoutApproval({
                      roomId,
                      agent: freshAgent,
                      proposed,
                      discussionId: discussion?.id ?? null,
                    });
                  }
                }

                turnOutcome.waitingApproval ||= intercepted;
                if (!intercepted) {
                  this.restoreStatus(freshAgent.id);
                }

                this.logger?.log('agent.turn_completed', {
                  agentId: freshAgent.id,
                  adapterType: freshAgent.adapter_type,
                  hop: task.hop,
                  intercepted,
                });

                if (this.extensions?.hasHooks()) {
                  const pub = this.repo.getAgentPublic(freshAgent.id);
                  if (pub) {
                    void this.extensions.runAfterAgentTurn({
                      roomId,
                      agent: pub,
                      message: savedMessage,
                      hop: task.hop,
                      status: turnStatus,
                    });
                  }
                }

                // Open Agent-to-Agent Collaboration check strictly within eligible room members
                if (
                  !intercepted &&
                  !opts?.directOnly && task.hop < maxHops &&
                  executedTurns < maxFlowTurns &&
                  !flowAbort.signal.aborted &&
                  !this.admissionPaused &&
                  flowGen === this.runGeneration &&
                  (!discussion || this.repo.getDiscussion(discussion.id)?.status === 'active')
                ) {
                  const { eligible: eligiblePeers } = this.getEligibleRoomAgents(roomId, allAgents, true);
                  const eligiblePeerSet = new Set(eligiblePeers.map((a) => a.id));
                  const peerTargets = new Map<string, AgentInternal>();
                  for (const ag of outgoingMentions.agents) {
                    if (ag.id !== freshAgent.id && eligiblePeerSet.has(ag.id)) {
                      peerTargets.set(ag.id, ag);
                    }
                  }
                  for (const d of outgoingMentions.departments) {
                    const deptPeers = eligiblePeers.filter(
                      (a) => a.department_id === d.id && a.id !== freshAgent.id,
                    );
                    if (deptPeers[0]) peerTargets.set(deptPeers[0].id, deptPeers[0]);
                  }

                  const nextPeers = Array.from(peerTargets.values());
                  if (nextPeers.length > 0) {
                    if (!discussion) {
                      const participantIds = [freshAgent.id, ...nextPeers.map((p) => p.id)];
                      discussion = this.repo.createDiscussion({
                        room_id: roomId,
                        trigger_message_id: savedMessage.id,
                        participant_agent_ids: participantIds,
                        summary: this.buildDiscussionSummary(participantIds, allAgents, resultText),
                        turn_count: 0,
                      });
                      this.activeDiscussions.set(discussion.id, flowAbort);
                      this.hub.broadcast({ type: 'discussion:created', payload: discussion });
                    }

                    const snippetPrompt = `${freshAgent.name} 在群里 @ 了你：\n${resultText}`;
                    for (const peer of nextPeers) {
                      const existingPeerEntry = nextWavePeers.get(peer.id);
                      if (existingPeerEntry) {
                        existingPeerEntry.prompts.push(snippetPrompt);
                        existingPeerEntry.replyToId = savedMessage.id;
                      } else {
                        nextWavePeers.set(peer.id, {
                          agent: peer,
                          prompts: [snippetPrompt],
                          replyToId: savedMessage.id,
                          hop: task.hop + 1,
                        });
                      }
                    }
                  }
                }
              },
              { signal: flowAbort.signal, generation: flowGen },
            ),
          ),
        );

        // Release attachments after wave 1 completes so peer hops retain zero binary buffers
        resolvedAttachments = null;

        if (
          nextWavePeers.size > 0 &&
          !this.admissionPaused &&
          !flowAbort.signal.aborted &&
          flowGen === this.runGeneration &&
          executedTurns < maxFlowTurns
        ) {
          for (const entry of nextWavePeers.values()) {
            queue.push({
              agent: entry.agent,
              prompt: entry.prompts.join('\n\n---\n\n'),
              replyToId: entry.replyToId,
              isPeerTurn: true,
              hop: entry.hop,
            });
          }
        }
      }

      if (discussion) {
        const completedDisc = discussion;
        const latest = this.repo.getDiscussion(completedDisc.id);
        if (
          latest &&
          latest.status === 'active' &&
          !flowAbort.signal.aborted &&
          !this.admissionPaused &&
          flowGen === this.runGeneration
        ) {
          let finalSummary = latest.summary;
          if (this.brain.getStatus().mode === 'live') {
            const allMsgs = this.repo
              .listMessages(roomId, 60)
              .filter((m) => m.discussion_id === completedDisc.id);
            if (allMsgs.length > 1) {
              finalSummary = await this.brain.summarizeDiscussion(
                allMsgs,
                this.repo.listAgentsInternal(),
                flowAbort.signal,
              );
            }
          }
          if (!flowAbort.signal.aborted && !this.admissionPaused && flowGen === this.runGeneration) {
            const completed = this.repo.updateDiscussion(completedDisc.id, {
              status: 'completed',
              summary: finalSummary,
              expectedStatus: 'active',
            });
            if (completed) {
              this.hub.broadcast({ type: 'discussion:updated', payload: completed });
            }
          }
        }
        if (this.activeDiscussions.get(completedDisc.id) === flowAbort) {
          this.activeDiscussions.delete(completedDisc.id);
        }
      }

      const flowOutcome: FlowOutcome = { turns: turnOutcomes, aborted: flowAbort.signal.aborted };
      if (this.extensions?.hasHooks()) {
        void this.extensions.runFlowCompleted({
          roomId,
          triggerMessageId: triggerMessage.id,
          outcome: flowOutcome,
        });
      }
      return flowOutcome;
    } finally {
      if (ownsFlowAbort) {
        this.activeFlows.delete(flowAbort);
      }
      if (discussion && this.activeDiscussions.get(discussion.id) === flowAbort) {
        this.activeDiscussions.delete(discussion.id);
      }
    }
  }

  private restoreStatusSafe(agentId: string): void {
    try {
      this.restoreStatus(agentId);
    } catch {
      // ignore if DB swapped or closed during restore/shutdown
    }
  }

  private buildDiscussionSummary(
    participantIds: string[],
    allAgents: AgentInternal[],
    latestText: string,
  ): string {
    const nameMap = new Map(allAgents.map((a) => [a.id, a.name]));
    const names = participantIds.map((id) => nameMap.get(id) || id).join(' × ');
    const snippet = latestText.replace(/\s+/g, ' ').trim().slice(0, 64);
    return `${names}：${snippet}${latestText.length > 64 ? '…' : ''}`;
  }

  private setAndBroadcastStatus(agentId: string, status: AgentPublic['status']): void {
    this.repo.setAgentStatus(agentId, status);
    this.hub.broadcast({
      type: 'agent:status_changed',
      payload: { agentId, status },
    });
  }

  private restoreStatus(agentId: string): void {
    const pending = this.repo.countPendingApprovalsForAgent(agentId);
    const next = pending > 0 ? 'waiting_approval' : 'idle';
    this.setAndBroadcastStatus(agentId, next);
  }
}
