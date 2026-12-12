import type { AgentInternal } from '../db/repo.ts';
import type { AgentAdapter, HealthCheckResult, ProposedAction, TurnContext, TurnResult } from './base.ts';

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new Error('操作已取消'));
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new Error('操作已取消'));
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

export class MockAdapter implements AgentAdapter {
  readonly type = 'mock' as const;

  async runTurn(ctx: TurnContext): Promise<TurnResult> {
    const prompt = ctx.triggerPrompt;
    if (ctx.maxHops === 1 && prompt.includes('OFFICE_RECEIPT:')) {
      // Deliberately local fixture: never pretend a demo made an external observation.
      const evidence = '本地演示回执：工作台已收到一份可审查的正文。未访问外部服务或进行真实验收。';
      return { text: '这是零密钥演示，不代表真实任务已完成。\nOFFICE_RECEIPT: ' + JSON.stringify({ kind: 'deliver', evidence }), proposedActions: [] };
    }
    const peers = ctx.allAgents.filter((a) => a.id !== ctx.agent.id && a.status !== 'offline');
    const otherDeptPeer = peers.find((a) => a.department_id !== ctx.agent.department_id) || peers[0];
    const deptName = ctx.department?.name || '本部门';

    // Check if prompt involves spend / irreversible actions
    const proposedActions: ProposedAction[] = [];
    const amountMatch =
      prompt.match(/\$\s*(\d+(?:\.\d+)?)/) ||
      prompt.match(/(\d+(?:\.\d+)?)\s*(?:美元|美金|刀)/);
    const parsedCost = amountMatch ? Number(amountMatch[1]) : undefined;

    if (/(买|购买|采购|花钱|预算|广告|投放|充值|素材)/.test(prompt)) {
      const cost = parsedCost ?? 3.5;
      proposedActions.push({
        actionName: 'purchase_asset_or_ad',
        title: '购买版权素材 / 推广预算',
        summary: `为「${prompt.slice(0, 24)}」采购正版视觉素材与推广资源`,
        estimatedCost: cost,
        payload: {
          item: '商业插画与矢量图标授权包',
          vendor: 'Creative Market',
          estimated_cost: cost,
          reason: `响应群聊需求：${prompt.slice(0, 48)}`,
        },
      });
    } else if (/(付费|生图|渲染|外包接口|api调用|检索)/.test(prompt)) {
      const cost = parsedCost ?? 1.2;
      proposedActions.push({
        actionName: 'run_paid_api_call',
        title: '调用付费生成接口',
        summary: `调用高清渲染 API 生成交付素材`,
        estimatedCost: cost,
        payload: {
          service: 'High-Res Image Render API',
          prompt_or_params: prompt.slice(0, 80),
          estimated_cost: cost,
        },
      });
    } else if (/(发布|上线公告|发推|对外公开|推送文章)/.test(prompt)) {
      proposedActions.push({
        actionName: 'publish_content',
        title: '对外发布内容',
        summary: `将拟定好的版本发布到官方渠道`,
        estimatedCost: 0,
        payload: {
          channel: '官方产品更新日志',
          title: 'Agent Office 阶段发布公告',
          body: prompt.slice(0, 120),
        },
      });
    } else if (/(发邮件|发送邮件|通知客户)/.test(prompt)) {
      proposedActions.push({
        actionName: 'send_external_message',
        title: '发送外部邮件',
        summary: `向外部合作方发送正式确认邮件`,
        estimatedCost: 0,
        payload: {
          recipient: 'partner@example.com',
          subject: '项目协作确认函',
          body: prompt.slice(0, 120),
        },
      });
    } else if (/(删除|清空|移除线上)/.test(prompt)) {
      proposedActions.push({
        actionName: 'delete_resource',
        title: '删除线上资源',
        summary: `按指令清理指定历史资源`,
        estimatedCost: 0,
        payload: {
          target: 'legacy-draft-v0',
          reason: prompt.slice(0, 80),
        },
      });
    }

    let replyText = '';
    if (proposedActions.length > 0) {
      const act = proposedActions[0];
      replyText = `收到，我这边（${deptName}）已经把前置方案理顺了。不过接下来涉及「${act.title}」${
        act.estimatedCost ? `（预估花费 $${act.estimatedCost.toFixed(2)}）` : '（不可撤销动作）'
      }，按房间规定我先提交审批卡片，请老板在卡片上确认后再继续执行。`;
    } else if (
      ctx.hop === 1 &&
      !ctx.isPeerTurn &&
      otherDeptPeer &&
      /(方案|协作|设计|开发|页面|官网|上线|推广|活动|评审|一起|配合)/.test(prompt)
    ) {
      replyText = `明白，我是${deptName}的 ${ctx.agent.name}。针对「${prompt.slice(0, 32)}」我已经拆解出核心执行要点，建议先对齐跨部门接口。\n\n@${otherDeptPeer.name} 这部分需要你们从专业视角接力补充一下可行性和排期，你怎么看？`;
    } else if (ctx.isPeerTurn && ctx.hop === 2 && peers.length > 1) {
      const nextPeer = peers.find((p) => p.id !== ctx.agent.id && !ctx.recentMessages.slice(-2).some((m) => m.sender_id === p.id));
      if (nextPeer && ctx.hop < ctx.maxHops - 1) {
        replyText = `收到！从${deptName}角度补充：技术/流程链路完全可行，关键在于控制交付节奏与接口字段统一。@${nextPeer.name} 也同步看下这一版边界条件是否合适？`;
      } else {
        replyText = `同意前面同事的方案，${deptName}侧已确认细节并无阻塞项，可以按此直接推进交付。`;
      }
    } else if (ctx.isPeerTurn) {
      replyText = `收到协作，${deptName}（${ctx.agent.name}）已复核完所有细节：口径一致、无依赖冲突，可以直接交付给老板拍板。`;
    } else {
      replyText = `收到！我是${deptName}的 ${ctx.agent.name}。针对你的需求「${prompt.slice(0, 40)}」，我已整理好核心思路与执行步骤：\n1. 明确目标与核心产出物\n2. 优先落地最小可用版本并保持可回放验证\n\n如果有需要跨部门协作或需要动用预算的操作，随时告诉我。`;
    }

    // Stream word-by-word nicely for consumer IM feel
    const chunks = replyText.match(/.{1,8}/gs) || [replyText];
    for (const chunk of chunks) {
      await sleep(22, ctx.signal);
      ctx.onDelta?.(chunk);
    }

    return {
      text: replyText,
      proposedActions,
      usageCost: 0,
    };
  }

  async healthCheck(_agent: AgentInternal): Promise<HealthCheckResult> {
    return { ok: true, message: '演示 Mock 适配器就绪（无需 API Key）' };
  }
}
