import type { AgentInternal } from '../db/repo.ts';
import { OFFICE_ACTIONS } from '../engine/actions.ts';
import {
  buildOfficeSystemPrompt,
  extractActionAndTaskMarkers,
  formatConversationTranscript,
  formatTriggerWithAttachments,
  type AgentAdapter,
  type HealthCheckResult,
  type ProposedAction,
  type TurnContext,
  type TurnResult,
} from './base.ts';

function normalizeBaseUrl(raw?: string): string {
  const base = (raw || 'https://api.openai.com/v1').trim().replace(/\/+$/, '');
  if (base.endsWith('/responses')) return base.slice(0, -'/responses'.length);
  if (base.endsWith('/chat/completions')) return base.slice(0, -'/chat/completions'.length);
  return base;
}

function isReasoningModel(model: string): boolean {
  return /^(?:openai\/)?(?:gpt-6|gpt-5|o3|o4)/i.test(model);
}

function shouldUseResponsesApi(model: string, baseUrl: string, apiMode?: string): boolean {
  if (apiMode === 'responses') return true;
  if (apiMode === 'chat_completions') return false;
  const lowerUrl = baseUrl.toLowerCase();
  if (lowerUrl.includes('openrouter.ai') || lowerUrl.includes('deepseek.com') || lowerUrl.includes('11434')) {
    return false;
  }
  return isReasoningModel(model);
}

function buildOpenAiTools() {
  return Object.values(OFFICE_ACTIONS).map((act) => ({
    type: 'function',
    function: {
      name: act.name,
      description: act.description,
      parameters: act.parametersSchema,
    },
  }));
}

function buildResponsesTools() {
  return Object.values(OFFICE_ACTIONS).map((act) => ({
    type: 'function',
    name: act.name,
    description: act.description,
    parameters: act.parametersSchema,
  }));
}

export class OpenAICompatAdapter implements AgentAdapter {
  readonly type = 'openai_compat' as const;

  async runTurn(ctx: TurnContext): Promise<TurnResult> {
    const baseUrl = normalizeBaseUrl(ctx.agent.config.baseUrl);
    const model = ctx.agent.config.model?.trim() || 'gpt-4o-mini';
    const apiKey = ctx.agent.config.apiKey?.trim() || 'local-no-key';

    const systemPrompt = buildOfficeSystemPrompt(ctx);
    const transcript = formatConversationTranscript(ctx);
    const promptBody = formatTriggerWithAttachments(ctx);
    const userContent = transcript
      ? `以下是群聊近期上下文：\n${transcript}\n\n现在需要你回应：\n${promptBody}`
      : promptBody;

    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    };

    if (shouldUseResponsesApi(model, baseUrl, ctx.agent.config.apiMode)) {
      const respResult = await this.tryResponsesApi(ctx, baseUrl, model, headers, systemPrompt, userContent);
      if (respResult) return respResult;
    }

    const imageAtts = (ctx.attachments || []).filter((a) => a.isImage && a.base64Data);
    const userMessageContent: unknown =
      imageAtts.length > 0
        ? [
            { type: 'text', text: userContent },
            ...imageAtts.map((att) => ({
              type: 'image_url',
              image_url: { url: `data:${att.mimeType};base64,${att.base64Data}` },
            })),
          ]
        : userContent;

    const baseBody = {
      model,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userMessageContent },
      ],
      tools: buildOpenAiTools(),
      tool_choice: 'auto',
      stream: true,
    };

    let res = await fetch(`${baseUrl}/chat/completions`, {
      method: 'POST',
      redirect: 'error',
      headers,
      body: JSON.stringify({
        ...baseBody,
        stream_options: { include_usage: true },
      }),
      signal: ctx.signal,
    });

    if (res.status === 400) {
      res = await fetch(`${baseUrl}/chat/completions`, {
        method: 'POST',
        redirect: 'error',
        headers,
        body: JSON.stringify(baseBody),
        signal: ctx.signal,
      });
    }

    if (!res.ok) {
      const errText = await res.text().catch(() => res.statusText);
      throw new Error(`OpenAI 兼容接口错误 (${res.status}): ${errText.slice(0, 300)}`);
    }

    const contentType = res.headers.get('content-type') || '';
    if (!contentType.includes('text/event-stream') || !res.body) {
      const json = (await res.json()) as {
        choices?: Array<{
          message?: {
            content?: string | null;
            tool_calls?: Array<{ function?: { name?: string; arguments?: string } }>;
          };
        }>;
        usage?: { prompt_tokens?: number; completion_tokens?: number };
      };
      const choice = json.choices?.[0]?.message;
      const rawText = choice?.content || '';
      if (rawText && ctx.onDelta) ctx.onDelta(rawText);
      const parsed = extractActionAndTaskMarkers(rawText);
      const toolActions = this.parseToolCalls(choice?.tool_calls);
      return {
        text: parsed.cleanText || (toolActions.length ? `我需要申请执行受控动作：${toolActions[0].summary}` : ''),
        proposedActions: [...parsed.proposedActions, ...toolActions],
        taskCard: parsed.taskCard,
        usageCost: this.estimateTokenCost(json.usage, model),
      };
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let fullText = '';
    const toolAcc = new Map<number, { name: string; arguments: string }>();
    let usage: { prompt_tokens?: number; completion_tokens?: number } | undefined;

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() || '';

      for (const rawLine of lines) {
        const line = rawLine.trim();
        if (!line.startsWith('data:')) continue;
        const payload = line.slice(5).trim();
        if (!payload || payload === '[DONE]') continue;
        try {
          const chunk = JSON.parse(payload) as {
            choices?: Array<{
              delta?: {
                content?: string;
                tool_calls?: Array<{
                  index?: number;
                  function?: { name?: string; arguments?: string };
                }>;
              };
            }>;
            usage?: { prompt_tokens?: number; completion_tokens?: number };
          };
          if (chunk.usage) usage = chunk.usage;
          const delta = chunk.choices?.[0]?.delta;
          if (delta?.content) {
            fullText += delta.content;
            ctx.onDelta?.(delta.content);
          }
          if (delta?.tool_calls) {
            for (const tc of delta.tool_calls) {
              const idx = tc.index ?? 0;
              const prev = toolAcc.get(idx) || { name: '', arguments: '' };
              if (tc.function?.name) prev.name += tc.function.name;
              if (tc.function?.arguments) prev.arguments += tc.function.arguments;
              toolAcc.set(idx, prev);
            }
          }
        } catch {
          // ignore malformed SSE chunk
        }
      }
    }

    const parsed = extractActionAndTaskMarkers(fullText);
    const toolActions = this.parseToolCalls(
      Array.from(toolAcc.values()).map((t) => ({ function: { name: t.name, arguments: t.arguments } })),
    );

    return {
      text: parsed.cleanText || (toolActions.length ? `我需要申请执行受控动作：${toolActions[0].summary}` : ''),
      proposedActions: [...parsed.proposedActions, ...toolActions],
      taskCard: parsed.taskCard,
      usageCost: this.estimateTokenCost(usage, model),
    };
  }

  private async tryResponsesApi(
    ctx: TurnContext,
    baseUrl: string,
    model: string,
    headers: Record<string, string>,
    systemPrompt: string,
    userContent: string,
  ): Promise<TurnResult | null> {
    const userContentParts: Array<Record<string, unknown>> = [
      { type: 'input_text', text: userContent },
    ];
    for (const att of ctx.attachments || []) {
      if (att.isImage && att.base64Data) {
        userContentParts.push({
          type: 'input_image',
          image_url: `data:${att.mimeType};base64,${att.base64Data}`,
        });
      }
    }

    const body: Record<string, unknown> = {
      model,
      input: [
        {
          role: 'developer',
          content: [{ type: 'input_text', text: systemPrompt }],
        },
        {
          role: 'user',
          content: userContentParts,
        },
      ],
      tools: buildResponsesTools(),
      stream: true,
    };
    if (isReasoningModel(model)) {
      body.reasoning = { effort: ctx.agent.config.reasoningEffort || 'medium' };
    }

    const res = await fetch(`${baseUrl}/responses`, {
      method: 'POST',
      redirect: 'error',
      headers,
      body: JSON.stringify(body),
      signal: ctx.signal,
    });

    // Seamless fallback to /chat/completions if gateway doesn't implement Responses API
    if (res.status === 400 || res.status === 404 || res.status === 405 || res.status === 501) {
      return null;
    }

    if (!res.ok) {
      const errText = await res.text().catch(() => res.statusText);
      throw new Error(`Responses 接口错误 (${res.status}): ${errText.slice(0, 300)}`);
    }

    const contentType = res.headers.get('content-type') || '';
    if (!contentType.includes('text/event-stream') || !res.body) {
      const json = (await res.json()) as {
        output_text?: string;
        output?: Array<{
          type?: string;
          name?: string;
          arguments?: string;
          content?: Array<{ type?: string; text?: string }>;
        }>;
        usage?: { input_tokens?: number; output_tokens?: number };
      };
      const textParts: string[] = [];
      if (json.output_text) textParts.push(json.output_text);
      const calls: Array<{ function?: { name?: string; arguments?: string } }> = [];
      for (const item of json.output || []) {
        if (item.type === 'function_call' && item.name) {
          calls.push({ function: { name: item.name, arguments: item.arguments } });
        } else if (Array.isArray(item.content)) {
          for (const c of item.content) {
            if (c.text) textParts.push(c.text);
          }
        }
      }
      const rawText = textParts.join('').trim();
      if (rawText) ctx.onDelta?.(rawText);
      const parsed = extractActionAndTaskMarkers(rawText);
      const toolActions = this.parseToolCalls(calls);
      return {
        text: parsed.cleanText || (toolActions.length ? `我需要申请执行受控动作：${toolActions[0].summary}` : ''),
        proposedActions: [...parsed.proposedActions, ...toolActions],
        taskCard: parsed.taskCard,
        usageCost: this.estimateTokenCost(
          { prompt_tokens: json.usage?.input_tokens, completion_tokens: json.usage?.output_tokens },
          model,
        ),
      };
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let fullText = '';
    const fnCalls = new Map<string, { name: string; arguments: string }>();
    let usage: { prompt_tokens?: number; completion_tokens?: number } | undefined;

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() || '';

      for (const rawLine of lines) {
        const line = rawLine.trim();
        if (!line.startsWith('data:')) continue;
        const payload = line.slice(5).trim();
        if (!payload || payload === '[DONE]') continue;
        try {
          const ev = JSON.parse(payload) as {
            type?: string;
            delta?: string;
            item_id?: string;
            item?: { id?: string; type?: string; name?: string; arguments?: string };
            response?: { usage?: { input_tokens?: number; output_tokens?: number } };
          };
          if (ev.type === 'response.output_text.delta' && typeof ev.delta === 'string') {
            fullText += ev.delta;
            ctx.onDelta?.(ev.delta);
          } else if (ev.type === 'response.output_item.added' && ev.item?.type === 'function_call') {
            const key = ev.item.id || `fn-${fnCalls.size}`;
            fnCalls.set(key, { name: ev.item.name || '', arguments: ev.item.arguments || '' });
          } else if (ev.type === 'response.function_call_arguments.delta' && ev.item_id && ev.delta) {
            const prev = fnCalls.get(ev.item_id) || { name: '', arguments: '' };
            prev.arguments += ev.delta;
            fnCalls.set(ev.item_id, prev);
          } else if (ev.type === 'response.output_item.done' && ev.item?.type === 'function_call') {
            const key = ev.item.id || `fn-${fnCalls.size}`;
            fnCalls.set(key, {
              name: ev.item.name || fnCalls.get(key)?.name || '',
              arguments: ev.item.arguments || fnCalls.get(key)?.arguments || '',
            });
          } else if (ev.type === 'response.completed' && ev.response?.usage) {
            usage = {
              prompt_tokens: ev.response.usage.input_tokens,
              completion_tokens: ev.response.usage.output_tokens,
            };
          }
        } catch {
          // ignore malformed Responses SSE line
        }
      }
    }

    const parsed = extractActionAndTaskMarkers(fullText);
    const toolActions = this.parseToolCalls(
      Array.from(fnCalls.values()).map((c) => ({ function: { name: c.name, arguments: c.arguments } })),
    );

    return {
      text: parsed.cleanText || (toolActions.length ? `我需要申请执行受控动作：${toolActions[0].summary}` : ''),
      proposedActions: [...parsed.proposedActions, ...toolActions],
      taskCard: parsed.taskCard,
      usageCost: this.estimateTokenCost(usage, model),
    };
  }

  private parseToolCalls(
    calls?: Array<{ function?: { name?: string; arguments?: string } }>,
  ): ProposedAction[] {
    if (!calls?.length) return [];
    const actions: ProposedAction[] = [];
    for (const c of calls) {
      const name = c.function?.name;
      if (!name) continue;
      let args: Record<string, unknown> = {};
      try {
        args = c.function?.arguments ? (JSON.parse(c.function.arguments) as Record<string, unknown>) : {};
      } catch {
        args = { raw: c.function?.arguments };
      }
      const def = OFFICE_ACTIONS[name];
      const est = typeof args.estimated_cost === 'number' ? args.estimated_cost : def?.defaultCost;
      const summary =
        (typeof args.item === 'string' && args.item) ||
        (typeof args.title === 'string' && args.title) ||
        (typeof args.service === 'string' && args.service) ||
        (typeof args.reason === 'string' && args.reason) ||
        def?.title ||
        name;
      actions.push({
        actionName: name,
        title: def?.title,
        summary,
        estimatedCost: est,
        payload: args,
      });
    }
    return actions;
  }

  private estimateTokenCost(
    usage?: { prompt_tokens?: number; completion_tokens?: number },
    model = '',
  ): number {
    if (!usage) return 0;
    const p = usage.prompt_tokens ?? 0;
    const c = usage.completion_tokens ?? 0;
    const isAstra = /gpt-6|astra/i.test(model);
    const inRate = isAstra ? 0.0000025 : 0.0000005;
    const outRate = isAstra ? 0.00001 : 0.0000015;
    return Number(((p * inRate) + (c * outRate)).toFixed(4));
  }

  async healthCheck(agent: AgentInternal): Promise<HealthCheckResult> {
    const baseUrl = normalizeBaseUrl(agent.config.baseUrl);
    const apiKey = agent.config.apiKey?.trim() || 'local-no-key';
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    try {
      const res = await fetch(`${baseUrl}/models`, {
        redirect: 'error',
        headers: { Authorization: `Bearer ${apiKey}` },
        signal: controller.signal,
      });
      if (res.ok) return { ok: true, message: `连接成功 (${baseUrl})` };
      return { ok: false, message: `端点响应 ${res.status} (${baseUrl})` };
    } catch (err) {
      return { ok: false, message: `连接失败: ${(err as Error).message}` };
    } finally {
      clearTimeout(timer);
    }
  }
}
