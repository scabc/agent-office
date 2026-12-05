import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { hydrateShellPath, mergePathEntries } from '../../desktop/env.ts';
import { createAppServer } from '../index.ts';

const cleanups: Array<() => Promise<void> | void> = [];

afterEach(async () => {
  for (const fn of cleanups.splice(0).reverse()) {
    await fn();
  }
});

describe('Desktop packaging runtime readiness', () => {
  it('falls back cleanly to an ephemeral port on EADDRINUSE when fallbackToEphemeralPort is true', async () => {
    const tmpA = fs.mkdtempSync(path.join(os.tmpdir(), 'ao-desk-a-'));
    const tmpB = fs.mkdtempSync(path.join(os.tmpdir(), 'ao-desk-b-'));
    cleanups.push(() => {
      fs.rmSync(tmpA, { recursive: true, force: true });
      fs.rmSync(tmpB, { recursive: true, force: true });
    });

    const first = await createAppServer({ dataDir: tmpA, port: 0, host: '127.0.0.1' });
    cleanups.push(() => first.close());

    const second = await createAppServer({
      dataDir: tmpB,
      port: first.port,
      host: '127.0.0.1',
      fallbackToEphemeralPort: true,
    });
    cleanups.push(() => second.close());

    expect(second.port).toBeGreaterThan(0);
    expect(second.port).not.toBe(first.port);

    const health = await (await fetch(`http://127.0.0.1:${second.port}/api/health`)).json();
    expect(health.ok).toBe(true);
  });

  it('serves static index.html from an explicit external clientDistDir', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ao-desk-dist-'));
    const fakeDist = path.join(tmpDir, 'client');
    fs.mkdirSync(fakeDist, { recursive: true });
    fs.writeFileSync(path.join(fakeDist, 'index.html'), '<!doctype html><html><div id="root">desktop-ok</div></html>');
    cleanups.push(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

    const app = await createAppServer({
      dataDir: path.join(tmpDir, 'data'),
      port: 0,
      host: '127.0.0.1',
      clientDistDir: fakeDist,
    });
    cleanups.push(() => app.close());

    const htmlRes = await fetch(`http://127.0.0.1:${app.port}/`);
    expect(htmlRes.status).toBe(200);
    const html = await htmlRes.text();
    expect(html).toContain('desktop-ok');
  });

  it('hydrates PATH entries without duplicates while preserving existing entries', () => {
    const merged = mergePathEntries('/custom/bin:/usr/bin', ['/usr/bin', '/opt/homebrew/bin', '/custom/bin', '']);
    expect(merged.split(path.delimiter)).toEqual(['/custom/bin', '/usr/bin', '/opt/homebrew/bin']);

    const prevPath = process.env.PATH;
    try {
      process.env.PATH = '/usr/bin:/bin';
      const hydrated = hydrateShellPath({ probeShell: false });
      const parts = hydrated.split(path.delimiter);
      expect(parts).toContain('/usr/bin');
      if (process.platform === 'darwin') {
        expect(parts).toContain('/opt/homebrew/bin');
        expect(parts).toContain(path.join(os.homedir(), '.local', 'bin'));
      }
      expect(new Set(parts).size).toBe(parts.length);
    } finally {
      process.env.PATH = prevPath;
    }
  });
});
