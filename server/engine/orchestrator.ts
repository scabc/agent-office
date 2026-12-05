import crypto from 'node:crypto';
import type { AgentPublic, AttachmentRef, CliDiagnosticMeta, Department, Discussion, Message, Room, TaskItem } from '../../shared/types.ts';
import { getAdapter } from '../adapters/index.ts';
import { CliExecutionError } from '../adapters/localCli.ts';
import type { AgentInternal, OfficeRepo } from '../db/repo.ts';
import { BrainEngine } from './brain.ts';
import type { OfficeHub } from './hub.ts';
import type { EventLogger } from './logger.ts';
import type { PolicyGate } from './policyGate.ts';
import type { ResolvedAttachment, UploadManager } from './uploads.ts';

interface MentionResolution {
  mentionNames: string[];
  agents: AgentInternal[];
  departments: Department[];
}

export class Orchestrator {
  private repo: OfficeRepo;
  private hub: OfficeHub;
  private policyGate: PolicyGate;
  private logger?: EventLogger;
  private brain: BrainEngine;
  private uploads?: UploadManager;
  private activeDiscussions = new Map<string, AbortController>();
  private agentTurnLocks = new Map<string, Promise<void>>();
  private activeAgentAborts = new Map<string, AbortController>();
  private concludingRooms = new Set<string>();
  private fixedMaxHops?: number;

  constructor(
    repo: OfficeRepo,
    hub: OfficeHub,
    policyGate: PolicyGate,
    maxHops?: number,
    logger?: EventLogger,
    brain?: BrainEngine,
    uploads?: UploadManager,
  ) {
    this.repo = repo;
    this.hub = hub;
    this.policyGate = policyGate;
    this.fixedMaxHops = maxHops;
    this.logger = logger;
    this.brain = brain ?? new BrainEngine(repo, logger);
    this.uploads = uploads;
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

  abortAllActiveTurns(): void {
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
  }): { userMessage: Message; processingPromise: Promise<void> } {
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
      return { userMessage, processingPromise: Promise.resolve() };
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
          if (this.repo.clearCliSession(input.roomId, aid)) cleared += 1;
        }
      } else {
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
      return { userMessage, processingPromise: Promise.resolve() };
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
        const processingPromise = this.runCollaborationFlow(
          input.roomId,
          userMessage,
          [explicitAssignee],
          input.attachments,
        ).catch((err) => console.error('[Orchestrator] /task flow error:', err));
        return { userMessage, processingPromise };
      }
      return { userMessage, processingPromise: Promise.resolve() };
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

      const processingPromise =
        chosen.length > 0
          ? this.runCollaborationFlow(newRoom.id, starterMsg, chosen, input.attachments).catch((err) =>
              console.error('[Orchestrator] /meeting flow error:', err),
            )
          : Promise.resolve();
      return { userMessage, processingPromise };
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
      return { userMessage, processingPromise: Promise.resolve() };
    }

    // Slash command: /plan <complex goal> -> Brain Executive Decomposition & Parallel Fan-Out
    if (trimmed.startsWith('/plan ')) {
      const goal = trimmed.slice('/plan '.length).trim();
      const processingPromise = this.runBrainPlannedFlow(
        input.roomId,
        userMessage,
        goal,
        onlineAgents,
        allDepartments,
        input.attachments,
      ).catch((err) => console.error('[Orchestrator] /plan flow error:', err));
      return { userMessage, processingPromise };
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
      return { userMessage, processingPromise: Promise.resolve() };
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
      const processingPromise = (async () => {
        const plan = await this.brain.routeAndPlan({
          content: input.content,
          onlineAgents,
          departments: allDepartments,
          memories: this.repo
            .listMemories({ scope: 'company' })
            .filter((m) => m.pinned && !m.superseded_by)
            .slice(0, 8),
          forcePlan: false,
        });
        const targets = plan.targetAgentIds
          .map((id) => onlineAgents.find((a) => a.id === id))
          .filter((x): x is AgentInternal => Boolean(x));
        const finalTargets = targets.length > 0 ? targets : [onlineAgents[0]];
        await this.runCollaborationFlow(input.roomId, userMessage, finalTargets, input.attachments);
      })().catch((err) => {
        console.error('[Orchestrator] brain routing error:', err);
      });
      return { userMessage, processingPromise };
    }

    // Heuristic routing fallback when no explicit @mention
    if (targetMap.size === 0) {
      const best = this.pickDefaultAgent(input.content, onlineAgents, allDepartments);
      if (best) targetMap.set(best.id, best);
    }

    const initialTargets = Array.from(targetMap.values());

    const processingPromise = this.runCollaborationFlow(
      input.roomId,
      userMessage,
      initialTargets,
      input.attachments,
    ).catch((err) => {
      console.error('[Orchestrator] unhandled flow error:', err);
    });

    return { userMessage, processingPromise };
  }

  private async runBrainPlannedFlow(
    roomId: string,
    triggerMessage: Message,
    goal: string,
    onlineAgents: AgentInternal[],
    departments: Department[],
    attachments?: AttachmentRef[],
  ): Promise<void> {
    const plan = await this.brain.routeAndPlan({
      content: goal,
      onlineAgents,
      departments,
      memories: this.repo
        .listMemories({ scope: 'company' })
        .filter((m) => m.pinned && !m.superseded_by)
        .slice(0, 10),
      forcePlan: true,
    });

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

    await this.runCollaborationFlow(roomId, triggerMessage, finalTargets, attachments);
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

    this.concludingRooms.add(roomId);
    try {
      const roomMsgs = this.repo.listMessages(roomId, 120);
      const allAgents = this.repo.listAgentsInternal();
      const conclusion = await this.brain.concludeMeeting(
        room.topic || room.name,
        roomMsgs,
        allAgents,
      );

      const nextStatus = room.id === 'room-meeting-a' ? 'idle' : 'archived';
      const decisionLines = conclusion.decisions.length
        ? `\n\n**关键结论：**\n${conclusion.decisions.map((d) => `- ${d}`).join('\n')}`
        : '';
      const actionLines = conclusion.actionItems.length
        ? `\n\n**后续待办（已同步任务板）：**\n${conclusion.actionItems.map((a) => `- ${a.title}`).join('\n')}`
        : '';

      const { updatedRoom, createdMemories, createdTasks, conclusionCard } = this.repo.transaction(() => {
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

      this.logger?.log('meeting.concluded', {
        roomId: room.id,
        decisions: conclusion.decisions.length,
        actionItems: conclusion.actionItems.length,
      });

      return { room: updatedRoom, conclusionCard };
    } finally {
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
    const updated = this.repo.updateDiscussion(discussionId, {
      status: 'stopped',
      summary: `${existing.summary}（已人工暂停）`,
    });
    if (updated) {
      this.hub.broadcast({ type: 'discussion:updated', payload: updated });
    }
    return updated;
  }

  abortAgentTurn(agentId: string): boolean {
    const controller = this.activeAgentAborts.get(agentId);
    if (!controller) return false;
    controller.abort();
    return true;
  }

  retryMessage(messageId: string): { started: boolean; targetAgentIds: string[] } {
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

    void this.runCollaborationFlow(msg.room_id, triggerMessage, initialTargets).catch((err) => {
      console.error('[Orchestrator] retry flow error:', err);
    });

    return {
      started: true,
      targetAgentIds: initialTargets.map((a) => a.id),
    };
  }

  dispatchTaskRun(
    task: TaskItem,
    runId: string,
    dispatchPrompt: string,
  ): { userMessage: Message; processingPromise: Promise<void> } {
    const roomId = task.room_id || 'room-main';
    const { userMessage, processingPromise } = this.handleUserMessage({
      roomId,
      content: dispatchPrompt,
      replyToId: task.source_message_id ?? null,
    });

    const settledPromise = processingPromise.then(
      () => {
        try {
          const roomMsgs = this.repo.listMessages(roomId, 60);
          const agentReplies = roomMsgs.filter(
            (m) => m.sender_type === 'agent' && m.reply_to_id === userMessage.id,
          );
          const lastReply = agentReplies[agentReplies.length - 1];
          const failedReply = agentReplies.find(
            (m) => m.content.startsWith('（执行出错：') || m.content.startsWith('（配额已用尽：'),
          );

          let updated: TaskItem | undefined;
          if (lastReply && !failedReply) {
            updated = this.repo.finishTaskRun(task.id, runId, {
              ok: true,
              deliverableSummary: lastReply.content.slice(0, 280),
            });
          } else {
            updated = this.repo.finishTaskRun(task.id, runId, {
              ok: false,
              error: failedReply ? failedReply.content.slice(0, 240) : '未能产生有效 Agent 执行结果',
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

    return { userMessage, processingPromise: settledPromise };
  }

  private enqueueAgentExecution<T>(agentId: string, fn: () => Promise<T>): Promise<T> {
    const prev = this.agentTurnLocks.get(agentId) ?? Promise.resolve();
    const next = prev.then(fn, fn);
    const settled = next.then(
      () => undefined,
      () => undefined,
    );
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
  ): Promise<void> {
    interface QueueItem {
      agent: AgentInternal;
      prompt: string;
      replyToId: string;
      isPeerTurn: boolean;
      hop: number;
    }

    const queue: QueueItem[] = initialTargets.map((ag) => ({
      agent: ag,
      prompt: triggerMessage.content,
      replyToId: triggerMessage.id,
      isPeerTurn: false,
      hop: 1,
    }));

    const resolvedAttachments: ResolvedAttachment[] =
      attachments && attachments.length > 0 && this.uploads
        ? this.uploads.loadAttachmentPayloads(attachments)
        : [];

    let discussion: Discussion | undefined;
    let discussionAbort: AbortController | undefined;
    const maxHops = this.getMaxHops();

    while (queue.length > 0) {
      if (discussionAbort?.signal.aborted) break;
      if (discussion && this.repo.getDiscussion(discussion.id)?.status !== 'active') break;
      const wave = queue.splice(0, queue.length);

      await Promise.all(
        wave.map((task) =>
          this.enqueueAgentExecution(task.agent.id, async () => {
            if (discussionAbort?.signal.aborted) return;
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
              this.restoreStatus(freshAgent.id);
              this.logger?.log('agent.quota_exceeded', {
                agentId: freshAgent.id,
                quotaUsed: freshAgent.quota_used,
                quotaLimit: freshAgent.quota_limit,
              });
              return;
            }

            const allAgents = this.repo.listAgentsInternal();
            const allDepartments = this.repo.listDepartments();
            const dept = allDepartments.find((d) => d.id === freshAgent.department_id);
            const recentMessages = this.repo.listMessages(roomId, 30);
            const cliPathOverrides = this.repo.getSettings().cliPathOverrides;
            const memories = this.repo.getRelevantMemoriesForAgent(
              freshAgent.id,
              freshAgent.department_id,
              12,
              { roomId, maxChars: 2400 },
            );
            const assignedTasks = this.repo
              .listTasks()
              .filter((t) => t.assignee_agent_id === freshAgent.id && t.status !== 'done');

            // Update status: thinking -> working
            this.setAndBroadcastStatus(freshAgent.id, 'thinking');

            const tempId = `stream-${crypto.randomUUID().slice(0, 8)}`;
            const adapter = getAdapter(freshAgent.adapter_type);
            const expectedPreset = freshAgent.config.cliPreset || 'custom';
            const expectedModel = freshAgent.config.model || null;
            const expectedDir = freshAgent.config.workingDir || null;
            const storedSession =
              freshAgent.adapter_type === 'local_cli' && freshAgent.config.cliSessionResume !== false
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
            const onDiscussionAbort = () => turnAbort.abort();
            discussionAbort?.signal.addEventListener('abort', onDiscussionAbort, { once: true });
            let deadlineExpired = false;
            const deadlineTimer = setTimeout(() => {
              deadlineExpired = true;
              turnAbort.abort();
            }, 120_000);
            this.activeAgentAborts.set(freshAgent.id, turnAbort);

            let resultText = '';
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
                attachments: task.isPeerTurn ? [] : resolvedAttachments,
                memories,
                assignedTasks,
                signal: turnAbort.signal,
                resumeSessionId,
                onDelta: (delta) => {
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
                },
                onTrace: (step) => {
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
                (turnAbort.signal.aborted || discussionAbort?.signal.aborted || msg.includes('操作已取消'))
              ) {
                aborted = true;
                this.hub.broadcast({ type: 'message:stream_done', payload: { tempId } });
                this.restoreStatus(freshAgent.id);
                return;
              }
              if (err instanceof CliExecutionError) {
                turnCliDiagnostic = err.diagnostic;
              }
              resultText = deadlineExpired
                ? '（执行出错：Agent 响应超过 120 秒上限，已自动中止本轮执行）'
                : `（执行出错：${msg}）`;
              turnResult = { text: resultText, proposedActions: [], usageCost: 0 };
            } finally {
              clearTimeout(deadlineTimer);
              discussionAbort?.signal.removeEventListener('abort', onDiscussionAbort);
              if (this.activeAgentAborts.get(freshAgent.id) === turnAbort) {
                this.activeAgentAborts.delete(freshAgent.id);
              }
            }

            if (
              aborted ||
              discussionAbort?.signal.aborted ||
              (discussion && this.repo.getDiscussion(discussion.id)?.status !== 'active')
            ) {
              if (!aborted) {
                this.hub.broadcast({ type: 'message:stream_done', payload: { tempId } });
                this.restoreStatus(freshAgent.id);
              }
              return;
            }

            this.hub.broadcast({ type: 'message:stream_done', payload: { tempId } });

            if (freshAgent.adapter_type === 'local_cli' && freshAgent.config.cliSessionResume !== false) {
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
              });
              if (discussion) {
                this.hub.broadcast({ type: 'discussion:updated', payload: discussion });
              }
            }

            // Check Permission Gate for any proposed controlled actions
            let intercepted = false;
            for (const proposed of turnResult.proposedActions) {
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

            if (!intercepted) {
              this.restoreStatus(freshAgent.id);
            }

            this.logger?.log('agent.turn_completed', {
              agentId: freshAgent.id,
              adapterType: freshAgent.adapter_type,
              hop: task.hop,
              intercepted,
            });

            // Open Agent-to-Agent Collaboration check strictly within eligible room members
            if (
              !intercepted &&
              task.hop < maxHops &&
              !discussionAbort?.signal.aborted &&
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
                  discussionAbort = new AbortController();
                  const participantIds = [freshAgent.id, ...nextPeers.map((p) => p.id)];
                  discussion = this.repo.createDiscussion({
                    room_id: roomId,
                    trigger_message_id: savedMessage.id,
                    participant_agent_ids: participantIds,
                    summary: this.buildDiscussionSummary(participantIds, allAgents, resultText),
                    turn_count: 0,
                  });
                  this.activeDiscussions.set(discussion.id, discussionAbort);
                  this.hub.broadcast({ type: 'discussion:created', payload: discussion });
                }

                for (const peer of nextPeers) {
                  queue.push({
                    agent: peer,
                    prompt: `${freshAgent.name} 在群里 @ 了你：\n${resultText}`,
                    replyToId: savedMessage.id,
                    isPeerTurn: true,
                    hop: task.hop + 1,
                  });
                }
              }
            }
          }),
        ),
      );
    }

    if (discussion) {
      const completedDisc = discussion;
      const latest = this.repo.getDiscussion(completedDisc.id);
      if (latest && latest.status === 'active' && !discussionAbort?.signal.aborted) {
        let finalSummary = latest.summary;
        if (this.brain.getStatus().mode === 'live') {
          const allMsgs = this.repo
            .listMessages(roomId, 60)
            .filter((m) => m.discussion_id === completedDisc.id);
          if (allMsgs.length > 1) {
            finalSummary = await this.brain.summarizeDiscussion(
              allMsgs,
              this.repo.listAgentsInternal(),
            );
          }
        }
        if (!discussionAbort?.signal.aborted) {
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
      this.activeDiscussions.delete(completedDisc.id);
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
