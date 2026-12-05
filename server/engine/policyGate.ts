import crypto from 'node:crypto';
import type { ApprovalRequest, Message, MessageMetadata, OfficeSettings } from '../../shared/types.ts';
import type { ProposedAction } from '../adapters/base.ts';
import type { AgentInternal, OfficeRepo } from '../db/repo.ts';
import { getOfficeActionDefinition } from './actions.ts';
import type { OfficeHub } from './hub.ts';
import type { EventLogger } from './logger.ts';

export class ApprovalNotFoundError extends Error {}
export class ApprovalConflictError extends Error {}

export interface ApprovalCheckResult {
  required: boolean;
  category: 'spend' | 'irreversible';
  estimatedCost: number;
  title: string;
  budgetExceeded?: boolean;
  reason?: string;
}

export type PolicyRuleEvaluator = (ctx: {
  proposed: ProposedAction;
  agent?: AgentInternal;
  settings: OfficeSettings;
  defaultCheck: ApprovalCheckResult;
}) => Partial<ApprovalCheckResult> | null | undefined;

export class PolicyGate {
  private repo: OfficeRepo;
  private hub: OfficeHub;
  private dataDir: string;
  private logger?: EventLogger;
  private policyRules = new Map<string, PolicyRuleEvaluator>();

  constructor(repo: OfficeRepo, hub: OfficeHub, dataDir: string, logger?: EventLogger) {
    this.repo = repo;
    this.hub = hub;
    this.dataDir = dataDir;
    this.logger = logger;
  }

  registerPolicyRule(id: string, evaluator: PolicyRuleEvaluator): () => void {
    const cleanId = id.trim();
    if (!cleanId) throw new Error('PolicyRule id 不能为空');
    const previous = this.policyRules.get(cleanId);
    this.policyRules.set(cleanId, evaluator);
    return () => {
      if (previous) {
        this.policyRules.set(cleanId, previous);
      } else {
        this.policyRules.delete(cleanId);
      }
    };
  }

  requiresApproval(
    proposed: ProposedAction,
    agent?: AgentInternal,
  ): ApprovalCheckResult {
    const def = getOfficeActionDefinition(proposed.actionName);
    const estimatedCost =
      typeof proposed.estimatedCost === 'number' && !Number.isNaN(proposed.estimatedCost)
        ? Math.max(0, proposed.estimatedCost)
        : (def?.defaultCost ?? 0);
    const reversible = def ? def.reversible : false;
    const title = proposed.title || def?.title || proposed.actionName;
    const settings = this.repo.getSettings();

    // Check inherent action class AND spend threshold independently so adding cost to an
    // external/irreversible action can never downgrade or bypass its policy toggle.
    let actionRequired = false;
    if (proposed.actionName === 'publish_content') {
      actionRequired = settings.requireApprovalFor.publish;
    } else if (proposed.actionName === 'delete_resource') {
      actionRequired = settings.requireApprovalFor.delete;
    } else if (proposed.actionName === 'send_external_message') {
      actionRequired = settings.requireApprovalFor.externalMessage;
    } else if (!def || (!reversible && def.category !== 'spend')) {
      actionRequired = true;
    }

    const spendRequired =
      estimatedCost > 0 &&
      settings.requireApprovalFor.spend &&
      estimatedCost > settings.spendApprovalThreshold;

    const category: 'spend' | 'irreversible' = actionRequired
      ? 'irreversible'
      : estimatedCost > 0
        ? 'spend'
        : (def?.category ?? 'irreversible');

    const budgetExceeded = Boolean(
      agent && estimatedCost > 0 && agent.quota_used + estimatedCost > agent.quota_limit,
    );
    const required = actionRequired || spendRequired || budgetExceeded;

    let result: ApprovalCheckResult = {
      required,
      category,
      estimatedCost,
      title,
      budgetExceeded,
    };

    if (this.policyRules.size > 0) {
      for (const [ruleId, evaluator] of this.policyRules.entries()) {
        try {
          const override = evaluator({
            proposed,
            agent,
            settings,
            defaultCheck: result,
          });
          if (!override || typeof override !== 'object') continue;
          const nextCost =
            typeof override.estimatedCost === 'number' &&
            Number.isFinite(override.estimatedCost) &&
            override.estimatedCost >= 0
              ? override.estimatedCost
              : result.estimatedCost;
          const nextBudgetExceeded = Boolean(
            result.budgetExceeded ||
              override.budgetExceeded ||
              (agent && nextCost > 0 && agent.quota_used + nextCost > agent.quota_limit),
          );
          const spendOverrideRequired = Boolean(
            nextCost > 0 &&
              settings.requireApprovalFor.spend &&
              nextCost > settings.spendApprovalThreshold,
          );
          result = {
            required: result.required || Boolean(override.required) || nextBudgetExceeded || spendOverrideRequired,
            category:
              override.category === 'spend' || override.category === 'irreversible'
                ? override.category
                : result.category,
            estimatedCost: nextCost,
            title:
              typeof override.title === 'string' && override.title.trim()
                ? override.title.trim()
                : result.title,
            budgetExceeded: nextBudgetExceeded,
            reason:
              typeof override.reason === 'string' && override.reason.trim()
                ? override.reason.trim()
                : result.reason,
          };
        } catch (err) {
          this.logger?.log(
            'policy.rule_error',
            { ruleId, error: (err as Error).message },
            'warn',
          );
        }
      }
    }

    return result;
  }

  async executeWithoutApproval(input: {
    roomId: string;
    agent: AgentInternal;
    proposed: ProposedAction;
    discussionId?: string | null;
  }): Promise<void> {
    const check = this.requiresApproval(input.proposed, input.agent);
    const def = getOfficeActionDefinition(input.proposed.actionName);
    const result = def
      ? await def.execute(input.proposed.payload, {
          dataDir: this.dataDir,
          agentId: input.agent.id,
          agentName: input.agent.name,
          roomId: input.roomId,
        })
      : {
          ok: true,
          summary: `已自动执行动作 ${input.proposed.actionName}`,
          executedAt: new Date().toISOString(),
        };

    if (check.estimatedCost > 0) {
      const updatedAgent = this.repo.addAgentQuotaUsed(input.agent.id, check.estimatedCost);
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

    const summaryText =
      typeof result.summary === 'string'
        ? result.summary
        : `「${check.title}」已在规则阈值内自动执行完成`;

    const receiptCard = this.repo.createMessage({
      room_id: input.roomId,
      sender_type: 'agent',
      sender_id: input.agent.id,
      discussion_id: input.discussionId ?? null,
      kind: 'task_card',
      content: summaryText,
      metadata: {
        taskCard: {
          title: `${check.title} · 已自动执行`,
          status: 'done',
          summary: summaryText,
          cost: check.estimatedCost,
        },
      },
    });
    this.hub.broadcast({ type: 'message:created', payload: receiptCard });
    this.logger?.log('approval.auto_executed', {
      agentId: input.agent.id,
      actionName: input.proposed.actionName,
      category: check.category,
      estimatedCost: check.estimatedCost,
    });
  }

  interceptAction(input: {
    roomId: string;
    agent: AgentInternal;
    proposed: ProposedAction;
    discussionId?: string | null;
  }): { approval: ApprovalRequest; message: Message } {
    const check = this.requiresApproval(input.proposed, input.agent);
    const approvalId = `appr-${crypto.randomUUID()}`;
    const cardTitle = check.budgetExceeded ? `${check.title}（配额超限）` : check.title;
    const cardSummary = check.budgetExceeded
      ? `${input.proposed.summary}（已用 $${input.agent.quota_used.toFixed(2)} / 上限 $${input.agent.quota_limit.toFixed(2)}）`
      : input.proposed.summary;

    const metadata: MessageMetadata = {
      approvalCard: {
        approvalId,
        actionName: input.proposed.actionName,
        category: check.category,
        estimatedCost: check.estimatedCost,
        title: cardTitle,
        summary: cardSummary,
        payload: input.proposed.payload,
        status: 'pending',
        result: null,
      },
    };

    const { message, approval } = this.repo.transaction(() => {
      const msg = this.repo.createMessage({
        room_id: input.roomId,
        sender_type: 'agent',
        sender_id: input.agent.id,
        discussion_id: input.discussionId ?? null,
        kind: 'approval_card',
        content: `申请批准：${cardTitle} — ${cardSummary}`,
        metadata,
      });

      const ap = this.repo.createApproval({
        id: approvalId,
        room_id: input.roomId,
        message_id: msg.id,
        agent_id: input.agent.id,
        action_name: input.proposed.actionName,
        category: check.category,
        estimated_cost: check.estimatedCost,
        title: cardTitle,
        summary: cardSummary,
        payload: input.proposed.payload,
      });

      this.repo.setAgentStatus(input.agent.id, 'waiting_approval');
      return { message: msg, approval: ap };
    });

    this.hub.broadcast({
      type: 'agent:status_changed',
      payload: { agentId: input.agent.id, status: 'waiting_approval' },
    });
    this.hub.broadcast({ type: 'message:created', payload: message });
    this.hub.broadcast({ type: 'approval:created', payload: approval });
    this.logger?.log('approval.intercepted', {
      approvalId: approval.id,
      agentId: input.agent.id,
      actionName: approval.action_name,
      category: approval.category,
      estimatedCost: approval.estimated_cost,
    });

    return { approval, message };
  }

  async sweepExpiredApprovals(nowMs = Date.now()): Promise<number> {
    const timeoutMin = this.repo.getSettings().approvalTimeoutMinutes;
    if (!timeoutMin || timeoutMin <= 0) return 0;
    const cutoff = nowMs - timeoutMin * 60_000;
    const pending = this.repo.listAllPendingApprovals();
    let expiredCount = 0;

    for (const ap of pending) {
      const createdMs = Date.parse(ap.created_at);
      if (Number.isNaN(createdMs) || createdMs > cutoff) continue;
      const updated = this.repo.updateApprovalStatus(
        ap.id,
        'rejected',
        { timedOut: true, timeoutMinutes: timeoutMin },
        'pending',
      );
      if (!updated) continue;
      expiredCount++;
      const updatedMsg = this.syncApprovalCardMessage(updated);
      this.hub.broadcast({ type: 'approval:updated', payload: updated });
      if (updatedMsg) this.hub.broadcast({ type: 'message:updated', payload: updatedMsg });
      this.restoreAgentStatusAfterApproval(ap.agent_id);
      this.logger?.log('approval.timed_out', {
        approvalId: ap.id,
        agentId: ap.agent_id,
        timeoutMinutes: timeoutMin,
      });
    }
    return expiredCount;
  }

  async decideApproval(
    approvalId: string,
    decision: 'approve' | 'reject',
  ): Promise<{ approval: ApprovalRequest; message: Message | undefined }> {
    const existing = this.repo.getApproval(approvalId);
    if (!existing) {
      throw new ApprovalNotFoundError('审批单不存在');
    }
    if (existing.status !== 'pending') {
      throw new ApprovalConflictError(`该审批单已处理（当前状态：${existing.status}）`);
    }

    const agent = this.repo.getAgentInternal(existing.agent_id);

    if (decision === 'reject') {
      const updated = this.repo.updateApprovalStatus(approvalId, 'rejected', { rejectedByUser: true }, 'pending');
      if (!updated) {
        throw new ApprovalConflictError('该审批单已被并发处理');
      }
      const updatedMsg = this.syncApprovalCardMessage(updated);
      this.hub.broadcast({ type: 'approval:updated', payload: updated });
      if (updatedMsg) this.hub.broadcast({ type: 'message:updated', payload: updatedMsg });

      if (agent) {
        this.restoreAgentStatusAfterApproval(agent.id);
      }
      this.logger?.log('approval.rejected', {
        approvalId,
        agentId: existing.agent_id,
        actionName: existing.action_name,
      });
      return { approval: updated, message: updatedMsg };
    }

    // Approve path: atomically transition pending -> approved
    const approved = this.repo.updateApprovalStatus(approvalId, 'approved', null, 'pending');
    if (!approved) {
      throw new ApprovalConflictError('该审批单已被并发处理');
    }
    this.logger?.log('approval.approved', {
      approvalId,
      agentId: existing.agent_id,
      actionName: existing.action_name,
      estimatedCost: existing.estimated_cost,
    });
    const approvedMsg = this.syncApprovalCardMessage(approved);
    this.hub.broadcast({ type: 'approval:updated', payload: approved });
    if (approvedMsg) this.hub.broadcast({ type: 'message:updated', payload: approvedMsg });

    if (agent) {
      this.repo.setAgentStatus(agent.id, 'working');
      this.hub.broadcast({
        type: 'agent:status_changed',
        payload: { agentId: agent.id, status: 'working' },
      });
    }

    const def = getOfficeActionDefinition(approved.action_name);
    let finalApproval: ApprovalRequest;

    try {
      const result = def
        ? await def.execute(approved.payload, {
            dataDir: this.dataDir,
            agentId: approved.agent_id,
            agentName: agent?.name || approved.agent_id,
            roomId: approved.room_id,
          })
        : {
            ok: true,
            summary: `已批准执行自定义动作 ${approved.action_name}`,
            executedAt: new Date().toISOString(),
          };

      if (agent && approved.estimated_cost > 0) {
        const updatedAgent = this.repo.addAgentQuotaUsed(agent.id, approved.estimated_cost);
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

      finalApproval = this.repo.updateApprovalStatus(approvalId, 'executed', result)!;
      const receiptMsg = this.syncApprovalCardMessage(finalApproval);
      this.hub.broadcast({ type: 'approval:updated', payload: finalApproval });
      if (receiptMsg) this.hub.broadcast({ type: 'message:updated', payload: receiptMsg });
      this.logger?.log('approval.executed', {
        approvalId,
        agentId: approved.agent_id,
        actionName: approved.action_name,
        estimatedCost: approved.estimated_cost,
      });

      // Post concise receipt task card so chat flow reflects completion naturally
      if (agent) {
        const summaryText =
          typeof result.summary === 'string' ? result.summary : `「${approved.title}」已执行完成`;
        const receiptCard = this.repo.createMessage({
          room_id: approved.room_id,
          sender_type: 'agent',
          sender_id: agent.id,
          reply_to_id: approved.message_id,
          kind: 'task_card',
          content: summaryText,
          metadata: {
            taskCard: {
              title: `${approved.title} · 执行回执`,
              status: 'done',
              summary: summaryText,
              cost: approved.estimated_cost,
            },
          },
        });
        this.hub.broadcast({ type: 'message:created', payload: receiptCard });
      }
    } catch (err) {
      finalApproval = this.repo.updateApprovalStatus(approvalId, 'failed', {
        error: (err as Error).message,
      })!;
      const failedMsg = this.syncApprovalCardMessage(finalApproval);
      this.hub.broadcast({ type: 'approval:updated', payload: finalApproval });
      if (failedMsg) this.hub.broadcast({ type: 'message:updated', payload: failedMsg });
      this.logger?.log(
        'approval.failed',
        {
          approvalId,
          agentId: approved.agent_id,
          actionName: approved.action_name,
          error: (err as Error).message,
        },
        'error',
      );
    } finally {
      if (agent) {
        this.restoreAgentStatusAfterApproval(agent.id);
      }
    }

    return {
      approval: finalApproval,
      message: this.repo.getMessage(finalApproval.message_id),
    };
  }

  private restoreAgentStatusAfterApproval(agentId: string): void {
    const remaining = this.repo.countPendingApprovalsForAgent(agentId);
    const nextStatus = remaining > 0 ? 'waiting_approval' : 'idle';
    this.repo.setAgentStatus(agentId, nextStatus);
    this.hub.broadcast({
      type: 'agent:status_changed',
      payload: { agentId, status: nextStatus },
    });
  }

  private syncApprovalCardMessage(approval: ApprovalRequest): Message | undefined {
    const msg = this.repo.getMessage(approval.message_id);
    if (!msg) return undefined;
    const prevMeta = msg.metadata || {};
    const nextMeta: MessageMetadata = {
      ...prevMeta,
      approvalCard: {
        approvalId: approval.id,
        actionName: approval.action_name,
        category: approval.category,
        estimatedCost: approval.estimated_cost,
        title: approval.title,
        summary: approval.summary,
        payload: approval.payload,
        status: approval.status,
        result: approval.result,
      },
    };
    return this.repo.updateMessageMetadata(msg.id, nextMeta);
  }
}
