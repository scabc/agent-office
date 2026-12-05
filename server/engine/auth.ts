import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import type http from 'node:http';
import type { OfficeRepo } from '../db/repo.ts';

export const SESSION_COOKIE_NAME = 'ao_session';
const SESSION_MAX_AGE_SEC = 7 * 24 * 60 * 60;

export function isAllowedOrigin(
  origin: string | undefined,
  hostHeader: string | undefined,
  extraOrigins: string[] = [],
): boolean {
  if (!origin) return true;
  if (extraOrigins.includes(origin)) return true;
  let parsed: URL;
  try {
    parsed = new URL(origin);
  } catch {
    return false;
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return false;
  }
  if (hostHeader && parsed.host.toLowerCase() === hostHeader.toLowerCase()) {
    return true;
  }
  const hostName = parsed.hostname.toLowerCase();
  if (hostName === 'localhost' || hostName === '127.0.0.1' || hostName === '[::1]') {
    return true;
  }
  return false;
}

export function hashPassword(plain: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(plain, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(plain: string, stored: string): boolean {
  const [salt, hashHex] = stored.split(':');
  if (!salt || !hashHex) return false;
  const candidate = crypto.scryptSync(plain, salt, 64);
  const target = Buffer.from(hashHex, 'hex');
  if (candidate.length !== target.length) return false;
  return crypto.timingSafeEqual(candidate, target);
}

function parseCookies(cookieHeader?: string): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cookieHeader) return out;
  for (const part of cookieHeader.split(';')) {
    const eq = part.indexOf('=');
    if (eq <= 0) continue;
    const k = part.slice(0, eq).trim();
    const v = part.slice(eq + 1).trim();
    if (k) out[k] = decodeURIComponent(v);
  }
  return out;
}

export class AuthManager {
  private repo: OfficeRepo;
  private loginAttempts = new Map<string, number[]>();
  private readonly rateWindowMs = 60_000;
  private readonly rateMaxAttempts = 5;

  constructor(repo: OfficeRepo) {
    this.repo = repo;
  }

  checkLoginRateLimit(
    clientKey: string,
    nowMs = Date.now(),
  ): { allowed: boolean; retryAfterSec: number } {
    const cutoff = nowMs - this.rateWindowMs;
    const recent = (this.loginAttempts.get(clientKey) ?? []).filter((t) => t > cutoff);
    this.loginAttempts.set(clientKey, recent);
    if (recent.length >= this.rateMaxAttempts) {
      const retryAfterSec = Math.max(
        1,
        Math.ceil((recent[0] + this.rateWindowMs - nowMs) / 1000),
      );
      return { allowed: false, retryAfterSec };
    }
    return { allowed: true, retryAfterSec: 0 };
  }

  recordFailedLogin(clientKey: string, nowMs = Date.now()): void {
    const cutoff = nowMs - this.rateWindowMs;
    const recent = (this.loginAttempts.get(clientKey) ?? []).filter((t) => t > cutoff);
    recent.push(nowMs);
    this.loginAttempts.set(clientKey, recent);
  }

  clearLoginAttempts(clientKey: string): void {
    this.loginAttempts.delete(clientKey);
  }

  isPasswordEnabled(): boolean {
    if (this.repo.secrets.corrupted) return true;
    return Boolean(this.repo.secrets.getPasswordHash());
  }

  createSessionToken(): string {
    const payload = Buffer.from(
      JSON.stringify({
        iat: Date.now(),
        epoch: this.repo.secrets.getSessionEpoch(),
      }),
      'utf8',
    ).toString('base64url');
    const sig = crypto
      .createHmac('sha256', this.repo.secrets.getSessionSecret())
      .update(payload)
      .digest('base64url');
    return `${payload}.${sig}`;
  }

  getSessionExpiryMs(token?: string, nowMs = Date.now()): number | null {
    if (!token) return null;
    const dot = token.indexOf('.');
    if (dot <= 0) return null;
    const payload = token.slice(0, dot);
    const sig = token.slice(dot + 1);
    const expectedSig = crypto
      .createHmac('sha256', this.repo.secrets.getSessionSecret())
      .update(payload)
      .digest('base64url');
    const a = Buffer.from(sig);
    const b = Buffer.from(expectedSig);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;

    try {
      const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
        iat?: number;
        epoch?: number;
      };
      if (parsed.epoch !== this.repo.secrets.getSessionEpoch()) return null;
      if (typeof parsed.iat !== 'number') return null;
      const expiresAtMs = parsed.iat + SESSION_MAX_AGE_SEC * 1000;
      if (nowMs >= expiresAtMs) return null;
      return expiresAtMs;
    } catch {
      return null;
    }
  }

  getRequestSessionExpiryMs(req: Pick<http.IncomingMessage, 'headers'>, nowMs = Date.now()): number | null {
    if (this.repo.secrets.corrupted || !this.isPasswordEnabled()) return null;
    const cookies = parseCookies(req.headers.cookie);
    return this.getSessionExpiryMs(cookies[SESSION_COOKIE_NAME], nowMs);
  }

  verifySessionToken(token?: string, nowMs = Date.now()): boolean {
    return this.getSessionExpiryMs(token, nowMs) !== null;
  }

  isRequestAuthenticated(req: Pick<http.IncomingMessage, 'headers'>, nowMs = Date.now()): boolean {
    if (this.repo.secrets.corrupted) return false;
    if (!this.isPasswordEnabled()) return true;
    const cookies = parseCookies(req.headers.cookie);
    return this.verifySessionToken(cookies[SESSION_COOKIE_NAME], nowMs);
  }

  setSessionCookie(res: Response, req?: Pick<http.IncomingMessage, 'headers'> & { secure?: boolean }): void {
    const token = this.createSessionToken();
    const isHttps =
      Boolean(req?.secure) ||
      String(req?.headers['x-forwarded-proto'] || '').toLowerCase().includes('https');
    res.setHeader(
      'Set-Cookie',
      `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${SESSION_MAX_AGE_SEC}${isHttps ? '; Secure' : ''}`,
    );
  }

  clearSessionCookie(res: Response): void {
    res.setHeader(
      'Set-Cookie',
      `${SESSION_COOKIE_NAME}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0`,
    );
  }

  requireAuth = (req: Request, res: Response, next: NextFunction): void => {
    const p = req.path;
    if (
      p === '/health' ||
      p === '/auth/status' ||
      p === '/auth/login' ||
      p === '/auth/logout'
    ) {
      next();
      return;
    }
    if (!this.isRequestAuthenticated(req)) {
      res.status(401).json({ error: '需要密码登录后访问', authRequired: true });
      return;
    }
    next();
  };
}
