import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { discoverLocalClis } from '../adapters/discover.ts';

describe('Local CLI discovery', () => {
  it('detects installed local CLI binaries on this machine', async () => {
    const tmpBinDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ao-discover-bin-'));
    const stubName = process.platform === 'win32' ? 'claude.cmd' : 'claude';
    const stubPath = path.join(tmpBinDir, stubName);
    if (process.platform === 'win32') {
      fs.writeFileSync(stubPath, '@echo off\r\necho claude 1.0.0\r\n', 'utf8');
    } else {
      fs.writeFileSync(stubPath, '#!/bin/sh\necho "claude 1.0.0"\n', 'utf8');
      fs.chmodSync(stubPath, 0o755);
    }

    const prevPath = process.env.PATH;
    process.env.PATH = prevPath ? `${tmpBinDir}${path.delimiter}${prevPath}` : tmpBinDir;
    try {
      const clis = await discoverLocalClis(undefined, { forceRefresh: true });
      const ids = clis.map((c) => c.id);
      expect(ids).toContain('claude');
      expect(ids).toContain('codex');
      expect(ids).toContain('gemini');
      const installedCount = clis.filter((c) => c.installed).length;
      expect(installedCount).toBeGreaterThanOrEqual(1);
    } finally {
      if (prevPath === undefined) {
        delete process.env.PATH;
      } else {
        process.env.PATH = prevPath;
      }
      fs.rmSync(tmpBinDir, { recursive: true, force: true });
    }
  });
});
