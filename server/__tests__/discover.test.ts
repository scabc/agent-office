import { describe, expect, it } from 'vitest';
import { discoverLocalClis } from '../adapters/discover.ts';

describe('Local CLI discovery', () => {
  it('detects installed local CLI binaries on this machine', async () => {
    const clis = await discoverLocalClis();
    const ids = clis.map((c) => c.id);
    expect(ids).toContain('claude');
    expect(ids).toContain('codex');
    expect(ids).toContain('gemini');
    const installedCount = clis.filter((c) => c.installed).length;
    expect(installedCount).toBeGreaterThanOrEqual(1);
  });
});
