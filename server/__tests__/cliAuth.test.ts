import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  discoverLocalClis,
  parseClaudeAuthStatus,
  parseCodexAuthStatus,
  parseKiroWhoami,
  parseOpencodeAuthList,
} from '../adapters/discover.ts';
import { createAppServer } from '../index.ts';

const cleanups: Array<() => Promise<void> | void> = [];

afterEach(async () => {
  delete process.env.AGENT_OFFICE_DISABLE_TERMINAL_LAUNCH;
  for (const fn of cleanups.splice(0).reverse()) {
    await fn();
  }
});

describe('Local CLI Auth Detection & Terminal Login Launcher', () => {
  it('1. parses Claude, Codex, OpenCode, and Kiro auth statuses accurately', () => {
    expect(
      parseClaudeAuthStatus(
        JSON.stringify({ loggedIn: true, authMethod: 'oauth_token' }),
        false,
      ),
    ).toEqual({ authStatus: 'authenticated', authDetail: '已登录 · OAuth' });

    expect(parseClaudeAuthStatus(JSON.stringify({ loggedIn: false }), false)).toMatchObject({
      authStatus: 'unauthenticated',
    });
    expect(parseClaudeAuthStatus('', true)).toEqual({
      authStatus: 'authenticated',
      authDetail: '已配置 ANTHROPIC_API_KEY',
    });

    expect(parseCodexAuthStatus('Logged in using ChatGPT', false)).toEqual({
      authStatus: 'authenticated',
      authDetail: '已登录 · ChatGPT',
    });
    expect(parseCodexAuthStatus('Not logged in', false)).toMatchObject({
      authStatus: 'unauthenticated',
    });

    expect(parseOpencodeAuthList('OpenCode Personal stored', [])).toEqual({
      authStatus: 'authenticated',
      authDetail: '已登录 · 本机凭证/环境变量',
    });
    expect(parseOpencodeAuthList('', [])).toMatchObject({ authStatus: 'unauthenticated' });

    expect(parseKiroWhoami('alice@example.com', true, false)).toEqual({
      authStatus: 'authenticated',
      authDetail: '已登录 · alice@example.com',
    });
    expect(parseKiroWhoami('Not logged in', false, false)).toMatchObject({
      authStatus: 'unauthenticated',
    });
    expect(parseKiroWhoami('Not logged in', false, true)).toEqual({
      authStatus: 'authenticated',
      authDetail: '已配置 KIRO_API_KEY',
    });
  });

  it('2. populates authStatus, loginCommand, and authEnvKeys in discoverLocalClis and enforces static allowlist on POST /api/adapters/auth/launch', async () => {
    const clis = await discoverLocalClis();
    const claude = clis.find((c) => c.id === 'claude');
    const kiro = clis.find((c) => c.id === 'kiro');
    expect(claude?.loginCommand).toBe('claude auth login');
    expect(claude?.authEnvKeys).toContain('ANTHROPIC_API_KEY');
    expect(kiro?.loginCommand).toBe('kiro-cli login');
    expect(kiro?.authEnvKeys).toContain('KIRO_API_KEY');
    for (const c of clis.filter((x) => x.installed)) {
      expect(['authenticated', 'partial', 'unauthenticated', 'offline', 'unknown']).toContain(
        c.authStatus,
      );
      expect(typeof c.authDetail).toBe('string');
    }

    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ao-auth-launch-'));
    cleanups.push(() => fs.rmSync(tmpDir, { recursive: true, force: true }));
    process.env.AGENT_OFFICE_DISABLE_TERMINAL_LAUNCH = '1';

    const app = await createAppServer({ dataDir: tmpDir, port: 0 });
    cleanups.push(() => app.close());
    const base = `http://127.0.0.1:${app.port}`;

    for (const [preset, expectedCmd] of [
      ['kiro', 'kiro-cli login'],
      ['claude', 'claude auth login'],
      ['codex', 'codex login'],
      ['opencode', 'opencode auth login'],
    ]) {
      const r = await fetch(`${base}/api/adapters/auth/launch`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ preset }),
      });
      expect(r.status).toBe(200);
      const data = (await r.json()) as { ok: boolean; launched: boolean; command: string };
      expect(data.ok).toBe(true);
      expect(data.launched).toBe(false);
      expect(data.command).toBe(expectedCmd);
    }

    // Disallow arbitrary command injection / custom / unsupported presets
    for (const badPreset of ['custom', 'claude; rm -rf /', 'aider', '']) {
      const badRes = await fetch(`${base}/api/adapters/auth/launch`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ preset: badPreset }),
      });
      expect(badRes.status).toBe(400);
    }
  });
});
