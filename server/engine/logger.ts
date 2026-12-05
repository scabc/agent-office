import fs from 'node:fs';
import path from 'node:path';
import type { LogEntry } from '../../shared/types.ts';

const FORBIDDEN_KEYS = new Set([
  'apikey',
  'api_key',
  'key',
  'password',
  'passwordhash',
  'token',
  'secret',
  'sessionsecret',
  'content',
  'body',
  'prompt',
  'message',
  'authorization',
  'cookie',
]);

function sanitizeMeta(value: unknown, depth = 0): unknown {
  if (depth > 4) return '[truncated]';
  if (value === null || value === undefined) return value;
  if (typeof value !== 'object') return value;
  if (Array.isArray(value)) {
    return value.slice(0, 20).map((item) => sanitizeMeta(item, depth + 1));
  }
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    if (FORBIDDEN_KEYS.has(k.toLowerCase())) continue;
    out[k] = sanitizeMeta(v, depth + 1);
  }
  return out;
}

function dateStamp(d = new Date()): string {
  return d.toISOString().slice(0, 10);
}

const MAX_HYDRATE_TAIL_BYTES = 512 * 1024;
const MAX_PENDING_WRITE_QUEUE = 2000;

export class EventLogger {
  private readonly logsDir: string | null;
  private ring: LogEntry[] = [];
  private lastPruneDate = '';
  private writeQueue: Array<{ file: string; line: string }> = [];
  private writeActive = false;
  private droppedWrites = 0;
  private drainWaiters: Array<() => void> = [];

  constructor(dataDir: string) {
    if (dataDir === ':memory:') {
      this.logsDir = null;
      return;
    }
    this.logsDir = path.join(dataDir, 'logs');
    fs.mkdirSync(this.logsDir, { recursive: true });
    this.pruneOldLogs();
    this.hydrateFromTodayFile();
  }

  private hydrateFromTodayFile(): void {
    if (!this.logsDir) return;
    const todayPath = path.join(this.logsDir, `server-${dateStamp()}.log`);
    if (!fs.existsSync(todayPath)) return;
    try {
      const stat = fs.statSync(todayPath);
      if (stat.size <= 0) return;
      const readLen = Math.min(stat.size, MAX_HYDRATE_TAIL_BYTES);
      const startOffset = stat.size - readLen;
      const buf = Buffer.allocUnsafe(readLen);
      const fd = fs.openSync(todayPath, 'r');
      let actualRead = 0;
      try {
        actualRead = fs.readSync(fd, buf, 0, readLen, startOffset);
      } finally {
        fs.closeSync(fd);
      }
      if (actualRead <= 0) return;
      let raw = buf.subarray(0, actualRead).toString('utf8');
      if (startOffset > 0) {
        const firstNewline = raw.indexOf('\n');
        raw = firstNewline >= 0 ? raw.slice(firstNewline + 1) : '';
      }
      const lines = raw.trim().split('\n').filter(Boolean);
      const parsed: LogEntry[] = [];
      for (const line of lines.slice(-400)) {
        try {
          parsed.push(JSON.parse(line) as LogEntry);
        } catch {
          // ignore malformed line
        }
      }
      this.ring = parsed;
    } catch {
      // ignore read errors
    }
  }

  private pruneOldLogs(): void {
    if (!this.logsDir) return;
    const today = dateStamp();
    if (this.lastPruneDate === today) return;
    this.lastPruneDate = today;

    const cutoffMs = Date.now() - 7 * 24 * 60 * 60 * 1000;
    try {
      const files = fs.readdirSync(this.logsDir);
      for (const file of files) {
        if (!file.startsWith('server-') || !file.endsWith('.log')) continue;
        const full = path.join(this.logsDir, file);
        const stat = fs.statSync(full);
        if (stat.mtimeMs < cutoffMs) {
          fs.unlinkSync(full);
        }
      }
    } catch {
      // ignore prune error
    }
  }

  log(event: string, meta?: Record<string, unknown>, level: LogEntry['level'] = 'info'): void {
    const cleanMeta = meta ? (sanitizeMeta(meta) as Record<string, unknown>) : undefined;
    const entry: LogEntry = {
      ts: new Date().toISOString(),
      level,
      event,
      ...(cleanMeta && Object.keys(cleanMeta).length > 0 ? { meta: cleanMeta } : {}),
    };

    this.ring.push(entry);
    if (this.ring.length > 500) {
      this.ring.splice(0, this.ring.length - 500);
    }

    if (this.logsDir) {
      this.pruneOldLogs();
      const logFile = path.join(this.logsDir, `server-${dateStamp()}.log`);
      if (this.writeQueue.length >= MAX_PENDING_WRITE_QUEUE) {
        this.writeQueue.shift();
        this.droppedWrites += 1;
      }
      this.writeQueue.push({ file: logFile, line: `${JSON.stringify(entry)}\n` });
      this.scheduleDrain();
    }
  }

  private scheduleDrain(): void {
    if (this.writeActive || this.writeQueue.length === 0) return;
    this.writeActive = true;
    void this.drainWriteQueue();
  }

  private async drainWriteQueue(): Promise<void> {
    try {
      while (this.writeQueue.length > 0) {
        const first = this.writeQueue.shift()!;
        let payload = first.line;
        while (this.writeQueue.length > 0 && this.writeQueue[0].file === first.file) {
          payload += this.writeQueue.shift()!.line;
        }
        try {
          await fs.promises.appendFile(first.file, payload, 'utf8');
        } catch {
          // ignore write failure
        }
      }
    } finally {
      this.writeActive = false;
      if (this.writeQueue.length > 0) {
        this.scheduleDrain();
      } else if (this.drainWaiters.length > 0) {
        const waiters = this.drainWaiters.splice(0);
        for (const w of waiters) w();
      }
    }
  }

  getDroppedWriteCount(): number {
    return this.droppedWrites;
  }

  async flush(): Promise<void> {
    if (!this.writeActive && this.writeQueue.length === 0) return;
    await new Promise<void>((resolve) => {
      this.drainWaiters.push(resolve);
      this.scheduleDrain();
    });
  }

  getRecentLogs(limit = 200): LogEntry[] {
    const n = Math.max(1, Math.min(limit, 500));
    return this.ring.slice(-n);
  }
}
