import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { CliModelsResponse } from '../../shared/types.ts';
import {
  parseAgyModelsOutput,
  parseClaudeLocalModels,
  parseCodexModelsCache,
  parseGeminiModelsOutput,
  parseKiroModelsOutput,
  parseOpenclawModelsOutput,
  parseOpencodeModelsOutput,
} from '../adapters/cliModels.ts';
import { createAppServer } from '../index.ts';

const cleanups: Array<() => Promise<void> | void> = [];

afterEach(async () => {
  for (const fn of cleanups.splice(0).reverse()) {
    await fn();
  }
});

describe('Visual CLI & Live Model Discovery', () => {
  it('1. parses agy, gemini, opencode, openclaw, and kiro model discovery outputs cleanly', () => {
    const agyRaw = `Fetching available models...
gemini-4-neon-xhigh\tGemini 4 Neon (XHigh)
claude-sonnet-5-5-medium\tClaude Sonnet 5.5 (Medium)
gemini-4-hydrogen-low\tGemini 4 Hydrogen (Low)`;
    const agy = parseAgyModelsOutput(agyRaw);
    expect(agy.length).toBe(3);
    expect(agy[0]).toMatchObject({ id: 'gemini-4-neon-xhigh', provider: 'Google', tier: 'flagship', source: 'live' });
    expect(agy[1]).toMatchObject({ id: 'claude-sonnet-5-5-medium', provider: 'Anthropic', tier: 'balanced' });
    expect(agy[2]).toMatchObject({ id: 'gemini-4-hydrogen-low', tier: 'fast' });

    const gemRaw = `Available Gemini Models:

auto (Auto)
  Description:   Let Gemini CLI decide best model
  Context limit: 1,048,576 input tokens / 65,536 output tokens

gemini-2.5-pro (gemini-2.5-pro)
  Context limit: 1,048,576 input tokens / 65,536 output tokens`;
    const gem = parseGeminiModelsOutput(gemRaw);
    expect(gem.length).toBe(2);
    expect(gem[0]).toMatchObject({ id: 'auto', isDefault: true, contextWindow: '1M' });
    expect(gem[1]).toMatchObject({ id: 'gemini-2.5-pro', tier: 'flagship', contextWindow: '1M' });

    const oc = parseOpencodeModelsOutput(
      `opencode/deepseek-v4.1-flash-free\nmagpie/codex/gpt-6.2-sol\nanthropic/claude-sonnet-4`,
    );
    expect(oc.length).toBe(3);
    expect(oc[0]).toMatchObject({ id: 'magpie/codex/gpt-6.2-sol', tier: 'flagship', source: 'live' });
    expect(oc.some((m) => m.id === 'opencode/deepseek-v4.1-flash-free' && m.tier === 'free')).toBe(true);

    const codex = parseCodexModelsCache(
      JSON.stringify({
        models: [
          { slug: 'gpt-6.2-sol', display_name: 'GPT-6.2-Sol', visibility: 'list', context_window: 500000 },
          { slug: 'gpt-6.2-astra', display_name: 'GPT-6.2-Astra', visibility: 'list', context_window: 272000 },
          { slug: 'gpt-reserve', display_name: 'Hidden', visibility: 'hide', context_window: 272000 },
        ],
      }),
      'gpt-6.2-sol',
    );
    expect(codex.length).toBe(2);
    expect(codex[0]).toMatchObject({
      id: 'gpt-6.2-sol',
      contextWindow: '500K',
      tier: 'flagship',
      isDefault: true,
      source: 'live',
    });
    expect(codex[1]).toMatchObject({ id: 'gpt-6.2-astra', contextWindow: '272K', tier: 'flagship' });

    const claude = parseClaudeLocalModels({
      helpOutput: `--model <model> Use an alias for the latest model (e.g. 'fable', 'opus', or 'sonnet')`,
      changelogText: `Added Claude Fable 5.2 (claude-fable-5-2), Claude Opus 5.5 (claude-opus-5-5), Claude Sonnet 5.5 (claude-sonnet-5-5), Claude Haiku 5.5 (claude-haiku-5-5).`,
    });
    expect(claude.map((m) => m.id)).toEqual([
      'claude-fable-5-2',
      'claude-opus-5-5',
      'claude-sonnet-5-5',
      'claude-haiku-5-5',
      'sonnet',
      'opus',
      'fable',
      'haiku',
    ]);
    expect(claude.find((m) => m.id === 'claude-sonnet-5-5')?.isDefault).toBe(true);

    const claw = parseOpenclawModelsOutput(
      `Model Input Ctx Local Auth Tags\nopenai/gpt-5.5 text 195k no no default`,
    );
    expect(claw.models[0]).toMatchObject({ id: 'openai/gpt-5.5', contextWindow: '195K', isDefault: true });
    expect(claw.authWarning).toContain('OpenClaw');

    const kiroLoggedOut = parseKiroModelsOutput(`Not logged in. Run \`kiro-cli login\` first.`);
    expect(kiroLoggedOut.models).toEqual([]);
    expect(kiroLoggedOut.authWarning).toContain('kiro-cli login');
  });

  it('2. serves GET /api/adapters/models with live mock probe and curated catalog fallback', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ao-cli-models-'));
    cleanups.push(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

    const mockAgy = path.join(tmpDir, 'mock-agy.mjs');
    fs.writeFileSync(
      mockAgy,
      `#!/usr/bin/env node
       if (process.argv.includes('models')) {
         process.stdout.write('gemini-4-neon-xhigh\\tGemini 4 Neon (XHigh)\\nclaude-opus-5-5-high\\tClaude Opus 5.5 (High)\\n');
         process.exit(0);
       }
       process.exit(0);`,
      { mode: 0o755 },
    );

    const app = await createAppServer({ dataDir: tmpDir, port: 0 });
    cleanups.push(() => app.close());
    const base = `http://127.0.0.1:${app.port}`;

    await fetch(`${base}/api/settings`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ cliPathOverrides: { agy: mockAgy } }),
    });

    const liveRes = (await (
      await fetch(`${base}/api/adapters/models?preset=agy&refresh=1`)
    ).json()) as CliModelsResponse;
    expect(liveRes.source).toBe('live');
    expect(liveRes.models.map((m) => m.id)).toEqual(['gemini-4-neon-xhigh', 'claude-opus-5-5-high']);

    const catRes = (await (
      await fetch(`${base}/api/adapters/models?preset=qwen&refresh=1`)
    ).json()) as CliModelsResponse;
    expect(catRes.source).toBe('catalog');
    expect(catRes.models.some((m) => m.id === 'qwen3-coder-next')).toBe(true);
  });
});
