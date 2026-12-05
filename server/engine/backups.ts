import crypto from 'node:crypto';
import fs from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import os from 'node:os';
import path from 'node:path';
import type { BackupFileInfo } from '../../shared/types.ts';
import { plainRow } from '../db/client.ts';
import type { OfficeRepo } from '../db/repo.ts';
import { initSchemaAndSeed } from '../db/schema.ts';

function formatStamp(d = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}-${pad(d.getHours())}${pad(
    d.getMinutes(),
  )}${pad(d.getSeconds())}`;
}

export class BackupManager {
  private readonly dataDir: string;
  private readonly backupsDir: string | null;

  constructor(dataDir: string) {
    this.dataDir = dataDir;
    if (dataDir === ':memory:') {
      this.backupsDir = null;
      return;
    }
    this.backupsDir = path.join(dataDir, 'backups');
    fs.mkdirSync(this.backupsDir, { recursive: true });
  }

  getDbSizeBytes(): number {
    if (this.dataDir === ':memory:') return 0;
    const dbPath = path.join(this.dataDir, 'office.db');
    if (!fs.existsSync(dbPath)) return 0;
    try {
      return fs.statSync(dbPath).size;
    } catch {
      return 0;
    }
  }

  listBackups(): BackupFileInfo[] {
    if (!this.backupsDir || !fs.existsSync(this.backupsDir)) return [];
    const entries = fs.readdirSync(this.backupsDir).filter((f) => f.endsWith('.db'));
    const infos: BackupFileInfo[] = [];
    for (const filename of entries) {
      const full = path.join(this.backupsDir, filename);
      try {
        const stat = fs.statSync(full);
        infos.push({
          filename,
          kind: filename.startsWith('office-auto-') ? 'auto' : 'manual',
          sizeBytes: stat.size,
          createdAt: stat.mtime.toISOString(),
        });
      } catch {
        // ignore unreadable entry
      }
    }
    return infos.sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
  }

  private checkpointDb(db: DatabaseSync): void {
    try {
      db.exec('PRAGMA wal_checkpoint(TRUNCATE);');
    } catch {
      // ignore if memory or read-only
    }
  }

  private writeConsistentSnapshot(db: DatabaseSync, destPath: string): void {
    if (fs.existsSync(destPath)) {
      fs.unlinkSync(destPath);
    }
    this.checkpointDb(db);
    try {
      const escaped = destPath.replace(/'/g, "''");
      db.exec(`VACUUM INTO '${escaped}';`);
    } catch {
      const dbPath = path.join(this.dataDir, 'office.db');
      fs.copyFileSync(dbPath, destPath);
    }
  }

  createManualBackup(db: DatabaseSync): BackupFileInfo {
    if (!this.backupsDir || this.dataDir === ':memory:') {
      throw new Error('内存数据库模式不支持磁盘备份');
    }
    const filename = `office-manual-${formatStamp()}-${crypto.randomUUID().slice(0, 4)}.db`;
    const dest = path.join(this.backupsDir, filename);
    this.writeConsistentSnapshot(db, dest);
    const stat = fs.statSync(dest);
    return {
      filename,
      kind: 'manual',
      sizeBytes: stat.size,
      createdAt: stat.mtime.toISOString(),
    };
  }

  runAutoBackupIfChanged(db: DatabaseSync): { created: boolean; backup?: BackupFileInfo } {
    if (!this.backupsDir || this.dataDir === ':memory:') {
      return { created: false };
    }
    const dbPath = path.join(this.dataDir, 'office.db');
    if (!fs.existsSync(dbPath)) return { created: false };

    const tmpSnap = path.join(this.backupsDir, `.tmp-auto-${crypto.randomUUID()}.db`);
    this.writeConsistentSnapshot(db, tmpSnap);
    try {
      const buf = fs.readFileSync(tmpSnap);
      const hash = crypto.createHash('sha256').update(buf).digest('hex');
      const hashFile = path.join(this.backupsDir, '.last-auto-hash');

      if (fs.existsSync(hashFile)) {
        const prevHash = fs.readFileSync(hashFile, 'utf8').trim();
        if (prevHash === hash) {
          return { created: false };
        }
      }

      const filename = `office-auto-${formatStamp()}.db`;
      const dest = path.join(this.backupsDir, filename);
      fs.renameSync(tmpSnap, dest);
      fs.writeFileSync(hashFile, hash, 'utf8');
      this.pruneAutoBackups(7);

      const stat = fs.statSync(dest);
      return {
        created: true,
        backup: {
          filename,
          kind: 'auto',
          sizeBytes: stat.size,
          createdAt: stat.mtime.toISOString(),
        },
      };
    } finally {
      if (fs.existsSync(tmpSnap)) {
        try {
          fs.unlinkSync(tmpSnap);
        } catch {
          // ignore
        }
      }
    }
  }

  private pruneAutoBackups(keep: number): void {
    if (!this.backupsDir) return;
    const autos = this.listBackups().filter((b) => b.kind === 'auto');
    for (const stale of autos.slice(keep)) {
      try {
        fs.unlinkSync(path.join(this.backupsDir, stale.filename));
      } catch {
        // ignore unlink errors
      }
    }
  }

  startDailySchedule(getDb: () => DatabaseSync, onBackup?: (res: { created: boolean; backup?: BackupFileInfo }) => void): () => void {
    if (!this.backupsDir || this.dataDir === ':memory:') {
      return () => {};
    }
    const timer = setInterval(() => {
      try {
        const res = this.runAutoBackupIfChanged(getDb());
        onBackup?.(res);
      } catch {
        // ignore scheduled error
      }
    }, 24 * 60 * 60 * 1000);
    timer.unref();
    return () => clearInterval(timer);
  }

  validateSqliteBuffer(buf: Buffer): void {
    const magic = 'SQLite format 3\0';
    if (buf.length < 100 || buf.subarray(0, 16).toString('utf8') !== magic) {
      throw new Error('无效的 SQLite 备份文件（文件头不匹配）');
    }
    const tmpPath = path.join(os.tmpdir(), `ao-validate-${crypto.randomUUID()}.db`);
    fs.writeFileSync(tmpPath, buf);
    let probe: DatabaseSync | null = null;
    try {
      probe = new DatabaseSync(tmpPath);
      const check = plainRow<{ integrity_check?: string }>(
        probe.prepare('PRAGMA integrity_check').get(),
      );
      if (check?.integrity_check !== 'ok') {
        throw new Error('备份数据库完整性校验失败');
      }
      const fkErrors = probe.prepare('PRAGMA foreign_key_check').all();
      if (Array.isArray(fkErrors) && fkErrors.length > 0) {
        throw new Error('备份数据库外键完整性校验失败');
      }
    } finally {
      try {
        probe?.close();
      } catch {
        // ignore
      }
      if (fs.existsSync(tmpPath)) {
        fs.unlinkSync(tmpPath);
      }
    }
  }

  restoreFromBackup(repo: OfficeRepo, source: { filename?: string; base64Db?: string }): void {
    if (this.dataDir === ':memory:' || !this.backupsDir) {
      throw new Error('内存模式不支持恢复备份');
    }

    let buf: Buffer;
    if (source.filename) {
      const safeName = path.basename(source.filename);
      if (safeName !== source.filename || !safeName.endsWith('.db')) {
        throw new Error('非法的备份文件名');
      }
      const fullPath = path.join(this.backupsDir, safeName);
      if (!fs.existsSync(fullPath)) {
        throw new Error('备份文件不存在');
      }
      buf = fs.readFileSync(fullPath);
    } else if (source.base64Db) {
      buf = Buffer.from(source.base64Db, 'base64');
    } else {
      throw new Error('请指定要恢复的备份文件');
    }

    this.validateSqliteBuffer(buf);

    const dbPath = path.join(this.dataDir, 'office.db');
    const stagedPath = path.join(this.dataDir, `office.db.restore-${crypto.randomUUID()}.tmp`);
    const prevPath = path.join(this.dataDir, `office.db.prev-${Date.now()}`);
    fs.writeFileSync(stagedPath, buf);

    // Close active DB before swapping files on disk
    try {
      this.checkpointDb(repo.getDb());
    } catch {
      // ignore
    }
    try {
      repo.getDb().close();
    } catch {
      // ignore
    }

    for (const suffix of ['-wal', '-shm']) {
      if (fs.existsSync(dbPath + suffix)) {
        fs.unlinkSync(dbPath + suffix);
      }
    }

    if (fs.existsSync(dbPath)) {
      fs.renameSync(dbPath, prevPath);
    }

    try {
      fs.renameSync(stagedPath, dbPath);
      const newDb = new DatabaseSync(dbPath);
      newDb.exec('PRAGMA journal_mode = WAL;');
      newDb.exec('PRAGMA foreign_keys = ON;');
      initSchemaAndSeed(newDb, repo.secrets);
      repo.rebindDatabase(newDb);
      if (fs.existsSync(prevPath)) {
        fs.unlinkSync(prevPath);
      }
    } catch (err) {
      if (fs.existsSync(stagedPath)) {
        try {
          fs.unlinkSync(stagedPath);
        } catch {
          // ignore
        }
      }
      if (fs.existsSync(prevPath)) {
        try {
          if (fs.existsSync(dbPath)) fs.unlinkSync(dbPath);
          fs.renameSync(prevPath, dbPath);
          const restoredPrev = new DatabaseSync(dbPath);
          restoredPrev.exec('PRAGMA journal_mode = WAL;');
          restoredPrev.exec('PRAGMA foreign_keys = ON;');
          repo.rebindDatabase(restoredPrev);
        } catch {
          // ignore recovery failure
        }
      }
      throw err;
    }
  }

  exportHistory(repo: OfficeRepo, format: 'json' | 'markdown'): {
    filename: string;
    contentType: string;
    body: string;
  } {
    const snap = repo.getSnapshot();
    const allMessages = repo.listMessages('room-main', 100000);
    const stamp = formatStamp();

    if (format === 'json') {
      const payload = {
        exportedAt: new Date().toISOString(),
        schemaVersion: repo.getSchemaVersion(),
        rooms: snap.rooms,
        departments: snap.departments,
        agents: snap.agents,
        discussions: snap.discussions,
        messages: allMessages,
        approvals: snap.approvals,
        settings: snap.settings,
      };
      return {
        filename: `agent-office-export-${stamp}.json`,
        contentType: 'application/json; charset=utf-8',
        body: JSON.stringify(payload, null, 2),
      };
    }

    const agentMap = new Map(snap.agents.map((a) => [a.id, a]));
    const deptMap = new Map(snap.departments.map((d) => [d.id, d]));
    const mainRoom = snap.rooms.find((r) => r.id === 'room-main');

    const lines: string[] = [
      `# ${snap.settings.roomName || mainRoom?.name || 'Agent Office'} — 群聊记录导出`,
      '',
      `- 导出时间：${new Date().toISOString()}`,
      `- 成员数量：${snap.agents.length}`,
      `- 消息总数：${allMessages.length}`,
      '',
      '## 房间成员',
      '',
    ];

    if (snap.agents.length === 0) {
      lines.push('（暂无 Agent 成员）', '');
    } else {
      for (const ag of snap.agents) {
        const deptName = deptMap.get(ag.department_id)?.name || '未分配';
        lines.push(
          `- **${ag.name}**（${deptName} · ${ag.adapter_type}）— 额度 $${ag.quota_used.toFixed(2)} / $${ag.quota_limit.toFixed(2)}`,
        );
      }
      lines.push('');
    }

    lines.push('## 对话记录', '');
    for (const msg of allMessages) {
      const sender =
        msg.sender_type === 'user'
          ? '我（老板）'
          : msg.sender_type === 'system'
            ? '系统'
            : agentMap.get(msg.sender_id)?.name || msg.sender_id;
      const discTag = msg.discussion_id ? ` *(互聊线程 ${msg.discussion_id})*` : '';
      const kindTag =
        msg.kind === 'approval_card'
          ? ' [审批卡片]'
          : msg.kind === 'task_card'
            ? ' [任务卡片]'
            : '';
      lines.push(`### ${sender}${kindTag}${discTag} · ${msg.created_at}`);
      lines.push('');
      lines.push(msg.content);
      if (msg.metadata?.approvalCard) {
        const ap = msg.metadata.approvalCard;
        lines.push(
          '',
          `> 审批状态：\`${ap.status}\` · 类型：${ap.category} · 预估花费：$${ap.estimatedCost.toFixed(2)}`,
        );
      }
      lines.push('');
    }

    return {
      filename: `agent-office-export-${stamp}.md`,
      contentType: 'text/markdown; charset=utf-8',
      body: lines.join('\n'),
    };
  }
}
