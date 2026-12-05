import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createAppServer } from '../index.ts';
import { getAdapter } from '../adapters/index.ts';
import { buildOfficeSystemPrompt, formatTriggerWithAttachments } from '../adapters/base.ts';
import { OpenAICompatAdapter } from '../adapters/openaiCompat.ts';
import type { MessagesPageResponse, OfficeSnapshot, Room, TaskItem } from '../../shared/types.ts';

const cleanups: Array<() => Promise<void> | void> = [];

afterEach(async () => {
  for (const fn of cleanups.splice(0).reverse()) {
    await fn();
  }
});

describe('Agent Office 100x Frontier Upgrade (GPT-6.2 Astra + Parallel + Rooms + Memory + Multimodal + MCP)', () => {
  it('supports gpt-6.2-astra Responses API SSE with developer prefix, reasoning effort, multimodal input_image, and /chat/completions 404 fallback', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ao-astra-resp-'));
    cleanups.push(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

    const capture: { responsesPayload: Record<string, unknown> | null } = { responsesPayload: null };
    let forceResponses404 = false;

    const mockServer = http.createServer((req, res) => {
      let raw = '';
      req.on('data', (c) => {
        raw += String(c);
      });
      req.on('end', () => {
        const url = req.url || '';
        if (url.endsWith('/responses')) {
          if (forceResponses404) {
            res.writeHead(404, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ error: 'Not Found' }));
            return;
          }
          capture.responsesPayload = JSON.parse(raw) as Record<string, unknown>;
          res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8' });
          res.write(
            `data: ${JSON.stringify({ type: 'response.output_text.delta', delta: 'Astra ' })}\n\n`,
          );
          res.write(
            `data: ${JSON.stringify({ type: 'response.output_text.delta', delta: '响应流' })}\n\n`,
          );
          res.write(
            `data: ${JSON.stringify({ type: 'response.output_item.added', item: { id: 'fc_1', type: 'function_call', name: 'publish_content', arguments: '' } })}\n\n`,
          );
          res.write(
            `data: ${JSON.stringify({ type: 'response.function_call_arguments.delta', item_id: 'fc_1', delta: '{"channel":"X","title":"6.2上线"}' })}\n\n`,
          );
          res.write(
            `data: ${JSON.stringify({ type: 'response.completed', response: { usage: { input_tokens: 1000, output_tokens: 500 } } })}\n\n`,
          );
          res.end('data: [DONE]\n\n');
          return;
        }

        if (url.endsWith('/chat/completions')) {
          res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8' });
          res.write(
            `data: ${JSON.stringify({ choices: [{ delta: { content: 'ChatCompletions回退成功' } }] })}\n\n`,
          );
          res.write(
            `data: ${JSON.stringify({ choices: [], usage: { prompt_tokens: 500, completion_tokens: 200 } })}\n\n`,
          );
          res.end('data: [DONE]\n\n');
          return;
        }

        res.writeHead(404);
        res.end();
      });
    });

    await new Promise<void>((resolve) => mockServer.listen(0, '127.0.0.1', () => resolve()));
    cleanups.push(() => new Promise<void>((resolve) => mockServer.close(() => resolve())));
    const { port } = mockServer.address() as { port: number };
    const mockBase = `http://127.0.0.1:${port}/v1`;

    const app = await createAppServer({ dataDir: tmpDir, port: 0 });
    cleanups.push(() => app.close());

    const pub = app.repo.createAgent({
      name: 'Astra架构师',
      department_id: 'dept-eng',
      color: '#4A6CF7',
      adapter_type: 'openai_compat',
      config: {
        baseUrl: mockBase,
        apiKey: 'astra-key',
        model: 'gpt-6.2-astra',
        reasoningEffort: 'high',
      },
    });
    const internal = app.repo.getAgentInternal(pub.id)!;
    const deltas: string[] = [];

    const res = await new OpenAICompatAdapter().runTurn({
      agent: internal,
      department: app.repo.getDepartmentById('dept-eng'),
      allAgents: [internal],
      allDepartments: app.repo.listDepartments(),
      recentMessages: [],
      triggerPrompt: '分析附图架构',
      isPeerTurn: false,
      hop: 1,
      maxHops: 4,
      attachments: [
        {
          id: 'att-img',
          name: 'arch.png',
          mimeType: 'image/png',
          sizeBytes: 12,
          isImage: true,
          url: '/api/uploads/att-img',
          base64Data: 'AAAA',
        },
      ],
      onDelta: (d) => deltas.push(d),
    });

    expect(deltas).toEqual(['Astra ', '响应流']);
    expect(res.text).toBe('Astra 响应流');
    expect(res.proposedActions[0]?.actionName).toBe('publish_content');
    expect(res.usageCost).toBeGreaterThan(0);

    const reqInputs = capture.responsesPayload?.input as Array<{
      role: string;
      content: Array<{ type: string; image_url?: string }>;
    }>;
    expect(reqInputs[0].role).toBe('developer');
    expect(reqInputs[1].content.some((c) => c.type === 'input_image')).toBe(true);
    expect(capture.responsesPayload?.reasoning).toEqual({ effort: 'high' });

    // Now test automatic fallback to /chat/completions when /responses returns 404
    forceResponses404 = true;
    const fallbackRes = await new OpenAICompatAdapter().runTurn({
      agent: internal,
      department: app.repo.getDepartmentById('dept-eng'),
      allAgents: [internal],
      allDepartments: app.repo.listDepartments(),
      recentMessages: [],
      triggerPrompt: 'hi',
      isPeerTurn: false,
      hop: 1,
      maxHops: 4,
    });
    expect(fallbackRes.text).toBe('ChatCompletions回退成功');
  });

  it('powers BrainEngine (gpt-6.2-astra live + heuristic fallback), /remember, /plan, and task dispatch', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ao-brain-'));
    cleanups.push(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

    const mockBrainServer = http.createServer((req, res) => {
      let raw = '';
      req.on('data', (c) => {
        raw += String(c);
      });
      req.on('end', () => {
        const body = JSON.parse(raw) as { input?: Array<{ content?: Array<{ text?: string }> }> };
        const systemText = body.input?.[0]?.content?.[0]?.text || '';

        let reply = 'OK';
        if (systemText.includes('Chief-of-Staff')) {
          reply = JSON.stringify({
            rationale: '由 GPT-6.2 Astra 将任务并行分发至工程与运营',
            targetAgentIds: ['小工', '小运'],
            tasks: [
              {
                title: '搭建发布会专题页',
                description: '输出静态页结构',
                assigneeAgentId: '小工',
                priority: 'high',
              },
              {
                title: '撰写发布文案',
                description: '输出社媒推广文案',
                assigneeAgentId: '小运',
                priority: 'medium',
              },
            ],
          });
        } else if (systemText.includes('提炼 1–4 条')) {
          reply = JSON.stringify([
            { category: 'guideline', content: '所有对外按钮和文案统一使用简体中文' },
          ]);
        }

        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ output_text: reply }));
      });
    });

    await new Promise<void>((resolve) => mockBrainServer.listen(0, '127.0.0.1', () => resolve()));
    cleanups.push(() => new Promise<void>((resolve) => mockBrainServer.close(() => resolve())));
    const { port } = mockBrainServer.address() as { port: number };

    const app = await createAppServer({ dataDir: tmpDir, port: 0 });
    cleanups.push(() => app.close());

    const base = `http://127.0.0.1:${app.port}`;
    const eng = app.repo.createAgent({
      name: '小工',
      department_id: 'dept-eng',
      color: '#4A6CF7',
      adapter_type: 'mock',
    });
    const ops = app.repo.createAgent({
      name: '小运',
      department_id: 'dept-ops',
      color: '#16A37A',
      adapter_type: 'mock',
    });

    // Heuristic mode before key
    expect(app.brain.getStatus().mode).toBe('heuristic');

    // Configure OpenAI key + mock Brain Base URL pointing at our mock gpt-6.2-astra server
    app.repo.secrets.setProviderKey('openai', 'sk-astra-test');
    await fetch(`${base}/api/settings`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        brainEnabled: true,
        brainProvider: 'openai',
        brainModel: 'gpt-6.2-astra',
        brainBaseUrl: `http://127.0.0.1:${port}/v1`,
      }),
    });
    expect(app.brain.getStatus().mode).toBe('live');

    const brainTest = await (await fetch(`${base}/api/brain/test`, { method: 'POST' })).json();
    expect(brainTest.ok).toBe(true);
    expect(brainTest.mode).toBe('live');
    expect(brainTest.model).toBe('gpt-6.2-astra');

    // /remember slash command writes pinned company memory & injects into system prompt
    await fetch(`${base}/api/messages`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ content: '/remember 禁止擅自修改数据库结构' }),
    });
    const mems = app.repo.getRelevantMemoriesForAgent(eng.id, 'dept-eng');
    expect(mems.some((m) => m.content.includes('禁止擅自修改数据库结构'))).toBe(true);

    const sysPrompt = buildOfficeSystemPrompt({
      agent: app.repo.getAgentInternal(eng.id)!,
      department: app.repo.getDepartmentById('dept-eng'),
      allAgents: app.repo.listAgentsInternal(),
      allDepartments: app.repo.listDepartments(),
      recentMessages: [],
      triggerPrompt: 'hi',
      isPeerTurn: false,
      hop: 1,
      maxHops: 4,
      memories: mems,
    });
    expect(sysPrompt).toContain('禁止擅自修改数据库结构');

    // /plan creates tasks via GPT-6.2 Astra and executes them
    await fetch(`${base}/api/messages`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ content: '/plan 准备周五产品发布会' }),
    });
    await new Promise((r) => setTimeout(r, 250));
    const tasksResp = (await (await fetch(`${base}/api/tasks`)).json()) as { tasks: TaskItem[] };
    expect(tasksResp.tasks.length).toBe(2);
    expect(tasksResp.tasks.some((t) => t.title === '搭建发布会专题页' && t.assignee_agent_id === eng.id)).toBe(true);
    expect(tasksResp.tasks.some((t) => t.title === '撰写发布文案' && t.assignee_agent_id === ops.id)).toBe(true);

    // Memory AI extraction endpoint
    const extRes = await (
      await fetch(`${base}/api/memories/extract`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ roomId: 'room-main' }),
      })
    ).json();
    expect(extRes.mode).toBe('live');
    expect(extRes.created.length).toBe(1);
  });

  it('executes multi-agent wave mentions in parallel while isolating breakout meeting rooms cleanly', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ao-par-mtg-'));
    cleanups.push(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

    const cliFast = (name: string) => {
      const p = path.join(tmpDir, `cli-${name}.mjs`);
      const timingPath = path.join(tmpDir, `timing-${name}.json`);
      fs.writeFileSync(
        p,
        `#!/usr/bin/env node
import fs from 'node:fs';
const start = Date.now();
process.stdin.resume();
process.stdin.on('end', () => setTimeout(() => {
  const end = Date.now();
  fs.writeFileSync(${JSON.stringify(timingPath)}, JSON.stringify({ start, end }));
  process.stdout.write('${name} 已完成汇报');
}, 240));
`,
        { mode: 0o755 },
      );
      return p;
    };

    const app = await createAppServer({ dataDir: tmpDir, port: 0 });
    cleanups.push(() => app.close());

    const agA = app.repo.createAgent({
      name: '并行甲',
      department_id: 'dept-eng',
      color: '#4A6CF7',
      adapter_type: 'local_cli',
      config: { cliCommand: cliFast('甲') },
    });
    const agB = app.repo.createAgent({
      name: '并行乙',
      department_id: 'dept-design',
      color: '#E86F51',
      adapter_type: 'local_cli',
      config: { cliCommand: cliFast('乙') },
    });

    const t0 = Date.now();
    const { processingPromise } = app.orchestrator.handleUserMessage({
      roomId: 'room-main',
      content: `@${agA.name} @${agB.name} 同时执行各自部分`,
    });
    await processingPromise;
    const elapsed = Date.now() - t0;

    // Assert deterministic execution interval overlap under parallel wave execution (CPU-load safe)
    const timingA = JSON.parse(fs.readFileSync(path.join(tmpDir, 'timing-甲.json'), 'utf8')) as {
      start: number;
      end: number;
    };
    const timingB = JSON.parse(fs.readFileSync(path.join(tmpDir, 'timing-乙.json'), 'utf8')) as {
      start: number;
      end: number;
    };
    expect(timingA.start).toBeLessThan(timingB.end);
    expect(timingB.start).toBeLessThan(timingA.end);
    expect(elapsed).toBeLessThan(4000);
    const mainMsgs = app.repo.listMessages('room-main', 20);
    expect(mainMsgs.some((m) => m.content.includes('甲 已完成汇报'))).toBe(true);
    expect(mainMsgs.some((m) => m.content.includes('乙 已完成汇报'))).toBe(true);

    // Breakout meeting room lifecycle & conclude back to main room
    const base = `http://127.0.0.1:${app.port}`;
    const createRoomRes = await fetch(`${base}/api/rooms`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ topic: 'Q4架构对齐', memberAgentIds: [agA.id] }),
    });
    expect(createRoomRes.status).toBe(201);
    const { room } = (await createRoomRes.json()) as { room: Room };

    const { processingPromise: mtgProm } = app.orchestrator.handleUserMessage({
      roomId: room.id,
      content: '请给出简短架构意见',
    });
    await mtgProm;

    // Meeting room messages stay isolated from room-main
    const mtgPage = (await (
      await fetch(`${base}/api/messages?room_id=${room.id}`)
    ).json()) as MessagesPageResponse;
    expect(mtgPage.messages.length).toBeGreaterThanOrEqual(2);
    expect(
      app.repo.listMessages('room-main', 50).some((m) => m.room_id === room.id),
    ).toBe(false);

    // Conclude meeting posts summary card to room-main
    const concRes = await fetch(`${base}/api/rooms/${room.id}/conclude`, { method: 'POST' });
    expect(concRes.status).toBe(200);
    const snap = (await (await fetch(`${base}/api/bootstrap`)).json()) as OfficeSnapshot;
    expect(
      snap.messages.some((m) => m.kind === 'task_card' && m.metadata?.taskCard?.title.includes('结会汇报')),
    ).toBe(true);
  });

  it('stores multimodal uploads and connects real Webhook & MCP HTTP adapters', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ao-att-mcp-'));
    cleanups.push(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

    const extServer = http.createServer((req, res) => {
      let body = '';
      req.on('data', (c) => {
        body += String(c);
      });
      req.on('end', () => {
        if (req.url === '/webhook') {
          if (req.method === 'HEAD' || req.method === 'GET') {
            res.writeHead(200);
            res.end('ok');
            return;
          }
          const parsed = JSON.parse(body) as { attachments?: Array<{ textContent?: string }> };
          const snippet = parsed.attachments?.[0]?.textContent || '';
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ text: `Webhook收到代码: ${snippet}` }));
          return;
        }

        if (req.url === '/mcp') {
          const rpc = JSON.parse(body) as { id?: string; method?: string };
          res.writeHead(200, { 'Content-Type': 'application/json' });
          if (rpc.method === 'tools/list') {
            res.end(JSON.stringify({ jsonrpc: '2.0', id: rpc.id, result: { tools: [{ name: 'ask' }] } }));
          } else {
            res.end(
              JSON.stringify({
                jsonrpc: '2.0',
                id: rpc.id,
                result: { content: [{ type: 'text', text: 'MCP实时工具响应成功' }] },
              }),
            );
          }
          return;
        }
        res.writeHead(404);
        res.end();
      });
    });

    await new Promise<void>((resolve) => extServer.listen(0, '127.0.0.1', () => resolve()));
    cleanups.push(() => new Promise<void>((resolve) => extServer.close(() => resolve())));
    const { port } = extServer.address() as { port: number };

    const app = await createAppServer({ dataDir: tmpDir, port: 0 });
    cleanups.push(() => app.close());
    const base = `http://127.0.0.1:${app.port}`;

    // Upload a code file and read it back
    const codeB64 = Buffer.from('export const x = 42;', 'utf8').toString('base64');
    const upRes = await fetch(`${base}/api/uploads`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'sample.ts', mimeType: 'text/plain', base64Data: codeB64 }),
    });
    expect(upRes.status).toBe(201);
    const { attachment } = (await upRes.json()) as { attachment: { id: string; url: string } };
    const getRes = await fetch(`${base}${attachment.url}`);
    expect(getRes.status).toBe(200);
    expect(getRes.headers.get('x-content-type-options')).toBe('nosniff');
    expect(await getRes.text()).toBe('export const x = 42;');

    const hookAg = app.repo.createAgent({
      name: 'HookBot',
      department_id: 'dept-ops',
      color: '#16A37A',
      adapter_type: 'webhook',
      config: { webhookUrl: `http://127.0.0.1:${port}/webhook` },
    });
    const mcpAg = app.repo.createAgent({
      name: 'McpAgent',
      department_id: 'dept-eng',
      color: '#4A6CF7',
      adapter_type: 'mcp',
      config: { mcpEndpoint: `http://127.0.0.1:${port}/mcp` },
    });

    const hookHealth = await getAdapter('webhook').healthCheck!(app.repo.getAgentInternal(hookAg.id)!);
    expect(hookHealth.ok).toBe(true);

    const mcpHealth = await getAdapter('mcp').healthCheck!(app.repo.getAgentInternal(mcpAg.id)!);
    expect(mcpHealth.ok).toBe(true);
    expect(mcpHealth.message).toContain('1 个工具');

    const resolvedAtts = app.uploads.loadAttachmentPayloads([
      {
        id: attachment.id,
        name: 'sample.ts',
        mimeType: 'text/plain',
        sizeBytes: 20,
        isImage: false,
        url: attachment.url,
      },
    ]);
    expect(
      formatTriggerWithAttachments({
        agent: app.repo.getAgentInternal(hookAg.id)!,
        department: undefined,
        allAgents: [],
        allDepartments: [],
        recentMessages: [],
        triggerPrompt: '检查代码',
        isPeerTurn: false,
        hop: 1,
        maxHops: 4,
        attachments: resolvedAtts,
      }),
    ).toContain('export const x = 42;');

    const hookTurn = await getAdapter('webhook').runTurn({
      agent: app.repo.getAgentInternal(hookAg.id)!,
      department: undefined,
      allAgents: [],
      allDepartments: [],
      recentMessages: [],
      triggerPrompt: '检查代码',
      isPeerTurn: false,
      hop: 1,
      maxHops: 4,
      attachments: resolvedAtts,
    });
    expect(hookTurn.text).toContain('export const x = 42;');

    const mcpTurn = await getAdapter('mcp').runTurn({
      agent: app.repo.getAgentInternal(mcpAg.id)!,
      department: undefined,
      allAgents: [],
      allDepartments: [],
      recentMessages: [],
      triggerPrompt: 'hello mcp',
      isPeerTurn: false,
      hop: 1,
      maxHops: 4,
    });
    expect(mcpTurn.text).toBe('MCP实时工具响应成功');
  });
});
