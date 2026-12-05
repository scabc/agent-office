import crypto from 'node:crypto';
import fs from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import os from 'node:os';
import path from 'node:path';
import type { BackupFileInfo } from '../../shared/types.ts';
import { plainRow } from '../db/client.ts';
import { OfficeRepo } from '../db/repo.ts';
import { initSchemaAndSeed } from '../db/schema.ts';

function formatStamp(d = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}-${pad(d.getHours())}${pad(
    d.getMinutes(),
  )}${pad(d.getSeconds())}`;
}

function hashFileSync(filePath: string): string {
  const hash = crypto.createHash('sha256');
  const buf = Buffer.allocUnsafe(64 * 1024);
  const fd = fs.openSync(filePath, 'r');
  try {
    while (true) {
      const bytesRead = fs.readSync(fd, buf, 0, buf.length, null);
      if (bytesRead <= 0) break;
      hash.update(bytesRead === buf.length ? buf : buf.subarray(0, bytesRead));
    }
  } finally {
    fs.closeSync(fd);
  }
  return hash.digest('hex');
}

async function writeChunkWithBackpressure(
  stream: NodeJS.WritableStream & { destroyed?: boolean },
  chunk: string,
): Promise<boolean> {
  if (stream.destroyed) return false;
  const ok = stream.write(chunk, 'utf8');
  if (!ok) {
    await new Promise<void>((resolve) => {
      const cleanup = () => {
        stream.off('drain', onDrain);
        stream.off('close', onDone);
        stream.off('error', onDone);
      };
      const onDrain = () => {
        cleanup();
        resolve();
      };
      const onDone = () => {
        cleanup();
        resolve();
      };
      stream.once('drain', onDrain);
      stream.once('close', onDone);
      stream.once('error', onDone);
    });
  }
  return !stream.destroyed;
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
    try {
      this.writeConsistentSnapshot(db, tmpSnap);
      const hash = hashFileSync(tmpSnap);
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

  validateRestoreSource(source: { filename?: string; base64Db?: string }): Buffer {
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
    return buf;
  }

  restoreFromBackup(repo: OfficeRepo, source: { filename?: string; base64Db?: string }): void {
    if (this.dataDir === ':memory:' || !this.backupsDir) {
      throw new Error('内存模式不支持恢复备份');
    }

    const buf = this.validateRestoreSource(source);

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

  private collectAllMessagesInOrder(repo: OfficeRepo): ReturnType<OfficeRepo['listMessages']> {
    const out: ReturnType<OfficeRepo['listMessages']> = [];
    let afterRowId = 0;
    while (true) {
      const batch = repo.listMessagesAfterRowId(afterRowId, 1000);
      if (batch.length === 0) break;
      for (const item of batch) {
        out.push(item.message);
      }
      afterRowId = batch[batch.length - 1].rowid;
      if (batch.length < 1000) break;
    }
    return out;
  }

  exportHistory(repo: OfficeRepo, format: 'json' | 'markdown'): {
    filename: string;
    contentType: string;
    body: string;
  } {
    const rooms = repo.listRooms();
    const departments = repo.listDepartments();
    const agents = repo.listAgentsPublic();
    const discussions = repo.listAllDiscussions();
    const approvals = repo.listAllApprovals();
    const settings = repo.getSettings();
    const allMessages = this.collectAllMessagesInOrder(repo);
    const stamp = formatStamp();

    if (format === 'json') {
      const payload = {
        exportedAt: new Date().toISOString(),
        schemaVersion: repo.getSchemaVersion(),
        rooms,
        departments,
        agents,
        discussions,
        messages: allMessages,
        approvals,
        settings,
      };
      return {
        filename: `agent-office-export-${stamp}.json`,
        contentType: 'application/json; charset=utf-8',
        body: JSON.stringify(payload, null, 2),
      };
    }

    const agentMap = new Map(agents.map((a) => [a.id, a]));
    const deptMap = new Map(departments.map((d) => [d.id, d]));
    const roomMap = new Map(rooms.map((r) => [r.id, r]));
    const mainRoom = roomMap.get('room-main');

    const lines: string[] = [
      `# ${settings.roomName || mainRoom?.name || 'Agent Office'} — 群聊记录导出`,
      '',
      `- 导出时间：${new Date().toISOString()}`,
      `- 成员数量：${agents.length}`,
      `- 消息总数：${allMessages.length}`,
      '',
      '## 房间成员',
      '',
    ];

    if (agents.length === 0) {
      lines.push('（暂无 Agent 成员）', '');
    } else {
      for (const ag of agents) {
        const deptName = deptMap.get(ag.department_id)?.name || '未分配';
        lines.push(
          `- **${ag.name}**（${deptName} · ${ag.adapter_type}）— 额度 $${ag.quota_used.toFixed(2)} / $${ag.quota_limit.toFixed(2)}`,
        );
      }
      lines.push('');
    }

    lines.push('## 对话记录', '');
    for (const msg of allMessages) {
      lines.push(this.formatMarkdownMessage(msg, agentMap, roomMap));
    }

    return {
      filename: `agent-office-export-${stamp}.md`,
      contentType: 'text/markdown; charset=utf-8',
      body: lines.join('\n'),
    };
  }

  private formatMarkdownMessage(
    msg: ReturnType<OfficeRepo['listMessages']>[number],
    agentMap: Map<string, ReturnType<OfficeRepo['listAgentsPublic']>[number]>,
    roomMap: Map<string, ReturnType<OfficeRepo['listRooms']>[number]>,
  ): string {
    const sender =
      msg.sender_type === 'user'
        ? '我（老板）'
        : msg.sender_type === 'system'
          ? '系统'
          : agentMap.get(msg.sender_id)?.name || msg.sender_id;
    const room = roomMap.get(msg.room_id);
    const roomTag = msg.room_id !== 'room-main' ? ` [${room?.name || msg.room_id}]` : '';
    const discTag = msg.discussion_id ? ` *(互聊线程 ${msg.discussion_id})*` : '';
    const kindTag =
      msg.kind === 'approval_card'
        ? ' [审批卡片]'
        : msg.kind === 'task_card'
          ? ' [任务卡片]'
          : '';
    const parts: string[] = [
      `### ${sender}${roomTag}${kindTag}${discTag} · ${msg.created_at}`,
      '',
      msg.content,
    ];
    if (msg.metadata?.approvalCard) {
      const ap = msg.metadata.approvalCard;
      parts.push(
        '',
        `> 审批状态：\`${ap.status}\` · 类型：${ap.category} · 预估花费：$${ap.estimatedCost.toFixed(2)}`,
      );
    }
    parts.push('');
    return `${parts.join('\n')}\n`;
  }

  getExportDescriptor(format: 'json' | 'markdown'): {
    filename: string;
    contentType: string;
  } {
    const stamp = formatStamp();
    return format === 'json'
      ? {
          filename: `agent-office-export-${stamp}.json`,
          contentType: 'application/json; charset=utf-8',
        }
      : {
          filename: `agent-office-export-${stamp}.md`,
          contentType: 'text/markdown; charset=utf-8',
        };
  }

  async streamHistoryExport(
    repo: OfficeRepo,
    format: 'json' | 'markdown',
    writable: NodeJS.WritableStream & { destroyed?: boolean },
  ): Promise<void> {
    const dbPath = this.dataDir !== ':memory:' ? path.join(this.dataDir, 'office.db') : null;
    let snapDb: DatabaseSync | null = null;
    let snapshotRepo: OfficeRepo = repo;
    let totalMsgCount = 0;

    if (dbPath && fs.existsSync(dbPath)) {
      snapDb = new DatabaseSync(dbPath, { readOnly: true });
      snapDb.exec('BEGIN;');
      snapshotRepo = new OfficeRepo(snapDb, repo.secrets);
    }

    const cleanupSnapshot = () => {
      if (snapDb) {
        try {
          snapDb.exec('ROLLBACK;');
        } catch {
          // ignore
        }
        try {
          snapDb.close();
        } catch {
          // ignore
        }
        snapDb = null;
      }
    };

    try {
      const exportedAt = new Date().toISOString();
      let rooms: ReturnType<OfficeRepo['listRooms']>;
      let departments: ReturnType<OfficeRepo['listDepartments']>;
      let agents: ReturnType<OfficeRepo['listAgentsPublic']>;
      let discussions: ReturnType<OfficeRepo['listAllDiscussions']>;
      let approvals: ReturnType<OfficeRepo['listAllApprovals']>;
      let settings: ReturnType<OfficeRepo['getSettings']>;
      let schemaVersion: number;
      let memoryMessages: ReturnType<OfficeRepo['listMessages']> | null = null;

      if (snapDb) {
        rooms = snapshotRepo.listRooms();
        departments = snapshotRepo.listDepartments();
        agents = snapshotRepo.listAgentsPublic();
        discussions = snapshotRepo.listAllDiscussions();
        approvals = snapshotRepo.listAllApprovals();
        settings = snapshotRepo.getSettings();
        schemaVersion = snapshotRepo.getSchemaVersion();
        const cntRow = plainRow<{ c: number }>(snapDb.prepare('SELECT COUNT(*) AS c FROM messages').get());
        totalMsgCount = cntRow?.c ?? 0;
      } else {
        const synced = repo.transaction(() => {
          const r = repo.listRooms();
          const d = repo.listDepartments();
          const a = repo.listAgentsPublic();
          const disc = repo.listAllDiscussions();
          const app = repo.listAllApprovals();
          const s = repo.getSettings();
          const sv = repo.getSchemaVersion();
          const msgs = this.collectAllMessagesInOrder(repo);
          return { r, d, a, disc, app, s, sv, msgs };
        });
        rooms = synced.r;
        departments = synced.d;
        agents = synced.a;
        discussions = synced.disc;
        approvals = synced.app;
        settings = synced.s;
        schemaVersion = synced.sv;
        memoryMessages = synced.msgs;
        totalMsgCount = memoryMessages.length;
      }

      if (format === 'json') {
        const indentJson = (v: unknown, indent = '  ') =>
          JSON.stringify(v, null, 2)
            .split('\n')
            .map((line, idx) => (idx === 0 ? line : `${indent}${line}`))
            .join('\n');

        const header = [
          '{',
          `  "exportedAt": ${JSON.stringify(exportedAt)},`,
          `  "schemaVersion": ${JSON.stringify(schemaVersion)},`,
          `  "rooms": ${indentJson(rooms)},`,
          `  "departments": ${indentJson(departments)},`,
          `  "agents": ${indentJson(agents)},`,
          `  "discussions": ${indentJson(discussions)},`,
          '  "messages": [',
        ].join('\n');

        if (!(await writeChunkWithBackpressure(writable, header))) return;

        let isFirstMsg = true;
        if (memoryMessages) {
          for (let i = 0; i < memoryMessages.length && !writable.destroyed; i += 500) {
            const slice = memoryMessages.slice(i, i + 500);
            let chunk = '';
            for (const msg of slice) {
              chunk += (isFirstMsg ? '\n' : ',\n') + '    ' + indentJson(msg, '    ');
              isFirstMsg = false;
            }
            if (!(await writeChunkWithBackpressure(writable, chunk))) return;
          }
        } else {
          let afterRowId = 0;
          while (!writable.destroyed) {
            const batch = snapshotRepo.listMessagesAfterRowId(afterRowId, 500);
            if (batch.length === 0) break;
            let chunk = '';
            for (const item of batch) {
              chunk += (isFirstMsg ? '\n' : ',\n') + '    ' + indentJson(item.message, '    ');
              isFirstMsg = false;
            }
            afterRowId = batch[batch.length - 1].rowid;
            if (!(await writeChunkWithBackpressure(writable, chunk))) return;
            if (batch.length < 500) break;
          }
        }

        if (writable.destroyed) return;
        const tail = [
          isFirstMsg ? '],' : '\n  ],',
          `  "approvals": ${indentJson(approvals)},`,
          `  "settings": ${indentJson(settings)}`,
          '}',
          '',
        ].join('\n');
        await writeChunkWithBackpressure(writable, tail);
        return;
      }

      const agentMap = new Map(agents.map((a) => [a.id, a]));
      const deptMap = new Map(departments.map((d) => [d.id, d]));
      const roomMap = new Map(rooms.map((r) => [r.id, r]));
      const mainRoom = roomMap.get('room-main');

      const headerLines: string[] = [
        `# ${settings.roomName || mainRoom?.name || 'Agent Office'} — 群聊记录导出`,
        '',
        `- 导出时间：${exportedAt}`,
        `- 成员数量：${agents.length}`,
        `- 消息总数：${totalMsgCount}`,
        '',
        '## 房间成员',
        '',
      ];
      if (agents.length === 0) {
        headerLines.push('（暂无 Agent 成员）', '');
      } else {
        for (const ag of agents) {
          const deptName = deptMap.get(ag.department_id)?.name || '未分配';
          headerLines.push(
            `- **${ag.name}**（${deptName} · ${ag.adapter_type}）— 额度 $${ag.quota_used.toFixed(2)} / $${ag.quota_limit.toFixed(2)}`,
          );
        }
        headerLines.push('');
      }
      headerLines.push('## 对话记录', '');

      if (!(await writeChunkWithBackpressure(writable, `${headerLines.join('\n')}\n`))) return;

      if (memoryMessages) {
        for (let i = 0; i < memoryMessages.length && !writable.destroyed; i += 500) {
          const slice = memoryMessages.slice(i, i + 500);
          let chunk = '';
          for (const msg of slice) {
            chunk += this.formatMarkdownMessage(msg, agentMap, roomMap);
          }
          if (!(await writeChunkWithBackpressure(writable, chunk))) return;
        }
      } else {
        let afterRowId = 0;
        while (!writable.destroyed) {
          const batch = snapshotRepo.listMessagesAfterRowId(afterRowId, 500);
          if (batch.length === 0) break;
          let chunk = '';
          for (const item of batch) {
            chunk += this.formatMarkdownMessage(item.message, agentMap, roomMap);
          }
          afterRowId = batch[batch.length - 1].rowid;
          if (!(await writeChunkWithBackpressure(writable, chunk))) return;
          if (batch.length < 500) break;
        }
      }
    } finally {
      cleanupSnapshot();
    }
  }
}
