import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import type { AgentPublic, AgentTraceStep, CliSessionInfo, Message, WSEvent } from '../../shared/types.ts';
import { buildCliInvocation, createCliOutputParser } from '../adapters/cliDrivers.ts';
import { createAppServer } from '../index.ts';

const cleanups: Array<() => Promise<void> | void> = [];

afterEach(async () => {
  for (const fn of cleanups.splice(0).reverse()) {
    await fn();
  }
});

function makeScript(dir: string, filename: string, bodyJs: string): string {
  const fullPath = path.join(dir, filename);
  fs.writeFileSync(fullPath, `#!/usr/bin/env node\n${bodyJs}\n`, { mode: 0o755 });
  return fullPath;
}

describe('CLI Execution Trace, Session Resume & Inspector Hot-Switch', () => {
  it('1. extracts traceSteps and sessionId across Claude/Agy, Codex, Gemini, and OpenCode streams', () => {
    // 1) Claude / Agy stream-json (thinking_delta + tool_use + tool_result + session_id)
    const claudeEvents: AgentTraceStep[] = [];
    const claudeParser = createCliOutputParser(true, undefined, (s) => claudeEvents.push(s));
    claudeParser.push(
      JSON.stringify({
        type: 'stream_event',
        session_id: 'sess-claude-001',
        event: { type: 'content_block_start', index: 0, content_block: { type: 'thinking', thinking: '' } },
      }) + '\n',
    );
    claudeParser.push(
      JSON.stringify({
        type: 'stream_event',
        event: {
          type: 'content_block_delta',
          index: 0,
          delta: { type: 'thinking_delta', thinking: 'a'.repeat(70) },
        },
      }) + '\n',
    );
    claudeParser.push(
      JSON.stringify({
        type: 'stream_event',
        event: { type: 'content_block_stop', index: 0 },
      }) + '\n',
    );
    claudeParser.push(
      JSON.stringify({
        type: 'stream_event',
        event: {
          type: 'content_block_start',
          index: 1,
          content_block: { type: 'tool_use', id: 'toolu_read_1', name: 'Read', input: { file_path: 'src/app.ts' } },
        },
      }) + '\n',
    );
    claudeParser.push(
      JSON.stringify({
        type: 'user',
        message: { content: [{ type: 'tool_result', tool_use_id: 'toolu_read_1', is_error: false }] },
      }) + '\n',
    );
    claudeParser.push(
      JSON.stringify({
        type: 'stream_event',
        event: { type: 'content_block_delta', index: 2, delta: { type: 'text', text: '分析完成' } },
      }) + '\n',
    );
    const claudeRes = claudeParser.finish();
    expect(claudeRes.sessionId).toBe('sess-claude-001');
    expect(claudeRes.text).toBe('分析完成');
    expect(claudeRes.traceSteps?.length).toBe(2);
    expect(claudeRes.traceSteps?.[0]).toMatchObject({ kind: 'thinking', title: '思考分析', status: 'done' });
    expect(claudeRes.traceSteps?.[1]).toMatchObject({
      kind: 'tool_use',
      title: '读取文件',
      toolName: 'Read',
      detail: 'src/app.ts',
      status: 'done',
    });
    expect(claudeEvents.length).toBeGreaterThanOrEqual(4);

    // 2) Codex --json
    const codexParser = createCliOutputParser(true);
    codexParser.push(JSON.stringify({ type: 'thread.started', thread_id: 'thread-cdx-99' }) + '\n');
    codexParser.push(
      JSON.stringify({
        type: 'item.completed',
        item: { id: 'cmd_1', type: 'command_execution', command: 'npm test', exit_code: 0 },
      }) + '\n',
    );
    codexParser.push(
      JSON.stringify({
        type: 'item.completed',
        item: { id: 'msg_1', type: 'agent_message', text: 'Codex 测试通过' },
      }) + '\n',
    );
    const codexRes = codexParser.finish();
    expect(codexRes.sessionId).toBe('thread-cdx-99');
    expect(codexRes.traceSteps?.[0]).toMatchObject({
      kind: 'tool_use',
      title: '执行命令',
      detail: 'npm test',
      status: 'done',
    });

    // 3) Gemini stream-json
    const gemParser = createCliOutputParser(true);
    gemParser.push(JSON.stringify({ type: 'init', session_id: 'gem-sess-77' }) + '\n');
    gemParser.push(
      JSON.stringify({
        type: 'tool_use',
        tool_id: 'g_tool_1',
        tool_name: 'run_shell_command',
        parameters: { command: 'ls -la' },
      }) + '\n',
    );
    gemParser.push(
      JSON.stringify({ type: 'tool_result', tool_id: 'g_tool_1', status: 'error' }) + '\n',
    );
    gemParser.push(JSON.stringify({ type: 'message', role: 'assistant', content: '已完成' }) + '\n');
    const gemRes = gemParser.finish();
    expect(gemRes.sessionId).toBe('gem-sess-77');
    expect(gemRes.traceSteps?.[0]).toMatchObject({
      kind: 'tool_use',
      title: '执行命令',
      detail: 'ls -la',
      status: 'error',
    });

    // 4) OpenCode JSON
    const ocParser = createCliOutputParser(true);
    ocParser.push(
      JSON.stringify({
        type: 'tool_use',
        sessionID: 'ses_oc_42',
        part: {
          type: 'tool',
          callID: 'oc_1',
          tool: 'grep_search',
          state: { status: 'completed', input: { query: 'useOfficeStore' } },
        },
      }) + '\n',
    );
    ocParser.push(JSON.stringify({ type: 'text', part: { text: '找到调用点' } }) + '\n');
    const ocRes = ocParser.finish();
    expect(ocRes.sessionId).toBe('ses_oc_42');
    expect(ocRes.traceSteps?.[0]).toMatchObject({
      kind: 'tool_use',
      title: '检索代码',
      detail: 'useOfficeStore',
      status: 'done',
    });
  });

  it('2. builds valid session resume invocations for claude, codex, gemini, agy, and opencode', () => {
    const claudeStateless = buildCliInvocation({
      preset: 'claude',
      prompt: 'hi',
      streamJson: true,
    });
    expect(claudeStateless.args).toContain('--no-session-persistence');
    expect(claudeStateless.args).not.toContain('--resume');

    const claudePersistFirst = buildCliInvocation({
      preset: 'claude',
      prompt: 'hi',
      persistSession: true,
      streamJson: true,
    });
    expect(claudePersistFirst.args).not.toContain('--no-session-persistence');

    const claudeResume = buildCliInvocation({
      preset: 'claude',
      prompt: 'follow up',
      persistSession: true,
      sessionId: 'sess-1234',
      streamJson: true,
    });
    expect(claudeResume.args).toContain('--resume');
    expect(claudeResume.args).toContain('sess-1234');
    expect(claudeResume.args).not.toContain('--no-session-persistence');

    const codexResume = buildCliInvocation({
      preset: 'codex',
      prompt: 'follow up',
      permissionMode: 'read_repo',
      workingDir: '/tmp',
      sessionId: 'thread-5678',
      streamJson: true,
    });
    expect(codexResume.args.slice(0, 3)).toEqual(['exec', 'resume', '--skip-git-repo-check']);
    expect(codexResume.args).not.toContain('-s');
    expect(codexResume.args).not.toContain('-C');
    expect(codexResume.args).toContain('sandbox_mode="read-only"');
    expect(codexResume.args.slice(-2)).toEqual(['thread-5678', '-']);

    const geminiResume = buildCliInvocation({
      preset: 'gemini',
      prompt: 'hi',
      sessionId: 'gem-999',
      streamJson: true,
    });
    expect(geminiResume.args).toContain('--resume');
    expect(geminiResume.args).toContain('gem-999');

    const agyResume = buildCliInvocation({
      preset: 'agy',
      prompt: 'hi',
      sessionId: 'agy-888',
      streamJson: true,
    });
    expect(agyResume.args).toContain('--resume');
    expect(agyResume.args).toContain('agy-888');

    const ocResume = buildCliInvocation({
      preset: 'opencode',
      prompt: 'hi',
      sessionId: 'ses-oc-1',
      streamJson: true,
    });
    expect(ocResume.args).toContain('--session');
    expect(ocResume.args).toContain('ses-oc-1');
  });

  it('3. runs end-to-end WS trace events, DB cli_sessions resume, expired session fallback, /new reset, and probe routes', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ao-exec-exp-'));
    cleanups.push(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

    const stateFile = path.join(tmpDir, 'cli-invocations.json');
    const mockClaude = makeScript(
      tmpDir,
      'mock-claude.mjs',
      `import fs from 'node:fs';
       if (process.argv.includes('--version')) {
         process.stdout.write('2.1.0 (MockClaude)\\n');
         process.exit(0);
       }
       let stdinData = '';
       process.stdin.setEncoding('utf8');
       for await (const chunk of process.stdin) stdinData += chunk;
       if (stdinData.includes('只回复两个字：就绪')) {
         process.stdout.write('就绪');
         process.exit(0);
       }
       const resumeIdx = process.argv.indexOf('--resume');
       const resumeId = resumeIdx >= 0 ? process.argv[resumeIdx + 1] : null;
       const calls = fs.existsSync(${JSON.stringify(stateFile)})
         ? JSON.parse(fs.readFileSync(${JSON.stringify(stateFile)}, 'utf8'))
         : [];
       calls.push({ argv: process.argv.slice(2), resumeId, promptLen: stdinData.length });
       fs.writeFileSync(${JSON.stringify(stateFile)}, JSON.stringify(calls));
       if (resumeId === 'expired-sess-1') {
         process.stderr.write('No conversation found with session ID: expired-sess-1\\n');
         process.exit(1);
       }
       const sid = resumeId || (calls.length === 1 ? 'expired-sess-1' : 'fresh-sess-2');
       const frames = [
         { type: 'stream_event', session_id: sid, event: { type: 'content_block_start', index: 0, content_block: { type: 'tool_use', id: 'tu_1', name: 'Read', input: { file_path: 'README.md' } } } },
         { type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 'tu_1', is_error: false }] } },
         { type: 'stream_event', event: { type: 'content_block_delta', index: 1, delta: { type: 'text', text: resumeId ? '续聊响应成功' : '首次响应成功' } } },
         { type: 'result', session_id: sid, result: resumeId ? '续聊响应成功' : '首次响应成功' },
       ];
       for (const f of frames) process.stdout.write(JSON.stringify(f) + '\\n');`,
    );

    const app = await createAppServer({ dataDir: tmpDir, port: 0 });
    cleanups.push(() => app.close());
    const base = `http://127.0.0.1:${app.port}`;

    await fetch(`${base}/api/settings`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ cliPathOverrides: { claude: mockClaude } }),
    });

    const agent = (await (
      await fetch(`${base}/api/agents`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: 'TraceBot',
          department_id: 'dept-eng',
          color: '#4A6CF7',
          adapter_type: 'local_cli',
          config: { cliPreset: 'claude', cliCommand: mockClaude, model: 'claude-sonnet-4-5' },
        }),
      })
    ).json()) as AgentPublic;

    // Connect WS to observe real-time trace and created messages
    const traceEvents: AgentTraceStep[] = [];
    const createdAgentMessages: Message[] = [];
    const ws = new WebSocket(`ws://127.0.0.1:${app.port}/ws`);
    cleanups.push(() => {
      try {
        ws.close();
      } catch {
        // ignore
      }
    });
    await new Promise<void>((resolve, reject) => {
      ws.once('open', () => resolve());
      ws.once('error', reject);
    });
    ws.on('message', (raw) => {
      const ev = JSON.parse(String(raw)) as WSEvent;
      if (ev.type === 'message:trace') {
        traceEvents.push(ev.payload.step);
      } else if (ev.type === 'message:created' && ev.payload.sender_type === 'agent') {
        createdAgentMessages.push(ev.payload);
      }
    });

    const waitForAgentCount = async (expectedCount: number) => {
      const deadline = Date.now() + 8000;
      while (createdAgentMessages.length < expectedCount && Date.now() < deadline) {
        await new Promise((r) => setTimeout(r, 40));
      }
      expect(createdAgentMessages.length).toBeGreaterThanOrEqual(expectedCount);
      return createdAgentMessages[expectedCount - 1];
    };

    // Turn 1: fresh session captures expired-sess-1 & emits traceSteps
    await fetch(`${base}/api/messages`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ room_id: 'room-main', content: '@TraceBot 第一轮检查代码' }),
    });
    const msg1 = await waitForAgentCount(1);
    expect(msg1.content).toBe('首次响应成功');
    expect(msg1.metadata?.cliSessionId).toBe('expired-sess-1');
    expect(msg1.metadata?.cliResumed).toBeUndefined();
    expect(msg1.metadata?.traceSteps?.length).toBe(1);
    expect(msg1.metadata?.traceSteps?.[0]).toMatchObject({
      title: '读取文件',
      toolName: 'Read',
      detail: 'README.md',
      status: 'done',
    });
    expect(traceEvents.length).toBeGreaterThanOrEqual(2);

    const sessAfter1 = (await (
      await fetch(`${base}/api/agents/${agent.id}/session?room_id=room-main`)
    ).json()) as { session: CliSessionInfo | null; supportsSessionResume: boolean };
    expect(sessAfter1.supportsSessionResume).toBe(true);
    expect(sessAfter1.session?.session_id).toBe('expired-sess-1');
    expect(sessAfter1.session?.turn_count).toBe(1);

    // Turn 2: passes --resume expired-sess-1 -> fails -> auto retries cleanly as fresh-sess-2
    await fetch(`${base}/api/messages`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ room_id: 'room-main', content: '@TraceBot 第二轮继续' }),
    });
    const msg2 = await waitForAgentCount(2);
    expect(msg2.content).toBe('首次响应成功');
    expect(msg2.metadata?.cliSessionId).toBe('fresh-sess-2');
    expect(msg2.metadata?.cliResumed).toBeUndefined();

    // Turn 3: passes --resume fresh-sess-2 -> succeeds cleanly as resumed!
    await fetch(`${base}/api/messages`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ room_id: 'room-main', content: '@TraceBot 第三轮续聊' }),
    });
    const msg3 = await waitForAgentCount(3);
    expect(msg3.content).toBe('续聊响应成功');
    expect(msg3.metadata?.cliResumed).toBe(true);
    expect(msg3.metadata?.cliSessionId).toBe('fresh-sess-2');

    const sessAfter3 = (await (
      await fetch(`${base}/api/agents/${agent.id}/session?room_id=room-main`)
    ).json()) as { session: CliSessionInfo | null };
    expect(sessAfter3.session?.turn_count).toBe(2);

    // Changing model via Inspector PATCH invalidates existing session
    await fetch(`${base}/api/agents/${agent.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ config: { model: 'claude-opus-4-1' } }),
    });
    const sessAfterModelPatch = (await (
      await fetch(`${base}/api/agents/${agent.id}/session?room_id=room-main`)
    ).json()) as { session: CliSessionInfo | null };
    expect(sessAfterModelPatch.session).toBeNull();

    // Re-run a turn to create a session again, then clear with /new
    await fetch(`${base}/api/messages`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ room_id: 'room-main', content: '@TraceBot 重建会话' }),
    });
    await waitForAgentCount(4);
    await fetch(`${base}/api/messages`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ room_id: 'room-main', content: '/new' }),
    });
    const sessAfterNew = (await (
      await fetch(`${base}/api/agents/${agent.id}/session?room_id=room-main`)
    ).json()) as { session: CliSessionInfo | null };
    expect(sessAfterNew.session).toBeNull();

    // Fast probe + Live probe by agent ID
    const fastProbe = (await (
      await fetch(`${base}/api/agents/${agent.id}/probe`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ liveProbe: false }),
      })
    ).json()) as { ok: boolean; version?: string };
    expect(fastProbe.ok).toBe(true);
    expect(fastProbe.version).toBe('2.1.0 (MockClaude)');

    const liveProbe = (await (
      await fetch(`${base}/api/agents/${agent.id}/probe`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ liveProbe: true }),
      })
    ).json()) as { ok: boolean; sampleOutput?: string };
    expect(liveProbe.ok).toBe(true);
    expect(liveProbe.sampleOutput).toContain('就绪');

    // Failing CLI turn persists sanitized cliDiagnostic without leaking cliEnv secrets
    const failingCli = makeScript(
      tmpDir,
      'fail-cli.mjs',
      `process.stderr.write('authentication token missing in local profile');\nprocess.exit(42);`,
    );
    const failAgent = (await (
      await fetch(`${base}/api/agents`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: 'FailDiagBot',
          department_id: 'dept-eng',
          color: '#E11D48',
          adapter_type: 'local_cli',
          config: {
            cliPreset: 'custom',
            cliCommand: failingCli,
            cliEnv: { MY_SECRET_TOKEN: 'secret-val-do-not-leak' },
          },
        }),
      })
    ).json()) as AgentPublic;

    await fetch(`${base}/api/messages`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ room_id: 'room-main', content: `@${failAgent.name} 触发失败诊断` }),
    });
    const failMsg = await waitForAgentCount(5);
    expect(failMsg.content).toContain('执行出错');
    expect(failMsg.metadata?.cliDiagnostic).toMatchObject({
      command: 'fail-cli.mjs',
      exitCode: 42,
    });
    expect(failMsg.metadata?.cliDiagnostic?.stderrSnippet).toContain('authentication token missing');
    expect(JSON.stringify(failMsg)).not.toContain('secret-val-do-not-leak');
  }, 15_000);
});
