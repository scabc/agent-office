import type http from 'node:http';
import type { WebSocket, WebSocketServer } from 'ws';
import type { WSEvent } from '../../shared/types.ts';
import type { OfficeRepo } from '../db/repo.ts';
import type { AuthManager } from './auth.ts';

const MAX_WS_BUFFERED_BYTES = 2 * 1024 * 1024;

export class OfficeHub {
  private clients = new Map<WebSocket, http.IncomingMessage>();
  private repo: OfficeRepo;

  constructor(repo: OfficeRepo) {
    this.repo = repo;
  }

  attach(wss: WebSocketServer): void {
    wss.on('connection', (ws, req) => {
      this.clients.set(ws, req);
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

  revokeUnauthorizedClients(auth: AuthManager): void {
    for (const [ws, req] of this.clients.entries()) {
      if (!auth.isRequestAuthenticated(req)) {
        try {
          ws.close(4001, 'Session revoked');
        } catch {
          ws.terminate();
        }
        this.clients.delete(ws);
      }
    }
  }

  sendTo(ws: WebSocket, event: WSEvent): void {
    if (ws.readyState === 1 /* OPEN */) {
      ws.send(JSON.stringify(event));
    }
  }

  broadcast(event: WSEvent): void {
    const raw = JSON.stringify(event);
    for (const client of this.clients.keys()) {
      if (client.readyState === 1 /* OPEN */) {
        if (event.type === 'message:delta' && client.bufferedAmount > MAX_WS_BUFFERED_BYTES) {
          continue;
        }
        client.send(raw);
      }
    }
  }
}
