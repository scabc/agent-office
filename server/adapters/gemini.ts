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

export class GeminiAdapter implements AgentAdapter {
  readonly type = 'gemini' as const;

  async runTurn(ctx: TurnContext): Promise<TurnResult> {
    const apiKey = ctx.agent.config.apiKey?.trim();
    if (!apiKey) throw new Error('未填写 Gemini API Key');
    const model = ctx.agent.config.model?.trim() || 'gemini-4-hydrogen';
    const baseUrl = (ctx.agent.config.baseUrl || 'https://generativelanguage.googleapis.com/v1beta').replace(
      /\/+$/,
      '',
    );

    const systemPrompt = buildOfficeSystemPrompt(ctx);
    const transcript = formatConversationTranscript(ctx);
    const promptBody = formatTriggerWithAttachments(ctx);
    const userContent = transcript
      ? `以下是群聊近期上下文：\n${transcript}\n\n现在需要你回应：\n${promptBody}`
      : promptBody;

    const functionDeclarations = Object.values(OFFICE_ACTIONS).map((act) => ({
      name: act.name,
      description: act.description,
      parameters: {
        type: 'OBJECT',
        properties: Object.fromEntries(
          Object.entries(act.parametersSchema.properties).map(([k, v]) => [
            k,
            { type: v.type.toUpperCase(), description: v.description },
          ]),
        ),
        required: act.parametersSchema.required,
      },
    }));

    const userParts: Array<Record<string, unknown>> = [{ text: userContent }];
    for (const att of ctx.attachments || []) {
      if (att.isImage && att.base64Data) {
        userParts.push({
          inlineData: { mimeType: att.mimeType, data: att.base64Data },
        });
      }
    }

    const url = `${baseUrl}/models/${encodeURIComponent(model)}:streamGenerateContent?alt=sse&key=${encodeURIComponent(apiKey)}`;
    const res = await fetch(url, {
      method: 'POST',
      redirect: 'error',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: systemPrompt }] },
        contents: [{ role: 'user', parts: userParts }],
        tools: [{ functionDeclarations }],
      }),
      signal: ctx.signal,
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => res.statusText);
      throw new Error(`Gemini 接口错误 (${res.status}): ${errText.slice(0, 300)}`);
    }

    type GeminiChunk = {
      candidates?: Array<{
        content?: {
          parts?: Array<{
            text?: string;
            functionCall?: { name?: string; args?: Record<string, unknown> };
          }>;
        };
      }>;
      usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number };
    };

    const contentType = res.headers.get('content-type') || '';
    const proposedActions: ProposedAction[] = [];
    let rawText = '';
    let usageMetadata: { promptTokenCount?: number; candidatesTokenCount?: number } | undefined;

    const collectParts = (
      parts: Array<{ text?: string; functionCall?: { name?: string; args?: Record<string, unknown> } }>,
      emitDelta: boolean,
    ) => {
      for (const part of parts) {
        if (part.text) {
          rawText += part.text;
          if (emitDelta) ctx.onDelta?.(part.text);
        }
        if (part.functionCall?.name) {
          const name = part.functionCall.name;
          const args = part.functionCall.args || {};
          const def = OFFICE_ACTIONS[name];
          const est = typeof args.estimated_cost === 'number' ? args.estimated_cost : def?.defaultCost;
          proposedActions.push({
            actionName: name,
            title: def?.title,
            summary:
              (typeof args.item === 'string' && args.item) ||
              (typeof args.title === 'string' && args.title) ||
              (typeof args.reason === 'string' && args.reason) ||
              def?.title ||
              name,
            estimatedCost: est,
            payload: args,
          });
        }
      }
    };

    if (contentType.includes('text/event-stream') && res.body) {
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';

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
            const chunk = JSON.parse(payload) as GeminiChunk;
            if (chunk.usageMetadata) usageMetadata = chunk.usageMetadata;
            const parts = chunk.candidates?.[0]?.content?.parts || [];
            collectParts(parts, true);
          } catch {
            // ignore partial SSE chunk
          }
        }
      }
      rawText = rawText.trim();
    } else {
      const json = (await res.json()) as GeminiChunk;
      usageMetadata = json.usageMetadata;
      const parts = json.candidates?.[0]?.content?.parts || [];
      collectParts(parts, false);
      rawText = rawText.trim();
      if (rawText && ctx.onDelta) ctx.onDelta(rawText);
    }

    const parsed = extractActionAndTaskMarkers(rawText);
    const usageCost = usageMetadata
      ? Number(
          (
            ((usageMetadata.promptTokenCount ?? 0) * 0.0000003) +
            ((usageMetadata.candidatesTokenCount ?? 0) * 0.0000012)
          ).toFixed(4),
        )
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
      return { ok: false, message: '缺少 Gemini API Key' };
    }
    const baseUrl = (agent.config.baseUrl || 'https://generativelanguage.googleapis.com/v1beta').replace(
      /\/+$/,
      '',
    );
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    try {
      const res = await fetch(`${baseUrl}/models?key=${encodeURIComponent(agent.config.apiKey.trim())}`, {
        redirect: 'error',
        signal: controller.signal,
      });
      if (res.ok) return { ok: true, message: 'Gemini API 连接成功' };
      return { ok: false, message: `Gemini 响应 ${res.status}` };
    } catch (err) {
      return { ok: false, message: `连接失败: ${(err as Error).message}` };
    } finally {
      clearTimeout(timer);
    }
  }
}
