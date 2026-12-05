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

export class AnthropicAdapter implements AgentAdapter {
  readonly type = 'anthropic' as const;

  async runTurn(ctx: TurnContext): Promise<TurnResult> {
    const apiKey = ctx.agent.config.apiKey?.trim();
    if (!apiKey) throw new Error('未填写 Anthropic API Key');
    const baseUrl = (ctx.agent.config.baseUrl || 'https://api.anthropic.com').replace(/\/+$/, '');
    const model = ctx.agent.config.model?.trim() || 'claude-sonnet-4-20250514';

    const systemPrompt = buildOfficeSystemPrompt(ctx);
    const transcript = formatConversationTranscript(ctx);
    const promptBody = formatTriggerWithAttachments(ctx);
    const userContent = transcript
      ? `以下是群聊近期上下文：\n${transcript}\n\n现在需要你回应：\n${promptBody}`
      : promptBody;

    const tools = Object.values(OFFICE_ACTIONS).map((act) => ({
      name: act.name,
      description: act.description,
      input_schema: act.parametersSchema,
    }));

    const imageAtts = (ctx.attachments || []).filter((a) => a.isImage && a.base64Data);
    const userMessageContent: unknown =
      imageAtts.length > 0
        ? [
            { type: 'text', text: userContent },
            ...imageAtts.map((att) => ({
              type: 'image',
              source: { type: 'base64', media_type: att.mimeType, data: att.base64Data },
            })),
          ]
        : userContent;

    const res = await fetch(`${baseUrl}/v1/messages`, {
      method: 'POST',
      redirect: 'error',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model,
        max_tokens: 1500,
        system: systemPrompt,
        messages: [{ role: 'user', content: userMessageContent }],
        tools,
        stream: true,
      }),
      signal: ctx.signal,
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => res.statusText);
      throw new Error(`Anthropic 接口错误 (${res.status}): ${errText.slice(0, 300)}`);
    }

    const contentType = res.headers.get('content-type') || '';
    const proposedActions: ProposedAction[] = [];
    let rawText = '';
    let inputTokens = 0;
    let outputTokens = 0;

    if (contentType.includes('text/event-stream') && res.body) {
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      const toolBlocks = new Map<number, { name: string; inputJson: string }>();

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
              index?: number;
              message?: { usage?: { input_tokens?: number; output_tokens?: number } };
              usage?: { input_tokens?: number; output_tokens?: number };
              content_block?: { type?: string; name?: string };
              delta?: { type?: string; text?: string; partial_json?: string };
            };
            if (ev.type === 'message_start' && ev.message?.usage) {
              inputTokens = ev.message.usage.input_tokens ?? inputTokens;
              outputTokens = ev.message.usage.output_tokens ?? outputTokens;
            } else if (ev.type === 'message_delta' && ev.usage) {
              inputTokens = ev.usage.input_tokens ?? inputTokens;
              outputTokens = ev.usage.output_tokens ?? outputTokens;
            } else if (
              ev.type === 'content_block_start' &&
              typeof ev.index === 'number' &&
              ev.content_block?.type === 'tool_use' &&
              ev.content_block.name
            ) {
              toolBlocks.set(ev.index, { name: ev.content_block.name, inputJson: '' });
            } else if (ev.type === 'content_block_delta') {
              if (ev.delta?.type === 'text_delta' && ev.delta.text) {
                rawText += ev.delta.text;
                ctx.onDelta?.(ev.delta.text);
              } else if (
                ev.delta?.type === 'input_json_delta' &&
                ev.delta.partial_json &&
                typeof ev.index === 'number'
              ) {
                const entry = toolBlocks.get(ev.index);
                if (entry) entry.inputJson += ev.delta.partial_json;
              }
            }
          } catch {
            // ignore partial JSON chunk
          }
        }
      }

      rawText = rawText.trim();
      for (const blk of toolBlocks.values()) {
        let input: Record<string, unknown> = {};
        try {
          input = blk.inputJson ? (JSON.parse(blk.inputJson) as Record<string, unknown>) : {};
        } catch {
          input = {};
        }
        const def = OFFICE_ACTIONS[blk.name];
        const est = typeof input.estimated_cost === 'number' ? input.estimated_cost : def?.defaultCost;
        proposedActions.push({
          actionName: blk.name,
          title: def?.title,
          summary:
            (typeof input.item === 'string' && input.item) ||
            (typeof input.title === 'string' && input.title) ||
            (typeof input.reason === 'string' && input.reason) ||
            def?.title ||
            blk.name,
          estimatedCost: est,
          payload: input,
        });
      }
    } else {
      const json = (await res.json()) as {
        content?: Array<{
          type: 'text' | 'tool_use';
          text?: string;
          name?: string;
          input?: Record<string, unknown>;
        }>;
        usage?: { input_tokens?: number; output_tokens?: number };
      };

      const textParts: string[] = [];
      for (const block of json.content || []) {
        if (block.type === 'text' && block.text) {
          textParts.push(block.text);
        } else if (block.type === 'tool_use' && block.name) {
          const input = block.input || {};
          const def = OFFICE_ACTIONS[block.name];
          const est = typeof input.estimated_cost === 'number' ? input.estimated_cost : def?.defaultCost;
          proposedActions.push({
            actionName: block.name,
            title: def?.title,
            summary:
              (typeof input.item === 'string' && input.item) ||
              (typeof input.title === 'string' && input.title) ||
              (typeof input.reason === 'string' && input.reason) ||
              def?.title ||
              block.name,
            estimatedCost: est,
            payload: input,
          });
        }
      }

      rawText = textParts.join('\n').trim();
      if (rawText && ctx.onDelta) ctx.onDelta(rawText);
      inputTokens = json.usage?.input_tokens ?? 0;
      outputTokens = json.usage?.output_tokens ?? 0;
    }

    const parsed = extractActionAndTaskMarkers(rawText);
    const usageCost =
      inputTokens > 0 || outputTokens > 0
        ? Number(((inputTokens * 0.000003) + (outputTokens * 0.000015)).toFixed(4))
        : 0;

    return {
      text: parsed.cleanText || (proposedActions.length ? `请求批准执行：${proposedActions[0].summary}` : ''),
      proposedActions: [...parsed.proposedActions, ...proposedActions],
      taskCard: parsed.taskCard,
      usageCost,
    };
  }

  async healthCheck(agent: AgentInternal): Promise<HealthCheckResult> {
    if (!agent.config.apiKey?.trim()) {
      return { ok: false, message: '缺少 Anthropic API Key' };
    }
    const baseUrl = (agent.config.baseUrl || 'https://api.anthropic.com').replace(/\/+$/, '');
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    try {
      const res = await fetch(`${baseUrl}/v1/models`, {
        redirect: 'error',
        headers: {
          'x-api-key': agent.config.apiKey.trim(),
          'anthropic-version': '2023-06-01',
        },
        signal: controller.signal,
      });
      if (res.ok) return { ok: true, message: 'Anthropic API 连接成功' };
      return { ok: false, message: `Anthropic 响应 ${res.status}` };
    } catch (err) {
      return { ok: false, message: `连接失败: ${(err as Error).message}` };
    } finally {
      clearTimeout(timer);
    }
  }
}
