import type { BrainCliPreset, BrainSource, OfficeSettings, ProviderId, UiTheme } from '../../shared/types.ts';
import { ALL_PROVIDER_IDS } from './secrets.ts';

export class SettingsValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SettingsValidationError';
  }
}

export const DEFAULT_SETTINGS: OfficeSettings = {
  roomName: '主办公室',
  welcomeText:
    '这是一个全员开放的工作群。你可以直接发消息、用 @部门 或 @同事 派单；Agent 之间的协作讨论默认折叠，花钱或不可撤销动作需经你点确认。',
  discussionFolding: true,
  maxRelayRounds: 6,
  showMessageCost: false,
  defaultQuotaLimit: 10,
  cliPathOverrides: {},
  spendApprovalThreshold: 0,
  requireApprovalFor: {
    spend: true,
    publish: true,
    delete: true,
    externalMessage: true,
  },
  approvalTimeoutMinutes: null,
  passwordEnabled: false,
  uiTheme: 'crystal',
  animationsEnabled: true,
  reduceMotion: false,
  defaultOfficeZoom: 2,
  rememberLastViewMode: true,
  brainEnabled: true,
  brainSource: 'auto',
  brainProvider: 'openai',
  brainModel: '',
  brainBaseUrl: '',
  brainCliPreset: '',
  brainReasoningEffort: 'medium',
};

const ALLOWED_KEYS = new Set<string>(
  Object.keys(DEFAULT_SETTINGS).filter((k) => k !== 'passwordEnabled'),
);

export function validateSettingsPatch(
  raw: unknown,
  current: OfficeSettings,
  _ctx: { hasPasswordHash: boolean },
): Partial<OfficeSettings> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new SettingsValidationError('设置更新请求必须为 JSON 对象');
  }

  const input = raw as Record<string, unknown>;
  const patch: Partial<OfficeSettings> = {};

  if ('passwordEnabled' in input) {
    throw new SettingsValidationError('请通过访问密码专用接口（/api/auth/password）变更密码保护状态');
  }

  for (const key of Object.keys(input)) {
    if (!ALLOWED_KEYS.has(key)) {
      throw new SettingsValidationError(`不支持的设置项：${key}`);
    }
  }

  if ('roomName' in input) {
    if (typeof input.roomName !== 'string' || !input.roomName.trim() || input.roomName.trim().length > 40) {
      throw new SettingsValidationError('房间名称须为 1–40 个字符');
    }
    patch.roomName = input.roomName.trim();
  }

  if ('welcomeText' in input) {
    if (typeof input.welcomeText !== 'string' || input.welcomeText.length > 500) {
      throw new SettingsValidationError('欢迎语须为 500 字以内文本');
    }
    patch.welcomeText = input.welcomeText.trim();
  }

  for (const boolKey of [
    'discussionFolding',
    'showMessageCost',
    'animationsEnabled',
    'reduceMotion',
    'rememberLastViewMode',
  ] as const) {
    if (boolKey in input) {
      if (typeof input[boolKey] !== 'boolean') {
        throw new SettingsValidationError(`${boolKey} 必须为布尔值`);
      }
      patch[boolKey] = input[boolKey] as boolean;
    }
  }

  if ('maxRelayRounds' in input) {
    const v = input.maxRelayRounds;
    if (typeof v !== 'number' || !Number.isInteger(v) || v < 1 || v > 20) {
      throw new SettingsValidationError('最大互聊接力轮数须为 1–20 的整数');
    }
    patch.maxRelayRounds = v;
  }

  if ('defaultQuotaLimit' in input) {
    const v = input.defaultQuotaLimit;
    if (typeof v !== 'number' || !Number.isFinite(v) || v < 0.5 || v > 10000) {
      throw new SettingsValidationError('默认额度上限须在 $0.50–$10000 之间');
    }
    patch.defaultQuotaLimit = Number(v.toFixed(2));
  }

  if ('spendApprovalThreshold' in input) {
    const v = input.spendApprovalThreshold;
    if (typeof v !== 'number' || !Number.isFinite(v) || v < 0 || v > 10000) {
      throw new SettingsValidationError('花钱审批阈值须为 0–10000 的数值');
    }
    patch.spendApprovalThreshold = Number(v.toFixed(2));
  }

  if ('approvalTimeoutMinutes' in input) {
    const v = input.approvalTimeoutMinutes;
    if (v !== null && (typeof v !== 'number' || !Number.isInteger(v) || v < 1 || v > 1440)) {
      throw new SettingsValidationError('审批超时须为 null（永不超时）或 1–1440 分钟整数');
    }
    patch.approvalTimeoutMinutes = v;
  }

  if ('defaultOfficeZoom' in input) {
    if (input.defaultOfficeZoom !== 1 && input.defaultOfficeZoom !== 2) {
      throw new SettingsValidationError('默认办公室缩放须为 1 或 2');
    }
    patch.defaultOfficeZoom = input.defaultOfficeZoom;
  }

  if ('uiTheme' in input) {
    if (input.uiTheme !== 'classic' && input.uiTheme !== 'crystal') {
      throw new SettingsValidationError('uiTheme 须为 classic 或 crystal');
    }
    patch.uiTheme = input.uiTheme as UiTheme;
  }

  if ('requireApprovalFor' in input) {
    const r = input.requireApprovalFor;
    if (!r || typeof r !== 'object' || Array.isArray(r)) {
      throw new SettingsValidationError('requireApprovalFor 必须为对象');
    }
    const rec = r as Record<string, unknown>;
    const allowedSub = new Set(['spend', 'publish', 'delete', 'externalMessage']);
    for (const k of Object.keys(rec)) {
      if (!allowedSub.has(k)) {
        throw new SettingsValidationError(`未知动作类型开关：${k}`);
      }
      if (typeof rec[k] !== 'boolean') {
        throw new SettingsValidationError(`requireApprovalFor.${k} 必须为布尔值`);
      }
    }
    patch.requireApprovalFor = {
      ...current.requireApprovalFor,
      ...(rec as Partial<OfficeSettings['requireApprovalFor']>),
    };
  }

  if ('cliPathOverrides' in input) {
    const c = input.cliPathOverrides;
    if (!c || typeof c !== 'object' || Array.isArray(c)) {
      throw new SettingsValidationError('cliPathOverrides 必须为键值对对象');
    }
    const clean: Record<string, string> = {};
    for (const [k, v] of Object.entries(c as Record<string, unknown>)) {
      if (typeof v !== 'string' || v.length > 300) {
        throw new SettingsValidationError(`CLI 路径 ${k} 格式无效`);
      }
      const trimmed = v.trim();
      if (trimmed) clean[k] = trimmed;
    }
    patch.cliPathOverrides = clean;
  }

  if ('brainEnabled' in input) {
    if (typeof input.brainEnabled !== 'boolean') {
      throw new SettingsValidationError('brainEnabled 必须为布尔值');
    }
    patch.brainEnabled = input.brainEnabled;
  }

  if ('brainSource' in input) {
    if (
      input.brainSource !== 'auto' &&
      input.brainSource !== 'provider' &&
      input.brainSource !== 'local_cli'
    ) {
      throw new SettingsValidationError('brainSource 须为 auto / provider / local_cli');
    }
    patch.brainSource = input.brainSource as BrainSource;
  }

  if ('brainProvider' in input) {
    if (
      typeof input.brainProvider !== 'string' ||
      !ALL_PROVIDER_IDS.includes(input.brainProvider as ProviderId)
    ) {
      throw new SettingsValidationError('brainProvider 不是有效的大模型提供商');
    }
    patch.brainProvider = input.brainProvider as ProviderId;
  }

  if ('brainModel' in input) {
    if (typeof input.brainModel !== 'string' || input.brainModel.trim().length > 120) {
      throw new SettingsValidationError('大脑模型名须为 120 字以内（留空则自动选择）');
    }
    patch.brainModel = input.brainModel.trim();
  }

  if ('brainCliPreset' in input) {
    const allowedCli = new Set([
      '',
      'claude',
      'codex',
      'gemini',
      'agy',
      'opencode',
      'kiro',
      'openclaw',
      'qwen',
      'aider',
      'cursor',
      'goose',
      'amp',
      'copilot',
      'llm',
    ]);
    if (typeof input.brainCliPreset !== 'string' || !allowedCli.has(input.brainCliPreset)) {
      throw new SettingsValidationError('brainCliPreset 不是有效的 CLI 类型');
    }
    patch.brainCliPreset = input.brainCliPreset as BrainCliPreset;
  }

  if ('brainBaseUrl' in input) {
    if (typeof input.brainBaseUrl !== 'string' || input.brainBaseUrl.length > 300) {
      throw new SettingsValidationError('brainBaseUrl 格式无效');
    }
    const trimmed = input.brainBaseUrl.trim();
    if (trimmed && !/^https?:\/\/.+/i.test(trimmed)) {
      throw new SettingsValidationError('brainBaseUrl 必须以 http:// 或 https:// 开头');
    }
    patch.brainBaseUrl = trimmed;
  }

  if ('brainReasoningEffort' in input) {
    if (
      input.brainReasoningEffort !== 'low' &&
      input.brainReasoningEffort !== 'medium' &&
      input.brainReasoningEffort !== 'high'
    ) {
      throw new SettingsValidationError('brainReasoningEffort 须为 low / medium / high');
    }
    patch.brainReasoningEffort = input.brainReasoningEffort;
  }

  return patch;
}
