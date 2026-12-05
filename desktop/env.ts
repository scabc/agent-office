import { execFile, execFileSync } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';

let shellPathReadyPromise: Promise<void> | null = null;

export function whenShellPathReady(): Promise<void> {
  return shellPathReadyPromise ?? Promise.resolve();
}

export function mergePathEntries(currentPath: string | undefined, extraDirs: string[]): string {
  const seen = new Set<string>();
  const result: string[] = [];
  const all = [
    ...(currentPath ? currentPath.split(path.delimiter) : []),
    ...extraDirs,
  ];
  for (const entry of all) {
    const trimmed = entry.trim();
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    result.push(trimmed);
  }
  return result.join(path.delimiter);
}

/**
 * When launched from macOS Finder / Linux desktop launcher, GUI apps inherit a minimal
 * PATH (e.g. /usr/bin:/bin). Hydrate the user's login-shell PATH and common developer
 * directories so local CLIs (claude, codex, gemini, opencode, ollama) are discovered cleanly.
 */
export function hydrateShellPath(options?: { probeShell?: boolean }): string {
  const home = os.homedir();
  const standardDirs =
    process.platform === 'win32'
      ? [path.join(home, 'AppData', 'Roaming', 'npm')]
      : [
          path.join(home, '.local', 'bin'),
          '/opt/homebrew/bin',
          '/opt/homebrew/sbin',
          '/usr/local/bin',
          path.join(home, '.npm-global', 'bin'),
          path.join(home, '.cargo', 'bin'),
          path.join(home, '.volta', 'bin'),
          path.join(home, '.bun', 'bin'),
          '/usr/bin',
          '/bin',
        ];

  const PROXY_KEYS = [
    'HTTP_PROXY',
    'HTTPS_PROXY',
    'ALL_PROXY',
    'NO_PROXY',
    'http_proxy',
    'https_proxy',
    'all_proxy',
    'no_proxy',
  ];

  let shellDirs: string[] = [];
  const shouldProbeShell = options?.probeShell ?? true;
  if (shouldProbeShell && (process.platform === 'darwin' || process.platform === 'linux')) {
    const userShell = process.env.SHELL || (process.platform === 'darwin' ? '/bin/zsh' : '/bin/bash');
    try {
      const probeExpr = [
        'printf "PATH=%s\\n" "$PATH"',
        ...PROXY_KEYS.map((k) => `if [ -n "\${${k}:-}" ]; then printf "${k}=%s\\n" "\$${k}"; fi`),
      ].join('; ');
      const raw = execFileSync(userShell, ['-ilc', probeExpr], {
        encoding: 'utf8',
        timeout: 2500,
        stdio: ['ignore', 'pipe', 'ignore'],
      });
      for (const line of raw.split(/\r?\n/)) {
        const eqIdx = line.indexOf('=');
        if (eqIdx <= 0) continue;
        const key = line.slice(0, eqIdx).trim();
        const val = line.slice(eqIdx + 1).trim();
        if (!val) continue;
        if (key === 'PATH') {
          shellDirs = val.split(path.delimiter).filter(Boolean);
        } else if (PROXY_KEYS.includes(key) && !process.env[key]) {
          process.env[key] = val;
        }
      }
    } catch {
      // ignore login shell probe failure and rely on standardDirs
    }
  }

  const merged = mergePathEntries(process.env.PATH, [...shellDirs, ...standardDirs]);
  process.env.PATH = merged;
  return merged;
}

export function hydrateShellPathAsync(options?: { probeShell?: boolean }): string {
  const home = os.homedir();
  const standardDirs =
    process.platform === 'win32'
      ? [path.join(home, 'AppData', 'Roaming', 'npm')]
      : [
          path.join(home, '.local', 'bin'),
          '/opt/homebrew/bin',
          '/opt/homebrew/sbin',
          '/usr/local/bin',
          path.join(home, '.npm-global', 'bin'),
          path.join(home, '.cargo', 'bin'),
          path.join(home, '.volta', 'bin'),
          path.join(home, '.bun', 'bin'),
          '/usr/bin',
          '/bin',
        ];

  const immediateMerged = mergePathEntries(process.env.PATH, standardDirs);
  process.env.PATH = immediateMerged;

  const shouldProbeShell = options?.probeShell ?? true;
  if (!shouldProbeShell || (process.platform !== 'darwin' && process.platform !== 'linux')) {
    shellPathReadyPromise = Promise.resolve();
    return immediateMerged;
  }

  const PROXY_KEYS = [
    'HTTP_PROXY',
    'HTTPS_PROXY',
    'ALL_PROXY',
    'NO_PROXY',
    'http_proxy',
    'https_proxy',
    'all_proxy',
    'no_proxy',
  ];
  const userShell = process.env.SHELL || (process.platform === 'darwin' ? '/bin/zsh' : '/bin/bash');
  const probeExpr = [
    'printf "PATH=%s\\n" "$PATH"',
    ...PROXY_KEYS.map((k) => `if [ -n "\${${k}:-}" ]; then printf "${k}=%s\\n" "\$${k}"; fi`),
  ].join('; ');

  shellPathReadyPromise = new Promise<void>((resolve) => {
    execFile(
      userShell,
      ['-ilc', probeExpr],
      {
        encoding: 'utf8',
        timeout: 2500,
      },
      (err, stdout) => {
        if (!err && stdout) {
          let shellDirs: string[] = [];
          for (const line of stdout.split(/\r?\n/)) {
            const eqIdx = line.indexOf('=');
            if (eqIdx <= 0) continue;
            const key = line.slice(0, eqIdx).trim();
            const val = line.slice(eqIdx + 1).trim();
            if (!val) continue;
            if (key === 'PATH') {
              shellDirs = val.split(path.delimiter).filter(Boolean);
            } else if (PROXY_KEYS.includes(key) && !process.env[key]) {
              process.env[key] = val;
            }
          }
          if (shellDirs.length > 0) {
            process.env.PATH = mergePathEntries(process.env.PATH, [...shellDirs, ...standardDirs]);
          }
        }
        resolve();
      },
    );
  });

  return immediateMerged;
}
