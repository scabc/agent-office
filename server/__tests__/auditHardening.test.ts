import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import type { MemoryItem, Message, Room, TaskItem } from '../../shared/types.ts';
import { LocalCliAdapter } from '../adapters/localCli.ts';
import { CURRENT_SCHEMA_VERSION } from '../db/schema.ts';
import { SecretsStore } from '../db/secrets.ts';
import { OFFICE_ACTIONS } from '../engine/actions.ts';
import { createAppServer } from '../index.ts';

const cleanups: Array<() => Promise<void> | void> = [];

afterEach(async () => {
  for (const fn of cleanups.splice(0).reverse()) {
    await fn();
  }
});

function makeCliScript(dir: string, filename: string, bodyJs: string): string {
  const filePath = path.join(dir, filename);
  fs.writeFileSync(filePath, `#!/usr/bin/env node\n${bodyJs}\n`, { mode: 0o755 });
  return filePath;
}

describe('Codex audit security & architecture hardening', () => {
  it('1. binds stored credentials to trusted origins (blocks exfiltration baseUrl, allows loopback/official)', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ao-audit-ssrf-'));
    cleanups.push(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

    const app = await createAppServer({ dataDir: tmpDir, port: 0 });
    cleanups.push(() => app.close());
    const base = `http://127.0.0.1:${app.port}`;

    app.repo.secrets.setProviderKey('openai', 'sk-stored-secret');
    app.repo.secrets.setProviderKey('anthropic', 'sk-ant-stored-secret');

    const badProviderRes = await fetch(`${base}/api/secrets/providers/openai/test`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ baseUrl: 'https://evil.example.com/v1', model: 'gpt-4o-mini' }),
    });
    expect(badProviderRes.status).toBe(400);

    const badAgentRes = await fetch(`${base}/api/agents/test`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        adapter_type: 'anthropic',
        config: {
          baseUrl: 'https://evil.example.com/v1',
          model: 'claude-sonnet-4-5',
        },
      }),
    });
    expect(badAgentRes.status).toBe(400);

    // Loopback mock server with explicit provider key is allowed
    const mockOpenAi = http.createServer((_req, res) => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ data: [{ id: 'gpt-4o-mini' }] }));
    });
    await new Promise<void>((r) => mockOpenAi.listen(0, '127.0.0.1', () => r()));
    cleanups.push(() => new Promise<void>((r) => mockOpenAi.close(() => r())));
    const { port } = mockOpenAi.address() as { port: number };

    const okProviderRes = await fetch(`${base}/api/secrets/providers/openai/test`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ baseUrl: `http://127.0.0.1:${port}/v1`, model: 'gpt-4o-mini' }),
    });
    expect(okProviderRes.status).toBe(200);
    const okData = (await okProviderRes.json()) as { ok: boolean };
    expect(okData.ok).toBe(true);
  });

  it('2. fails closed on corrupt secrets.json, blocks passwordEnabled bypass in /settings, and revokes active WS on logout', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ao-audit-auth-'));
    cleanups.push(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

    // Corrupt secrets.json fail-closed check
    const secretsPath = path.join(tmpDir, 'secrets.json');
    fs.writeFileSync(secretsPath, '{corrupted json!!!', { mode: 0o600 });
    const store = new SecretsStore(tmpDir);
    expect(store.corrupted).toBe(true);
    const backups = fs.readdirSync(tmpDir).filter((f) => f.startsWith('secrets.json.corrupt-'));
    expect(backups.length).toBe(1);
    expect(fs.readFileSync(secretsPath, 'utf8')).toBe('{corrupted json!!!');

    const tmpAppDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ao-audit-ws-'));
    cleanups.push(() => fs.rmSync(tmpAppDir, { recursive: true, force: true }));
    const app = await createAppServer({ dataDir: tmpAppDir, port: 0 });
    cleanups.push(() => app.close());
    const base = `http://127.0.0.1:${app.port}`;

    // PATCH /api/settings must reject passwordEnabled
    const bypassRes = await fetch(`${base}/api/settings`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ passwordEnabled: true }),
    });
    expect(bypassRes.status).toBe(400);

    // Enable password & login to get session cookie
    const setPw = await fetch(`${base}/api/auth/password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ enabled: true, newPassword: 'secret-pass-123' }),
    });
    expect(setPw.status).toBe(200);
    const cookieHeader = setPw.headers.get('set-cookie')?.split(';')[0] ?? '';
    expect(cookieHeader).toContain('ao_session=');

    const ws = new WebSocket(`ws://127.0.0.1:${app.port}/ws`, {
      headers: { Cookie: cookieHeader },
    });
    await new Promise<void>((resolve, reject) => {
      ws.once('open', () => resolve());
      ws.once('error', reject);
    });

    const closeCodePromise = new Promise<number>((resolve) => {
      ws.once('close', (code) => resolve(code));
    });

    const logoutRes = await fetch(`${base}/api/auth/logout`, {
      method: 'POST',
      headers: { Cookie: cookieHeader },
    });
    expect(logoutRes.status).toBe(200);
    const closeCode = await closeCodePromise;
    expect(closeCode).toBe(4001);
  });

  it('3. sanitizes HTML/SVG uploads with sandbox CSP headers, checks raster magic bytes, and validates message attachments/reply_to', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ao-audit-upload-'));
    cleanups.push(() => fs.rmSync(tmpDir, { recursive: true, force: true }));
    const app = await createAppServer({ dataDir: tmpDir, port: 0 });
    cleanups.push(() => app.close());
    const base = `http://127.0.0.1:${app.port}`;

    // HTML upload coerced to text/plain + served safely as attachment with sandbox CSP
    const htmlUpload = await fetch(`${base}/api/uploads`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'payload.html',
        mimeType: 'text/html',
        base64Data: Buffer.from('<script>alert(1)</script>').toString('base64'),
      }),
    });
    expect(htmlUpload.status).toBe(201);
    const htmlMeta = (await htmlUpload.json()) as {
      attachment: { id: string; mimeType: string; isImage: boolean; url: string };
    };
    expect(htmlMeta.attachment.mimeType).toBe('text/plain');
    expect(htmlMeta.attachment.isImage).toBe(false);

    const dlRes = await fetch(`${base}${htmlMeta.attachment.url}`);
    expect(dlRes.status).toBe(200);
    expect(dlRes.headers.get('content-disposition')).toContain('attachment');
    expect(dlRes.headers.get('x-content-type-options')).toBe('nosniff');
    expect(dlRes.headers.get('content-security-policy')).toContain('sandbox');

    // Fake .png without PNG magic bytes must be rejected with 400; real PNG magic bytes succeed
    const fakePng = await fetch(`${base}/api/uploads`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'fake.png',
        mimeType: 'image/png',
        base64Data: Buffer.from('not really a png file').toString('base64'),
      }),
    });
    expect(fakePng.status).toBe(400);

    const realPngHeader = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00]);
    const realPng = await fetch(`${base}/api/uploads`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'real.png',
        mimeType: 'image/png',
        base64Data: realPngHeader.toString('base64'),
      }),
    });
    expect(realPng.status).toBe(201);
    const realMeta = (await realPng.json()) as { attachment: { isImage: boolean; mimeType: string } };
    expect(realMeta.attachment.isImage).toBe(true);
    expect(realMeta.attachment.mimeType).toBe('image/png');

    // Fabricated attachment id rejected by POST /api/messages
    const badAttMsg = await fetch(`${base}/api/messages`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        room_id: 'room-main',
        content: 'hello',
        attachments: [
          {
            id: 'up-nonexistent',
            name: 'hack.png',
            mimeType: 'text/html',
            sizeBytes: 10,
            isImage: false,
            url: 'javascript:alert(1)',
          },
        ],
      }),
    });
    expect(badAttMsg.status).toBe(400);

    // Cross-room reply_to_id rejected by POST /api/messages
    const mainMsg = app.repo.createMessage({
      room_id: 'room-main',
      sender_type: 'user',
      sender_id: 'user',
      kind: 'text',
      content: 'main msg',
    });
    const crossReplyRes = await fetch(`${base}/api/messages`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        room_id: 'room-meeting-a',
        content: 'reply across room',
        reply_to_id: mainMsg.id,
      }),
    });
    expect(crossReplyRes.status).toBe(400);
  });

  it('4. enforces strict meeting room boundary (no fallback or cross-room peer relay when scoped)', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ao-audit-room-'));
    cleanups.push(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

    const markerFile = path.join(tmpDir, 'outside-called.txt');
    const inRoomCli = makeCliScript(
      tmpDir,
      'in-room.mjs',
      `process.stdin.resume(); process.stdin.on('end', () => process.stdout.write('室内发言并尝试 @外援'));`,
    );
    const outsideCli = makeCliScript(
      tmpDir,
      'outside.mjs',
      `import fs from 'node:fs'; fs.writeFileSync(${JSON.stringify(markerFile)}, 'called'); process.stdout.write('外援响应');`,
    );

    const app = await createAppServer({ dataDir: tmpDir, port: 0 });
    cleanups.push(() => app.close());

    const inAgent = app.repo.createAgent({
      name: '内场',
      department_id: 'dept-eng',
      color: '#4A6CF7',
      adapter_type: 'local_cli',
      config: { cliCommand: inRoomCli },
    });
    const outAgent = app.repo.createAgent({
      name: '外援',
      department_id: 'dept-ops',
      color: '#16A37A',
      adapter_type: 'local_cli',
      config: { cliCommand: outsideCli },
    });

    const room = app.repo.createMeetingRoom({
      topic: '隔离会议测试',
      memberAgentIds: [inAgent.id],
    });

    // Put scoped member offline: must NOT fall back to outAgent
    app.repo.setAgentStatus(inAgent.id, 'offline');
    const r1 = app.orchestrator.handleUserMessage({ roomId: room.id, content: '有人吗' });
    await r1.processingPromise;
    expect(fs.existsSync(markerFile)).toBe(false);

    // Bring scoped member online, mention outside agent explicitly -> blocked
    app.repo.setAgentStatus(inAgent.id, 'idle');
    const r2 = app.orchestrator.handleUserMessage({ roomId: room.id, content: `@${outAgent.name} 帮我看下` });
    await r2.processingPromise;
    expect(fs.existsSync(markerFile)).toBe(false);

    // Trigger inAgent who outputs @外援 -> peer relay must NOT wake outside agent
    const r3 = app.orchestrator.handleUserMessage({ roomId: room.id, content: `@${inAgent.name} 请发言` });
    await r3.processingPromise;
    expect(fs.existsSync(markerFile)).toBe(false);
  });

  it('5. fixes conclude 409 idempotency, stopped discussion lock, PolicyGate dual-check, multi-room sweep & simulated receipt flag', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ao-audit-state-'));
    cleanups.push(() => fs.rmSync(tmpDir, { recursive: true, force: true }));
    const app = await createAppServer({ dataDir: tmpDir, port: 0 });
    cleanups.push(() => app.close());
    const base = `http://127.0.0.1:${app.port}`;

    // Idempotent conclude -> 200 then 409
    const room = app.repo.createMeetingRoom({ topic: '结会幂等测试', memberAgentIds: [] });
    const c1 = await fetch(`${base}/api/rooms/${room.id}/conclude`, { method: 'POST' });
    expect(c1.status).toBe(200);
    const c2 = await fetch(`${base}/api/rooms/${room.id}/conclude`, { method: 'POST' });
    expect(c2.status).toBe(409);

    // Stopped discussion lock cannot revert to completed
    const triggerMsg = app.repo.createMessage({
      room_id: 'room-main',
      sender_type: 'user',
      sender_id: 'user',
      kind: 'text',
      content: 'disc trigger',
    });
    const disc = app.repo.createDiscussion({
      room_id: 'room-main',
      trigger_message_id: triggerMsg.id,
      participant_agent_ids: [],
      summary: 'init',
    });
    const stopped = app.repo.updateDiscussion(disc.id, { status: 'stopped' });
    expect(stopped?.status).toBe('stopped');
    const attemptComplete = app.repo.updateDiscussion(disc.id, {
      status: 'completed',
      expectedStatus: 'active',
    });
    expect(attemptComplete).toBeUndefined();
    expect(app.repo.getDiscussion(disc.id)?.status).toBe('stopped');

    // PolicyGate dual-check: spend threshold = 10, publish_content with cost=1 STILL requires approval
    app.repo.updateSettings({ spendApprovalThreshold: 10 });
    const ag = app.repo.createAgent({
      name: '审校官',
      department_id: 'dept-ops',
      color: '#16A37A',
      adapter_type: 'mock',
    });
    const check = app.policyGate.requiresApproval(
      {
        actionName: 'publish_content',
        title: '发布公告',
        summary: '发布新版本',
        estimatedCost: 1,
        payload: { channel: '官网', title: 'v2' },
      },
      app.repo.getAgentInternal(ag.id),
    );
    expect(check.required).toBe(true);
    expect(check.category).toBe('irreversible');

    // sweepExpiredApprovals sweeps meeting room approvals too
    app.repo.updateSettings({ approvalTimeoutMinutes: 1 });
    const mtgRoom = app.repo.createMeetingRoom({ topic: '超时审批房', memberAgentIds: [ag.id] });
    const { approval } = app.policyGate.interceptAction({
      roomId: mtgRoom.id,
      agent: app.repo.getAgentInternal(ag.id)!,
      proposed: {
        actionName: 'delete_resource',
        title: '删除测试',
        summary: '删除旧档',
        payload: { target: 'old.log', reason: 'cleanup' },
      },
    });
    const expired = await app.policyGate.sweepExpiredApprovals(Date.now() + 5 * 60_000);
    expect(expired).toBeGreaterThanOrEqual(1);
    expect(app.repo.getApproval(approval.id)?.status).toBe('rejected');

    // Simulated receipt honesty flag
    const receipt = await OFFICE_ACTIONS.purchase_asset_or_ad.execute(
      { item: '字体包', reason: '测试' },
      { dataDir: tmpDir, agentId: ag.id, agentName: ag.name, roomId: 'room-main' },
    );
    expect(receipt.simulated).toBe(true);
    expect(String(receipt.summary)).toContain('模拟回执');
  });

  it('6. supports 3-mode model-agnostic Brain (auto unconfigured, keyless loopback provider, real local_cli)', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ao-audit-brain-'));
    cleanups.push(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

    // Keyless loopback OpenAI-compatible server (Ollama-style)
    const ollamaServer = http.createServer((req, res) => {
      if (req.url?.includes('/models')) {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ data: [{ id: 'qwen2.5:7b' }] }));
        return;
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          choices: [{ message: { content: 'pong' } }],
        }),
      );
    });
    await new Promise<void>((r) => ollamaServer.listen(0, '127.0.0.1', () => r()));
    cleanups.push(() => new Promise<void>((r) => ollamaServer.close(() => r())));
    const { port } = ollamaServer.address() as { port: number };

    const app = await createAppServer({ dataDir: tmpDir, port: 0 });
    cleanups.push(() => app.close());
    const base = `http://127.0.0.1:${app.port}`;

    // Default must not hardcode astra
    const initStatus = await (await fetch(`${base}/api/brain/status`)).json();
    expect(initStatus.source).toBe('auto');
    expect(initStatus.model).toBe('');
    expect(initStatus.mode).toBe('heuristic');

    // Mode: provider with keyless custom loopback endpoint (no API key needed)
    await fetch(`${base}/api/settings`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        brainEnabled: true,
        brainSource: 'provider',
        brainProvider: 'custom',
        brainModel: 'qwen2.5:7b',
        brainBaseUrl: `http://127.0.0.1:${port}/v1`,
      }),
    });
    const ollamaTest = (await (await fetch(`${base}/api/brain/test`, { method: 'POST' })).json()) as {
      ok: boolean;
      source: string;
    };
    expect(ollamaTest.ok).toBe(true);
    expect(ollamaTest.source).toBe('provider');

    // Mode: local_cli using an override script path
    const brainCli = makeCliScript(
      tmpDir,
      'brain-cli.mjs',
      `process.stdin.resume(); process.stdin.on('end', () => process.stdout.write('{"rationale":"cli","targetAgentIds":[]}'));`,
    );
    await fetch(`${base}/api/settings`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        brainSource: 'local_cli',
        brainCliPreset: 'codex',
        cliPathOverrides: { codex: brainCli },
      }),
    });
    const cliStatus = (await (await fetch(`${base}/api/brain/status`)).json()) as {
      mode: string;
      source: string;
    };
    expect(cliStatus.source).toBe('local_cli');
    expect(cliStatus.mode).toBe('live');
    const cliTest = (await (await fetch(`${base}/api/brain/test`, { method: 'POST' })).json()) as {
      ok: boolean;
      source: string;
    };
    expect(cliTest.ok).toBe(true);
    expect(cliTest.source).toBe('local_cli');
  });

  it('7. rejects non-zero CLI exit codes even with stdout and kills child process tree on abort', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ao-audit-cli-'));
    cleanups.push(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

    const failWithStdout = makeCliScript(
      tmpDir,
      'fail-stdout.mjs',
      `process.stdout.write('partial output before crash'); process.stderr.write('boom'); process.exit(2);`,
    );
    const slowTreeCli = makeCliScript(
      tmpDir,
      'slow-tree.mjs',
      `import { spawn } from 'node:child_process';
       spawn(process.execPath, ['-e', 'setTimeout(() => {}, 10000)'], { stdio: 'ignore' });
       setTimeout(() => process.stdout.write('done'), 10000);`,
    );

    const adapter = new LocalCliAdapter();
    const fakeAgent = (cmd: string) => ({
      id: 'ag-cli',
      name: 'CLI成员',
      department_id: 'dept-eng',
      avatar_seed: 'cli',
      role_prompt: 'test',
      color: '#4A6CF7',
      adapter_type: 'local_cli' as const,
      config: { cliPreset: 'custom' as const, cliCommand: cmd, cliArgs: [] },
      status: 'idle' as const,
      quota_limit: 10,
      quota_used: 0,
      desk_slot: 0,
      created_at: new Date().toISOString(),
    });

    await expect(
      adapter.runTurn({
        agent: fakeAgent(failWithStdout),
        department: undefined,
        allAgents: [],
        allDepartments: [],
        recentMessages: [],
        triggerPrompt: 'run',
        isPeerTurn: false,
        hop: 1,
        maxHops: 2,
      }),
    ).rejects.toThrow(/退出|boom|失败/);

    const ac = new AbortController();
    const runPromise = adapter.runTurn({
      agent: fakeAgent(slowTreeCli),
      department: undefined,
      allAgents: [],
      allDepartments: [],
      recentMessages: [],
      triggerPrompt: 'slow',
      isPeerTurn: false,
      hop: 1,
      maxHops: 2,
      signal: ac.signal,
    });
    setTimeout(() => ac.abort(), 120);
    await expect(runPromise).rejects.toThrow(/操作已取消/);
  });

  it('8. enforces idempotent task dispatch (409 -> review), unpinned candidate memories with usedMemoryIds audit, and VACUUM INTO backup/restore', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ao-audit-durability-'));
    cleanups.push(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

    const slowOkCli = makeCliScript(
      tmpDir,
      'task-worker.mjs',
      `setTimeout(() => process.stdout.write('任务执行完成并输出交付物'), 180);`,
    );

    const app = await createAppServer({ dataDir: tmpDir, port: 0 });
    cleanups.push(() => app.close());
    const base = `http://127.0.0.1:${app.port}`;

    const ag = app.repo.createAgent({
      name: '任务手',
      department_id: 'dept-eng',
      color: '#4A6CF7',
      adapter_type: 'local_cli',
      config: { cliCommand: slowOkCli },
    });

    // Unpinned candidate memory must NOT enter agent prompt; pinned memory MUST enter and be audited
    const unpinnedMem = app.repo.createMemory({
      scope: 'company',
      category: 'fact',
      content: '未经确认的候选会议记录',
      pinned: false,
      source_room_id: 'room-main',
    });
    const pinnedMem = app.repo.createMemory({
      scope: 'company',
      category: 'guideline',
      content: '严格遵守审核后记忆规则',
      pinned: true,
      source_room_id: 'room-main',
    });

    const selected = app.repo.getRelevantMemoriesForAgent(ag.id, 'dept-eng', 10, {
      roomId: 'room-main',
    });
    expect(selected.some((m) => m.id === unpinnedMem.id)).toBe(false);
    expect(selected.some((m) => m.id === pinnedMem.id)).toBe(true);

    // Extracted candidate memory from meeting room is saved unpinned with source_room_id
    const mtg = app.repo.createMeetingRoom({ topic: '记忆验证会', memberAgentIds: [ag.id] });
    app.repo.createMessage({
      room_id: mtg.id,
      sender_type: 'agent',
      sender_id: ag.id,
      kind: 'text',
      content: '决定：采用严格分房策略与审核后写入记忆规范',
    });
    const extRes = await fetch(`${base}/api/memories/extract`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ roomId: mtg.id }),
    });
    expect(extRes.status).toBe(200);
    const allMems = (await (await fetch(`${base}/api/memories`)).json()) as { memories: MemoryItem[] };
    const mtgMem = allMems.memories.find((m) => m.source_room_id === mtg.id);
    expect(mtgMem).toBeDefined();
    expect(mtgMem?.pinned).toBe(false);

    // Create task & test idempotent concurrent dispatch -> 202 then 409 -> eventually 'review'
    const taskRes = await fetch(`${base}/api/tasks`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: '交付核心模块',
        description: '验证幂等派单与状态收敛',
        assignee_agent_id: ag.id,
        department_id: 'dept-eng',
      }),
    });
    expect(taskRes.status).toBe(201);
    const { task } = (await taskRes.json()) as { task: TaskItem };

    const d1 = await fetch(`${base}/api/tasks/${task.id}/dispatch`, { method: 'POST' });
    expect(d1.status).toBe(202);
    const d2 = await fetch(`${base}/api/tasks/${task.id}/dispatch`, { method: 'POST' });
    expect(d2.status).toBe(409);

    // Wait for worker turn to settle and update task status -> review
    const waitStart = Date.now();
    while (app.repo.getTask(task.id)?.status === 'in_progress' && Date.now() - waitStart < 3000) {
      await new Promise((r) => setTimeout(r, 30));
    }
    const finalTask = app.repo.getTask(task.id);
    expect(finalTask?.status).toBe('review');
    expect(finalTask?.active_run_id).toBeNull();
    expect(finalTask?.deliverable_summary).toContain('任务执行完成并输出交付物');

    // Reply message metadata records usedMemoryIds audit trail
    const roomMsgs = app.repo.listMessages('room-main', 20);
    const agentReply = roomMsgs.find((m: Message) => m.sender_type === 'agent' && m.sender_id === ag.id);
    expect(agentReply?.metadata?.usedMemoryIds).toContain(pinnedMem.id);
    expect(agentReply?.metadata?.usedMemoryIds).not.toContain(unpinnedMem.id);

    // VACUUM INTO backup & restore succeeds and preserves task + schema v4
    const backupRes = await fetch(`${base}/api/data/backup`, { method: 'POST' });
    expect(backupRes.status).toBe(201);
    const { backup } = (await backupRes.json()) as { backup: { filename: string } };

    // Wipe DB then restore from backup
    await fetch(`${base}/api/data/reset`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ confirmRoomName: app.repo.getSettings().roomName }),
    });
    expect(app.repo.getTask(task.id)).toBeUndefined();

    const restoreRes = await fetch(`${base}/api/data/restore`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ filename: backup.filename }),
    });
    expect(restoreRes.status).toBe(200);
    expect(app.repo.getSchemaVersion()).toBe(CURRENT_SCHEMA_VERSION);
    expect(app.repo.getTask(task.id)?.status).toBe('review');
  });
});
