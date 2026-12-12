import cors from 'cors';
import express from 'express';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { openDatabase } from './db/client.ts';
import { OfficeRepo } from './db/repo.ts';
import { initSchemaAndSeed } from './db/schema.ts';
import { SecretsStore } from './db/secrets.ts';
import { AuthManager, isAllowedOrigin } from './engine/auth.ts';
import { BackupManager } from './engine/backups.ts';
import { BrainEngine } from './engine/brain.ts';
import {
  createExtensionsRouter,
  ExtensionHost,
  type OfficeExtension,
} from './engine/extensions.ts';
import { OfficeHub } from './engine/hub.ts';
import { EventLogger } from './engine/logger.ts';
import { Orchestrator } from './engine/orchestrator.ts';
import { PolicyGate } from './engine/policyGate.ts';
import { UploadManager } from './engine/uploads.ts';
import { createAgentsRouter } from './routes/agents.ts';
import { createApprovalsRouter } from './routes/approvals.ts';
import { createAuthRouter } from './routes/auth.ts';
import { createDataRouter } from './routes/data.ts';
import { createMemoriesRouter } from './routes/memories.ts';
import { createMessagesRouter } from './routes/messages.ts';
import { createRoomRouter } from './routes/room.ts';
import { createSettingsRouter } from './routes/settings.ts';
import { createSystemRouter } from './routes/system.ts';
import { createTasksRouter } from './routes/tasks.ts';
import { createUploadsRouter } from './routes/uploads.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function readPackageVersion(): string {
  for (const pkgPath of [
    path.resolve(__dirname, '../package.json'),
    path.resolve(__dirname, '../../package.json'),
  ]) {
    try {
      if (fs.existsSync(pkgPath)) {
        const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8')) as { version?: string };
        return pkg.version || '1.0.0';
      }
    } catch {
      // try next path
    }
  }
  return '1.0.0';
}

function resolveClientDistDir(overrideDir?: string): string | null {
  const candidates = [
    overrideDir,
    path.resolve(__dirname, '../dist/client'),
    path.resolve(__dirname, '../../dist/client'),
  ].filter((d): d is string => Boolean(d));
  for (const dir of candidates) {
    if (fs.existsSync(path.join(dir, 'index.html'))) {
      return dir;
    }
  }
  return null;
}

async function listenHttpServer(
  server: http.Server,
  port: number,
  host: string,
  fallbackToEphemeralPort: boolean,
): Promise<void> {
  const tryListen = (p: number) =>
    new Promise<void>((resolve, reject) => {
      const onError = (err: NodeJS.ErrnoException) => {
        server.off('listening', onListening);
        reject(err);
      };
      const onListening = () => {
        server.off('error', onError);
        resolve();
      };
      server.once('error', onError);
      server.once('listening', onListening);
      server.listen(p, host);
    });

  try {
    await tryListen(port);
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    if (code === 'EADDRINUSE' && fallbackToEphemeralPort && port !== 0) {
      await tryListen(0);
      return;
    }
    throw err;
  }
}

export interface AppServerInstance {
  app: express.Express;
  server: http.Server;
  wss: WebSocketServer;
  repo: OfficeRepo;
  hub: OfficeHub;
  policyGate: PolicyGate;
  orchestrator: Orchestrator;
  brain: BrainEngine;
  uploads: UploadManager;
  secrets: SecretsStore;
  backups: BackupManager;
  logger: EventLogger;
  auth: AuthManager;
  extensions: ExtensionHost;
  dataDir: string;
  port: number;
  bindHost: string;
  close: () => Promise<void>;
}

export async function createAppServer(options?: {
  dataDir?: string;
  port?: number;
  host?: string;
  maxHops?: number;
  clientDistDir?: string;
  fallbackToEphemeralPort?: boolean;
  allowHostCliAutoDetect?: boolean;
  extensions?: OfficeExtension[];
}): Promise<AppServerInstance> {
  const startedAtMs = Date.now();
  const version = readPackageVersion();
  const { db, dataDir } = openDatabase(options?.dataDir);
  const secrets = new SecretsStore(dataDir);
  initSchemaAndSeed(db, secrets);
  const repo = new OfficeRepo(db, secrets);
  const logger = new EventLogger(dataDir);
  const recoveredCount = repo.recoverStaleAgentStatuses();
  if (recoveredCount > 0) {
    logger.log('system.stale_agents_recovered', { count: recoveredCount });
  }
  const backups = new BackupManager(dataDir);
  const auth = new AuthManager(repo);
  const hub = new OfficeHub(repo);
  const uploads = new UploadManager(dataDir);
  const brain = new BrainEngine(repo, logger, {
    allowHostCliAutoDetect: options?.allowHostCliAutoDetect,
  });
  const policyGate = new PolicyGate(repo, hub, dataDir, logger);
  const extensions = new ExtensionHost({
    repo,
    hub,
    policyGate,
    logger,
    dataDir,
  });
  const orchestrator = new Orchestrator(
    repo,
    hub,
    policyGate,
    options?.maxHops,
    logger,
    brain,
    uploads,
    extensions,
  );
  extensions.attachOrchestrator(orchestrator);
  if (options?.extensions?.length) {
    for (const ext of options.extensions) {
      await extensions.registerExtension(ext);
    }
  }

  const bindHost = options?.host ?? process.env.HOST ?? '127.0.0.1';
  let actualPort = options?.port ?? Number(process.env.PORT || 3456);
  const extraOrigins = (process.env.ALLOWED_ORIGINS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  const app = express();
  app.use(
    cors((req, cb) => {
      if (isAllowedOrigin(req.headers.origin, req.headers.host, extraOrigins)) {
        cb(null, { origin: true, credentials: true });
      } else {
        cb(null, { origin: false });
      }
    }),
  );
  app.use(express.json({ limit: '16mb' }));

  // Public + protected API routers guarded by auth.requireAuth
  app.use('/api', auth.requireAuth);
  app.use(
    '/api',
    createSystemRouter({
      repo,
      backups,
      logger,
      dataDir,
      version,
      startedAtMs,
      getPort: () => actualPort,
      bindHost,
    }),
  );
  app.use('/api', createAuthRouter(repo, auth, hub, logger));
  app.use('/api', createSettingsRouter(repo, hub, logger, brain));
  app.use('/api', createDataRouter(repo, backups, hub, logger, orchestrator, auth));
  app.use('/api', createRoomRouter(repo, hub, orchestrator));
  app.use('/api', createAgentsRouter(repo, hub, orchestrator));
  app.use('/api', createMessagesRouter(orchestrator, repo, uploads));
  app.use('/api', createApprovalsRouter(policyGate));
  app.use('/api', createTasksRouter(repo, hub, orchestrator, uploads));
  app.use('/api', createMemoriesRouter(repo, hub, brain));
  app.use('/api', createUploadsRouter(uploads));
  app.use('/api', createExtensionsRouter(repo, extensions, orchestrator));

  // Serve built client when running in production, desktop bundle, or after `npm run build`
  const clientDistDir = resolveClientDistDir(options?.clientDistDir);
  if (clientDistDir) {
    app.use(express.static(clientDistDir));
    app.get(/^(?!\/api|\/ws).*/, (_req, res) => {
      res.sendFile(path.join(clientDistDir, 'index.html'));
    });
  }

  const server = http.createServer(app);
  const wss = new WebSocketServer({ noServer: true });
  hub.attach(wss, auth);

  server.on('upgrade', (req, socket, head) => {
    try {
      const url = new URL(req.url || '/', 'http://127.0.0.1');
      if (url.pathname !== '/ws') {
        socket.destroy();
        return;
      }
      if (!isAllowedOrigin(req.headers.origin, req.headers.host, extraOrigins)) {
        socket.write('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
        socket.destroy();
        return;
      }
      if (!auth.isRequestAuthenticated(req)) {
        socket.write('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n');
        socket.destroy();
        return;
      }
      wss.handleUpgrade(req, socket, head, (ws) => {
        wss.emit('connection', ws, req);
      });
    } catch {
      socket.destroy();
    }
  });

  const targetPort = options?.port ?? Number(process.env.PORT || 3456);
  await listenHttpServer(server, targetPort, bindHost, Boolean(options?.fallbackToEphemeralPort));
  const addr = server.address();
  actualPort = typeof addr === 'object' && addr ? addr.port : targetPort;

  let serverClosed = false;
  // Defer startup auto-backup off critical startup path so UI / desktop window renders immediately
  const startupBackupTimer = setTimeout(() => {
    if (serverClosed) return;
    try {
      const autoRes = backups.runAutoBackupIfChanged(repo.getDb());
      if (autoRes.created && autoRes.backup) {
        logger.log('data.backup_auto', { filename: autoRes.backup.filename });
      }
    } catch {
      // ignore startup backup errors
    }
  }, 1500);
  startupBackupTimer.unref();

  const stopBackupSchedule = backups.startDailySchedule(
    () => repo.getDb(),
    (res) => {
      if (res.created && res.backup) {
        logger.log('data.backup_auto', { filename: res.backup.filename });
      }
    },
  );

  // Sweep expired approvals & expired WS sessions periodically
  const sweepTimer = setInterval(() => {
    void policyGate.sweepExpiredApprovals().catch(() => {});
    hub.sweepExpiredClients(auth);
  }, 15_000);
  sweepTimer.unref();

  logger.log('server.started', { port: actualPort, bindHost, schemaVersion: repo.getSchemaVersion() });

  return {
    app,
    server,
    wss,
    repo,
    hub,
    policyGate,
    orchestrator,
    brain,
    uploads,
    secrets,
    backups,
    logger,
    auth,
    extensions,
    dataDir,
    port: actualPort,
    bindHost,
    close: async () => {
      serverClosed = true;
      clearTimeout(startupBackupTimer);
      clearInterval(sweepTimer);
      stopBackupSchedule();
      await orchestrator.drainAndAbortAllTurns({ keepPaused: true, timeoutMs: 4000 });
      await extensions.disposeAll();
      await logger.flush();
      for (const client of wss.clients) {
        client.terminate();
      }
      await new Promise<void>((resolve) => wss.close(() => resolve()));
      await new Promise<void>((resolve) => server.close(() => resolve()));
      try {
        repo.getDb().close();
      } catch {
        // ignore if already closed
      }
    },
  };
}

// Direct CLI/server entry
const isMain =
  !process.versions.electron &&
  !process.env.AGENT_OFFICE_EMBEDDED &&
  Boolean(process.argv[1]) &&
  path.resolve(process.argv[1]) === path.resolve(__filename);
if (isMain) {
  createAppServer()
    .then((inst) => {
      console.log(
        `[Agent Office] Server listening on http://${inst.bindHost}:${inst.port} (data: ${inst.dataDir})`,
      );
    })
    .catch((err) => {
      console.error('[Agent Office] Failed to start server:', err);
      process.exit(1);
    });
}
