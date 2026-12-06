import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { AgentPublic } from '../../shared/types.ts';
import {
  DEFAULT_CLI_IDLE_TIMEOUT_SEC,
  DEFAULT_CLI_TOTAL_TIMEOUT_SEC,
  LocalCliAdapter,
  MAX_CLI_IDLE_TIMEOUT_SEC,
  MAX_CLI_TOTAL_TIMEOUT_SEC,
  resolveCliTimeoutPolicy,
} from '../adapters/localCli.ts';
import type { AgentInternal } from '../db/repo.ts';
import { computeTurnDeadlineMs } from '../engine/orchestrator.ts';
import { createAppServer } from '../index.ts';

const cleanups: Array<() => Promise<void> | void> = [];

afterEach(async () => {
  for (const fn of cleanups.splice(0).reverse()) {
    await fn();
  }
});

function makeNodeScript(dir: string, filename: string, body: string): string {
  const fullPath = path.join(dir, filename);
  fs.writeFileSync(fullPath, `#!/usr/bin/env node\n${body}\n`, 'utf8');
  fs.chmodSync(fullPath, 0o755);
  return fullPath;
}

describe('Long-running CLI timeout policy & activity renewal', () => {
  it('resolves defaults, explicit zero (unlimited/disabled), and upper bounds', () => {
    expect(resolveCliTimeoutPolicy({})).toEqual({
      totalMs: DEFAULT_CLI_TOTAL_TIMEOUT_SEC * 1000,
      idleMs: DEFAULT_CLI_IDLE_TIMEOUT_SEC * 1000,
    });
    expect(resolveCliTimeoutPolicy({ cliTimeoutSec: 0, cliIdleTimeoutSec: 0 })).toEqual({
      totalMs: 0,
      idleMs: 0,
    });
    expect(resolveCliTimeoutPolicy({ cliTimeoutSec: 99999, cliIdleTimeoutSec: 99999 })).toEqual({
      totalMs: MAX_CLI_TOTAL_TIMEOUT_SEC * 1000,
      idleMs: MAX_CLI_IDLE_TIMEOUT_SEC * 1000,
    });
    expect(resolveCliTimeoutPolicy({ cliTimeoutSec: 5, cliIdleTimeoutSec: 3 })).toEqual({
      totalMs: 15_000,
      idleMs: 15_000,
    });
  });

  it('aligns Orchestrator turn deadline with local_cli timeout config (null when 0)', () => {
    const baseAgent: AgentInternal = {
      id: 'ag-1',
      name: 'OpenCode',
      department_id: 'dept-eng',
      avatar_seed: 'seed',
      color: '#4A6CF7',
      role_prompt: '',
      adapter_type: 'local_cli',
      config: { cliPreset: 'opencode', cliCommand: 'opencode' },
      status: 'idle',
      quota_limit: 10,
      quota_used: 0,
      desk_slot: 0,
      created_at: new Date().toISOString(),
    };

    expect(computeTurnDeadlineMs(baseAgent)).toBe(615_000);
    expect(
      computeTurnDeadlineMs({
        ...baseAgent,
        config: { ...baseAgent.config, cliTimeoutSec: 1800 },
      }),
    ).toBe(1_815_000);
    expect(
      computeTurnDeadlineMs({
        ...baseAgent,
        config: { ...baseAgent.config, cliTimeoutSec: 0 },
      }),
    ).toBeNull();
    expect(
      computeTurnDeadlineMs({
        ...baseAgent,
        adapter_type: 'openai_compat',
      }),
    ).toBe(300_000);
  });

  it('resets idle timeout whenever subprocess streams output (supports long active runs)', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ao-long-active-'));
    cleanups.push(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

    // Emits startup line + chunks every 150ms across ~900ms, exceeding 700ms idleMs if not renewed
    const script = makeNodeScript(
      tmpDir,
      'active-worker.mjs',
      `
        process.stdout.write('step-0\\n');
        let count = 0;
        const timer = setInterval(() => {
          count += 1;
          process.stdout.write('step-' + count + '\\n');
          if (count >= 6) {
            clearInterval(timer);
            process.exit(0);
          }
        }, 150);
      `,
    );

    const adapter = new LocalCliAdapter();
    const res = await adapter.runRawPrompt({
      preset: 'custom',
      cliCommand: script,
      cliArgs: ['{{prompt}}'],
      cliInputMode: 'stdin',
      prompt: 'long task',
      timeoutOverrideMs: { totalMs: 0, idleMs: 700 },
    });

    expect(res).toContain('step-0');
    expect(res).toContain('step-6');
  });

  it('terminates hung subprocess on silence idle timeout and enforces positive total wall cap', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ao-long-caps-'));
    cleanups.push(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

    const silentScript = makeNodeScript(
      tmpDir,
      'silent-hang.mjs',
      `setTimeout(() => process.exit(0), 5000);`,
    );
    const noisyScript = makeNodeScript(
      tmpDir,
      'infinite-chatty.mjs',
      `setInterval(() => process.stdout.write('tick\\n'), 50);`,
    );

    const adapter = new LocalCliAdapter();

    await expect(
      adapter.runRawPrompt({
        preset: 'custom',
        cliCommand: silentScript,
        cliArgs: ['{{prompt}}'],
        cliInputMode: 'stdin',
        prompt: 'hang',
        timeoutOverrideMs: { totalMs: 0, idleMs: 180 },
      }),
    ).rejects.toThrow('长时间无输出超时');

    await expect(
      adapter.runRawPrompt({
        preset: 'custom',
        cliCommand: noisyScript,
        cliArgs: ['{{prompt}}'],
        cliInputMode: 'stdin',
        prompt: 'cap',
        timeoutOverrideMs: { totalMs: 240, idleMs: 1000 },
      }),
    ).rejects.toThrow('总执行超时');
  });

  it('persists cliTimeoutSec=0 and cliIdleTimeoutSec across POST/PATCH agent routes', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ao-long-rest-'));
    cleanups.push(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

    const app = await createAppServer({ dataDir: tmpDir, port: 0 });
    cleanups.push(() => app.close());
    const base = `http://127.0.0.1:${app.port}`;

    const createdRes = await fetch(`${base}/api/agents`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'OpenCode 长任务专员',
        department_id: 'dept-eng',
        color: '#4A6CF7',
        adapter_type: 'local_cli',
        config: {
          cliPreset: 'opencode',
          cliCommand: 'opencode',
          cliTimeoutSec: 0,
          cliIdleTimeoutSec: 240,
        },
      }),
    });
    expect(createdRes.status).toBe(201);
    const created = (await createdRes.json()) as AgentPublic;
    expect(created.config_summary.cliTimeoutSec).toBe(0);
    expect(created.config_summary.cliIdleTimeoutSec).toBe(240);

    const patchRes = await fetch(`${base}/api/agents/${created.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        config: {
          cliTimeoutSec: 1800,
          cliIdleTimeoutSec: 0,
        },
      }),
    });
    expect(patchRes.status).toBe(200);
    const patched = (await patchRes.json()) as AgentPublic;
    expect(patched.config_summary.cliTimeoutSec).toBe(1800);
    expect(patched.config_summary.cliIdleTimeoutSec).toBe(0);
  });
});
