import { Router } from 'express';
import type { OfficeRepo } from '../db/repo.ts';
import { hashPassword, verifyPassword, type AuthManager } from '../engine/auth.ts';
import type { OfficeHub } from '../engine/hub.ts';
import type { EventLogger } from '../engine/logger.ts';

export function createAuthRouter(
  repo: OfficeRepo,
  auth: AuthManager,
  hub: OfficeHub,
  logger: EventLogger,
): Router {
  const router = Router();

  router.get('/auth/status', (req, res) => {
    res.json({
      passwordEnabled: auth.isPasswordEnabled(),
      authenticated: auth.isRequestAuthenticated(req),
    });
  });

  router.post('/auth/login', (req, res) => {
    const { password } = req.body as { password?: string };
    if (!auth.isPasswordEnabled()) {
      res.json({ ok: true, passwordEnabled: false, authenticated: true });
      return;
    }
    const clientIp = req.ip || req.socket.remoteAddress || 'unknown';
    const limit = auth.checkLoginRateLimit(clientIp);
    if (!limit.allowed) {
      logger.log('auth.login_rate_limited', { retryAfterSec: limit.retryAfterSec }, 'warn');
      res.setHeader('Retry-After', String(limit.retryAfterSec));
      res.status(429).json({
        error: `尝试次数过多，请 ${limit.retryAfterSec} 秒后再试`,
        retryAfterSec: limit.retryAfterSec,
      });
      return;
    }

    const hash = repo.secrets.getPasswordHash();
    if (!password || !hash || !verifyPassword(password, hash)) {
      auth.recordFailedLogin(clientIp);
      logger.log('auth.login_failed', {}, 'warn');
      res.status(401).json({ error: '访问密码不正确' });
      return;
    }
    auth.clearLoginAttempts(clientIp);
    auth.setSessionCookie(res, req);
    logger.log('auth.login_succeeded', {});
    res.json({ ok: true, passwordEnabled: true, authenticated: true });
  });

  router.post('/auth/logout', (req, res) => {
    const hasValidSession = auth.isPasswordEnabled() && auth.isRequestAuthenticated(req);
    auth.clearSessionCookie(res);
    if (hasValidSession) {
      repo.secrets.bumpSessionEpoch();
      hub.revokeUnauthorizedClients(auth);
      logger.log('auth.logout', { revokedSessions: true });
    } else {
      logger.log('auth.logout', { revokedSessions: false });
    }
    res.json({ ok: true });
  });

  router.post('/auth/password', (req, res) => {
    const { enabled, currentPassword, newPassword } = req.body as {
      enabled?: boolean;
      currentPassword?: string;
      newPassword?: string;
    };

    if (auth.isPasswordEnabled()) {
      const existingHash = repo.secrets.getPasswordHash();
      if (!currentPassword || !existingHash || !verifyPassword(currentPassword, existingHash)) {
        logger.log('auth.password_change_denied', {}, 'warn');
        res.status(403).json({ error: '请先输入正确的当前访问密码' });
        return;
      }
    }

    if (enabled === false) {
      repo.secrets.clearPasswordHash();
      const updated = repo.updateSettings({ passwordEnabled: false });
      auth.clearSessionCookie(res);
      hub.broadcast({ type: 'settings:updated', payload: updated });
      logger.log('auth.password_disabled', {});
      res.json({ ok: true, settings: updated });
      return;
    }

    if (typeof newPassword !== 'string' || newPassword.trim().length < 4) {
      res.status(400).json({ error: '密码至少需要 4 个字符' });
      return;
    }

    repo.secrets.setPasswordHash(hashPassword(newPassword.trim()));
    const updated = repo.updateSettings({ passwordEnabled: true });
    auth.setSessionCookie(res, req);
    hub.revokeUnauthorizedClients(auth);
    hub.broadcast({ type: 'settings:updated', payload: updated });
    logger.log('auth.password_updated', { enabled: true });
    res.json({ ok: true, settings: updated });
  });

  return router;
}
