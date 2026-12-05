import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import { createAppServer } from '../index.ts';
import { OpenAICompatAdapter } from '../adapters/openaiCompat.ts';
import { AnthropicAdapter } from '../adapters/anthropic.ts';
import { GeminiAdapter } from '../adapters/gemini.ts';
import { OfficeAnimEngine } from '../../client/src/office/animStateMachine.ts';
import { computeOfficeLayout } from '../../client/src/office/layout.ts';
import type { MessagesPageResponse, OfficeSnapshot } from '../../shared/types.ts';

const cleanups: Array<() => Promise<void> | void> = [];

afterEach(async () => {
  for (const fn of cleanups.splice(0).reverse()) {
    await fn();
  }
});

describe('Agent Office 100x Upgrade Suite (P0 + P1)', () => {
  it('returns newest 150 messages in /api/bootstrap and supports cursor pagination & search in /api/messages', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ao-upg-page-'));
    cleanups.push(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

    const app = await createAppServer({ dataDir: tmpDir, port: 0 });
    cleanups.push(() => app.close());

    const agent = app.repo.createAgent({
      name: '小分页',
      department_id: 'dept-eng',
      color: '#4A6CF7',
      adapter_type: 'mock',
    });

    for (let i = 1; i <= 180; i++) {
      app.repo.createMessage({
        room_id: 'room-main',
        sender_type: i % 2 === 0 ? 'user' : 'agent',
        sender_id: i % 2 === 0 ? 'user' : agent.id,
        content: i === 42 ? '查找关键词 ALPHA_TARGET 第42条' : `第 ${String(i).padStart(3, '0')} 条测试消息`,
      });
    }

    const base = `http://127.0.0.1:${app.port}`;
    const snapRes = await fetch(`${base}/api/bootstrap`);
    expect(snapRes.status).toBe(200);
    const snap = (await snapRes.json()) as OfficeSnapshot;

    expect(snap.hasMoreMessages).toBe(true);
    expect(snap.messages.length).toBe(150);
    expect(snap.messages[0].content).toContain('031');
    expect(snap.messages[149].content).toContain('180');

    // Fetch remaining 30 older messages before messages[0].id
    const pageRes = await fetch(
      `${base}/api/messages?before_id=${encodeURIComponent(snap.messages[0].id)}&limit=50`,
    );
    expect(pageRes.status).toBe(200);
    const page = (await pageRes.json()) as MessagesPageResponse;
    expect(page.hasMore).toBe(false);
    expect(page.messages.length).toBe(30);
    expect(page.messages[0].content).toContain('001');
    expect(page.messages[29].content).toContain('030');

    // Search + sender filter
    const searchRes = await fetch(
      `${base}/api/messages?q=${encodeURIComponent('ALPHA_TARGET')}&sender_id=user`,
    );
    expect(searchRes.status).toBe(200);
    const searched = (await searchRes.json()) as MessagesPageResponse;
    expect(searched.messages.length).toBe(1);
    expect(searched.messages[0].content).toContain('ALPHA_TARGET');
  });

  it('recovers stale thinking/working agent statuses to idle on server startup', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ao-upg-recover-'));
    cleanups.push(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

    const app1 = await createAppServer({ dataDir: tmpDir, port: 0 });
    const ag = app1.repo.createAgent({
      name: '崩溃恢复员',
      department_id: 'dept-ops',
      color: '#16A37A',
      adapter_type: 'mock',
    });
    app1.repo.setAgentStatus(ag.id, 'working');
    await app1.close();

    // Simulate ungraceful crash leaving stale 'working' state directly in SQLite
    const rawDb = new DatabaseSync(path.join(tmpDir, 'office.db'));
    rawDb.prepare("UPDATE agents SET status = 'working' WHERE id = ?").run(ag.id);
    const beforeRow = rawDb.prepare('SELECT status FROM agents WHERE id = ?').get(ag.id) as {
      status: string;
    };
    expect(beforeRow.status).toBe('working');
    rawDb.close();

    // Restart server on same dataDir -> auto recovery
    const app2 = await createAppServer({ dataDir: tmpDir, port: 0 });
    cleanups.push(() => app2.close());
    const recovered = app2.repo.getAgentPublic(ag.id);
    expect(recovered?.status).toBe('idle');
  });

  it('aborts active CLI turn via POST /api/agents/:id/abort and enforces sequential execution + quota cap/reset', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ao-upg-abort-'));
    cleanups.push(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

    const slowCli = path.join(tmpDir, 'slow-cli.mjs');
    fs.writeFileSync(
      slowCli,
      `#!/usr/bin/env node\nprocess.stdin.resume();\nsetTimeout(() => { process.stdout.write('done'); }, 5000);\n`,
      { mode: 0o755 },
    );

    const app = await createAppServer({ dataDir: tmpDir, port: 0 });
    cleanups.push(() => app.close());

    const cliAgent = app.repo.createAgent({
      name: '慢执行官',
      department_id: 'dept-eng',
      color: '#4A6CF7',
      adapter_type: 'local_cli',
      config: { cliCommand: slowCli },
      quota_limit: 5,
    });

    const base = `http://127.0.0.1:${app.port}`;
    await fetch(`${base}/api/messages`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ content: `@${cliAgent.name} 请执行长任务` }),
    });

    // Wait until status turns thinking/working
    await new Promise((r) => setTimeout(r, 120));
    const abortRes = await fetch(`${base}/api/agents/${cliAgent.id}/abort`, { method: 'POST' });
    expect(abortRes.status).toBe(200);
    const abortJson = (await abortRes.json()) as { ok: boolean; aborted: boolean };
    expect(abortJson.ok).toBe(true);
    expect(abortJson.aborted).toBe(true);

    // Wait for status restoration
    await new Promise((r) => setTimeout(r, 150));
    expect(app.repo.getAgentPublic(cliAgent.id)?.status).toBe('idle');

    // Hard quota enforcement: spend exceeds remaining quota
    const richThresholdSettings = { spendApprovalThreshold: 100 };
    await fetch(`${base}/api/settings`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(richThresholdSettings),
    });
    const internalAgent = app.repo.getAgentInternal(cliAgent.id)!;
    app.repo.addAgentQuotaUsed(cliAgent.id, 4.5);
    const updatedInternal = app.repo.getAgentInternal(cliAgent.id)!;
    const gateCheck = app.policyGate.requiresApproval(
      {
        actionName: 'purchase_asset',
        summary: '超限采购测试',
        estimatedCost: 1.0,
        payload: { item: 'test', estimated_cost: 1.0 },
      },
      updatedInternal,
    );
    expect(gateCheck.required).toBe(true);
    expect(gateCheck.budgetExceeded).toBe(true);
    expect(internalAgent.quota_limit).toBe(5);

    // Hard quota block when quota_used >= quota_limit
    app.repo.addAgentQuotaUsed(cliAgent.id, 1.0); // now 5.5 >= 5.0
    await fetch(`${base}/api/messages`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ content: `@${cliAgent.name} 继续干活` }),
    });
    await new Promise((r) => setTimeout(r, 100));
    const latestMsgs = app.repo.listMessages('room-main', 5);
    expect(latestMsgs.some((m) => m.content.includes('配额已用尽'))).toBe(true);

    // Reset quota endpoint
    const resetRes = await fetch(`${base}/api/agents/${cliAgent.id}/reset-quota`, {
      method: 'POST',
    });
    expect(resetRes.status).toBe(200);
    expect(app.repo.getAgentPublic(cliAgent.id)?.quota_used).toBe(0);
  });

  it('hardens CORS, WebSocket origin checks, currentPassword requirement, and login rate limiting', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ao-upg-sec-'));
    cleanups.push(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

    const app = await createAppServer({ dataDir: tmpDir, port: 0 });
    cleanups.push(() => app.close());

    const base = `http://127.0.0.1:${app.port}`;

    // CORS blocks evil external origin and allows localhost origin
    const evilCors = await fetch(`${base}/api/health`, {
      headers: { Origin: 'http://evil.example' },
    });
    expect(evilCors.headers.get('access-control-allow-origin')).toBeNull();

    const localCors = await fetch(`${base}/api/health`, {
      headers: { Origin: `http://127.0.0.1:${app.port}` },
    });
    expect(localCors.headers.get('access-control-allow-origin')).toBe(
      `http://127.0.0.1:${app.port}`,
    );

    // WS rejects evil origin
    const wsEvilStatus = await new Promise<number>((resolve) => {
      const ws = new WebSocket(`ws://127.0.0.1:${app.port}/ws`, {
        headers: { Origin: 'http://evil.example' },
      });
      ws.on('unexpected-response', (_req, res) => {
        resolve(res.statusCode || 0);
        ws.terminate();
      });
      ws.on('error', () => {
        // handled by unexpected-response
      });
    });
    expect(wsEvilStatus).toBe(403);

    // Enable password (first-time does not require currentPassword)
    const enableRes = await fetch(`${base}/api/auth/password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ enabled: true, newPassword: 'pass-one' }),
    });
    expect(enableRes.status).toBe(200);
    const cookieHeader = enableRes.headers.get('set-cookie')?.split(';')[0] || '';

    // Changing or disabling password WITHOUT currentPassword fails 403
    const noCurrent = await fetch(`${base}/api/auth/password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookieHeader },
      body: JSON.stringify({ enabled: false }),
    });
    expect(noCurrent.status).toBe(403);

    // Changing WITH right currentPassword succeeds 200
    const withCurrent = await fetch(`${base}/api/auth/password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookieHeader },
      body: JSON.stringify({
        enabled: true,
        currentPassword: 'pass-one',
        newPassword: 'pass-two',
      }),
    });
    expect(withCurrent.status).toBe(200);

    // Login rate limiting after 5 failures -> 6th returns 429 + Retry-After
    for (let i = 0; i < 5; i++) {
      const bad = await fetch(`${base}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: 'wrong' }),
      });
      expect(bad.status).toBe(401);
    }
    const sixth = await fetch(`${base}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password: 'wrong' }),
    });
    expect(sixth.status).toBe(429);
    expect(sixth.headers.get('retry-after')).toBeTruthy();
  });

  it('streams incremental deltas and extracts usage/tools for OpenAI, Anthropic, and Gemini adapters', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ao-upg-sse-'));
    cleanups.push(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

    let seenStreamOptions = false;
    const mockServer = http.createServer((req, res) => {
      let body = '';
      req.on('data', (c) => {
        body += String(c);
      });
      req.on('end', () => {
        const url = req.url || '';
        if (url.endsWith('/chat/completions')) {
          const parsed = JSON.parse(body) as { stream_options?: unknown };
          if (parsed.stream_options && !seenStreamOptions) {
            seenStreamOptions = true;
            res.writeHead(400, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ error: 'unsupported stream_options' }));
            return;
          }
          res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8' });
          res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: '你好 ' } }] })}\n\n`);
          res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: 'OpenAI流' } }] })}\n\n`);
          res.write(
            `data: ${JSON.stringify({ choices: [], usage: { prompt_tokens: 1000, completion_tokens: 500 } })}\n\n`,
          );
          res.end('data: [DONE]\n\n');
          return;
        }

        if (url.endsWith('/v1/messages')) {
          res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8' });
          res.write(
            `data: ${JSON.stringify({ type: 'message_start', message: { usage: { input_tokens: 400 } } })}\n\n`,
          );
          res.write(
            `data: ${JSON.stringify({ type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'Claude ' } })}\n\n`,
          );
          res.write(
            `data: ${JSON.stringify({ type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'SSE流' } })}\n\n`,
          );
          res.write(
            `data: ${JSON.stringify({ type: 'content_block_start', index: 1, content_block: { type: 'tool_use', name: 'publish_content' } })}\n\n`,
          );
          res.write(
            `data: ${JSON.stringify({ type: 'content_block_delta', index: 1, delta: { type: 'input_json_delta', partial_json: '{"title":"上线公告"}' } })}\n\n`,
          );
          res.write(
            `data: ${JSON.stringify({ type: 'message_delta', usage: { output_tokens: 200 } })}\n\n`,
          );
          res.end();
          return;
        }

        if (url.includes(':streamGenerateContent?alt=sse')) {
          res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8' });
          res.write(
            `data: ${JSON.stringify({ candidates: [{ content: { parts: [{ text: 'Gemini ' }] } }] })}\n\n`,
          );
          res.write(
            `data: ${JSON.stringify({ candidates: [{ content: { parts: [{ text: 'SSE流' }] } }], usageMetadata: { promptTokenCount: 2000, candidatesTokenCount: 1000 } })}\n\n`,
          );
          res.end();
          return;
        }

        res.writeHead(404);
        res.end();
      });
    });

    await new Promise<void>((resolve) => mockServer.listen(0, '127.0.0.1', () => resolve()));
    cleanups.push(
      () =>
        new Promise<void>((resolve) => {
          mockServer.close(() => resolve());
        }),
    );
    const addr = mockServer.address() as { port: number };
    const mockBase = `http://127.0.0.1:${addr.port}`;

    const app = await createAppServer({ dataDir: tmpDir, port: 0 });
    cleanups.push(() => app.close());

    const depts = app.repo.listDepartments();
    const oaiPub = app.repo.createAgent({
      name: 'OAI员',
      department_id: 'dept-eng',
      color: '#4A6CF7',
      adapter_type: 'openai_compat',
      config: { baseUrl: mockBase, apiKey: 'test-oai', model: 'gpt-test' },
    });
    const claudePub = app.repo.createAgent({
      name: 'Claude员',
      department_id: 'dept-eng',
      color: '#4A6CF7',
      adapter_type: 'anthropic',
      config: { baseUrl: mockBase, apiKey: 'test-ant', model: 'claude-test' },
    });
    const gemPub = app.repo.createAgent({
      name: 'Gem员',
      department_id: 'dept-eng',
      color: '#4A6CF7',
      adapter_type: 'gemini',
      config: { baseUrl: mockBase, apiKey: 'test-gem', model: 'gemini-test' },
    });

    const baseCtx = {
      department: depts[0],
      allAgents: app.repo.listAgentsInternal(),
      allDepartments: depts,
      recentMessages: [],
      triggerPrompt: 'hello',
      isPeerTurn: false,
      hop: 1,
      maxHops: 4,
    };

    const oaiDeltas: string[] = [];
    const oaiRes = await new OpenAICompatAdapter().runTurn({
      ...baseCtx,
      agent: app.repo.getAgentInternal(oaiPub.id)!,
      onDelta: (d) => oaiDeltas.push(d),
    });
    expect(seenStreamOptions).toBe(true);
    expect(oaiDeltas).toEqual(['你好 ', 'OpenAI流']);
    expect(oaiRes.text).toBe('你好 OpenAI流');
    expect(oaiRes.usageCost).toBeGreaterThan(0);

    const antDeltas: string[] = [];
    const antRes = await new AnthropicAdapter().runTurn({
      ...baseCtx,
      agent: app.repo.getAgentInternal(claudePub.id)!,
      onDelta: (d) => antDeltas.push(d),
    });
    expect(antDeltas).toEqual(['Claude ', 'SSE流']);
    expect(antRes.text).toBe('Claude SSE流');
    expect(antRes.proposedActions[0]?.actionName).toBe('publish_content');
    expect(antRes.usageCost).toBeGreaterThan(0);

    const gemDeltas: string[] = [];
    const gemRes = await new GeminiAdapter().runTurn({
      ...baseCtx,
      agent: app.repo.getAgentInternal(gemPub.id)!,
      onDelta: (d) => gemDeltas.push(d),
    });
    expect(gemDeltas).toEqual(['Gemini ', 'SSE流']);
    expect(gemRes.text).toBe('Gemini SSE流');
    expect(gemRes.usageCost).toBeGreaterThan(0);
  });

  it('tracks pixel office idle motion state and stable overlay digest for power saving', () => {
    const engine = new OfficeAnimEngine();
    const departments = [
      {
        id: 'dept-eng',
        name: '工程部',
        color: '#5B8DEF',
        description: '',
        sort_order: 1,
        floor_zone_order: 1,
        created_at: '2026-01-01T00:00:00Z',
      },
    ];
    const agents = [
      {
        id: 'ag-1',
        name: 'A',
        department_id: 'dept-eng',
        avatar_seed: 'A',
        color: '#5B8DEF',
        role_prompt: '',
        adapter_type: 'mock' as const,
        status: 'idle' as const,
        quota_limit: 10,
        quota_used: 0,
        desk_slot: 0,
        created_at: '2026-01-01T00:00:00Z',
        config_summary: { hasApiKey: false },
      },
    ];
    const layout = computeOfficeLayout(departments, agents);
    engine.syncSnapshot(layout, agents, [], [], { animateNewAgents: false });

    expect(engine.hasActiveMotion()).toBe(false);
    const digestIdle1 = engine.getOverlayDigest();
    engine.step(50, layout);
    expect(engine.getOverlayDigest()).toBe(digestIdle1);

    engine.handleEvent(
      { type: 'agent:status_changed', payload: { agentId: 'ag-1', status: 'thinking' } },
      layout,
      { agents, departments, discussions: [] },
    );
    expect(engine.hasActiveMotion()).toBe(true);
    expect(engine.getOverlayDigest()).not.toBe(digestIdle1);
  });
});
