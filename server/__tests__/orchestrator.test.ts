import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createAppServer } from '../index.ts';

const cleanups: Array<() => Promise<void> | void> = [];

afterEach(async () => {
  for (const fn of cleanups.splice(0).reverse()) {
    await fn();
  }
});

describe('Orchestrator heterogeneous open collaboration & circuit breaker', () => {
  it('routes @department, runs API + local CLI agents openly in one room, folds peer discussion, and blocks spend action', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ao-orch-'));
    cleanups.push(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

    // 1. Ephemeral OpenAI-compatible HTTP server (simulates real API adapter)
    let apiTurnCount = 0;
    const apiServer = http.createServer((req, res) => {
      if (req.url?.endsWith('/chat/completions')) {
        apiTurnCount += 1;
        let body = '';
        req.on('data', (c) => (body += c));
        req.on('end', () => {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          const parsedBody = JSON.parse(body) as { messages?: Array<{ role: string; content: string }> };
          const lastUserPrompt = parsedBody.messages?.find((m) => m.role === 'user')?.content || '';
          if (lastUserPrompt.includes('请购买一套等距办公插画素材')) {
            res.end(
              JSON.stringify({
                choices: [
                  {
                    message: {
                      content: '我先申请采购商业插画素材。',
                      tool_calls: [
                        {
                          function: {
                            name: 'purchase_asset_or_ad',
                            arguments: JSON.stringify({
                              item: '等距办公插画包',
                              reason: '官网改版需要',
                              estimated_cost: 4.2,
                            }),
                          },
                        },
                      ],
                    },
                  },
                ],
                usage: { prompt_tokens: 100, completion_tokens: 40 },
              }),
            );
          } else {
            res.end(
              JSON.stringify({
                choices: [
                  {
                    message: {
                      content: '设计部已确认改版视觉方向，请 @CLI架构师 评估本地工程可行性。',
                    },
                  },
                ],
                usage: { prompt_tokens: 120, completion_tokens: 30 },
              }),
            );
          }
        });
        return;
      }
      res.writeHead(404).end();
    });
    await new Promise<void>((resolve) => apiServer.listen(0, '127.0.0.1', () => resolve()));
    cleanups.push(() => new Promise<void>((resolve) => apiServer.close(() => resolve())));
    const apiAddr = apiServer.address() as { port: number };

    // 2. Real executable local CLI script spawned by LocalCliAdapter
    const cliScript = path.join(tmpDir, 'mock-local-cli.mjs');
    fs.writeFileSync(
      cliScript,
      `#!/usr/bin/env node
let input = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (chunk) => (input += chunk));
process.stdin.on('end', () => {
  if (input.includes('第 1/')) {
    process.stdout.write('本地CLI收到，先同步给 @API设计师 看下视觉稿。');
  } else {
    process.stdout.write('本地CLI工程评估完成：架构可复用、无阻塞项，结论已收敛。');
  }
});
`,
      { mode: 0o755 },
    );

    // 3. Spin up real Agent Office server
    const app = await createAppServer({ dataDir: tmpDir, port: 0, maxHops: 4 });
    cleanups.push(() => app.close());

    const apiAgent = app.repo.createAgent({
      name: 'API设计师',
      department_id: 'dept-design',
      color: '#E86F51',
      adapter_type: 'openai_compat',
      config: {
        baseUrl: `http://127.0.0.1:${apiAddr.port}/v1`,
        model: 'test-model',
        apiKey: 'sk-test-123456',
      },
      quota_limit: 20,
    });

    const cliAgent = app.repo.createAgent({
      name: 'CLI架构师',
      department_id: 'dept-eng',
      color: '#4A6CF7',
      adapter_type: 'local_cli',
      config: {
        cliPreset: 'custom',
        cliCommand: cliScript,
        cliArgs: [],
      },
      quota_limit: 20,
    });

    // Trigger @设计部 -> API设计师 responds -> @CLI架构师 responds -> folded into one discussion
    const { processingPromise } = app.orchestrator.handleUserMessage({
      roomId: 'room-main',
      content: '请 @设计部 牵头评估官网改版方案',
    });
    await processingPromise;

    const snap = app.repo.getSnapshot();
    expect(apiTurnCount).toBe(1);
    expect(snap.discussions.length).toBe(1);
    expect(snap.discussions[0].status).toBe('completed');
    expect(snap.discussions[0].participant_agent_ids).toContain(apiAgent.id);
    expect(snap.discussions[0].participant_agent_ids).toContain(cliAgent.id);

    const msgs = snap.messages;
    expect(msgs.some((m) => m.sender_id === apiAgent.id && m.content.includes('@CLI架构师'))).toBe(true);
    expect(
      msgs.some(
        (m) =>
          m.sender_id === cliAgent.id &&
          m.discussion_id === snap.discussions[0].id &&
          m.content.includes('本地CLI工程评估完成'),
      ),
    ).toBe(true);

    // Trigger spend action via API tool_calls -> blocked by PolicyGate
    const spendTurn = app.orchestrator.handleUserMessage({
      roomId: 'room-main',
      content: '@API设计师 请购买一套等距办公插画素材',
    });
    await spendTurn.processingPromise;

    const afterSpend = app.repo.getSnapshot();
    expect(afterSpend.approvals.length).toBe(1);
    expect(afterSpend.approvals[0].status).toBe('pending');
    expect(afterSpend.approvals[0].estimated_cost).toBe(4.2);
    expect(afterSpend.agents.find((a) => a.id === apiAgent.id)?.status).toBe('waiting_approval');

    // Approve via PolicyGate -> executes and deducts $4.20
    await app.policyGate.decideApproval(afterSpend.approvals[0].id, 'approve');
    const afterApprove = app.repo.getSnapshot();
    expect(afterApprove.approvals[0].status).toBe('executed');
    expect(afterApprove.agents.find((a) => a.id === apiAgent.id)?.status).toBe('idle');
    expect(afterApprove.agents.find((a) => a.id === apiAgent.id)?.quota_used).toBeGreaterThanOrEqual(4.2);
  });

  it('caps peer-to-peer discussion hops with maxHops circuit breaker', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ao-loop-'));
    cleanups.push(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

    // Two CLI scripts that endlessly ping-pong @each-other
    const cliA = path.join(tmpDir, 'ping-a.mjs');
    const cliB = path.join(tmpDir, 'ping-b.mjs');
    fs.writeFileSync(
      cliA,
      `#!/usr/bin/env node
process.stdin.resume();
process.stdin.on('end', () => process.stdout.write('A 回复并转给 @乙同学'));
`,
      { mode: 0o755 },
    );
    fs.writeFileSync(
      cliB,
      `#!/usr/bin/env node
process.stdin.resume();
process.stdin.on('end', () => process.stdout.write('B 回复并转给 @甲同学'));
`,
      { mode: 0o755 },
    );

    const app = await createAppServer({ dataDir: tmpDir, port: 0, maxHops: 3 });
    cleanups.push(() => app.close());

    app.repo.createAgent({
      name: '甲同学',
      department_id: 'dept-design',
      color: '#E86F51',
      adapter_type: 'local_cli',
      config: { cliPreset: 'custom', cliCommand: cliA, cliArgs: [] },
    });
    app.repo.createAgent({
      name: '乙同学',
      department_id: 'dept-eng',
      color: '#4A6CF7',
      adapter_type: 'local_cli',
      config: { cliPreset: 'custom', cliCommand: cliB, cliArgs: [] },
    });

    const { processingPromise } = app.orchestrator.handleUserMessage({
      roomId: 'room-main',
      content: '@甲同学 开始接力',
    });
    await processingPromise;

    const snap = app.repo.getSnapshot();
    // 1 user message + at most 3 agent hops (circuit breaker stopped infinite ping-pong)
    const agentMsgs = snap.messages.filter((m) => m.sender_type === 'agent');
    expect(agentMsgs.length).toBe(3);
    expect(snap.discussions[0]?.status).toBe('completed');
  });
});
