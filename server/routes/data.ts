import { Router } from 'express';
import type { OfficeRepo } from '../db/repo.ts';
import type { AuthManager } from '../engine/auth.ts';
import type { BackupManager } from '../engine/backups.ts';
import type { OfficeHub } from '../engine/hub.ts';
import type { EventLogger } from '../engine/logger.ts';
import type { Orchestrator } from '../engine/orchestrator.ts';

export function createDataRouter(
  repo: OfficeRepo,
  backups: BackupManager,
  hub: OfficeHub,
  logger: EventLogger,
  orchestrator?: Orchestrator,
  auth?: AuthManager,
): Router {
  const router = Router();

  router.get('/data/export', async (req, res) => {
    const format = req.query.format === 'markdown' ? 'markdown' : 'json';
    const desc = backups.getExportDescriptor(format);
    res.setHeader('Content-Type', desc.contentType);
    res.setHeader('Content-Disposition', `attachment; filename="${desc.filename}"`);
    logger.log('data.exported', { format });
    try {
      await backups.streamHistoryExport(repo, format, res);
      if (!res.writableEnded && !res.destroyed) {
        res.end();
      }
    } catch (err) {
      if (!res.headersSent) {
        res.status(500).json({ error: (err as Error).message });
      } else if (!res.destroyed) {
        res.destroy(err as Error);
      }
    }
  });

  router.post('/data/backup', (_req, res) => {
    try {
      const backup = backups.createManualBackup(repo.getDb());
      logger.log('data.backup_manual', { filename: backup.filename, sizeBytes: backup.sizeBytes });
      res.status(201).json({ backup, backups: backups.listBackups() });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  router.post('/data/restore', async (req, res) => {
    const { filename, base64Db } = (req.body || {}) as { filename?: string; base64Db?: string };
    try {
      backups.validateRestoreSource({ filename, base64Db });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
      return;
    }

    try {
      await orchestrator?.drainAndAbortAllTurns({ keepPaused: true });
      backups.restoreFromBackup(repo, { filename, base64Db });
      repo.recoverStaleAgentStatuses();
      if (auth) {
        hub.revokeUnauthorizedClients(auth);
      }
      const snapshot = repo.getSnapshot();
      hub.broadcast({ type: 'snapshot', payload: snapshot });
      logger.log('data.restored', { fromFile: Boolean(filename) });
      res.json({ ok: true, snapshot });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    } finally {
      orchestrator?.setAdmissionPaused(false);
    }
  });

  router.post('/data/remove-demo-team', (req, res) => {
    const { confirmRoomName } = (req.body || {}) as { confirmRoomName?: string };
    const currentRoomName = repo.getSettings().roomName;
    if (!confirmRoomName || confirmRoomName.trim() !== currentRoomName) {
      res.status(400).json({ error: `请输入当前房间名称「${currentRoomName}」以确认操作` });
      return;
    }
    const deletedIds = repo.removeDemoTeam();
    for (const id of deletedIds) {
      hub.broadcast({ type: 'agent:deleted', payload: { id } });
    }
    logger.log('data.demo_team_removed', { count: deletedIds.length });
    res.json({ ok: true, deletedIds });
  });

  router.post('/data/reset', async (req, res) => {
    const { confirmRoomName } = (req.body || {}) as { confirmRoomName?: string };
    const currentRoomName = repo.getSettings().roomName;
    if (!confirmRoomName || confirmRoomName.trim() !== currentRoomName) {
      res.status(400).json({ error: `请输入当前房间名称「${currentRoomName}」以确认彻底重置` });
      return;
    }
    try {
      await orchestrator?.drainAndAbortAllTurns({ keepPaused: true });
      repo.wipeAndReset();
      if (auth) {
        hub.revokeUnauthorizedClients(auth);
      }
      const snapshot = repo.getSnapshot();
      hub.broadcast({ type: 'snapshot', payload: snapshot });
      logger.log('data.full_reset', {});
      res.json({ ok: true, snapshot });
    } finally {
      orchestrator?.setAdmissionPaused(false);
    }
  });

  return router;
}
