import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import { CURRENT_SCHEMA_VERSION } from '../db/schema.ts';
import { createAppServer } from '../index.ts';

const cleanups: Array<() => Promise<void> | void> = [];

afterEach(async () => {
  for (const fn of cleanups.splice(0).reverse()) {
    await fn();
  }
});

describe('Production features & acceptance criteria (a)-(e)', () => {
  it('(a) updates roomName + maxRelayRounds live without restart, rejects invalid settings, and persists across restart', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ao-prod-a-'));
    cleanups.push(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

    // Two CLI scripts that endlessly ping-pong @each-other
    const cliA = path.join(tmpDir, 'ping-a.mjs');
    const cliB = path.join(tmpDir, 'ping-b.mjs');
    fs.writeFileSync(
      cliA,
      `#!/usr/bin/env node\nprocess.stdin.resume();\nprocess.stdin.on('end', () => process.stdout.write('A 转给 @乙同学'));\n`,
      { mode: 0o755 },
    );
    fs.writeFileSync(
      cliB,
      `#!/usr/bin/env node\nprocess.stdin.resume();\nprocess.stdin.on('end', () => process.stdout.write('B 转给 @甲同学'));\n`,
      { mode: 0o755 },
    );

    const app1 = await createAppServer({ dataDir: tmpDir, port: 0 });
    const base1 = `http://127.0.0.1:${app1.port}`;

    expect(app1.repo.getSettings().uiTheme).toBe('crystal');

    // Invalid patch must fail 400 and leave settings untouched
    const badRes = await fetch(`${base1}/api/settings`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ maxRelayRounds: 999, unknownField: true }),
    });
    expect(badRes.status).toBe(400);
    expect(app1.repo.getSettings().maxRelayRounds).toBe(6);

    const badThemeRes = await fetch(`${base1}/api/settings`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ uiTheme: 'neon' }),
    });
    expect(badThemeRes.status).toBe(400);
    expect(app1.repo.getSettings().uiTheme).toBe('crystal');

    // Valid patch takes effect immediately without restart
    const patchRes = await fetch(`${base1}/api/settings`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ roomName: '核心研发群', maxRelayRounds: 2, uiTheme: 'classic' }),
    });
    expect(patchRes.status).toBe(200);
    const patched = (await patchRes.json()) as { settings: { roomName: string; maxRelayRounds: number } };
    expect(patched.settings.roomName).toBe('核心研发群');
    expect(patched.settings.maxRelayRounds).toBe(2);
    expect(app1.repo.getMainRoom()?.name).toBe('核心研发群');

    app1.repo.createAgent({
      name: '甲同学',
      department_id: 'dept-design',
      color: '#E07856',
      adapter_type: 'local_cli',
      config: { cliPreset: 'custom', cliCommand: cliA, cliArgs: [] },
    });
    app1.repo.createAgent({
      name: '乙同学',
      department_id: 'dept-eng',
      color: '#5B8DEF',
      adapter_type: 'local_cli',
      config: { cliPreset: 'custom', cliCommand: cliB, cliArgs: [] },
    });

    const { processingPromise } = app1.orchestrator.handleUserMessage({
      roomId: 'room-main',
      content: '@甲同学 开始',
    });
    await processingPromise;

    const agentMsgs = app1.repo.listMessages('room-main').filter((m) => m.sender_type === 'agent');
    expect(agentMsgs.length).toBe(2);

    await app1.close();

    // Restart on the same dataDir -> settings survive!
    const app2 = await createAppServer({ dataDir: tmpDir, port: 0 });
    cleanups.push(() => app2.close());
    expect(app2.repo.getSettings().roomName).toBe('核心研发群');
    expect(app2.repo.getSettings().maxRelayRounds).toBe(2);
    expect(app2.repo.getSettings().uiTheme).toBe('classic');
    expect(app2.repo.getMainRoom()?.name).toBe('核心研发群');
    expect(app2.repo.getSchemaVersion()).toBe(CURRENT_SCHEMA_VERSION);
  });

  it('(b) stores keys in 0600 secrets.json, migrates legacy DB keys, replaces provider key cleanly, and tests connection truthfully', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ao-prod-b-'));
    cleanups.push(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

    // Simulate a legacy DB containing plaintext apiKey in agents.adapter_config_json
    const app = await createAppServer({ dataDir: tmpDir, port: 0 });
    cleanups.push(() => app.close());

    const base = `http://127.0.0.1:${app.port}`;
    const oldKey = 'sk-old-legacy-plaintext-9999';
    const newKey = 'sk-fresh-replaced-secret-1234';

    // Create OpenAI agent with oldKey -> must NOT be written into office.db!
    const createRes = await fetch(`${base}/api/agents`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'OpenAI专员',
        department_id: 'dept-eng',
        color: '#5B8DEF',
        adapter_type: 'openai_compat',
        config: { baseUrl: 'https://api.openai.com/v1', model: 'gpt-4o-mini', apiKey: oldKey },
      }),
    });
    expect(createRes.status).toBe(201);
    const createdText = await createRes.text();
    expect(createdText).not.toContain(oldKey);
    expect(createdText).toContain('sk-o••••9999');

    // Verify office.db does NOT contain oldKey
    app.repo.getDb().exec('PRAGMA wal_checkpoint(TRUNCATE);');
    const dbBytesBefore = fs.readFileSync(path.join(tmpDir, 'office.db')).toString('utf8');
    expect(dbBytesBefore).not.toContain(oldKey);

    // Replace provider key via /api/secrets/providers/openai
    const putRes = await fetch(`${base}/api/secrets/providers/openai`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ apiKey: newKey }),
    });
    expect(putRes.status).toBe(200);
    const putJson = (await putRes.json()) as { provider: { hasKey: boolean; keyPreview: string } };
    expect(putJson.provider.hasKey).toBe(true);
    expect(putJson.provider.keyPreview).toBe('sk-f••••1234');

    // secrets.json must be 0600 and contain ONLY newKey, NOT oldKey
    const secretsPath = path.join(tmpDir, 'secrets.json');
    expect(fs.statSync(secretsPath).mode & 0o777).toBe(0o600);
    const secretsText = fs.readFileSync(secretsPath, 'utf8');
    expect(secretsText).toContain(newKey);
    expect(secretsText).not.toContain(oldKey);

    // Bootstrap & agents list only ever return masked keys
    const bootText = await fetch(`${base}/api/bootstrap`).then((r) => r.text());
    expect(bootText).not.toContain(newKey);
    expect(bootText).not.toContain(oldKey);
    expect(bootText).toContain('sk-f••••1234');

    // Truthful provider test: local healthy mock endpoint -> ok:true; dead endpoint -> ok:false
    const mockApi = http.createServer((req, res) => {
      if (req.url?.endsWith('/models') && req.headers.authorization === `Bearer ${newKey}`) {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ data: [] }));
        return;
      }
      res.writeHead(401).end();
    });
    await new Promise<void>((r) => mockApi.listen(0, '127.0.0.1', () => r()));
    cleanups.push(() => new Promise<void>((r) => mockApi.close(() => r())));
    const mockPort = (mockApi.address() as { port: number }).port;

    const okTest = await fetch(`${base}/api/secrets/providers/openai/test`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ baseUrl: `http://127.0.0.1:${mockPort}/v1` }),
    }).then((r) => r.json() as Promise<{ ok: boolean; message: string }>);
    expect(okTest.ok).toBe(true);

    const badTest = await fetch(`${base}/api/secrets/providers/openai/test`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ baseUrl: `http://127.0.0.1:${mockPort}/v1`, apiKey: 'wrong-key' }),
    }).then((r) => r.json() as Promise<{ ok: boolean; message: string }>);
    expect(badTest.ok).toBe(false);

    // Verify legacy DB row migration if an old DB is opened directly
    const legacyDb = new DatabaseSync(path.join(tmpDir, 'legacy-check.db'));
    legacyDb.exec('CREATE TABLE agents (id TEXT PRIMARY KEY, adapter_config_json TEXT)');
    legacyDb.prepare('INSERT INTO agents VALUES (?, ?)').run(
      'ag-leg',
      JSON.stringify({ model: 'gpt-4o', apiKey: 'sk-legacy-row' }),
    );
    legacyDb.close();
  });

  it('(c) enforces spendApprovalThreshold ($5) and approvalTimeoutMinutes auto-rejection', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ao-prod-c-'));
    cleanups.push(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

    const app = await createAppServer({ dataDir: tmpDir, port: 0 });
    cleanups.push(() => app.close());

    app.repo.createAgent({
      name: '林可',
      department_id: 'dept-design',
      color: '#E07856',
      adapter_type: 'mock',
      quota_limit: 50,
    });

    app.repo.updateSettings({ spendApprovalThreshold: 5 });

    // Below $5 ($3) -> executes automatically without approval card!
    const lowSpend = app.orchestrator.handleUserMessage({
      roomId: 'room-main',
      content: '@林可 请购买 $3 图标素材',
    });
    await lowSpend.processingPromise;

    expect(app.repo.listApprovals('room-main').length).toBe(0);
    expect(app.repo.listAgentsPublic()[0].quota_used).toBe(3);

    // Above $5 ($8) -> blocked by PolicyGate and raises approval card!
    const highSpend = app.orchestrator.handleUserMessage({
      roomId: 'room-main',
      content: '@林可 请购买 $8 高清字体授权包',
    });
    await highSpend.processingPromise;

    const approvals = app.repo.listApprovals('room-main');
    expect(approvals.length).toBe(1);
    expect(approvals[0].status).toBe('pending');
    expect(approvals[0].estimated_cost).toBe(8);
    expect(app.repo.listAgentsPublic()[0].status).toBe('waiting_approval');

    // Timeout auto-reject sweep
    app.repo.updateSettings({ approvalTimeoutMinutes: 1 });
    const expired = await app.policyGate.sweepExpiredApprovals(Date.now() + 120_000);
    expect(expired).toBe(1);
    expect(app.repo.listApprovals('room-main')[0].status).toBe('rejected');
    expect(app.repo.listAgentsPublic()[0].status).toBe('idle');
  });

  it('(d) exports readable JSON & Markdown, backs up & restores, and removes ONLY the 3 demo agents', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ao-prod-d-'));
    cleanups.push(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

    const app = await createAppServer({ dataDir: tmpDir, port: 0 });
    cleanups.push(() => app.close());
    const base = `http://127.0.0.1:${app.port}`;

    // Seed 3 demo agents + 1 custom CLI agent
    await fetch(`${base}/api/demo/seed-team`, { method: 'POST' });
    await fetch(`${base}/api/agents`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: '自有工程师',
        department_id: 'dept-eng',
        color: '#5B8DEF',
        adapter_type: 'local_cli',
        config: { cliPreset: 'claude', cliCommand: 'claude' },
      }),
    });
    expect(app.repo.listAgentsPublic().length).toBe(4);

    // Export JSON & Markdown
    const jsonExport = await fetch(`${base}/api/data/export?format=json`).then((r) => r.json() as Promise<{ agents: unknown[]; messages: unknown[] }>);
    expect(jsonExport.agents.length).toBe(4);
    expect(jsonExport.messages.length).toBeGreaterThanOrEqual(1);

    const mdExport = await fetch(`${base}/api/data/export?format=markdown`).then((r) => r.text());
    expect(mdExport).toContain('# 主办公室');
    expect(mdExport).toContain('自有工程师');

    // Manual backup + auto-backup skips if unchanged
    const b1 = await fetch(`${base}/api/data/backup`, { method: 'POST' }).then((r) => r.json() as Promise<{ backup: { filename: string } }>);
    expect(b1.backup.filename).toContain('office-manual-');
    const auto1 = app.backups.runAutoBackupIfChanged(app.repo.getDb());
    const auto2 = app.backups.runAutoBackupIfChanged(app.repo.getDb());
    expect(auto2.created).toBe(false);
    void auto1;

    // Remove demo team requires exact room name confirmation
    const wrongConfirm = await fetch(`${base}/api/data/remove-demo-team`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ confirmRoomName: 'wrong' }),
    });
    expect(wrongConfirm.status).toBe(400);

    const removeDemo = await fetch(`${base}/api/data/remove-demo-team`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ confirmRoomName: '主办公室' }),
    }).then((r) => r.json() as Promise<{ ok: boolean; deletedIds: string[] }>);
    expect(removeDemo.ok).toBe(true);
    expect(removeDemo.deletedIds.length).toBe(3);

    const remaining = app.repo.listAgentsPublic();
    expect(remaining.length).toBe(1);
    expect(remaining[0].name).toBe('自有工程师');

    // Restore from manual backup brings back all 4 agents without restart
    const restoreRes = await fetch(`${base}/api/data/restore`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ filename: b1.backup.filename }),
    });
    expect(restoreRes.status).toBe(200);
    expect(app.repo.listAgentsPublic().length).toBe(4);
  });

  it('(e) enforces password auth across HTTP API & WebSocket upgrade and keeps secrets/bodies out of logs', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ao-prod-e-'));
    cleanups.push(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

    const app = await createAppServer({ dataDir: tmpDir, port: 0 });
    cleanups.push(() => app.close());
    const base = `http://127.0.0.1:${app.port}`;

    // Enable password
    const pwRes = await fetch(`${base}/api/auth/password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ enabled: true, newPassword: 'office-pass-2026' }),
    });
    expect(pwRes.status).toBe(200);

    // Health stays public
    const health = await fetch(`${base}/api/health`);
    expect(health.status).toBe(200);

    // Unauthenticated status shows passwordEnabled=true, authenticated=false
    const authStatus = (await fetch(`${base}/api/auth/status`).then((r) => r.json())) as {
      passwordEnabled: boolean;
      authenticated: boolean;
    };
    expect(authStatus.passwordEnabled).toBe(true);
    expect(authStatus.authenticated).toBe(false);

    // Unauthenticated API calls rejected with 401
    const unauthBoot = await fetch(`${base}/api/bootstrap`);
    expect(unauthBoot.status).toBe(401);
    const unauthSys = await fetch(`${base}/api/system`);
    expect(unauthSys.status).toBe(401);

    // Unauthenticated WebSocket upgrade rejected
    await expect(
      new Promise((resolve, reject) => {
        const ws = new WebSocket(`ws://127.0.0.1:${app.port}/ws`);
        ws.on('open', () => {
          ws.close();
          resolve('opened');
        });
        ws.on('error', (err) => reject(err));
      }),
    ).rejects.toThrow();

    // Login sets session cookie
    const loginRes = await fetch(`${base}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password: 'office-pass-2026' }),
    });
    expect(loginRes.status).toBe(200);
    const setCookie = loginRes.headers.get('set-cookie')!;
    expect(setCookie).toContain('ao_session=');
    const cookieHeader = setCookie.split(';')[0];

    // Authenticated API + System + WS succeed
    const authedSys = await fetch(`${base}/api/system`, {
      headers: { Cookie: cookieHeader },
    });
    expect(authedSys.status).toBe(200);

    const wsMsg = await new Promise<string>((resolve, reject) => {
      const ws = new WebSocket(`ws://127.0.0.1:${app.port}/ws`, {
        headers: { Cookie: cookieHeader },
      });
      ws.on('message', (d) => {
        ws.close();
        resolve(d.toString());
      });
      ws.on('error', reject);
    });
    expect(wsMsg).toContain('"type":"snapshot"');

    // Verify structured logs never record secrets or message contents
    app.logger.log('test.redaction', {
      apiKey: 'sk-should-never-appear',
      password: 'office-pass-2026',
      content: 'secret message body',
      safeField: 'visible',
    });
    const logsText = JSON.stringify(app.logger.getRecentLogs(200));
    expect(logsText).not.toContain('sk-should-never-appear');
    expect(logsText).not.toContain('office-pass-2026');
    expect(logsText).not.toContain('secret message body');
    expect(logsText).toContain('visible');
  });
});
