import type { AgentInternal } from '../db/repo.ts';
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

function normalizeActions(raw: unknown): ProposedAction[] {
  if (!Array.isArray(raw)) return [];
  const out: ProposedAction[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    if (typeof rec.actionName === 'string' && rec.actionName.trim()) {
      out.push({
        actionName: rec.actionName.trim(),
        title: typeof rec.title === 'string' ? rec.title : undefined,
        summary: typeof rec.summary === 'string' ? rec.summary : rec.actionName.trim(),
        estimatedCost: typeof rec.estimatedCost === 'number' ? rec.estimatedCost : undefined,
        payload: rec.payload && typeof rec.payload === 'object' ? (rec.payload as Record<string, unknown>) : {},
      });
    }
  }
  return out;
}

export class WebhookAdapter implements AgentAdapter {
  readonly type = 'webhook' as const;

  async runTurn(ctx: TurnContext): Promise<TurnResult> {
    const url = ctx.agent.config.webhookUrl?.trim();
    if (!url) {
      throw new Error('未填写 Webhook URL');
    }

    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    if (ctx.agent.config.apiKey?.trim()) {
      headers.Authorization = `Bearer ${ctx.agent.config.apiKey.trim()}`;
    }

    const payload = {
      agent: {
        id: ctx.agent.id,
        name: ctx.agent.name,
        department: ctx.department?.name || '',
        rolePrompt: ctx.agent.role_prompt,
      },
      systemPrompt: buildOfficeSystemPrompt(ctx),
      transcript: formatConversationTranscript(ctx),
      prompt: formatTriggerWithAttachments(ctx),
      hop: ctx.hop,
      maxHops: ctx.maxHops,
      attachments: (ctx.attachments || []).map((a) => ({
        id: a.id,
        name: a.name,
        mimeType: a.mimeType,
        sizeBytes: a.sizeBytes,
        isImage: a.isImage,
        textContent: a.textContent,
      })),
    };

    const res = await fetch(url, {
      method: 'POST',
      redirect: 'error',
      headers,
      body: JSON.stringify(payload),
      signal: ctx.signal,
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => res.statusText);
      throw new Error(`Webhook Bot 返回错误 (${res.status}): ${errText.slice(0, 300)}`);
    }

    const contentType = (res.headers.get('content-type') || '').toLowerCase();

    if (contentType.includes('text/event-stream') && res.body) {
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      let fullText = '';
      let sawDone = false;
      while (!sawDone) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() || '';
        for (const rawLine of lines) {
          const line = rawLine.trim();
          if (!line.startsWith('data:')) continue;
          const chunk = line.slice(5).trim();
          if (!chunk) continue;
          if (chunk === '[DONE]') {
            sawDone = true;
            await reader.cancel().catch(() => {});
            break;
          }
          try {
            const parsed = JSON.parse(chunk) as { delta?: string; text?: string };
            const piece = parsed.delta ?? parsed.text ?? '';
            if (piece) {
              fullText += piece;
              ctx.onDelta?.(piece);
            }
          } catch {
            fullText += chunk;
            ctx.onDelta?.(chunk);
          }
        }
      }
      const markers = extractActionAndTaskMarkers(fullText);
      return {
        text: markers.cleanText || fullText.trim(),
        proposedActions: markers.proposedActions,
        taskCard: markers.taskCard,
        usageCost: 0,
      };
    }

    if (contentType.includes('application/json')) {
      const json = (await res.json()) as {
        text?: string;
        reply?: string;
        content?: string;
        proposedActions?: unknown;
        usageCost?: number;
      };
      const rawText = (json.text || json.reply || json.content || '').trim();
      if (rawText) ctx.onDelta?.(rawText);
      const markers = extractActionAndTaskMarkers(rawText);
      const extraActions = normalizeActions(json.proposedActions);
      return {
        text: markers.cleanText || rawText || '（Webhook Bot 返回空内容）',
        proposedActions: [...markers.proposedActions, ...extraActions],
        taskCard: markers.taskCard,
        usageCost: typeof json.usageCost === 'number' ? json.usageCost : 0,
      };
    }

    const text = (await res.text()).trim();
    if (text) ctx.onDelta?.(text);
    const markers = extractActionAndTaskMarkers(text);
    return {
      text: markers.cleanText || text,
      proposedActions: markers.proposedActions,
      taskCard: markers.taskCard,
      usageCost: 0,
    };
  }

  async healthCheck(agent: AgentInternal): Promise<HealthCheckResult> {
    const url = agent.config.webhookUrl?.trim();
    if (!url || !/^https?:\/\/.+/i.test(url)) {
      return { ok: false, message: 'Webhook URL 须为有效 http(s):// 地址' };
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    try {
      const headers: Record<string, string> = {};
      if (agent.config.apiKey?.trim()) {
        headers.Authorization = `Bearer ${agent.config.apiKey.trim()}`;
      }
      const res = await fetch(url, { method: 'HEAD', redirect: 'error', headers, signal: controller.signal }).catch(() =>
        fetch(url, { method: 'GET', redirect: 'error', headers, signal: controller.signal }),
      );
      if (res.status < 500) {
        return { ok: true, message: `Webhook 端点可达 (HTTP ${res.status})` };
      }
      return { ok: false, message: `Webhook 端点异常 (HTTP ${res.status})` };
    } catch (err) {
      return { ok: false, message: `Webhook 无法连接: ${(err as Error).message}` };
    } finally {
      clearTimeout(timer);
    }
  }
}

export class McpHttpAdapter implements AgentAdapter {
  readonly type = 'mcp' as const;

  private async rpcCall(
    endpoint: string,
    method: string,
    params: Record<string, unknown>,
    apiKey?: string,
    signal?: AbortSignal,
  ): Promise<unknown> {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
    };
    if (apiKey?.trim()) {
      headers.Authorization = `Bearer ${apiKey.trim()}`;
    }

    const res = await fetch(endpoint, {
      method: 'POST',
      redirect: 'error',
      headers,
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: `ao-${Date.now()}`,
        method,
        params,
      }),
      signal,
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => res.statusText);
      throw new Error(`MCP 服务错误 (${res.status}): ${errText.slice(0, 240)}`);
    }

    const contentType = (res.headers.get('content-type') || '').toLowerCase();
    let rpcPayload: { result?: unknown; error?: { message?: string } } | null = null;
    if (contentType.includes('text/event-stream')) {
      const raw = await res.text();
      for (const line of raw.split('\n')) {
        const trimmed = line.trim();
        if (!trimmed.startsWith('data:')) continue;
        const dataStr = trimmed.slice(5).trim();
        if (!dataStr || dataStr === '[DONE]') continue;
        try {
          rpcPayload = JSON.parse(dataStr) as { result?: unknown; error?: { message?: string } };
        } catch {
          // continue
        }
      }
    } else {
      rpcPayload = (await res.json()) as { result?: unknown; error?: { message?: string } };
    }

    if (rpcPayload?.error) {
      throw new Error(`MCP JSON-RPC 错误: ${rpcPayload.error.message || '未知错误'}`);
    }
    return rpcPayload?.result;
  }

  async runTurn(ctx: TurnContext): Promise<TurnResult> {
    const endpoint = ctx.agent.config.mcpEndpoint?.trim();
    if (!endpoint) {
      throw new Error('未填写 MCP HTTP Endpoint URL');
    }
    const apiKey = ctx.agent.config.apiKey;
    const listed = (await this.rpcCall(endpoint, 'tools/list', {}, apiKey, ctx.signal).catch(
      () => null,
    )) as { tools?: Array<{ name: string }> } | null;

    const preferredTools = ['ask', 'chat', 'respond', 'agent_turn', 'complete', 'message'];
    const toolNames = (listed?.tools || []).map((t) => t.name);
    const explicitTool = ctx.agent.config.model?.trim();
    const chosenTool =
      (explicitTool && toolNames.includes(explicitTool) ? explicitTool : undefined) ||
      toolNames.find((n) => preferredTools.includes(n.toLowerCase()));
    if (!chosenTool) {
      throw new Error(
        `MCP 服务未提供安全的对话工具（需包含 ask/chat/respond/agent_turn，或在模型栏明确填写目标工具名；当前可用：${toolNames.join(', ') || '无'}）`,
      );
    }

    const result = (await this.rpcCall(
      endpoint,
      'tools/call',
      {
        name: chosenTool,
        arguments: {
          prompt: formatTriggerWithAttachments(ctx),
          systemPrompt: buildOfficeSystemPrompt(ctx),
          transcript: formatConversationTranscript(ctx),
          agentName: ctx.agent.name,
        },
      },
      apiKey,
      ctx.signal,
    )) as {
      content?: Array<{ type?: string; text?: string }>;
      text?: string;
    } | null;

    const textParts: string[] = [];
    if (Array.isArray(result?.content)) {
      for (const c of result.content) {
        if (c.text) textParts.push(c.text);
      }
    }
    if (result?.text) textParts.push(result.text);

    const rawText = textParts.join('\n').trim() || '（MCP 工具调用完成，但未返回文本）';
    ctx.onDelta?.(rawText);
    const parsed = extractActionAndTaskMarkers(rawText);

    return {
      text: parsed.cleanText || rawText,
      proposedActions: parsed.proposedActions,
      taskCard: parsed.taskCard,
      usageCost: 0,
    };
  }

  async healthCheck(agent: AgentInternal): Promise<HealthCheckResult> {
    const endpoint = agent.config.mcpEndpoint?.trim();
    if (!endpoint || !/^https?:\/\/.+/i.test(endpoint)) {
      return { ok: false, message: 'MCP Endpoint 须为有效 http(s):// 地址' };
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    try {
      const result = (await this.rpcCall(
        endpoint,
        'tools/list',
        {},
        agent.config.apiKey,
        controller.signal,
      )) as { tools?: Array<{ name: string }> } | null;
      const count = Array.isArray(result?.tools) ? result.tools.length : 0;
      return { ok: true, message: `MCP 服务连接成功（发现 ${count} 个工具）` };
    } catch (err) {
      return { ok: false, message: `MCP 连接失败: ${(err as Error).message}` };
    } finally {
      clearTimeout(timer);
    }
  }
}
