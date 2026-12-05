import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { AgentPublic } from '../../shared/types.ts';
import {
  buildCliInvocation,
  CLI_DRIVERS,
  createCliOutputParser,
  parseCliCommandLine,
} from '../adapters/cliDrivers.ts';
import { LocalCliAdapter } from '../adapters/localCli.ts';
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

describe('Local CLI Kernel & Studio 2.0', () => {
  it('1. registers all 15 built-in CLI drivers and supports permission modes & custom temp_file invocation', () => {
    const ids = CLI_DRIVERS.map((d) => d.id);
    expect(ids).toEqual([
      'claude',
      'codex',
      'gemini',
      'agy',
      'opencode',
      'kiro',
      'openclaw',
      'qwen',
      'aider',
      'ollama',
      'cursor',
      'goose',
      'amp',
      'copilot',
      'llm',
    ]);

    const parsedQuoted = parseCliCommandLine(`my-agent --flag "hello world" -f {{prompt_file}}`);
    expect(parsedQuoted.command).toBe('my-agent');
    expect(parsedQuoted.args).toEqual(['--flag', 'hello world', '-f', '{{prompt_file}}']);
    expect(parsedQuoted.inputMode).toBe('temp_file');

    const claudeChat = buildCliInvocation({
      preset: 'claude',
      prompt: 'hi',
      permissionMode: 'chat_only',
      streamJson: true,
    });
    expect(claudeChat.args).toContain('--tools');
    expect(claudeChat.args).toContain('--output-format');
    expect(claudeChat.args).toContain('stream-json');

    const agyWrite = buildCliInvocation({
      preset: 'agy',
      prompt: 'fix bug',
      permissionMode: 'workspace_write',
      workingDir: '/tmp',
      streamJson: true,
    });
    expect(agyWrite.args).toContain('accept-edits');
    expect(agyWrite.args).toContain('--add-dir');
    expect(agyWrite.useStreamJsonParser).toBe(true);

    const kiroRead = buildCliInvocation({
      preset: 'kiro',
      prompt: 'inspect repo',
      permissionMode: 'read_repo',
    });
    expect(kiroRead.args).toContain('--no-interactive');
    expect(kiroRead.args).toContain('--trust-workspace');
    expect(kiroRead.args.some((a) => a.includes('fs_read'))).toBe(true);

    const customTemp = buildCliInvocation({
      preset: 'custom',
      cliArgs: ['--prompt-file={{prompt_file}}'],
      prompt: 'temp payload check',
    });
    expect(customTemp.tempFiles.length).toBe(1);
    expect(fs.readFileSync(customTemp.tempFiles[0], 'utf8')).toBe('temp payload check');
    fs.unlinkSync(customTemp.tempFiles[0]);
  });

  it('2. parses Claude/Agy stream-json, Codex --json, Gemini stream-json, OpenClaw json, and plain text fallback', () => {
    // Claude / Agy stream-json with partial deltas + redundant assistant summary + cost
    const claudeDeltas: string[] = [];
    const claudeParser = createCliOutputParser(true, (d) => claudeDeltas.push(d));
    claudeParser.push(
      JSON.stringify({ type: 'stream_event', event: { delta: { text: '你好' } } }) + '\n',
    );
    claudeParser.push(
      JSON.stringify({ type: 'stream_event', event: { delta: { text: '世界' } } }) + '\n',
    );
    claudeParser.push(
      JSON.stringify({
        type: 'assistant',
        message: { content: [{ type: 'text', text: '你好世界' }] },
      }) + '\n',
    );
    claudeParser.push(
      JSON.stringify({
        type: 'result',
        result: '你好世界',
        total_cost_usd: 0.0123,
        usage: { input_tokens: 100, output_tokens: 50 },
      }) + '\n',
    );
    const claudeRes = claudeParser.finish();
    expect(claudeDeltas).toEqual(['你好', '世界']);
    expect(claudeRes.text).toBe('你好世界');
    expect(claudeRes.usageCost).toBeCloseTo(0.0123, 5);
    expect(claudeRes.inputTokens).toBe(100);
    expect(claudeRes.outputTokens).toBe(50);

    // Codex --json
    const codexParser = createCliOutputParser(true);
    codexParser.push(
      JSON.stringify({
        type: 'item.completed',
        item: { type: 'agent_message', text: 'Codex 已审查完毕' },
      }) + '\n',
    );
    codexParser.push(
      JSON.stringify({ type: 'turn.completed', usage: { input_tokens: 200, output_tokens: 40 } }) +
        '\n',
    );
    const codexRes = codexParser.finish();
    expect(codexRes.text).toBe('Codex 已审查完毕');
    expect(codexRes.usageCost).toBeGreaterThan(0);

    // OpenClaw --json payloads
    const clawParser = createCliOutputParser(true);
    clawParser.push(JSON.stringify({ payloads: [{ text: 'OpenClaw 本地完成' }] }) + '\n');
    expect(clawParser.finish().text).toBe('OpenClaw 本地完成');

    // Plain-text mode leaves arbitrary JSON untouched (BrainEngine compatibility)
    const rawJsonText = JSON.stringify({ rationale: '路由给程墨', targetAgentIds: ['程墨'] });
    const plainParser = createCliOutputParser(false);
    plainParser.push(rawJsonText);
    expect(plainParser.finish().text).toBe(rawJsonText);
  });

  it('3. enforces workingDir check, sanitizes blocked env vars, supports temp_file & liveProbe /api/agents/test', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ao-cli2-'));
    cleanups.push(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

    const workDir = path.join(tmpDir, 'repo');
    fs.mkdirSync(workDir, { recursive: true });

    const probeCli = makeScript(
      tmpDir,
      'probe-cli.mjs',
      `import fs from 'node:fs';
       if (process.argv.includes('--version')) {
         process.stdout.write('probe-cli 2.0.1\\n');
         process.exit(0);
       }
       const promptFileIdx = process.argv.indexOf('--pfile');
       const payload = promptFileIdx >= 0 ? fs.readFileSync(process.argv[promptFileIdx + 1], 'utf8') : '';
       process.stdout.write(JSON.stringify({
         hasPayload: payload.includes('就绪') || payload.includes('真实工作区'),
         proxy: process.env.HTTPS_PROXY || '',
         blocked: process.env.LD_PRELOAD || process.env.DYLD_INSERT_LIBRARIES || '',
         cwd: process.cwd(),
       }));`,
    );

    const adapter = new LocalCliAdapter();
    const res = await adapter.runStructuredPrompt({
      preset: 'custom',
      cliCommand: probeCli,
      cliArgs: ['--pfile', '{{prompt_file}}'],
      cliInputMode: 'temp_file',
      workingDir: workDir,
      cliEnv: {
        HTTPS_PROXY: 'http://127.0.0.1:7890',
        LD_PRELOAD: '/tmp/evil.so',
        DYLD_INSERT_LIBRARIES: '/tmp/evil.dylib',
      },
      prompt: '真实工作区核验',
      streamJson: false,
    });
    const parsed = JSON.parse(res.text) as {
      cwd: string;
      proxy: string;
      blocked: string;
      hasPayload: boolean;
    };
    expect(fs.realpathSync(parsed.cwd)).toBe(fs.realpathSync(workDir));
    expect(parsed.proxy).toBe('http://127.0.0.1:7890');
    expect(parsed.blocked).toBe('');
    expect(parsed.hasPayload).toBe(true);

    const app = await createAppServer({ dataDir: tmpDir, port: 0 });
    cleanups.push(() => app.close());
    const base = `http://127.0.0.1:${app.port}`;

    // Invalid workingDir fails fast
    const badDirRes = await (
      await fetch(`${base}/api/agents/test`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          adapter_type: 'local_cli',
          config: { cliPreset: 'custom', cliCommand: probeCli, workingDir: '/nonexistent-dir-xyz' },
        }),
      })
    ).json();
    expect(badDirRes.ok).toBe(false);

    // Fast test + live probe test
    const fastRes = await (
      await fetch(`${base}/api/agents/test`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          adapter_type: 'local_cli',
          config: { cliPreset: 'custom', cliCommand: probeCli, workingDir: workDir },
          liveProbe: false,
        }),
      })
    ).json();
    expect(fastRes.ok).toBe(true);
    expect(fastRes.version).toBe('probe-cli 2.0.1');

    const liveRes = await (
      await fetch(`${base}/api/agents/test`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          adapter_type: 'local_cli',
          config: {
            cliPreset: 'custom',
            cliCommand: probeCli,
            cliArgs: ['--pfile', '{{prompt_file}}'],
            workingDir: workDir,
          },
          liveProbe: true,
        }),
      })
    ).json();
    expect(liveRes.ok).toBe(true);
    expect(liveRes.sampleOutput).toContain('"hasPayload":true');
    expect(typeof liveRes.latencyMs).toBe('number');
  });

  it('4. supports selective batch import with workingDir & permissionMode and protects cliEnv secrets in AgentPublic', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ao-seed-sel-'));
    cleanups.push(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

    const workDir = path.join(tmpDir, 'workspace');
    fs.mkdirSync(workDir, { recursive: true });
    const fakeAgy = makeScript(tmpDir, 'fake-agy.mjs', `process.stdout.write('ok');`);
    const fakeKiro = makeScript(tmpDir, 'fake-kiro.mjs', `process.stdout.write('ok');`);

    const app = await createAppServer({ dataDir: tmpDir, port: 0 });
    cleanups.push(() => app.close());
    const base = `http://127.0.0.1:${app.port}`;

    await fetch(`${base}/api/settings`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        cliPathOverrides: { agy: fakeAgy, kiro: fakeKiro },
      }),
    });

    const seedRes = await fetch(`${base}/api/local-cli/seed-team`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        presetIds: ['agy'],
        workingDir: workDir,
        permissionMode: 'read_repo',
      }),
    });
    expect(seedRes.status).toBe(201);
    const seedData = (await seedRes.json()) as { agents: AgentPublic[] };
    expect(seedData.agents.length).toBe(1);
    expect(seedData.agents[0].config_summary.cliPreset).toBe('agy');
    expect(seedData.agents[0].config_summary.workingDir).toBe(workDir);
    expect(seedData.agents[0].config_summary.cliPermissionMode).toBe('read_repo');

    // cliEnv values must never leak in public response, only cliEnvKeys
    const created = (await (
      await fetch(`${base}/api/agents`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: 'EnvAgent',
          department_id: 'dept-eng',
          color: '#4A6CF7',
          adapter_type: 'local_cli',
          config: {
            cliPreset: 'agy',
            cliEnv: { SECRET_TOKEN: 'super-secret-value' },
          },
        }),
      })
    ).json()) as AgentPublic;
    expect(created.config_summary.cliEnvKeys).toEqual(['SECRET_TOKEN']);
    expect(JSON.stringify(created)).not.toContain('super-secret-value');
  });
});
