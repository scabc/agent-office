import type http from 'node:http';
import type { WebSocket, WebSocketServer } from 'ws';
import type { WSEvent } from '../../shared/types.ts';
import type { OfficeRepo } from '../db/repo.ts';
import type { AuthManager } from './auth.ts';

const HARD_WS_QUEUE_BYTES = 8 * 1024 * 1024;

interface TrackedWsClient {
  req: http.IncomingMessage;
  expiresAtMs: number | null;
}

export class OfficeHub {
  private clients = new Map<WebSocket, TrackedWsClient>();
  private repo: OfficeRepo;

  constructor(repo: OfficeRepo) {
    this.repo = repo;
  }

  attach(wss: WebSocketServer, auth?: AuthManager): void {
    wss.on('connection', (ws, req) => {
      const expiresAtMs = auth ? auth.getRequestSessionExpiryMs(req) : null;
      this.clients.set(ws, { req, expiresAtMs });

      this.sendTo(ws, {
        type: 'snapshot',
        payload: this.repo.getSnapshot(),
      });

      ws.on('close', () => {
        this.clients.delete(ws);
      });
      ws.on('error', () => {
        this.clients.delete(ws);
      });
    });
  }

  revokeUnauthorizedClients(auth: AuthManager, nowMs = Date.now()): number {
    let closed = 0;
    for (const [ws, entry] of this.clients.entries()) {
      const expiredByDeadline =
        auth.isPasswordEnabled() && entry.expiresAtMs !== null && nowMs >= entry.expiresAtMs;
      if (expiredByDeadline || !auth.isRequestAuthenticated(entry.req, nowMs)) {
        try {
          ws.close(4001, 'Session revoked');
        } catch {
          ws.terminate();
        }
        this.clients.delete(ws);
        closed += 1;
      }
    }
    return closed;
  }

  sweepExpiredClients(auth: AuthManager, nowMs = Date.now()): number {
    if (!auth.isPasswordEnabled()) return 0;
    return this.revokeUnauthorizedClients(auth, nowMs);
  }

  sendTo(ws: WebSocket, event: WSEvent): void {
    if (ws.readyState === 1 /* OPEN */) {
      if (ws.bufferedAmount > HARD_WS_QUEUE_BYTES) {
        try {
          ws.close(4008, 'Slow consumer');
        } catch {
          ws.terminate();
        }
        this.clients.delete(ws);
        return;
      }
      ws.send(JSON.stringify(event));
    }
  }

  broadcast(event: WSEvent): void {
    const raw = JSON.stringify(event);
    for (const client of [...this.clients.keys()]) {
      if (client.readyState === 1 /* OPEN */) {
        if (client.bufferedAmount > HARD_WS_QUEUE_BYTES) {
          try {
            client.close(4008, 'Slow consumer');
          } catch {
            client.terminate();
          }
          this.clients.delete(client);
          continue;
        }
        client.send(raw);
      }
    }
  }
}
