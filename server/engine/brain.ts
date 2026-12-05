import type {
  AgentPublic,
  BrainCliPreset,
  BrainSource,
  Department,
  MemoryCategory,
  MemoryItem,
  Message,
  OfficeSettings,
  ProviderId,
  TaskPriority,
} from '../../shared/types.ts';
import { discoverLocalClisSync } from '../adapters/discover.ts';
import { LocalCliAdapter } from '../adapters/localCli.ts';
import type { AgentInternal, OfficeRepo } from '../db/repo.ts';
import { ALL_PROVIDER_IDS, inferProviderId, isSafeStoredKeyTargetUrl, normalizeUrlOrigin, PROVIDER_META } from '../db/secrets.ts';
import type { EventLogger } from './logger.ts';

export interface DetectedCliSummary {
  id: string;
  name: string;
  binaryPath: string;
}

export interface BrainStatus {
  enabled: boolean;
  source: BrainSource;
  resolvedSource: 'local_cli' | 'provider' | 'heuristic';
  provider: ProviderId;
  model: string;
  cliPreset: BrainCliPreset;
  reasoningEffort: 'low' | 'medium' | 'high';
  baseUrl: string;
  hasLiveKey: boolean;
  mode: 'live' | 'heuristic';
  detectedClis: DetectedCliSummary[];
}

export interface BrainPlanTask {
  title: string;
  description: string;
  assigneeAgentId: string | null;
  departmentId: string | null;
  priority: TaskPriority;
}

export interface BrainPlanResult {
  mode: 'live' | 'heuristic';
  targetAgentIds: string[];
  rationale: string;
  tasks: BrainPlanTask[];
  suggestMeetingTopic?: string;
}

export interface BrainMeetingConclusion {
  summary: string;
  decisions: string[];
  actionItems: Array<{ title: string; assigneeAgentId?: string | null }>;
  memoriesToSave: Array<{ category: MemoryCategory; content: string }>;
}

function normalizeUrl(raw: string): string {
  const b = raw.trim().replace(/\/+$/, '');
  if (b.endsWith('/responses')) return b.slice(0, -'/responses'.length);
  if (b.endsWith('/chat/completions')) return b.slice(0, -'/chat/completions'.length);
  return b;
}

function parseJsonBlock<T>(raw: string): T | null {
  const trimmed = raw.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : trimmed;
  try {
    return JSON.parse(candidate) as T;
  } catch {
    const startObj = candidate.indexOf('{');
    const endObj = candidate.lastIndexOf('}');
    if (startObj >= 0 && endObj > startObj) {
      try {
        return JSON.parse(candidate.slice(startObj, endObj + 1)) as T;
      } catch {
        // ignore
      }
    }
    const startArr = candidate.indexOf('[');
    const endArr = candidate.lastIndexOf(']');
    if (startArr >= 0 && endArr > startArr) {
      try {
        return JSON.parse(candidate.slice(startArr, endArr + 1)) as T;
      } catch {
        // ignore
      }
    }
    return null;
  }
}

const DEFAULT_MODEL_BY_PROVIDER: Record<ProviderId, string> = {
  openai: 'gpt-4o-mini',
  deepseek: 'deepseek-chat',
  openrouter: 'openai/gpt-4o-mini',
  anthropic: 'claude-sonnet-4-20250514',
  gemini: 'gemini-4-hydrogen',
  custom: 'qwen2.5:7b',
};

function isLoopbackUrl(rawUrl: string): boolean {
  try {
    const u = new URL(rawUrl);
    const h = u.hostname.toLowerCase();
    return h === '127.0.0.1' || h === 'localhost' || h === '[::1]';
  } catch {
    return false;
  }
}

export class BrainEngine {
  private repo: OfficeRepo;
  private logger?: EventLogger;
  private allowHostCliAutoDetect: boolean;

  constructor(
    repo: OfficeRepo,
    logger?: EventLogger,
    options?: { allowHostCliAutoDetect?: boolean },
  ) {
    this.repo = repo;
    this.logger = logger;
    this.allowHostCliAutoDetect = options?.allowHostCliAutoDetect ?? process.env.VITEST !== 'true';
  }

  private resolveProviderKeyForTarget(provider: ProviderId, targetUrl?: string): string | undefined {
    const fallbackUrl = PROVIDER_META[provider]?.defaultBaseUrl || 'https://api.openai.com/v1';
    const envBaseUrl = provider === 'openai' ? process.env.OPENAI_BASE_URL?.trim() : undefined;
    const isSafeEnvTarget =
      provider === 'custom'
        ? !targetUrl?.trim() || isLoopbackUrl(targetUrl.trim())
        : !targetUrl?.trim() || isSafeStoredKeyTargetUrl(targetUrl, fallbackUrl, envBaseUrl);

    let apiKey = this.repo.secrets.resolveProviderKeyForUrl(provider, targetUrl, {
      allowLoopback: false,
    });
    if (!apiKey && isSafeEnvTarget) {
      if (provider === 'openai') apiKey = process.env.OPENAI_API_KEY?.trim();
      else if (provider === 'anthropic') apiKey = process.env.ANTHROPIC_API_KEY?.trim();
      else if (provider === 'gemini') apiKey = process.env.GEMINI_API_KEY?.trim();
    }
    if (!apiKey) {
      const targetOrigin = normalizeUrlOrigin(targetUrl?.trim() || fallbackUrl);
      const agents = this.repo.listAgentsInternal();
      for (const ag of agents) {
        if (!ag.config.apiKey?.trim() || inferProviderId(ag.adapter_type, ag.config.baseUrl) !== provider) {
          continue;
        }
        const agOrigin = normalizeUrlOrigin(ag.config.baseUrl?.trim() || fallbackUrl);
        if (targetOrigin && targetOrigin === agOrigin) {
          apiKey = ag.config.apiKey.trim();
          break;
        }
      }
    }
    return apiKey || undefined;
  }

  private resolveProviderKey(provider: ProviderId): string | undefined {
    return this.resolveProviderKeyForTarget(provider, PROVIDER_META[provider]?.defaultBaseUrl);
  }

  private getDetectedRunnableClis(settings: OfficeSettings): DetectedCliSummary[] {
    const discovered = discoverLocalClisSync(settings.cliPathOverrides, {
      overridesOnly: !this.allowHostCliAutoDetect,
    });
    return discovered
      .filter((c) => c.id !== 'ollama' && c.installed && Boolean(c.binaryPath))
      .map((c) => ({ id: c.id, name: c.name, binaryPath: c.binaryPath! }));
  }

  private resolveExecutionConfig(settings: OfficeSettings): {
    source: BrainSource;
    resolvedSource: 'local_cli' | 'provider' | 'heuristic';
    provider: ProviderId;
    model: string;
    baseUrl: string;
    cliPreset: BrainCliPreset;
    apiKey?: string;
    isKeylessLocalHttp: boolean;
    liveConfigured: boolean;
    detectedClis: DetectedCliSummary[];
  } {
    const source: BrainSource = settings.brainSource || 'auto';
    let provider: ProviderId = settings.brainProvider || 'openai';
    const explicitCliPreset: BrainCliPreset = settings.brainCliPreset || '';
    const detectedClis = this.getDetectedRunnableClis(settings);
    const preferredOrder: string[] = [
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
    ];
    const orderedClis = [...detectedClis].sort(
      (a, b) =>
        (preferredOrder.indexOf(a.id) === -1 ? 99 : preferredOrder.indexOf(a.id)) -
        (preferredOrder.indexOf(b.id) === -1 ? 99 : preferredOrder.indexOf(b.id)),
    );
    const chosenCli = explicitCliPreset
      ? orderedClis.find((c) => c.id === explicitCliPreset)
      : orderedClis[0];

    if (source === 'local_cli') {
      const hasCli = Boolean(chosenCli);
      const activePreset = (chosenCli?.id || explicitCliPreset || '') as BrainCliPreset;
      return {
        source,
        resolvedSource: hasCli ? 'local_cli' : 'heuristic',
        provider,
        model: settings.brainModel?.trim() || (hasCli ? activePreset : ''),
        baseUrl: '',
        cliPreset: activePreset,
        apiKey: undefined,
        isKeylessLocalHttp: false,
        liveConfigured: hasCli,
        detectedClis: orderedClis,
      };
    }

    let explicitKeyForPreferred: string | undefined;
    let explicitProviderKeyHit: ProviderId | undefined;
    for (const candidate of [provider, ...ALL_PROVIDER_IDS]) {
      if (this.resolveProviderKey(candidate)) {
        explicitProviderKeyHit = candidate;
        break;
      }
    }
    explicitKeyForPreferred = this.resolveProviderKey(provider);

    const explicitCustomEndpoint =
      (provider === 'custom' && Boolean(settings.brainBaseUrl?.trim())) ||
      (Boolean(settings.brainBaseUrl?.trim()) && isLoopbackUrl(settings.brainBaseUrl.trim()));

    if (source === 'auto') {
      // Priority 1: explicitly pinned CLI preset if available
      if (explicitCliPreset && chosenCli) {
        return {
          source,
          resolvedSource: 'local_cli',
          provider,
          model: settings.brainModel?.trim() || chosenCli.id,
          baseUrl: '',
          cliPreset: chosenCli.id as BrainCliPreset,
          apiKey: undefined,
          isKeylessLocalHttp: false,
          liveConfigured: true,
          detectedClis: orderedClis,
        };
      }

      // Priority 2: explicit provider key or local loopback HTTP endpoint (e.g. Ollama)
      if (explicitKeyForPreferred || explicitProviderKeyHit || explicitCustomEndpoint) {
        if (!explicitKeyForPreferred) {
          provider = explicitCustomEndpoint ? 'custom' : explicitProviderKeyHit!;
        }
      } else if (chosenCli) {
        // Priority 3: zero-config local CLI runtime detected on host
        return {
          source,
          resolvedSource: 'local_cli',
          provider,
          model: settings.brainModel?.trim() || chosenCli.id,
          baseUrl: '',
          cliPreset: chosenCli.id as BrainCliPreset,
          apiKey: undefined,
          isKeylessLocalHttp: false,
          liveConfigured: true,
          detectedClis: orderedClis,
        };
      }
    }

    const envBase = provider === 'openai' ? process.env.OPENAI_BASE_URL?.trim() : undefined;
    const baseUrl = normalizeUrl(
      settings.brainBaseUrl?.trim() || envBase || PROVIDER_META[provider]?.defaultBaseUrl || 'https://api.openai.com/v1',
    );
    const apiKey = this.resolveProviderKeyForTarget(provider, baseUrl);
    const isKeylessLocalHttp = provider === 'custom' || isLoopbackUrl(baseUrl);
    const liveConfigured = Boolean(
      apiKey ||
        (provider === 'custom' && baseUrl) ||
        (Boolean(settings.brainBaseUrl?.trim()) && isLoopbackUrl(baseUrl)),
    );
    const model =
      settings.brainModel?.trim() || (liveConfigured ? DEFAULT_MODEL_BY_PROVIDER[provider] || 'gpt-4o-mini' : '');

    return {
      source,
      resolvedSource: liveConfigured ? 'provider' : 'heuristic',
      provider,
      model,
      baseUrl,
      cliPreset: explicitCliPreset,
      apiKey,
      isKeylessLocalHttp,
      liveConfigured,
      detectedClis: orderedClis,
    };
  }

  getStatus(): BrainStatus {
    const settings = this.repo.getSettings();
    const cfg = this.resolveExecutionConfig(settings);
    const hasLiveKey = Boolean(cfg.apiKey);
    const live = settings.brainEnabled && cfg.liveConfigured;
    return {
      enabled: settings.brainEnabled,
      source: cfg.source,
      resolvedSource: live ? cfg.resolvedSource : 'heuristic',
      provider: cfg.provider,
      model: cfg.model,
      cliPreset: cfg.cliPreset,
      reasoningEffort: settings.brainReasoningEffort || 'medium',
      baseUrl: cfg.baseUrl,
      hasLiveKey,
      mode: live ? 'live' : 'heuristic',
      detectedClis: cfg.detectedClis,
    };
  }

  private async callLocalCliText(input: {
    system: string;
    user: string;
    cliPreset: BrainCliPreset;
    model: string;
    timeoutMs?: number;
    signal?: AbortSignal;
  }): Promise<{ text: string; model: string }> {
    if (input.signal?.aborted) {
      throw new Error('操作已取消');
    }
    const settings = this.repo.getSettings();
    const runnable = this.getDetectedRunnableClis(settings);
    const chosen = input.cliPreset
      ? runnable.find((c) => c.id === input.cliPreset)
      : runnable[0];
    if (!chosen) {
      throw new Error(
        input.cliPreset
          ? `未检测到本地 CLI「${input.cliPreset}」`
          : '本机未检测到可用的 CLI（claude/codex/gemini/opencode/qwen/aider）',
      );
    }

    const controller = new AbortController();
    const onExternalAbort = () => controller.abort();
    input.signal?.addEventListener('abort', onExternalAbort, { once: true });
    const timer = setTimeout(() => controller.abort(), input.timeoutMs ?? 25_000);
    try {
      const adapter = new LocalCliAdapter();
      const customModel =
        input.model && input.model !== chosen.id ? input.model : undefined;
      const text = await adapter.runRawPrompt({
        preset: chosen.id,
        cliCommand: chosen.binaryPath,
        model: customModel,
        prompt: `${input.system}\n\n${input.user}`,
        cliPathOverrides: settings.cliPathOverrides,
        signal: controller.signal,
      });
      return {
        text,
        model: `${chosen.id}${customModel ? `/${customModel}` : ''}`,
      };
    } finally {
      clearTimeout(timer);
      input.signal?.removeEventListener('abort', onExternalAbort);
    }
  }

  private async callModelText(input: {
    system: string;
    user: string;
    timeoutMs?: number;
    signal?: AbortSignal;
  }): Promise<{ text: string; model: string }> {
    if (input.signal?.aborted) {
      throw new Error('操作已取消');
    }
    const settings = this.repo.getSettings();
    if (!settings.brainEnabled) {
      throw new Error('总控大脑已在设置中关闭');
    }
    const cfg = this.resolveExecutionConfig(settings);

    if (cfg.resolvedSource === 'local_cli') {
      return this.callLocalCliText({
        system: input.system,
        user: input.user,
        cliPreset: cfg.cliPreset,
        model: cfg.model,
        timeoutMs: input.timeoutMs,
        signal: input.signal,
      });
    }

    if (!cfg.apiKey && !cfg.isKeylessLocalHttp) {
      throw new Error(`未配置 ${cfg.provider} 的 API Key`);
    }

    const controller = new AbortController();
    const onExternalAbort = () => controller.abort();
    input.signal?.addEventListener('abort', onExternalAbort, { once: true });
    const timer = setTimeout(() => controller.abort(), input.timeoutMs ?? 18000);
    try {
      if (cfg.provider === 'anthropic') {
        const res = await fetch(`${cfg.baseUrl}/v1/messages`, {
          method: 'POST',
          redirect: 'error',
          headers: {
            'Content-Type': 'application/json',
            'x-api-key': cfg.apiKey || '',
            'anthropic-version': '2023-06-01',
          },
          body: JSON.stringify({
            model: cfg.model,
            max_tokens: 1200,
            system: input.system,
            messages: [{ role: 'user', content: input.user }],
          }),
          signal: controller.signal,
        });
        if (!res.ok) {
          const err = await res.text().catch(() => res.statusText);
          throw new Error(`Anthropic Brain HTTP ${res.status}: ${err.slice(0, 200)}`);
        }
        const json = (await res.json()) as { content?: Array<{ text?: string }> };
        return { text: (json.content || []).map((b) => b.text || '').join(''), model: cfg.model };
      }

      if (cfg.provider === 'gemini') {
        const url = `${cfg.baseUrl}/models/${encodeURIComponent(cfg.model)}:generateContent?key=${encodeURIComponent(cfg.apiKey || '')}`;
        const res = await fetch(url, {
          method: 'POST',
          redirect: 'error',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: input.system }] },
            contents: [{ role: 'user', parts: [{ text: input.user }] }],
          }),
          signal: controller.signal,
        });
        if (!res.ok) {
          const err = await res.text().catch(() => res.statusText);
          throw new Error(`Gemini Brain HTTP ${res.status}: ${err.slice(0, 200)}`);
        }
        const json = (await res.json()) as {
          candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
        };
        const txt = (json.candidates?.[0]?.content?.parts || []).map((p) => p.text || '').join('');
        return { text: txt, model: cfg.model };
      }

      // OpenAI-compatible or Responses API endpoint
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${cfg.apiKey || 'local-no-key'}`,
      };
      const isResponsesEligible =
        cfg.provider !== 'custom' &&
        /^(?:openai\/)?(?:gpt-6|gpt-5|o3|o4)/i.test(cfg.model) &&
        !cfg.baseUrl.toLowerCase().includes('openrouter.ai') &&
        !cfg.baseUrl.toLowerCase().includes('deepseek.com');

      if (isResponsesEligible) {
        const respRes = await fetch(`${cfg.baseUrl}/responses`, {
          method: 'POST',
          redirect: 'error',
          headers,
          body: JSON.stringify({
            model: cfg.model,
            input: [
              { role: 'developer', content: [{ type: 'input_text', text: input.system }] },
              { role: 'user', content: [{ type: 'input_text', text: input.user }] },
            ],
            reasoning: { effort: settings.brainReasoningEffort || 'medium' },
            stream: false,
          }),
          signal: controller.signal,
        });

        if (respRes.ok) {
          const json = (await respRes.json()) as {
            output_text?: string;
            output?: Array<{ content?: Array<{ text?: string }> }>;
          };
          const text =
            json.output_text ||
            (json.output || [])
              .flatMap((o) => o.content || [])
              .map((c) => c.text || '')
              .join('');
          return { text, model: cfg.model };
        }
        if (respRes.status !== 400 && respRes.status !== 404 && respRes.status !== 405 && respRes.status !== 501) {
          const err = await respRes.text().catch(() => respRes.statusText);
          throw new Error(`Responses HTTP ${respRes.status}: ${err.slice(0, 200)}`);
        }
      }

      const ccRes = await fetch(`${cfg.baseUrl}/chat/completions`, {
        method: 'POST',
        redirect: 'error',
        headers,
        body: JSON.stringify({
          model: cfg.model,
          messages: [
            { role: 'system', content: input.system },
            { role: 'user', content: input.user },
          ],
          stream: false,
        }),
        signal: controller.signal,
      });
      if (!ccRes.ok) {
        const err = await ccRes.text().catch(() => ccRes.statusText);
        throw new Error(`ChatCompletions Brain HTTP ${ccRes.status}: ${err.slice(0, 200)}`);
      }
      const ccJson = (await ccRes.json()) as {
        choices?: Array<{ message?: { content?: string | null } }>;
      };
      return { text: ccJson.choices?.[0]?.message?.content || '', model: cfg.model };
    } finally {
      clearTimeout(timer);
      input.signal?.removeEventListener('abort', onExternalAbort);
    }
  }

  async testConnection(): Promise<{
    ok: boolean;
    mode: 'live' | 'heuristic';
    source: BrainSource;
    resolvedSource: 'local_cli' | 'provider' | 'heuristic';
    provider: ProviderId;
    model: string;
    cliPreset: BrainCliPreset;
    detectedClis: DetectedCliSummary[];
    latencyMs: number;
    message: string;
  }> {
    const status = this.getStatus();
    const start = Date.now();
    if (!status.enabled) {
      return {
        ok: true,
        mode: 'heuristic',
        source: status.source,
        resolvedSource: 'heuristic',
        provider: status.provider,
        model: status.model,
        cliPreset: status.cliPreset,
        detectedClis: status.detectedClis,
        latencyMs: 0,
        message: '总控大脑已关闭，仅按 @ 提及与内置规则调度',
      };
    }

    if (status.resolvedSource === 'local_cli' || status.source === 'local_cli') {
      const settings = this.repo.getSettings();
      const runnable = this.getDetectedRunnableClis(settings);
      const chosen = status.cliPreset
        ? runnable.find((c) => c.id === status.cliPreset)
        : runnable[0];
      if (!chosen) {
        return {
          ok: false,
          mode: 'heuristic',
          source: status.source,
          resolvedSource: 'heuristic',
          provider: status.provider,
          model: status.model,
          cliPreset: status.cliPreset,
          detectedClis: runnable,
          latencyMs: Date.now() - start,
          message: `未检测到可用本地 CLI（${status.cliPreset || 'claude/codex/gemini/opencode/qwen/aider'}）`,
        };
      }
      return {
        ok: true,
        mode: 'live',
        source: status.source,
        resolvedSource: 'local_cli',
        provider: status.provider,
        model: status.model || chosen.id,
        cliPreset: chosen.id as BrainCliPreset,
        detectedClis: runnable,
        latencyMs: Date.now() - start,
        message: `本地 CLI 执行器就绪：${chosen.name} (${chosen.binaryPath})`,
      };
    }

    if (status.mode !== 'live') {
      const missingExplicitProvider = status.source === 'provider' && status.provider !== 'custom';
      return {
        ok: !missingExplicitProvider,
        mode: 'heuristic',
        source: status.source,
        resolvedSource: 'heuristic',
        provider: status.provider,
        model: status.model,
        cliPreset: status.cliPreset,
        detectedClis: status.detectedClis,
        latencyMs: 0,
        message: missingExplicitProvider
          ? `未检测到 ${status.provider} 的有效 API Key，无法连接指定服务商`
          : '自动模式：未检测到本地 CLI，也未配置 API 密钥或本地端点，当前使用本地启发式调度',
      };
    }

    try {
      const res = await this.callModelText({
        system: 'You are a concise health-check responder.',
        user: 'Reply with OK only.',
        timeoutMs: 10000,
      });
      return {
        ok: true,
        mode: 'live',
        source: status.source,
        resolvedSource: status.resolvedSource,
        provider: status.provider,
        model: res.model,
        cliPreset: status.cliPreset,
        detectedClis: status.detectedClis,
        latencyMs: Date.now() - start,
        message: `实时连接 ${res.model} 成功 (${Date.now() - start}ms)`,
      };
    } catch (err) {
      return {
        ok: false,
        mode: 'heuristic',
        source: status.source,
        resolvedSource: 'heuristic',
        provider: status.provider,
        model: status.model,
        cliPreset: status.cliPreset,
        detectedClis: status.detectedClis,
        latencyMs: Date.now() - start,
        message: `连接失败: ${(err as Error).message}`,
      };
    }
  }

  async routeAndPlan(input: {
    content: string;
    onlineAgents: AgentInternal[];
    departments: Department[];
    memories: MemoryItem[];
    forcePlan?: boolean;
    signal?: AbortSignal;
  }): Promise<BrainPlanResult> {
    if (input.onlineAgents.length === 0) {
      return { mode: 'heuristic', targetAgentIds: [], rationale: '当前无在线成员', tasks: [] };
    }

    const status = this.getStatus();
    if (status.mode === 'live') {
      try {
        const deptMap = new Map(input.departments.map((d) => [d.id, d.name]));
        const roster = input.onlineAgents
          .map(
            (a) =>
              `- id="${a.id}" name="${a.name}" dept="${deptMap.get(a.department_id) || '通用'}" deptId="${a.department_id}" role="${a.role_prompt || '通用协作'}"`,
          )
          .join('\n');
        const memText = input.memories
          .slice(0, 8)
          .map((m) => `- [${m.category}] ${m.content}`)
          .join('\n');

        const system = [
          '你是 Agent Office 的首席总控大脑（Chief-of-Staff），负责把人类老板的指令精准路由和拆解给最合适的在线 AI 员工。',
          '请严格只输出一段合法 JSON，不要包含 Markdown 说明或额外文字。',
          'JSON 格式：',
          '{',
          '  "rationale": "一句简洁中文说明为什么这样分工",',
          '  "targetAgentIds": ["agent-xxx"],',
          '  "tasks": [',
          '    { "title": "子任务标题(20字内)", "description": "具体要求", "assigneeAgentId": "agent-xxx", "departmentId": "dept-xxx", "priority": "medium" }',
          '  ],',
          '  "suggestMeetingTopic": ""',
          '}',
          input.forcePlan
            ? '用户显式请求拆解计划，请拆解出 2-4 个可并行推进的子任务（若只有 1 位在线成员则给 TA 拆出 1-2 个有序步骤）。'
            : '常规路由模式：选择 1-2 位最匹配的成员（targetAgentIds），tasks 返回空数组 []，除非任务明显包含多个独立子工作流。',
        ].join('\n');

        const user = [
          '【在线员工】',
          roster,
          memText ? `\n【共享记忆】\n${memText}` : '',
          `\n【老板输入】\n${input.content}`,
        ].join('\n');

        const raw = await this.callModelText({ system, user, timeoutMs: 14000, signal: input.signal });
        const parsed = parseJsonBlock<{
          rationale?: string;
          targetAgentIds?: string[];
          tasks?: Array<{
            title?: string;
            description?: string;
            assigneeAgentId?: string;
            departmentId?: string;
            priority?: string;
          }>;
          suggestMeetingTopic?: string;
        }>(raw.text);

        if (parsed && Array.isArray(parsed.targetAgentIds)) {
          const validIds = new Set(input.onlineAgents.map((a) => a.id));
          const agentByName = new Map(input.onlineAgents.map((a) => [a.name, a]));
          const targets = parsed.targetAgentIds
            .map((idOrName) =>
              validIds.has(idOrName) ? idOrName : agentByName.get(idOrName)?.id,
            )
            .filter((x): x is string => Boolean(x));

          const tasks: BrainPlanTask[] = Array.isArray(parsed.tasks)
            ? parsed.tasks
                .filter((t) => typeof t.title === 'string' && t.title.trim())
                .map((t) => {
                  const matchedAg =
                    (t.assigneeAgentId
                      ? validIds.has(t.assigneeAgentId)
                        ? input.onlineAgents.find((a) => a.id === t.assigneeAgentId)
                        : agentByName.get(t.assigneeAgentId)
                      : undefined) ?? input.onlineAgents[0];
                  const pri: TaskPriority =
                    t.priority === 'high' || t.priority === 'low' ? t.priority : 'medium';
                  return {
                    title: t.title!.trim().slice(0, 80),
                    description: (t.description || '').trim(),
                    assigneeAgentId: matchedAg?.id ?? null,
                    departmentId: t.departmentId || matchedAg?.department_id || null,
                    priority: pri,
                  };
                })
            : [];

          if (targets.length > 0 || tasks.length > 0) {
            const finalTargets = Array.from(
              new Set([
                ...targets,
                ...tasks.map((t) => t.assigneeAgentId).filter((x): x is string => Boolean(x)),
              ]),
            );
            this.logger?.log('brain.plan_generated', {
              mode: 'live',
              model: raw.model,
              targets: finalTargets.length,
              tasks: tasks.length,
            });
            return {
              mode: 'live',
              targetAgentIds: finalTargets.slice(0, 5),
              rationale: (parsed.rationale || `由 ${raw.model} 智能指派协作成员`).trim(),
              tasks,
              suggestMeetingTopic: parsed.suggestMeetingTopic?.trim() || undefined,
            };
          }
        }
      } catch (err) {
        if (input.signal?.aborted) {
          throw err;
        }
        this.logger?.log('brain.fallback_heuristic', { error: (err as Error).message }, 'warn');
      }
    }

    return this.heuristicRouteAndPlan(input);
  }

  private heuristicRouteAndPlan(input: {
    content: string;
    onlineAgents: AgentInternal[];
    departments: Department[];
    forcePlan?: boolean;
  }): BrainPlanResult {
    const deptMap = new Map(input.departments.map((d) => [d.id, d]));
    const scored = input.onlineAgents.map((ag) => {
      let score = 0;
      const dept = deptMap.get(ag.department_id);
      const deptName = dept?.name || '';
      const role = ag.role_prompt || '';
      if (
        (deptName.includes('设计') || /设计|ui|ux|视觉/i.test(role)) &&
        /(设计|ui|ux|图|视觉|配色|海报|logo|页面|风格|交互|原型)/i.test(input.content)
      ) {
        score += 4;
      }
      if (
        (deptName.includes('工程') || /工程|开发|架构|技术/i.test(role)) &&
        /(代码|开发|架构|接口|api|bug|部署|实现|测试|cli|技术|性能|数据库)/i.test(input.content)
      ) {
        score += 4;
      }
      if (
        (deptName.includes('运营') || /运营|文案|增长|发布/i.test(role)) &&
        /(运营|推广|文案|活动|增长|发布|用户|文章|预算|宣传|排期)/i.test(input.content)
      ) {
        score += 4;
      }
      if (input.content.includes(ag.name)) score += 6;
      return { agent: ag, dept, score };
    });
    scored.sort((a, b) => b.score - a.score);

    const matched = scored.filter((s) => s.score > 0);
    const chosen = input.forcePlan
      ? (matched.length > 0 ? matched : scored).slice(0, Math.min(3, scored.length))
      : [scored[0]];

    const targetAgentIds = chosen.map((c) => c.agent.id);
    const tasks: BrainPlanTask[] = input.forcePlan
      ? chosen.map((c) => ({
          title: `${c.dept?.name || '协作'}：${input.content.replace(/^\/plan\s*/i, '').trim().slice(0, 26)}`,
          description: `请围绕「${input.content.replace(/^\/plan\s*/i, '').trim()}」输出${c.dept?.name || ''}专业方案与可交付结论。`,
          assigneeAgentId: c.agent.id,
          departmentId: c.agent.department_id,
          priority: 'medium',
        }))
      : [];

    return {
      mode: 'heuristic',
      targetAgentIds,
      rationale: input.forcePlan
        ? `已按部门专长并行拆分为 ${tasks.length} 项子任务`
        : `按内容语义匹配指派给 ${chosen[0].agent.name}`,
      tasks,
    };
  }

  async summarizeDiscussion(
    messages: Message[],
    agents: AgentPublic[] | AgentInternal[],
    signal?: AbortSignal,
  ): Promise<string> {
    const nameMap = new Map(agents.map((a) => [a.id, a.name]));
    const status = this.getStatus();
    if (status.mode === 'live' && messages.length > 0 && !signal?.aborted) {
      try {
        const transcript = messages
          .slice(-12)
          .map((m) => `${nameMap.get(m.sender_id) || m.sender_id}: ${m.content.slice(0, 300)}`)
          .join('\n');
        const res = await this.callModelText({
          system: '用一句 40 字以内的简洁中文总结这场同事协作讨论的核心结论或推进状态，不要加引号或前缀。',
          user: transcript,
          timeoutMs: 10000,
          signal,
        });
        const clean = res.text.replace(/\s+/g, ' ').trim().slice(0, 88);
        if (clean) return clean;
      } catch {
        // fallback below
      }
    }
    const last = messages[messages.length - 1];
    const participants = Array.from(new Set(messages.map((m) => nameMap.get(m.sender_id) || m.sender_id))).join(' × ');
    const snippet = (last?.content || '').replace(/\s+/g, ' ').trim().slice(0, 56);
    return `${participants}：${snippet}${last && last.content.length > 56 ? '…' : ''}`;
  }

  async concludeMeeting(
    topic: string,
    messages: Message[],
    agents: AgentInternal[],
    signal?: AbortSignal,
  ): Promise<BrainMeetingConclusion> {
    const nameMap = new Map(agents.map((a) => [a.id, a.name]));
    const status = this.getStatus();
    if (status.mode === 'live' && messages.length > 0 && !signal?.aborted) {
      try {
        const transcript = messages
          .slice(-24)
          .map((m) => `${m.sender_type === 'user' ? '老板' : nameMap.get(m.sender_id) || m.sender_id}: ${m.content.slice(0, 400)}`)
          .join('\n');
        const res = await this.callModelText({
          system: [
            '请对这次会议室专题讨论生成结构化结会汇报 JSON（仅输出 JSON）：',
            '{ "summary": "一段精炼总结", "decisions": ["共识1"], "actionItems": [{"title": "后续待办", "assigneeAgentName": "成员名"}], "memoriesToSave": [{"category": "decision", "content": "值得长期记住的结论"}] }',
          ].join('\n'),
          user: `会议主题：${topic}\n\n会议发言：\n${transcript}`,
          timeoutMs: 14000,
          signal,
        });
        const parsed = parseJsonBlock<{
          summary?: string;
          decisions?: string[];
          actionItems?: Array<{ title?: string; assigneeAgentName?: string }>;
          memoriesToSave?: Array<{ category?: string; content?: string }>;
        }>(res.text);

        if (parsed?.summary) {
          const agentByName = new Map(agents.map((a) => [a.name, a.id]));
          return {
            summary: parsed.summary.trim(),
            decisions: Array.isArray(parsed.decisions) ? parsed.decisions.filter((x) => typeof x === 'string') : [],
            actionItems: Array.isArray(parsed.actionItems)
              ? parsed.actionItems
                  .filter((a) => a.title)
                  .map((a) => ({
                    title: a.title!.trim(),
                    assigneeAgentId: a.assigneeAgentName ? agentByName.get(a.assigneeAgentName) ?? null : null,
                  }))
              : [],
            memoriesToSave: Array.isArray(parsed.memoriesToSave)
              ? parsed.memoriesToSave
                  .filter((m) => m.content)
                  .map((m) => ({
                    category: (m.category === 'guideline' || m.category === 'preference' || m.category === 'fact'
                      ? m.category
                      : 'decision') as MemoryCategory,
                    content: m.content!.trim(),
                  }))
              : [],
          };
        }
      } catch {
        // fallback below
      }
    }

    const agentMsgs = messages.filter((m) => m.sender_type === 'agent');
    const highlights = agentMsgs
      .slice(-3)
      .map((m) => `- **${nameMap.get(m.sender_id) || m.sender_id}**：${m.content.replace(/\s+/g, ' ').trim().slice(0, 110)}`)
      .join('\n');

    return {
      summary: highlights
        ? `会议「${topic}」已形成以下要点：\n${highlights}`
        : `会议「${topic}」已结束（共 ${messages.length} 条记录）。`,
      decisions: agentMsgs.length > 0 ? [`围绕「${topic}」完成 ${agentMsgs.length} 轮意见对齐`] : [],
      actionItems: [],
      memoriesToSave: [],
    };
  }

  async extractMemories(
    messages: Message[],
    agents: AgentInternal[],
  ): Promise<Array<{ category: MemoryCategory; content: string }>> {
    const nameMap = new Map(agents.map((a) => [a.id, a.name]));
    const status = this.getStatus();
    if (status.mode === 'live' && messages.length > 0) {
      try {
        const transcript = messages
          .slice(-30)
          .map((m) => `${m.sender_type === 'user' ? '老板' : nameMap.get(m.sender_id) || m.sender_id}: ${m.content.slice(0, 300)}`)
          .join('\n');
        const res = await this.callModelText({
          system: [
            '从以下群聊中提炼 1–4 条值得长期沉淀到「团队共享记忆」的规范、偏好或关键拍板决策。',
            '严格输出 JSON 数组：[{"category":"decision|guideline|fact|preference","content":"简洁明确的一句话"}]',
          ].join('\n'),
          user: transcript,
          timeoutMs: 14000,
        });
        const parsed = parseJsonBlock<Array<{ category?: string; content?: string }>>(res.text);
        if (Array.isArray(parsed) && parsed.length > 0) {
          return parsed
            .filter((x) => typeof x.content === 'string' && x.content.trim().length > 2)
            .slice(0, 5)
            .map((x) => ({
              category: (x.category === 'decision' || x.category === 'guideline' || x.category === 'preference'
                ? x.category
                : 'fact') as MemoryCategory,
              content: x.content!.trim(),
            }));
        }
      } catch {
        // fallback below
      }
    }

    const candidates: Array<{ category: MemoryCategory; content: string }> = [];
    for (const m of messages.slice(-25).reverse()) {
      if (m.sender_type === 'system' || m.content.length < 6) continue;
      if (/(决定|拍板|规范|禁止|以后|统一|确定|共识|必须|不要)/.test(m.content)) {
        candidates.push({
          category: /(禁止|必须|规范|以后|统一)/.test(m.content) ? 'guideline' : 'decision',
          content: m.content.replace(/\s+/g, ' ').trim().slice(0, 120),
        });
        if (candidates.length >= 3) break;
      }
    }
    return candidates;
  }
}
