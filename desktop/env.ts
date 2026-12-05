import { execFileSync } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';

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

  let shellDirs: string[] = [];
  const shouldProbeShell = options?.probeShell ?? true;
  if (shouldProbeShell && (process.platform === 'darwin' || process.platform === 'linux')) {
    const userShell = process.env.SHELL || (process.platform === 'darwin' ? '/bin/zsh' : '/bin/bash');
    try {
      const raw = execFileSync(userShell, ['-ilc', 'printf %s "$PATH"'], {
        encoding: 'utf8',
        timeout: 2500,
        stdio: ['ignore', 'pipe', 'ignore'],
      }).trim();
      if (raw) {
        shellDirs = raw.split(path.delimiter).filter(Boolean);
      }
    } catch {
      // ignore login shell probe failure and rely on standardDirs
    }
  }

  const merged = mergePathEntries(process.env.PATH, [...shellDirs, ...standardDirs]);
  process.env.PATH = merged;
  return merged;
}
