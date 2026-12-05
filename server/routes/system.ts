import { Router } from 'express';
import type { OfficeRepo } from '../db/repo.ts';
import type { BackupManager } from '../engine/backups.ts';
import type { EventLogger } from '../engine/logger.ts';

function isLoopbackHost(host: string): boolean {
  return host === '127.0.0.1' || host === 'localhost' || host === '::1';
}

export function createSystemRouter(options: {
  repo: OfficeRepo;
  backups: BackupManager;
  logger: EventLogger;
  dataDir: string;
  version: string;
  startedAtMs: number;
  getPort: () => number;
  bindHost: string;
}): Router {
  const router = Router();
  const { repo, backups, logger, dataDir, version, startedAtMs, getPort, bindHost } = options;

  router.get('/health', (_req, res) => {
    let dbOk = true;
    try {
      repo.getSchemaVersion();
    } catch {
      dbOk = false;
    }
    res.json({
      ok: dbOk,
      service: 'agent-office',
      version,
      uptimeSec: Math.floor((Date.now() - startedAtMs) / 1000),
      dbOk,
    });
  });

  router.get('/system', (_req, res) => {
    const stats = repo.getStats();
    const settings = repo.getSettings();
    const lanWarning = !isLoopbackHost(bindHost) && !settings.passwordEnabled;

    res.json({
      version,
      uptimeSec: Math.floor((Date.now() - startedAtMs) / 1000),
      port: getPort(),
      bindHost,
      lanWarning,
      dataDir,
      dbSizeBytes: backups.getDbSizeBytes(),
      schemaVersion: repo.getSchemaVersion(),
      agentCount: stats.agentCount,
      messageCount: stats.messageCount,
      pendingApprovals: stats.pendingApprovals,
      passwordEnabled: settings.passwordEnabled,
      backups: backups.listBackups(),
    });
  });

  router.get('/system/logs', (req, res) => {
    const rawLimit = Number(req.query.limit || 200);
    const limit = Number.isFinite(rawLimit) ? Math.max(1, Math.min(500, rawLimit)) : 200;
    res.json({ logs: logger.getRecentLogs(limit) });
  });

  return router;
}
