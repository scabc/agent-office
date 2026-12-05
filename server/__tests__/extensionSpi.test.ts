import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  EXTENSION_API_VERSION,
  type SystemCapabilitiesResponse,
} from '../../shared/extensions.ts';
import type { MemoryItem } from '../../shared/types.ts';
import { getAdapter, hasAdapter, registerAdapter } from '../adapters/index.ts';
import { CURRENT_SCHEMA_VERSION } from '../db/schema.ts';
import { listActionDescriptors, registerOfficeAction } from '../engine/actions.ts';
import type { OfficeExtension } from '../engine/extensions.ts';
import { createAppServer } from '../index.ts';

const cleanups: Array<() => Promise<void> | void> = [];

afterEach(async () => {
  for (const fn of cleanups.splice(0).reverse()) {
    await fn();
  }
});

describe('Extension SPI v1 & feature completeness fixes', () => {
  it('supports schema v6 extension_kv persistence, validation, and wipe cleanup', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ao-ext-kv-'));
    cleanups.push(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

    const app = await createAppServer({ dataDir: tmpDir, port: 0 });
    cleanups.push(() => app.close());

    expect(app.repo.getSchemaVersion()).toBe(CURRENT_SCHEMA_VERSION);
    expect(CURRENT_SCHEMA_VERSION).toBe(6);

    const base = `http://127.0.0.1:${app.port}`;
    const putRes = await fetch(`${base}/api/extensions/kv/cron.scheduler/nightly-digest`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ value: { enabled: true, cron: '0 22 * * *' } }),
    });
    expect(putRes.status).toBe(200);

    const listRes = await fetch(`${base}/api/extensions/kv/cron.scheduler`);
    expect(listRes.status).toBe(200);
    const listed = (await listRes.json()) as {
      namespace: string;
      items: Array<{ key: string; value: { enabled: boolean; cron: string } }>;
    };
    expect(listed.items).toHaveLength(1);
    expect(listed.items[0].value.cron).toBe('0 22 * * *');

    const badNs = await fetch(`${base}/api/extensions/kv/bad..ns!/k`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ value: 1 }),
    });
    expect(badNs.status).toBe(400);

    const tooBig = await fetch(`${base}/api/extensions/kv/cron.scheduler/huge`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ value: 'x'.repeat(70_000) }),
    });
    expect(tooBig.status).toBe(400);

    const delRes = await fetch(`${base}/api/extensions/kv/cron.scheduler/nightly-digest`, {
      method: 'DELETE',
    });
    expect(delRes.status).toBe(200);
    expect(app.repo.listExtensionValues('cron.scheduler')).toEqual([]);

    app.repo.setExtensionValue('cron.scheduler', 'temp-job', { active: true });
    app.repo.wipeAndReset();
    expect(app.repo.listExtensionValues('cron.scheduler')).toEqual([]);
  });

  it('exposes /api/capabilities and /api/extensions introspection with accurate descriptors', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ao-ext-caps-'));
    cleanups.push(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

    const app = await createAppServer({ dataDir: tmpDir, port: 0 });
    cleanups.push(() => app.close());

    const base = `http://127.0.0.1:${app.port}`;
    const capRes = await fetch(`${base}/api/capabilities`);
    expect(capRes.status).toBe(200);
    const caps = (await capRes.json()) as SystemCapabilitiesResponse;

    expect(caps.apiVersion).toBe(EXTENSION_API_VERSION);
    expect(caps.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
    expect(caps.features.some((f) => f.id === 'collab_chat' && f.status === 'stable')).toBe(true);
    expect(caps.features.some((f) => f.id === 'channel_bridges' && f.status === 'reserved')).toBe(true);
    expect(caps.adapters.length).toBeGreaterThanOrEqual(7);
    expect(caps.adapters.some((a) => a.type === 'local_cli' && a.capabilities.sessionResume)).toBe(true);
    expect(caps.actions.length).toBeGreaterThanOrEqual(5);
    expect(caps.actions.every((a) => a.builtin && a.simulated)).toBe(true);
    expect(caps.slashCommands.map((s) => s.command)).toEqual(
      expect.arrayContaining(['/plan', '/task', '/meeting', '/remember', '/new']),
    );
  });

  it('enforces scoped memory targets, isolates dept/agent injection, and respects superseded_by', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ao-ext-mem-'));
    cleanups.push(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

    const app = await createAppServer({ dataDir: tmpDir, port: 0 });
    cleanups.push(() => app.close());
    const base = `http://127.0.0.1:${app.port}`;

    const engAgent = app.repo.createAgent({
      name: '工程一',
      department_id: 'dept-eng',
      color: '#4A6CF7',
      adapter_type: 'mock',
    });
    const designAgent = app.repo.createAgent({
      name: '设计二',
      department_id: 'dept-design',
      color: '#E86F51',
      adapter_type: 'mock',
    });

    const missingDept = await fetch(`${base}/api/memories`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ scope: 'department', content: '无部门记忆' }),
    });
    expect(missingDept.status).toBe(400);

    const missingAgent = await fetch(`${base}/api/memories`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ scope: 'agent', content: '无成员记忆' }),
    });
    expect(missingAgent.status).toBe(400);

    const deptMemRes = await fetch(`${base}/api/memories`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        scope: 'department',
        department_id: 'dept-eng',
        category: 'guideline',
        content: '工程部统一使用 strict TypeScript',
      }),
    });
    expect(deptMemRes.status).toBe(201);
    const { memory: deptMem } = (await deptMemRes.json()) as { memory: MemoryItem };

    const agentMemRes = await fetch(`${base}/api/memories`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        scope: 'agent',
        agent_id: engAgent.id,
        category: 'preference',
        content: '工程一输出需附测试命令',
      }),
    });
    expect(agentMemRes.status).toBe(201);

    const engMems = app.repo.getRelevantMemoriesForAgent(engAgent.id, engAgent.department_id, 12);
    const designMems = app.repo.getRelevantMemoriesForAgent(designAgent.id, designAgent.department_id, 12);

    expect(engMems.map((m) => m.id)).toEqual(expect.arrayContaining([deptMem.id]));
    expect(engMems.some((m) => m.content.includes('工程一输出'))).toBe(true);
    expect(designMems.some((m) => m.content.includes('strict TypeScript'))).toBe(false);
    expect(designMems.some((m) => m.content.includes('工程一输出'))).toBe(false);

    // Marking superseded_by excludes the old memory from prompt injection
    const patchRes = await fetch(`${base}/api/memories/${deptMem.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ superseded_by: 'mem-newer-rule' }),
    });
    expect(patchRes.status).toBe(200);
    const afterSupersede = app.repo.getRelevantMemoriesForAgent(engAgent.id, engAgent.department_id, 12);
    expect(afterSupersede.some((m) => m.id === deptMem.id)).toBe(false);
  });

  it('tracks retryMessage in drainAndAbortAllTurns and guards paused admission', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ao-ext-retry-'));
    cleanups.push(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

    const app = await createAppServer({ dataDir: tmpDir, port: 0 });
    cleanups.push(() => app.close());

    let turnStarted!: () => void;
    const startedPromise = new Promise<void>((resolve) => {
      turnStarted = resolve;
    });
    let aborted = false;

    const disposeAdapter = registerAdapter({
      type: 'mock',
      async runTurn(ctx) {
        turnStarted();
        await new Promise<void>((resolve) => {
          ctx.signal?.addEventListener('abort', () => {
            aborted = true;
            resolve();
          });
        });
        throw new Error('操作已取消');
      },
    });
    cleanups.push(disposeAdapter);

    const ag = app.repo.createAgent({
      name: '重试守卫',
      department_id: 'dept-eng',
      color: '#4A6CF7',
      adapter_type: 'mock',
    });
    const seedMsg = app.repo.createMessage({
      room_id: 'room-main',
      sender_type: 'user',
      sender_id: 'user',
      kind: 'text',
      content: '触发重试任务',
    });

    const ret = app.orchestrator.retryMessage(seedMsg.id);
    expect(ret.started).toBe(true);
    expect(ret.targetAgentIds).toEqual([ag.id]);

    await startedPromise;
    await app.orchestrator.drainAndAbortAllTurns({ timeoutMs: 2000 });
    expect(aborted).toBe(true);

    app.orchestrator.setAdmissionPaused(true);
    expect(() => app.orchestrator.retryMessage(seedMsg.id)).toThrow('系统正在维护或恢复');
    app.orchestrator.setAdmissionPaused(false);
  });

  it('validates adapter types and supports runtime adapters, custom actions, and policy rules', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ao-ext-reg-'));
    cleanups.push(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

    const app = await createAppServer({ dataDir: tmpDir, port: 0 });
    cleanups.push(() => app.close());
    const base = `http://127.0.0.1:${app.port}`;

    const badCreate = await fetch(`${base}/api/agents`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: '未知类型',
        department_id: 'dept-eng',
        color: '#4A6CF7',
        adapter_type: 'nonexistent_adapter',
      }),
    });
    expect(badCreate.status).toBe(400);
    expect(hasAdapter('custom_grpc')).toBe(false);

    const disposeCustomAdapter = registerAdapter(
      {
        type: 'custom_grpc',
        async runTurn(ctx) {
          return {
            text: `来自扩展内核响应：${ctx.triggerPrompt}`,
            proposedActions: [
              {
                actionName: 'deploy_preview_env',
                summary: '部署预览环境',
                estimatedCost: 0,
                payload: { branch: 'feat/spi' },
              },
            ],
          };
        },
      },
      {
        label: 'Custom gRPC Runtime',
        capabilities: { streaming: false, vision: false, tools: true, sessionResume: false, liveProbe: false },
      },
    );
    cleanups.push(disposeCustomAdapter);

    const disposeAction = registerOfficeAction({
      name: 'deploy_preview_env',
      title: '部署预览环境',
      description: '发布预览环境',
      category: 'irreversible',
      reversible: false,
      defaultCost: 0,
      simulated: false,
      parametersSchema: {
        type: 'object',
        properties: { branch: { type: 'string', description: '分支名' } },
        required: ['branch'],
      },
      async execute(payload) {
        return { ok: true, summary: `预览环境 ${String(payload.branch)} 部署成功` };
      },
    });
    cleanups.push(disposeAction);

    const disposeRule = app.policyGate.registerPolicyRule('always-tag-preview', ({ proposed }) => {
      if (proposed.actionName === 'deploy_preview_env') {
        return { title: '部署预览环境（规则加强）', required: true };
      }
      return undefined;
    });
    cleanups.push(disposeRule);

    expect(listActionDescriptors().some((a) => a.name === 'deploy_preview_env' && !a.builtin)).toBe(true);
    expect(getAdapter('custom_grpc').type).toBe('custom_grpc');

    const okCreate = await fetch(`${base}/api/agents`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'gRPC 专员',
        department_id: 'dept-eng',
        color: '#16A37A',
        adapter_type: 'custom_grpc',
      }),
    });
    expect(okCreate.status).toBe(201);
    const agent = (await okCreate.json()) as { id: string };

    const { outcomePromise } = app.orchestrator.handleUserMessage({
      roomId: 'room-main',
      content: '@gRPC 专员 上线预览版',
    });
    const outcome = await outcomePromise;
    expect(outcome.turns.some((t) => t.content.includes('来自扩展内核响应'))).toBe(true);

    const pending = app.repo.listAllPendingApprovals().filter((a) => a.agent_id === agent.id);
    expect(pending).toHaveLength(1);
    expect(pending[0].title).toBe('部署预览环境（规则加强）');

    const decided = await app.policyGate.decideApproval(pending[0].id, 'approve');
    expect(decided.approval.status).toBe('executed');
  });

  it('runs OfficeExtension hooks, slash commands, RAG memory injection, and inbound channel bridges cleanly', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ao-ext-host-'));
    cleanups.push(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

    let disposed = false;
    const hookEvents: string[] = [];
    let capturedPromptMemory = '';

    const demoExtension: OfficeExtension = {
      manifest: {
        id: 'acme.workflow-pack',
        name: 'Acme Extension Pack',
        version: '0.1.0',
        apiVersion: EXTENSION_API_VERSION,
        capabilities: ['slash', 'hooks', 'channel', 'memory'],
      },
      setup(host) {
        host.registerSlashCommand({
          command: '/ping-ext',
          usage: '/ping-ext <msg>',
          description: '扩展指令连通性检查',
          extensionId: 'acme.workflow-pack',
          execute: ({ argsText }) => ({
            handled: true,
            systemReply: `PONG:${argsText || 'empty'}`,
          }),
        });

        host.registerHook({
          beforeUserMessage: () => {
            hookEvents.push('before');
            throw new Error('hook error must stay isolated');
          },
          afterAgentTurn: ({ message }) => {
            hookEvents.push(`after:${message.sender_id}`);
          },
          onFlowCompleted: ({ outcome }) => {
            hookEvents.push(`flow:${outcome.turns.length}`);
          },
        });

        host.registerMemoryProvider({
          id: 'mock-rag',
          name: 'Mock RAG Store',
          search: () => [
            {
              id: 'rag-1',
              source: 'Wiki',
              content: '发布前必须通过 extensionSpi 测试套件',
              score: 0.99,
              category: 'guideline',
            },
          ],
        });

        host.registerChannelBridge({
          id: 'feishu-mock',
          name: '飞书机器人',
          handleInbound: (body) => {
            const rec = body as { user?: string; text?: string; roomId?: string };
            return {
              senderName: rec.user || '外部成员',
              content: rec.text || '',
              roomId: rec.roomId || 'room-main',
            };
          },
        });

        return () => {
          disposed = true;
        };
      },
    };

    const app = await createAppServer({
      dataDir: tmpDir,
      port: 0,
      extensions: [demoExtension],
    });
    const base = `http://127.0.0.1:${app.port}`;

    // Unregistered channel returns 501 reserved marker
    const unregRes = await fetch(`${base}/api/extensions/channels/slack-unregistered/inbound`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: 'hello' }),
    });
    expect(unregRes.status).toBe(501);
    const unregJson = (await unregRes.json()) as { reserved?: boolean };
    expect(unregJson.reserved).toBe(true);

    // Custom slash command works even with 0 agents
    const slashFlow = app.orchestrator.handleUserMessage({
      roomId: 'room-main',
      content: '/ping-ext ok',
    });
    await slashFlow.processingPromise;
    expect(
      app.repo.listMessages('room-main').some((m) => m.sender_type === 'system' && m.content === 'PONG:ok'),
    ).toBe(true);

    const disposeCaptureAdapter = registerAdapter({
      type: 'mock',
      async runTurn(ctx) {
        capturedPromptMemory = (ctx.memories || []).map((m) => m.content).join('\n');
        return { text: '收到飞书协作请求', proposedActions: [] };
      },
    });
    cleanups.push(disposeCaptureAdapter);

    const ag = app.repo.createAgent({
      name: '协作专员',
      department_id: 'dept-eng',
      color: '#4A6CF7',
      adapter_type: 'mock',
    });

    // Registered inbound channel dispatches into orchestrator cleanly
    const inboundRes = await fetch(`${base}/api/extensions/channels/feishu-mock/inbound`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ user: '张老板', text: `@${ag.name} 看看 RAG 规范` }),
    });
    expect(inboundRes.status).toBe(202);
    await app.orchestrator.drainAndAbortAllTurns({ timeoutMs: 3000 }).catch(() => {});
    app.orchestrator.setAdmissionPaused(false);

    // Also run direct message so hooks & RAG memory run cleanly end-to-end
    const directFlow = app.orchestrator.handleUserMessage({
      roomId: 'room-main',
      content: `@${ag.name} 检查发布要求`,
    });
    await directFlow.processingPromise;
    await new Promise((r) => setTimeout(r, 20));

    expect(capturedPromptMemory).toContain('[Wiki] 发布前必须通过 extensionSpi 测试套件');
    expect(hookEvents).toContain('before');
    expect(hookEvents).toContain(`after:${ag.id}`);
    expect(hookEvents.some((e) => e.startsWith('flow:'))).toBe(true);

    // Capabilities lists registered extension & slots
    const caps = (await (await fetch(`${base}/api/capabilities`)).json()) as SystemCapabilitiesResponse;
    expect(caps.extensions.map((e) => e.id)).toContain('acme.workflow-pack');
    expect(caps.reservedSlots.channels).toContain('feishu-mock');
    expect(caps.reservedSlots.memoryProviders).toContain('mock-rag');
    expect(caps.slashCommands.some((s) => s.command === '/ping-ext' && s.source === 'extension')).toBe(true);

    await app.close();
    expect(disposed).toBe(true);
  });
});
