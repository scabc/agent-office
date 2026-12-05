import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';

export function resolveDataDir(overrideDir?: string): string {
  const dir = overrideDir || process.env.AGENT_OFFICE_DATA_DIR || path.resolve(process.cwd(), 'data');
  if (dir !== ':memory:') {
    fs.mkdirSync(dir, { recursive: true });
  }
  return dir;
}

export function openDatabase(overrideDir?: string): { db: DatabaseSync; dataDir: string } {
  const dataDir = resolveDataDir(overrideDir);
  const dbPath = dataDir === ':memory:' ? ':memory:' : path.join(dataDir, 'office.db');
  const db = new DatabaseSync(dbPath);
  if (dbPath !== ':memory:') {
    db.exec('PRAGMA journal_mode = WAL;');
  }
  db.exec('PRAGMA foreign_keys = ON;');
  return { db, dataDir };
}

export function plainRow<T>(row: unknown): T | undefined {
  if (!row || typeof row !== 'object') return undefined;
  return { ...(row as Record<string, unknown>) } as T;
}

export function plainRows<T>(rows: unknown[]): T[] {
  return rows.map((r) => ({ ...(r as Record<string, unknown>) } as T));
}
