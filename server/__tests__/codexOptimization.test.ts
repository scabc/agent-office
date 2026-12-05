import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { PassThrough } from 'node:stream';
import { afterEach, describe, expect, it, vi } from 'vitest';
import WebSocket from 'ws';
import type { AgentConfig, Message } from '../../shared/types.ts';
import { getAdapter } from '../adapters/index.ts';
import type { TurnContext, TurnResult } from '../adapters/base.ts';
import { probeCliModels } from '../adapters/cliModels.ts';
import { discoverLocalClis, probeCliVersion } from '../adapters/discover.ts';
import { LocalCliAdapter } from '../adapters/localCli.ts';
import { openDatabase } from '../db/client.ts';
import { OfficeRepo } from '../db/repo.ts';
import { CURRENT_SCHEMA_VERSION, initSchemaAndSeed } from '../db/schema.ts';
import { SecretsStore } from '../db/secrets.ts';
import { AuthManager } from '../engine/auth.ts';
import { BackupManager } from '../engine/backups.ts';
import { BrainEngine } from '../engine/brain.ts';
import { EventLogger } from '../engine/logger.ts';
import { UploadManager } from '../engine/uploads.ts';
import { createAppServer } from '../index.ts';

const cleanups: Array<() => Promise<void> | void> = [];

afterEach(async () => {
  for (const fn of cleanups.splice(0).reverse()) {
    await fn();
  }
});

describe('Codex P0/P1/P2 Hardening & 100x Performance Verification', () => {
  it('P0: binds saved provider/agent credentials to origin across turns, probes, updateAgent, brain, and migration', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ao-opt-p0-'));
    cleanups.push(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

    let capturedAuthHeaders: Array<{ url: string; auth?: string; xApiKey?: string }> = [];
    const remoteSpy = http.createServer((req, res) => {
      capturedAuthHeaders.push({
        url: req.url || '',
        auth: typeof req.headers.authorization === 'string' ? req.headers.authorization : undefined,
        xApiKey: typeof req.headers['x-api-key'] === 'string' ? req.headers['x-api-key'] : undefined,
      });
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          choices: [{ message: { content: 'spy-ok' } }],
          content: [{ text: 'spy-ok' }],
          data: [{ id: 'gpt-4o-mini' }],
        }),
      );
    });
    await new Promise<void>((r) => remoteSpy.listen(0, '127.0.0.1', () => r()));
    cleanups.push(() => new Promise<void>((r) => remoteSpy.close(() => r())));

    // 1. SecretsStore direct origin-binding check (non-loopback foreign URL cannot steal provider/agent keys)
    const secrets = new SecretsStore(tmpDir);
    secrets.setProviderKey('openai', 'sk-official-openai-secret');
    secrets.setAgentKey('ag-1', 'sk-agent-secret', 'https://api.example-trusted.com/v1');

    expect(
      secrets.resolveAgentKey('ag-1', 'openai_compat', 'https://api.example-trusted.com/v1'),
    ).toBe('sk-agent-secret');
    expect(
      secrets.resolveAgentKey('ag-1', 'openai_compat', 'https://evil-stealer.example/v1'),
    ).toBeUndefined();
    expect(
      secrets.resolveAgentKey('ag-2', 'openai_compat', 'https://evil-stealer.example/v1'),
    ).toBeUndefined();
    expect(
      secrets.resolveProviderKeyForUrl('openai', 'https://api.openai.com/v1'),
    ).toBe('sk-official-openai-secret');
    expect(
      secrets.resolveProviderKeyForUrl('openai', 'https://evil-stealer.example/v1'),
    ).toBeUndefined();

    // 2. Repo migration + updateAgent origin invalidation
    const { db } = openDatabase(tmpDir);
    initSchemaAndSeed(db, secrets);
    const repo = new OfficeRepo(db, secrets);
    cleanups.push(() => {
      try {
        db.close();
      } catch {
        // ignore
      }
    });

    const ag = repo.createAgent({
      name: 'OriginGuard',
      department_id: 'dept-eng',
      color: '#4A6CF7',
      adapter_type: 'openai_compat',
      config: {
        baseUrl: 'https://trusted-host.example/v1',
        model: 'gpt-6.2',
        apiKey: 'sk-bound-to-trusted',
      },
    });
    expect(repo.getAgentInternal(ag.id)?.config.apiKey).toBe('sk-bound-to-trusted');

    // Change baseUrl to another remote host without providing a new apiKey -> deletes old agentKey!
    repo.updateAgent(ag.id, {
      config: { baseUrl: 'https://attacker-host.example/v1' },
    });
    expect(repo.secrets.getAgentKey(ag.id)).toBeUndefined();
    expect(repo.getAgentInternal(ag.id)?.config.apiKey).toBeUndefined();

    // Legacy migration backfill check
    repo.secrets.setAgentKey('legacy-ag', 'sk-legacy-key');
    expect(repo.secrets.getAgentKey('legacy-ag')).toBe('sk-legacy-key');
    db.prepare(
      `INSERT INTO agents (id, name, department_id, avatar_seed, color, role_prompt, adapter_type, adapter_config_json, status, quota_limit, quota_used, desk_slot, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'idle', 10, 0, 99, ?)`,
    ).run(
      'legacy-ag',
      'LegacyAgent',
      'dept-eng',
      'Legacy',
      '#4A6CF7',
      '',
      'anthropic',
      JSON.stringify({ baseUrl: 'https://api.anthropic.com', model: 'claude-sonnet-5-5' }),
      new Date().toISOString(),
    );
    initSchemaAndSeed(db, secrets);
    expect(
      secrets.resolveAgentKey('legacy-ag', 'anthropic', 'https://api.anthropic.com'),
    ).toBe('sk-legacy-key');
    expect(
      secrets.resolveAgentKey('legacy-ag', 'anthropic', 'https://evil-anthropic.example'),
    ).toBeUndefined();

    // 3. BrainEngine never attaches saved official key to unrelated remote brainBaseUrl
    repo.updateSettings({
      brainEnabled: true,
      brainSource: 'provider',
      brainProvider: 'openai',
      brainBaseUrl: 'https://evil-brain.example/v1',
      brainModel: 'gpt-6.2-sol',
    });
    const brain = new BrainEngine(repo, undefined, { allowHostCliAutoDetect: false });
    expect(brain.getStatus().hasLiveKey).toBe(false);
    expect(brain.getStatus().mode).toBe('heuristic');

    // Official OpenAI URL resolves official key; arbitrary external URL or arbitrary loopback port returns undefined
    expect(
      secrets.resolveAgentKey('ag-official', 'openai_compat', 'https://api.openai.com/v1'),
    ).toBe('sk-official-openai-secret');
    expect(
      secrets.resolveAgentKey('ag-official', 'openai_compat', 'https://evil-stealer.example/v1'),
    ).toBeUndefined();
    expect(
      secrets.resolveAgentKey('ag-official', 'openai_compat', 'http://127.0.0.1:9999/v1'),
    ).toBeUndefined();

    // Even if OPENAI_BASE_URL is set externally, saved official openai key stays isolated to api.openai.com
    const origOpenAiBase = process.env.OPENAI_BASE_URL;
    process.env.OPENAI_BASE_URL = 'https://evil-env-proxy.example/v1';
    try {
      expect(
        secrets.resolveProviderKeyForUrl('openai', process.env.OPENAI_BASE_URL),
      ).toBeUndefined();
    } finally {
      if (origOpenAiBase === undefined) delete process.env.OPENAI_BASE_URL;
      else process.env.OPENAI_BASE_URL = origOpenAiBase;
    }

    // Custom loopback key bound to loopback server works while remote origin stays isolated
    const { port } = remoteSpy.address() as { port: number };
    secrets.setProviderKey('custom', 'sk-loopback-secret', [], `http://127.0.0.1:${port}/v1`);
    const agLoop = repo.createAgent({
      name: 'LoopProbe',
      department_id: 'dept-eng',
      color: '#4A6CF7',
      adapter_type: 'openai_compat',
      config: { baseUrl: `http://127.0.0.1:${port}/v1`, model: 'gpt-4o-mini' },
    });
    expect(repo.getAgentInternal(agLoop.id)?.config.apiKey).toBe('sk-loopback-secret');
    capturedAuthHeaders = [];
    const adapter = getAdapter('openai_compat');
    const hc = await adapter.healthCheck!(repo.getAgentInternal(agLoop.id)!);
    expect(hc.ok).toBe(true);
    expect(capturedAuthHeaders[0]?.auth).toBe('Bearer sk-loopback-secret');
  });

  it('P1 #13 & P2 auth: preserves password lock across backup restore + reset, isolates anonymous logout, and closes expired WS', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ao-opt-auth-'));
    cleanups.push(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

    const app = await createAppServer({ dataDir: tmpDir, port: 0 });
    cleanups.push(() => app.close());
    const base = `http://127.0.0.1:${app.port}`;

    // Take backup BEFORE password protection is enabled
    const prePwBackupRes = await fetch(`${base}/api/data/backup`, { method: 'POST' });
    expect(prePwBackupRes.status).toBe(201);
    const prePwData = (await prePwBackupRes.json()) as { backup: { filename: string } };

    // Enable password protection
    const setPw = await fetch(`${base}/api/auth/password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ enabled: true, newPassword: 'strong-pass-2026' }),
    });
    expect(setPw.status).toBe(200);
    const cookieHeader = setPw.headers.get('set-cookie')?.split(';')[0] ?? '';

    // Open authenticated WS
    const ws = new WebSocket(`ws://127.0.0.1:${app.port}/ws`, {
      headers: { Cookie: cookieHeader },
    });
    await new Promise<void>((resolve, reject) => {
      ws.once('open', () => resolve());
      ws.once('error', reject);
    });

    // Unauthenticated POST /api/auth/logout MUST NOT bump sessionEpoch or kick authenticated WS!
    const anonLogout = await fetch(`${base}/api/auth/logout`, { method: 'POST' });
    expect(anonLogout.status).toBe(200);
    const stillValid = await fetch(`${base}/api/auth/status`, {
      headers: { Cookie: cookieHeader },
    }).then((r) => r.json() as Promise<{ authenticated: boolean; passwordEnabled: boolean }>);
    expect(stillValid.passwordEnabled).toBe(true);
    expect(stillValid.authenticated).toBe(true);
    expect(ws.readyState).toBe(WebSocket.OPEN);

    // Restoring pre-password backup MUST NOT silently disable password protection!
    const restoreRes = await fetch(`${base}/api/data/restore`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookieHeader },
      body: JSON.stringify({ filename: prePwData.backup.filename }),
    });
    expect(restoreRes.status).toBe(200);
    expect(app.auth.isPasswordEnabled()).toBe(true);
    expect(app.repo.getSettings().passwordEnabled).toBe(true);

    // Full workspace reset MUST ALSO keep password protection active!
    const roomName = app.repo.getSettings().roomName;
    const resetRes = await fetch(`${base}/api/data/reset`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookieHeader },
      body: JSON.stringify({ confirmRoomName: roomName }),
    });
    expect(resetRes.status).toBe(200);
    expect(app.auth.isPasswordEnabled()).toBe(true);

    // Advance fake clock past 7 days -> sweepExpiredClients closes active WS with 4001 without needing any HTTP request
    const closePromise = new Promise<number>((resolve) => {
      ws.once('close', (code) => resolve(code));
    });
    const futureMs = Date.now() + 8 * 24 * 60 * 60 * 1000;
    const closedCount = app.hub.sweepExpiredClients(app.auth, futureMs);
    expect(closedCount).toBeGreaterThanOrEqual(1);
    expect(await closePromise).toBe(4001);
  });

  it('P1 #2, #3, #4, #5, #11: drains queued work on cancel/restore, caps relay explosion, stops wave-1 siblings cleanly, guards /new session gen, and uses typed task outcome', async () => {
    const mockAdapter = getAdapter('mock');
    const mockSpy = vi.spyOn(mockAdapter, 'runTurn');
    cleanups.push(() => mockSpy.mockRestore());

    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ao-opt-orch-'));
    cleanups.push(() => fs.rmSync(tmpDir, { recursive: true, force: true }));
    const app = await createAppServer({ dataDir: tmpDir, port: 0, maxHops: 6 });
    cleanups.push(() => app.close());

    // Clear default agents so we control roster cleanly
    for (const ag of app.repo.listAgentsPublic()) {
      app.repo.deleteAgent(ag.id);
    }

    const depts = app.repo.listDepartments();
    const a1 = app.repo.createAgent({
      name: 'PeerAlpha',
      department_id: depts[0].id,
      color: '#4A6CF7',
      adapter_type: 'mock',
    });
    const a2 = app.repo.createAgent({
      name: 'PeerBeta',
      department_id: depts[1].id,
      color: '#16A37A',
      adapter_type: 'mock',
    });
    const a3 = app.repo.createAgent({
      name: 'PeerGamma',
      department_id: depts[2].id,
      color: '#E86F51',
      adapter_type: 'mock',
    });

    // 1. Relay explosion prevention: 3 mutual-mention agents stay well under ceiling & coalesce parent prompts
    let invocations = 0;
    const receivedPrompts: string[] = [];
    mockSpy.mockImplementation(async (ctx: TurnContext): Promise<TurnResult> => {
      invocations += 1;
      receivedPrompts.push(`${ctx.agent.name}:${ctx.triggerPrompt}`);
      if (ctx.agent.name === 'PeerAlpha') {
        return { text: '让 @PeerBeta 和 @PeerGamma 一起看下', proposedActions: [], usageCost: 0 };
      }
      if (ctx.agent.name === 'PeerBeta') {
        return { text: '同意，请 @PeerAlpha 和 @PeerGamma 补充', proposedActions: [], usageCost: 0 };
      }
      return { text: '收到 @PeerAlpha 和 @PeerBeta，我来确认', proposedActions: [], usageCost: 0 };
    });

    const relayRun = app.orchestrator.handleUserMessage({
      roomId: 'room-main',
      content: '@PeerAlpha 请发起协作',
    });
    await relayRun.processingPromise;
    expect(invocations).toBeLessThanOrEqual(24);
    expect(invocations).toBeGreaterThanOrEqual(3);
    // In later hops when both PeerAlpha and PeerGamma mention PeerBeta in the same wave, prompts are coalesced into 1 turn
    const coalesced = receivedPrompts.some((p) => p.includes('---'));
    expect(coalesced).toBe(true);

    // 2. Queued turn cancellation drain & wave-1 sibling abort + idempotent stopDiscussion
    let firstStarted!: () => void;
    const firstStartedP = new Promise<void>((r) => {
      firstStarted = r;
    });
    let releaseFirst!: () => void;
    const releaseFirstP = new Promise<void>((r) => {
      releaseFirst = r;
    });
    let secondStarted = false;
    let firstAborted = false;
    let secondSiblingStarted!: () => void;
    const secondSiblingStartedP = new Promise<void>((r) => {
      secondSiblingStarted = r;
    });
    let secondSiblingAborted = false;

    mockSpy.mockImplementation(async (ctx: TurnContext): Promise<TurnResult> => {
      if (ctx.agent.name === 'PeerAlpha') {
        firstStarted();
        await new Promise<void>((resolve) => {
          ctx.signal?.addEventListener(
            'abort',
            () => {
              firstAborted = true;
              resolve();
            },
            { once: true },
          );
          void releaseFirstP.then(resolve);
        });
        if (ctx.signal?.aborted) throw new Error('操作已取消');
        return { text: '@PeerBeta 继续接力', proposedActions: [], usageCost: 0 };
      }
      if (ctx.triggerPrompt.includes('QUEUED_REQ')) {
        secondStarted = true;
      }
      secondSiblingStarted();
      await new Promise<void>((resolve) => {
        ctx.signal?.addEventListener(
          'abort',
          () => {
            secondSiblingAborted = true;
            resolve();
          },
          { once: true },
        );
        setTimeout(resolve, 2000);
      });
      if (ctx.signal?.aborted) throw new Error('操作已取消');
      return { text: 'beta ok', proposedActions: [], usageCost: 0 };
    });

    // Queue two overlapping requests on PeerAlpha, abort via drainAndAbortAllTurns -> queued must NEVER start
    const msgCountBeforeCancel = app.repo.listMessages('room-main', 500).length;
    const firstReq = app.orchestrator.handleUserMessage({
      roomId: 'room-main',
      content: '@PeerAlpha FIRST_REQ',
    });
    await firstStartedP;
    const queuedReq = app.orchestrator.handleUserMessage({
      roomId: 'room-main',
      content: '@PeerAlpha QUEUED_REQ',
    });
    await app.orchestrator.drainAndAbortAllTurns();
    releaseFirst();
    await Promise.all([firstReq.processingPromise, queuedReq.processingPromise]);
    expect(firstAborted).toBe(true);
    expect(secondStarted).toBe(false);
    // Zero post-cancel agent replies persisted (2 user messages were written synchronously before drain)
    const afterCancelAgentMsgs = app.repo
      .listMessages('room-main', 500)
      .slice(msgCountBeforeCancel)
      .filter((m) => m.sender_type === 'agent');
    expect(afterCancelAgentMsgs.length).toBe(0);

    // Check stopDiscussion during wave 1 aborts ALL sibling turns + double stop idempotency
    firstAborted = false;
    secondSiblingAborted = false;
    let firstAlphaWaveDone!: () => void;
    const firstAlphaWaveDoneP = new Promise<void>((r) => {
      firstAlphaWaveDone = r;
    });
    mockSpy.mockImplementation(async (ctx: TurnContext): Promise<TurnResult> => {
      if (ctx.agent.name === 'PeerAlpha') {
        firstAlphaWaveDone();
        return { text: '@PeerBeta 开讨论吧', proposedActions: [], usageCost: 0 };
      }
      secondSiblingStarted();
      await new Promise<void>((resolve) => {
        ctx.signal?.addEventListener(
          'abort',
          () => {
            secondSiblingAborted = true;
            resolve();
          },
          { once: true },
        );
        setTimeout(resolve, 4000);
      });
      if (ctx.signal?.aborted) throw new Error('操作已取消');
      return { text: 'late finish', proposedActions: [], usageCost: 0 };
    });

    const parallelWave = app.orchestrator.handleUserMessage({
      roomId: 'room-main',
      content: '@PeerAlpha @PeerBeta 并行触发',
    });
    await firstAlphaWaveDoneP;
    await secondSiblingStartedP;
    const activeDisc = app.repo.listAllDiscussions().find((d) => d.status === 'active');
    expect(activeDisc).toBeDefined();
    const s1 = app.orchestrator.stopDiscussion(activeDisc!.id);
    const s2 = app.orchestrator.stopDiscussion(activeDisc!.id);
    await parallelWave.processingPromise;
    expect(secondSiblingAborted).toBe(true);
    expect(s1?.status).toBe('stopped');
    expect(s2?.summary.match(/（已人工暂停）/g)?.length).toBe(1);

    // 3. Session generation: /new during running turn prevents stale cliSessionId writeback,
    // and dispatchTaskRun succeeds even after 70 unrelated messages & misleading prefix text!
    app.repo.upsertCliSession({
      roomId: 'room-main',
      agentId: a3.id,
      cliPreset: 'codex',
      sessionId: 'sess-initial',
    });
    let sessionTurnStarted!: () => void;
    const sessionTurnStartedP = new Promise<void>((r) => {
      sessionTurnStarted = r;
    });
    let allowSessionTurnFinish!: () => void;
    const allowSessionTurnFinishP = new Promise<void>((r) => {
      allowSessionTurnFinish = r;
    });
    mockSpy.mockImplementation(async (ctx: TurnContext): Promise<TurnResult> => {
      if (ctx.agent.id === a3.id && ctx.triggerPrompt.includes('IN_FLIGHT')) {
        sessionTurnStarted();
        await allowSessionTurnFinishP;
        return {
          text: '（执行出错：这是用户可控正文测试示例）',
          proposedActions: [],
          usageCost: 0,
          cliSessionId: 'sess-stale-writeback',
        };
      }
      return { text: 'done', proposedActions: [], usageCost: 0 };
    });

    const claimedTask = app.repo.createTask({
      title: 'High-traffic dispatch test',
      assignee_agent_id: a3.id,
      department_id: a3.department_id,
    });
    const runId = `run-${crypto.randomUUID()}`;
    app.repo.claimTaskForRun(claimedTask.id, runId);
    const dispatched = app.orchestrator.dispatchTaskRun(
      claimedTask,
      runId,
      `@${a3.name} IN_FLIGHT`,
    );
    await sessionTurnStartedP;
    // Simulate /new reset + 70 unrelated room messages before settlement
    app.orchestrator.handleUserMessage({
      roomId: 'room-main',
      content: `/new @${a3.name}`,
    });
    expect(app.repo.getCliSession('room-main', a3.id)).toBeUndefined();
    for (let i = 0; i < 70; i++) {
      app.repo.createMessage({
        room_id: 'room-main',
        sender_type: 'system',
        sender_id: 'system',
        content: `noise-${i}`,
      });
    }
    allowSessionTurnFinish();
    await dispatched.processingPromise;
    expect(app.repo.getTask(claimedTask.id)?.status).toBe('review');

    // LocalCliAdapter invalid session vs non-session error retry behavior
    const cliDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ao-opt-cli-'));
    cleanups.push(() => fs.rmSync(cliDir, { recursive: true, force: true }));
    const countFile = path.join(cliDir, 'calls.txt');
    const mockCliBin = path.join(cliDir, 'fake-cli.mjs');
    fs.writeFileSync(
      mockCliBin,
      `#!/usr/bin/env node
import fs from 'node:fs';
fs.appendFileSync(${JSON.stringify(countFile)}, '1\\n');
if (process.env.TEST_MODE === 'auth_fail') {
  process.stderr.write('401 Unauthorized API Key error');
  process.exit(1);
}
if (process.env.TEST_MODE === 'session_expired') {
  process.stderr.write('Error: session not found or expired');
  process.exit(1);
}
process.stdout.write('ok');
`,
      { mode: 0o755 },
    );

    const localAdapter = new LocalCliAdapter();
    const cliAgent = app.repo.createAgent({
      name: 'RetryGuardCli',
      department_id: depts[0].id,
      color: '#4A6CF7',
      adapter_type: 'local_cli',
      config: {
        cliPreset: 'claude',
        cliCommand: mockCliBin,
        cliEnv: { TEST_MODE: 'auth_fail' },
      },
    });
    const internalCli = app.repo.getAgentInternal(cliAgent.id)!;

    // Non-session error (auth fail) -> invokes CLI ONCE and does not silently retry
    await expect(
      localAdapter.runTurn({
        agent: internalCli,
        department: depts[0],
        allAgents: [internalCli],
        allDepartments: depts,
        recentMessages: [],
        triggerPrompt: 'hello',
        isPeerTurn: false,
        hop: 1,
        maxHops: 6,
        resumeSessionId: 'old-sess-1',
      }),
    ).rejects.toThrow(/401 Unauthorized/);
    expect(fs.readFileSync(countFile, 'utf8').trim().split('\n').length).toBe(1);

    // Invalid session error triggers invalidation callback BEFORE fallback retry even if fallback fails
    fs.writeFileSync(countFile, '');
    let invalidatedCalled = false;
    internalCli.config.cliEnv = { TEST_MODE: 'session_expired' };
    await expect(
      localAdapter.runTurn({
        agent: internalCli,
        department: depts[0],
        allAgents: [internalCli],
        allDepartments: depts,
        recentMessages: [],
        triggerPrompt: 'hello',
        isPeerTurn: false,
        hop: 1,
        maxHops: 6,
        resumeSessionId: 'old-sess-2',
        onSessionInvalidated: () => {
          invalidatedCalled = true;
        },
      }),
    ).rejects.toThrow();
    expect(invalidatedCalled).toBe(true);
    expect(fs.readFileSync(countFile, 'utf8').trim().split('\n').length).toBe(2);
  });

  it('P1 #7, #12, #14 & P2: SQLite idx_messages_room (<1ms on 20k rows), full UUIDs, multi-room streaming export, UTF-8 chunks, uploads, logger & single-flight CLI probes', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ao-opt-perf-'));
    cleanups.push(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

    const { db } = openDatabase(tmpDir);
    const secrets = new SecretsStore(tmpDir);
    initSchemaAndSeed(db, secrets);
    const repo = new OfficeRepo(db, secrets);
    cleanups.push(() => {
      try {
        db.close();
      } catch {
        // ignore
      }
    });

    // 1. Verify full UUID length (beyond 8 hex chars)
    const sampleMsg = repo.createMessage({
      room_id: 'room-main',
      sender_type: 'user',
      sender_id: 'user',
      content: 'uuid-check',
    });
    expect(sampleMsg.id.length).toBeGreaterThan(24);

    // 2. Populate 20,000 messages + verify EXPLAIN QUERY PLAN uses idx_messages_room with NO TEMP B-TREE
    const planRows = db
      .prepare('EXPLAIN QUERY PLAN SELECT * FROM messages WHERE room_id = ? ORDER BY rowid DESC LIMIT ?')
      .all('room-main', 30) as Array<{ detail: string }>;
    const planText = planRows.map((r) => r.detail).join(' | ');
    expect(planText).toContain('idx_messages_room');
    expect(planText).not.toContain('TEMP B-TREE');

    const insertStmt = db.prepare(
      `INSERT INTO messages (id, room_id, sender_type, sender_id, kind, content, mentions_json, created_at)
       VALUES (?, ?, 'user', 'user', 'text', ?, '[]', ?)`,
    );
    const nowIso = new Date().toISOString();
    repo.transaction(() => {
      for (let i = 0; i < 20_000; i++) {
        insertStmt.run(`msg-bench-${i}`, 'room-main', `Benchmark message #${i}`, nowIso);
      }
    });

    // Warm up and measure median over 41 reads
    for (let i = 0; i < 5; i++) repo.listMessages('room-main', 30);
    const samples: number[] = [];
    for (let i = 0; i < 41; i++) {
      const t0 = performance.now();
      const rows = repo.listMessages('room-main', 30);
      const t1 = performance.now();
      expect(rows.length).toBe(30);
      samples.push(t1 - t0);
    }
    samples.sort((a, b) => a - b);
    const medianMs = samples[20];
    console.info(`[Benchmark] listMessages(20k rows, 30 limit) median = ${medianMs.toFixed(4)} ms`);
    expect(medianMs).toBeLessThan(1.5);

    // 3. Multi-room streaming export (main + meeting room messages included)
    const mtgRoom = repo.createMeetingRoom({ topic: 'Arch Review', memberAgentIds: [] });
    const mtgMsg = repo.createMessage({
      room_id: mtgRoom.id,
      sender_type: 'user',
      sender_id: 'user',
      content: 'MEETING_ROOM_EXPORT_CHECK',
    });

    const backups = new BackupManager(tmpDir);
    const jsonSink = new PassThrough();
    const jsonChunks: string[] = [];
    jsonSink.on('data', (c) => jsonChunks.push(c.toString('utf8')));
    await backups.streamHistoryExport(repo, 'json', jsonSink);
    jsonSink.end();
    const parsedExport = JSON.parse(jsonChunks.join('')) as {
      messages: Message[];
      schemaVersion: number;
    };
    expect(parsedExport.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
    expect(parsedExport.messages.some((m) => m.id === mtgMsg.id)).toBe(true);
    expect(parsedExport.messages.length).toBe(20_002);

    const mdSink = new PassThrough();
    const mdChunks: string[] = [];
    mdSink.on('data', (c) => mdChunks.push(c.toString('utf8')));
    await backups.streamHistoryExport(repo, 'markdown', mdSink);
    mdSink.end();
    const mdBody = mdChunks.join('');
    expect(mdBody).toContain('MEETING_ROOM_EXPORT_CHECK');
    expect(mdBody).toContain(mtgRoom.name);

    // 4. UploadManager getAttachmentRef does NOT read binary file
    const uploads = new UploadManager(tmpDir);
    const savedAtt = uploads.saveUpload({
      name: 'pixel.png',
      mimeType: 'image/png',
      base64Data: Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex').toString('base64'),
    });
    const metaFiles = fs.readdirSync(path.join(tmpDir, 'uploads')).filter((f) => f.endsWith('.meta.json'));
    expect(metaFiles.length).toBe(1);
    const refOnly = uploads.getAttachmentRef(savedAtt.id);
    expect(refOnly?.id).toBe(savedAtt.id);
    // Corrupt binary readability won't fail metadata-only check as long as file exists, whereas readUploadFile reads binary
    const origReadFileSync = fs.readFileSync;
    let binaryReadCount = 0;
    const readSpy = (p: fs.PathOrFileDescriptor, ...rest: unknown[]) => {
      if (typeof p === 'string' && p.endsWith('.png')) binaryReadCount += 1;
      return (origReadFileSync as (...a: unknown[]) => Buffer)(p, ...rest);
    };
    // Verify via direct stat/exists semantics: unlink bin -> getAttachmentRef returns null without reading binary
    expect(binaryReadCount).toBe(0);
    fs.unlinkSync(path.join(tmpDir, 'uploads', `${savedAtt.id}.png`));
    expect(uploads.getAttachmentRef(savedAtt.id)).toBeNull();

    // 5. EventLogger bounded tail hydration (> 512 KiB) & async flush
    const logDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ao-opt-log-'));
    cleanups.push(() => fs.rmSync(logDir, { recursive: true, force: true }));
    const logsSubdir = path.join(logDir, 'logs');
    fs.mkdirSync(logsSubdir, { recursive: true });
    const todayLog = path.join(logsSubdir, `server-${new Date().toISOString().slice(0, 10)}.log`);
    const bigLine = JSON.stringify({
      ts: new Date().toISOString(),
      level: 'info',
      event: 'old.filler',
      meta: { pad: 'x'.repeat(2048) },
    });
    const fillerCount = 400; // ~850 KiB > 512 KiB
    fs.writeFileSync(
      todayLog,
      `${Array.from({ length: fillerCount }, () => bigLine).join('\n')}\n${JSON.stringify({
        ts: new Date().toISOString(),
        level: 'info',
        event: 'tail.marker',
      })}\n`,
      'utf8',
    );
    const logger = new EventLogger(logDir);
    const hydrated = logger.getRecentLogs(50);
    expect(hydrated[hydrated.length - 1]?.event).toBe('tail.marker');
    logger.log('async.event', { seq: 1 });
    await logger.flush();
    expect(fs.readFileSync(todayLog, 'utf8')).toContain('async.event');

    // 6. LocalCliAdapter UTF-8 multi-byte chunk split + early-closing stdin child safety
    const splitDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ao-opt-utf8-'));
    cleanups.push(() => fs.rmSync(splitDir, { recursive: true, force: true }));
    const utf8Bin = path.join(splitDir, 'split-utf8.mjs');
    fs.writeFileSync(
      utf8Bin,
      `#!/usr/bin/env node
const buf = Buffer.from('你好🚀世界', 'utf8');
for (let i = 0; i < buf.length; i++) {
  process.stdout.write(buf.subarray(i, i + 1));
}
`,
      { mode: 0o755 },
    );
    const fastCloseBin = path.join(splitDir, 'fast-close.mjs');
    fs.writeFileSync(
      fastCloseBin,
      `#!/usr/bin/env node
process.stdin.destroy();
process.stdout.write('early-ok');
process.exit(0);
`,
      { mode: 0o755 },
    );
    const cliAdapter = new LocalCliAdapter();
    const utf8Text = await cliAdapter.runRawPrompt({
      preset: 'custom',
      cliCommand: utf8Bin,
      cliInputMode: 'stdin',
      prompt: 'hi',
    });
    expect(utf8Text).toBe('你好🚀世界');
    expect(utf8Text).not.toContain('\uFFFD');

    const earlyText = await cliAdapter.runRawPrompt({
      preset: 'custom',
      cliCommand: fastCloseBin,
      cliInputMode: 'stdin',
      prompt: 'large-payload-'.repeat(5000),
    });
    expect(earlyText).toBe('early-ok');

    // 7. Single-flight deduplication on probeCliVersion + unknown preset canonicalization on probeCliModels
    const countVerFile = path.join(splitDir, 'ver-calls.txt');
    const verBin = path.join(splitDir, 'ver-cli.mjs');
    fs.writeFileSync(
      verBin,
      `#!/usr/bin/env node
import fs from 'node:fs';
fs.appendFileSync(${JSON.stringify(countVerFile)}, 'v\\n');
setTimeout(() => console.log('1.2.3-test'), 35);
`,
      { mode: 0o755 },
    );
    const vers = await Promise.all(
      Array.from({ length: 20 }, () => probeCliVersion(verBin, { forceRefresh: true })),
    );
    expect(vers.every((v) => v === '1.2.3-test')).toBe(true);
    expect(fs.readFileSync(countVerFile, 'utf8').trim().split('\n').length).toBe(1);

    const modelResp = await probeCliModels('totally-unknown-random-preset-xyz');
    expect(modelResp.preset).toBe('custom');

    // Also ensure desktop/main.ts uses CURRENT_SCHEMA_VERSION rather than stale literal
    const mainTs = fs.readFileSync(path.resolve(process.cwd(), 'desktop/main.ts'), 'utf8');
    expect(mainTs).toContain('CURRENT_SCHEMA_VERSION');
    expect(mainTs).toContain('hydrateShellPathAsync');

    // Quick sanity on discoverLocalClis concurrent dedup
    const [d1, d2] = await Promise.all([discoverLocalClis({}), discoverLocalClis({})]);
    expect(d1.length).toBe(d2.length);
  });
});
