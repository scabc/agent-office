import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import type { ActionDescriptor } from '../../shared/extensions.ts';
import type { ApprovalCategory } from '../../shared/types.ts';

export interface OfficeActionContext {
  dataDir: string;
  agentId: string;
  agentName: string;
  roomId: string;
}

export interface OfficeActionDefinition {
  name: string;
  title: string;
  description: string;
  category: ApprovalCategory;
  reversible: boolean;
  defaultCost: number;
  simulated?: boolean;
  parametersSchema: {
    type: 'object';
    properties: Record<string, { type: string; description: string }>;
    required: string[];
  };
  execute: (payload: Record<string, unknown>, ctx: OfficeActionContext) => Promise<Record<string, unknown>>;
}

function writeReceiptFile(dataDir: string, prefix: string, content: Record<string, unknown>): string | null {
  if (!dataDir || dataDir === ':memory:') return null;
  const pubDir = path.join(dataDir, 'published');
  fs.mkdirSync(pubDir, { recursive: true });
  const fileName = `${prefix}-${Date.now()}-${crypto.randomUUID().slice(0, 6)}.json`;
  const fullPath = path.join(pubDir, fileName);
  fs.writeFileSync(fullPath, JSON.stringify(content, null, 2), 'utf8');
  return fullPath;
}

export const OFFICE_ACTIONS: Record<string, OfficeActionDefinition> = {
  purchase_asset_or_ad: {
    name: 'purchase_asset_or_ad',
    title: '购买版权素材 / 广告投放',
    description: '购买付费素材、字体授权或执行小额广告/推广预算采购（花钱动作，需审批）',
    category: 'spend',
    reversible: false,
    defaultCost: 3.5,
    simulated: true,
    parametersSchema: {
      type: 'object',
      properties: {
        item: { type: 'string', description: '采购项目名称或素材描述' },
        vendor: { type: 'string', description: '供应商或平台名称' },
        estimated_cost: { type: 'number', description: '预估费用（美元）' },
        reason: { type: 'string', description: '采购用途说明' },
      },
      required: ['item', 'reason'],
    },
    execute: async (payload, ctx) => {
      const orderId = `ORD-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
      const record = {
        orderId,
        action: 'purchase_asset_or_ad',
        agent: ctx.agentName,
        item: payload.item ?? '版权素材包',
        vendor: payload.vendor ?? 'Stock Studio',
        reason: payload.reason ?? '',
        executedAt: new Date().toISOString(),
      };
      const receiptPath = writeReceiptFile(ctx.dataDir, 'purchase', { ...record, simulated: true });
      return {
        ok: true,
        simulated: true,
        orderId,
        receiptPath,
        summary: `（模拟回执）已记录采购演练「${record.item}」（单号 ${orderId}）`,
      };
    },
  },
  run_paid_api_call: {
    name: 'run_paid_api_call',
    title: '调用付费生成 / 外部计算接口',
    description: '调用会产生额外费用的第三方 API（如高精度生图、视频渲染、付费检索）',
    category: 'spend',
    reversible: false,
    defaultCost: 1.2,
    simulated: true,
    parametersSchema: {
      type: 'object',
      properties: {
        service: { type: 'string', description: '目标付费服务或接口名称' },
        prompt_or_params: { type: 'string', description: '请求参数或生成提示词' },
        estimated_cost: { type: 'number', description: '预估费用（美元）' },
      },
      required: ['service', 'prompt_or_params'],
    },
    execute: async (payload, ctx) => {
      const jobId = `JOB-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
      const record = {
        jobId,
        action: 'run_paid_api_call',
        agent: ctx.agentName,
        service: payload.service ?? 'Paid Media API',
        prompt_or_params: payload.prompt_or_params ?? '',
        executedAt: new Date().toISOString(),
      };
      const receiptPath = writeReceiptFile(ctx.dataDir, 'paid-api', { ...record, simulated: true });
      return {
        ok: true,
        simulated: true,
        jobId,
        receiptPath,
        summary: `（模拟回执）已记录外部付费接口演练 ${record.service}（任务 ${jobId}）`,
      };
    },
  },
  publish_content: {
    name: 'publish_content',
    title: '对外发布内容',
    description: '将文稿、公告或产品更新对外正式发布（不可撤销动作，需审批）',
    category: 'irreversible',
    reversible: false,
    defaultCost: 0,
    simulated: true,
    parametersSchema: {
      type: 'object',
      properties: {
        channel: { type: 'string', description: '发布渠道（如官网博客、公众号、X/Twitter）' },
        title: { type: 'string', description: '发布标题' },
        body: { type: 'string', description: '发布正文摘要' },
      },
      required: ['channel', 'title'],
    },
    execute: async (payload, ctx) => {
      const pubId = `PUB-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
      const record = {
        pubId,
        action: 'publish_content',
        agent: ctx.agentName,
        channel: payload.channel ?? '官方发布渠道',
        title: payload.title ?? '未命名发布',
        body: payload.body ?? '',
        publishedAt: new Date().toISOString(),
      };
      const receiptPath = writeReceiptFile(ctx.dataDir, 'publish', { ...record, simulated: true });
      return {
        ok: true,
        simulated: true,
        pubId,
        receiptPath,
        summary: `（模拟回执）已记录对外发布演练「${record.channel}」：《${record.title}》`,
      };
    },
  },
  send_external_message: {
    name: 'send_external_message',
    title: '发送外部消息 / 邮件',
    description: '向外部联系人或客户发送邮件/通知（不可撤销动作，需审批）',
    category: 'irreversible',
    reversible: false,
    defaultCost: 0,
    simulated: true,
    parametersSchema: {
      type: 'object',
      properties: {
        recipient: { type: 'string', description: '收件人' },
        subject: { type: 'string', description: '主题' },
        body: { type: 'string', description: '内容摘要' },
      },
      required: ['recipient', 'subject'],
    },
    execute: async (payload, ctx) => {
      const msgId = `EXT-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
      const record = {
        msgId,
        action: 'send_external_message',
        agent: ctx.agentName,
        recipient: payload.recipient ?? '',
        subject: payload.subject ?? '',
        body: payload.body ?? '',
        sentAt: new Date().toISOString(),
      };
      const receiptPath = writeReceiptFile(ctx.dataDir, 'external-msg', { ...record, simulated: true });
      return {
        ok: true,
        simulated: true,
        msgId,
        receiptPath,
        summary: `（模拟回执）已记录外部消息发送演练给 ${record.recipient}`,
      };
    },
  },
  delete_resource: {
    name: 'delete_resource',
    title: '删除资源或数据',
    description: '永久删除文件、历史记录或外部资源（不可撤销动作，需审批）',
    category: 'irreversible',
    reversible: false,
    defaultCost: 0,
    simulated: true,
    parametersSchema: {
      type: 'object',
      properties: {
        target: { type: 'string', description: '待删除的资源目标' },
        reason: { type: 'string', description: '删除原因' },
      },
      required: ['target', 'reason'],
    },
    execute: async (payload, ctx) => {
      const delId = `DEL-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
      const record = {
        delId,
        action: 'delete_resource',
        agent: ctx.agentName,
        target: payload.target ?? '',
        reason: payload.reason ?? '',
        deletedAt: new Date().toISOString(),
      };
      const receiptPath = writeReceiptFile(ctx.dataDir, 'delete', { ...record, simulated: true });
      return {
        ok: true,
        simulated: true,
        delId,
        receiptPath,
        summary: `（模拟回执）已记录删除演练操作：${record.target}`,
      };
    },
  },
};

export const BUILTIN_ACTION_NAMES: ReadonlySet<string> = new Set(Object.keys(OFFICE_ACTIONS));

export function getOfficeActionDefinition(name: string): OfficeActionDefinition | undefined {
  return OFFICE_ACTIONS[name];
}

export function registerOfficeAction(def: OfficeActionDefinition): () => void {
  const name = def.name.trim();
  if (!name) {
    throw new Error('Action name 不能为空');
  }
  const previous = OFFICE_ACTIONS[name];
  OFFICE_ACTIONS[name] = { ...def, name };

  let disposed = false;
  return () => {
    if (disposed) return;
    disposed = true;
    if (previous) {
      OFFICE_ACTIONS[name] = previous;
    } else {
      delete OFFICE_ACTIONS[name];
    }
  };
}

export function unregisterOfficeAction(name: string): boolean {
  if (BUILTIN_ACTION_NAMES.has(name)) return false;
  if (!(name in OFFICE_ACTIONS)) return false;
  delete OFFICE_ACTIONS[name];
  return true;
}

export function listOfficeActions(): OfficeActionDefinition[] {
  return Object.values(OFFICE_ACTIONS);
}

export function listActionDescriptors(): ActionDescriptor[] {
  return Object.values(OFFICE_ACTIONS).map((act) => ({
    name: act.name,
    title: act.title,
    category: act.category,
    reversible: act.reversible,
    defaultCost: act.defaultCost,
    builtin: BUILTIN_ACTION_NAMES.has(act.name),
    simulated: Boolean(act.simulated),
    description: act.description,
  }));
}
