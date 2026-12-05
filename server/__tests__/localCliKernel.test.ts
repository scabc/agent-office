import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { AgentPublic } from '../../shared/types.ts';
import { findCliExecutable } from '../adapters/discover.ts';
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

describe('Local-CLI-first kernel & auto discovery', () => {
  it('1. auto-detects local CLI in BrainEngine auto mode with zero API keys and executes clean runRawPrompt', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ao-cli-brain-'));
    cleanups.push(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

    const capturedPromptPath = path.join(tmpDir, 'captured-prompt.txt');
    // Mock claude CLI reading prompt from stdin (same stdio contract as claude -p)
    const fakeClaudeCli = makeScript(
      tmpDir,
      'fake-claude.mjs',
      `import fs from 'node:fs';
       let input = '';
       process.stdin.on('data', (c) => { input += String(c); });
       process.stdin.on('end', () => {
         fs.writeFileSync(${JSON.stringify(capturedPromptPath)}, input, 'utf8');
         process.stdout.write(JSON.stringify({
           rationale: '本地 Claude CLI 完成需求分析与指派',
           targetAgentIds: ['前端工程师'],
           tasks: [],
           suggestMeetingTopic: ''
         }));
       });`,
    );

    const app = await createAppServer({ dataDir: tmpDir, port: 0 });
    cleanups.push(() => app.close());

    const fe = app.repo.createAgent({
      name: '前端工程师',
      department_id: 'dept-eng',
      color: '#4A6CF7',
      adapter_type: 'mock',
    });

    await fetch(`http://127.0.0.1:${app.port}/api/settings`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        brainSource: 'auto',
        cliPathOverrides: { claude: fakeClaudeCli },
      }),
    });

    const status = app.brain.getStatus();
    expect(status.source).toBe('auto');
    expect(status.resolvedSource).toBe('local_cli');
    expect(status.mode).toBe('live');
    expect(status.cliPreset).toBe('claude');
    expect(status.hasLiveKey).toBe(false);

    const plan = await app.brain.routeAndPlan({
      content: '优化桌面端托盘菜单体验',
      onlineAgents: app.repo.listAgentsInternal(),
      departments: app.repo.listDepartments(),
      memories: [],
      forcePlan: false,
    });
    expect(plan.mode).toBe('live');
    expect(plan.targetAgentIds).toEqual([fe.id]);
    expect(plan.rationale).toContain('本地 Claude CLI');

    const promptSent = fs.readFileSync(capturedPromptPath, 'utf8');
    expect(promptSent).toContain('优化桌面端托盘菜单体验');
    // Must not inject agent chat persona boilerplate into BrainEngine prompt
    expect(promptSent).not.toContain('你是 Agent Office 中的虚拟团队成员');
  });

  it('2. detects host-installed CLIs automatically when allowHostCliAutoDetect is enabled with zero keys', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ao-host-cli-'));
    cleanups.push(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

    // Ensure clean CI runners without global AI CLIs still exercise real PATH auto-discovery
    const tmpBinDir = path.join(tmpDir, 'bin');
    fs.mkdirSync(tmpBinDir, { recursive: true });
    const stubPath = path.join(tmpBinDir, process.platform === 'win32' ? 'claude.cmd' : 'claude');
    if (process.platform === 'win32') {
      fs.writeFileSync(stubPath, '@echo off\r\necho claude 1.0.0\r\n', 'utf8');
    } else {
      fs.writeFileSync(stubPath, '#!/bin/sh\necho "claude 1.0.0"\n', 'utf8');
      fs.chmodSync(stubPath, 0o755);
    }
    const prevPath = process.env.PATH;
    process.env.PATH = prevPath ? `${tmpBinDir}${path.delimiter}${prevPath}` : tmpBinDir;
    cleanups.push(() => {
      if (prevPath === undefined) {
        delete process.env.PATH;
      } else {
        process.env.PATH = prevPath;
      }
    });

    const app = await createAppServer({
      dataDir: tmpDir,
      port: 0,
      allowHostCliAutoDetect: true,
    });
    cleanups.push(() => app.close());

    const status = await (await fetch(`http://127.0.0.1:${app.port}/api/brain/status`)).json();
    expect(status.source).toBe('auto');
    expect(status.resolvedSource).toBe('local_cli');
    expect(status.mode).toBe('live');
    expect(Array.isArray(status.detectedClis)).toBe(true);
    expect(status.detectedClis.length).toBeGreaterThanOrEqual(1);

    const testRes = await (await fetch(`http://127.0.0.1:${app.port}/api/brain/test`, { method: 'POST' })).json();
    expect(testRes.ok).toBe(true);
    expect(testRes.resolvedSource).toBe('local_cli');
    expect(testRes.mode).toBe('live');
  });

  it('3. seeds local CLI team via POST /api/local-cli/seed-team without duplicates', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ao-seed-cli-'));
    cleanups.push(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

    const cliA = makeScript(tmpDir, 'cli-claude.mjs', `process.stdout.write('ok');`);
    const cliB = makeScript(tmpDir, 'cli-qwen.mjs', `process.stdout.write('ok');`);

    const app = await createAppServer({ dataDir: tmpDir, port: 0 });
    cleanups.push(() => app.close());
    const base = `http://127.0.0.1:${app.port}`;

    await fetch(`${base}/api/settings`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        cliPathOverrides: { claude: cliA, qwen: cliB },
      }),
    });

    const r1 = await fetch(`${base}/api/local-cli/seed-team`, { method: 'POST' });
    expect(r1.status).toBe(201);
    const data1 = (await r1.json()) as { agents: AgentPublic[]; totalInstalled: number };
    expect(data1.agents.length).toBeGreaterThanOrEqual(2);
    expect(data1.agents.some((a) => a.config_summary.cliPreset === 'claude')).toBe(true);
    expect(data1.agents.some((a) => a.config_summary.cliPreset === 'qwen')).toBe(true);

    // Second call skips already-imported presets cleanly
    const countBefore = app.repo.listAgentsPublic().length;
    const r2 = await fetch(`${base}/api/local-cli/seed-team`, { method: 'POST' });
    expect(r2.status).toBe(201);
    const data2 = (await r2.json()) as { agents: AgentPublic[] };
    expect(data2.agents.length).toBe(0);
    expect(app.repo.listAgentsPublic().length).toBe(countBefore);
  });

  it('4. resolves executables from overrides and PATH via findCliExecutable', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ao-find-cli-'));
    cleanups.push(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

    const bin = makeScript(tmpDir, 'my-custom-tool', `process.exit(0);`);
    expect(findCliExecutable('my-custom-tool', bin)).toBe(bin);
    expect(findCliExecutable('nonexistent-tool-xyz', '/tmp/definitely-missing-bin')).toBeNull();

    const prevPath = process.env.PATH;
    try {
      process.env.PATH = `${tmpDir}${path.delimiter}${prevPath || ''}`;
      expect(findCliExecutable('my-custom-tool')).toBe(bin);
    } finally {
      process.env.PATH = prevPath;
    }
  });
});
