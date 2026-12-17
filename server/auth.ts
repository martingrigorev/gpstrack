import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { getDb, writeAuditLog } from './db.ts';

export type UserRole = 'admin' | 'user';

export interface SessionUser {
  id: string;
  username: string;
  display_name: string;
  role: UserRole;
  avatar?: string;
  color?: string;
}

interface LoginRateBucket {
  failures: number;
  blockedUntil: number;
}

export const SESSION_COOKIE_NAME = 'gps_session';
const SESSION_TTL_MS = 90 * 24 * 60 * 60 * 1000;
const SESSION_TTL_SEC = Math.floor(SESSION_TTL_MS / 1000);
const SESSION_MEM_CACHE_TTL_MS = 60 * 1000;
const loginBuckets = new Map<string, LoginRateBucket>();

interface CachedSessionEntry {
  user: SessionUser;
  expiresAt: number;
  cachedAt: number;
}

interface CachedDeviceAuth {
  id: string;
  name: string;
  status: string;
  interval_sec: number;
}

const sessionCache = new Map<string, CachedSessionEntry>();
const deviceAuthCache = new Map<string, CachedDeviceAuth>();

export function invalidateDeviceAuthCache(deviceId?: string): void {
  if (!deviceId) {
    deviceAuthCache.clear();
    return;
  }
  for (const [tokenHash, dev] of deviceAuthCache.entries()) {
    if (dev.id === deviceId) {
      deviceAuthCache.delete(tokenHash);
    }
  }
}

export function invalidateSessionCacheForUser(userId: string): void {
  for (const [tokenHash, entry] of sessionCache.entries()) {
    if (entry.user.id === userId) {
      sessionCache.delete(tokenHash);
    }
  }
}

export interface AuthenticatedRequest extends Request {
  authUser?: SessionUser;
  authDevice?: {
    id: string;
    name: string;
    status: string;
    interval_sec: number;
  };
}

export function hashToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

export function generateRandomToken(byteLength = 32): string {
  return crypto.randomBytes(byteLength).toString('base64url');
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, hexKey] = parts;
  if (!salt || !hexKey) return false;
  try {
    const keyBuffer = Buffer.from(hexKey, 'hex');
    const derived = crypto.scryptSync(password, salt, 64);
    if (keyBuffer.length !== derived.length) return false;
    return crypto.timingSafeEqual(keyBuffer, derived);
  } catch {
    return false;
  }
}

export function getClientIp(req: Request): string {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.length > 0) {
    return forwarded.split(',')[0].trim().slice(0, 64);
  }
  return (req.socket?.remoteAddress || 'unknown').slice(0, 64);
}

export function isAuthConfigured(): boolean {
  if ((process.env.TRACKER_ADMIN_PASSWORD || '').trim().length >= 8) {
    return true;
  }
  const db = getDb();
  const row = db
    .prepare("SELECT COUNT(*) AS cnt FROM users WHERE role = 'admin' AND is_active = 1")
    .get() as { cnt: number };
  return row.cnt > 0;
}

function isRequestHttps(req: Request): boolean {
  const forwardedProto = String(req.headers['x-forwarded-proto'] || '')
    .split(',')[0]
    .trim()
    .toLowerCase();
  if (forwardedProto === 'https') return true;
  if (req.secure) return true;
  const origin = String(req.headers.origin || '').toLowerCase();
  return origin.startsWith('https://');
}

export function setSessionCookie(req: Request, res: Response, rawToken: string): void {
  const parts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(rawToken)}`,
    'Path=/',
    `Max-Age=${SESSION_TTL_SEC}`,
    'HttpOnly',
  ];
  if (isRequestHttps(req)) {
    parts.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }
  res.append('Set-Cookie', parts.join('; '));
}

export function clearSessionCookie(req: Request, res: Response): void {
  const parts = [
    `${SESSION_COOKIE_NAME}=`,
    'Path=/',
    'Max-Age=0',
    'HttpOnly',
  ];
  if (isRequestHttps(req)) {
    parts.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }
  res.append('Set-Cookie', parts.join('; '));
}

function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  const result: Record<string, string> = {};
  if (!cookieHeader) return result;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (!key) continue;
    try {
      result[key] = decodeURIComponent(val);
    } catch {
      result[key] = val;
    }
  }
  return result;
}

export function extractSessionToken(req: Request): string | null {
  const auth = req.headers.authorization;
  if (auth && auth.startsWith('Bearer ')) {
    const bearer = auth.slice(7).trim();
    if (bearer) return bearer;
  }
  const cookies = parseCookies(req.headers.cookie);
  const cookieToken = cookies[SESSION_COOKIE_NAME];
  return cookieToken && cookieToken.trim() ? cookieToken.trim() : null;
}

export function createSession(user: SessionUser): { token: string; expiresAt: number } {
  const db = getDb();
  const now = Date.now();
  db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(now);

  const rawToken = generateRandomToken(32);
  const expiresAt = now + SESSION_TTL_MS;
  db.prepare(
    'INSERT INTO sessions (token_hash, user_id, user_json, created_at, expires_at) VALUES (?, ?, ?, ?, ?)',
  ).run(hashToken(rawToken), user.id, JSON.stringify(user), now, expiresAt);

  return { token: rawToken, expiresAt };
}

export function getSessionFromRequest(
  req: Request,
): { tokenHash: string; user: SessionUser; expiresAt: number } | null {
  const rawToken = extractSessionToken(req);
  if (!rawToken) return null;

  const tokenHash = hashToken(rawToken);
  const now = Date.now();
  const cached = sessionCache.get(tokenHash);
  if (cached && now - cached.cachedAt <= SESSION_MEM_CACHE_TTL_MS && cached.expiresAt > now) {
    return { tokenHash, user: cached.user, expiresAt: cached.expiresAt };
  }

  const db = getDb();
  const record = db
    .prepare('SELECT token_hash, user_id, user_json, expires_at FROM sessions WHERE token_hash = ?')
    .get(tokenHash) as
    | { token_hash: string; user_id: string; user_json: string; expires_at: number }
    | undefined;

  if (!record) {
    sessionCache.delete(tokenHash);
    return null;
  }

  if (record.expires_at <= now) {
    db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash);
    sessionCache.delete(tokenHash);
    return null;
  }

  let parsedUser: SessionUser;
  try {
    parsedUser = JSON.parse(record.user_json) as SessionUser;
  } catch {
    db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash);
    sessionCache.delete(tokenHash);
    return null;
  }

  if (parsedUser.id !== 'usr_env_admin') {
    const row = db
      .prepare('SELECT id, username, display_name, role, avatar, color, is_active FROM users WHERE id = ?')
      .get(parsedUser.id) as
      | {
          id: string;
          username: string;
          display_name: string;
          role: UserRole;
          avatar: string;
          color: string;
          is_active: number;
        }
      | undefined;

    if (!row || row.is_active !== 1) {
      db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash);
      sessionCache.delete(tokenHash);
      return null;
    }

    parsedUser = {
      id: row.id,
      username: row.username,
      display_name: row.display_name,
      role: row.role,
      avatar: row.avatar || 'none',
      color: row.color || '#059669',
    };
  }

  // Sliding expiration: refresh TTL when more than 7 days elapsed
  if (record.expires_at - now < SESSION_TTL_MS - 7 * 24 * 60 * 60 * 1000) {
    const nextExpiry = now + SESSION_TTL_MS;
    db.prepare('UPDATE sessions SET expires_at = ?, user_json = ? WHERE token_hash = ?').run(
      nextExpiry,
      JSON.stringify(parsedUser),
      tokenHash,
    );
    sessionCache.set(tokenHash, { user: parsedUser, expiresAt: nextExpiry, cachedAt: now });
    return { tokenHash, user: parsedUser, expiresAt: nextExpiry };
  }

  sessionCache.set(tokenHash, { user: parsedUser, expiresAt: record.expires_at, cachedAt: now });
  return { tokenHash, user: parsedUser, expiresAt: record.expires_at };
}

export function invalidateSession(tokenHash: string): void {
  sessionCache.delete(tokenHash);
  const db = getDb();
  db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash);
}

export function invalidateSessionsForUser(userId: string): void {
  invalidateSessionCacheForUser(userId);
  const db = getDb();
  db.prepare('DELETE FROM sessions WHERE user_id = ?').run(userId);
}

export function checkLoginRateLimit(ip: string): { allowed: boolean; retryAfterSec: number } {
  const bucket = loginBuckets.get(ip);
  const now = Date.now();
  if (!bucket) return { allowed: true, retryAfterSec: 0 };
  if (bucket.blockedUntil > now) {
    return { allowed: false, retryAfterSec: Math.ceil((bucket.blockedUntil - now) / 1000) };
  }
  return { allowed: true, retryAfterSec: 0 };
}

export function recordLoginFailure(ip: string): void {
  const now = Date.now();
  const bucket = loginBuckets.get(ip) || { failures: 0, blockedUntil: 0 };
  bucket.failures += 1;
  if (bucket.failures >= 5) {
    bucket.blockedUntil = now + 5 * 60 * 1000;
  }
  loginBuckets.set(ip, bucket);
}

export function clearLoginFailures(ip: string): void {
  loginBuckets.delete(ip);
}

export function verifyCsrfOrCustomHeader(req: Request, res: Response): boolean {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return true;
  const xRequested = req.headers['x-requested-with'];
  if (xRequested === 'XMLHttpRequest') return true;

  const origin = req.headers.origin;
  const host = (req.headers['x-forwarded-host'] || req.headers.host) as string | undefined;
  if (origin && host) {
    try {
      const originHost = new URL(origin).host;
      if (originHost === host) return true;
    } catch {
      // ignore invalid URL
    }
  }

  res.status(403).json({ error: 'Запрос отклонён проверкой источника' });
  return false;
}

export function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  const session = getSessionFromRequest(req);
  if (!session) {
    res.status(401).json({ error: 'Требуется авторизация' });
    return;
  }

  if (!verifyCsrfOrCustomHeader(req, res)) {
    return;
  }

  req.authUser = session.user;
  next();
}

export function requireAdmin(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  if (!req.authUser) {
    res.status(401).json({ error: 'Требуется авторизация' });
    return;
  }
  if (req.authUser.role !== 'admin') {
    res.status(403).json({ error: 'Доступ разрешён только администратору' });
    return;
  }
  next();
}

export function userCanAccessDevice(user: SessionUser, deviceId: string): boolean {
  if (user.role === 'admin') return true;
  const db = getDb();
  const row = db
    .prepare('SELECT 1 AS ok FROM user_devices WHERE user_id = ? AND device_id = ?')
    .get(user.id, deviceId) as { ok: number } | undefined;
  return Boolean(row?.ok);
}

export function requireDeviceAuth(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  const auth = req.headers.authorization;
  if (!auth || !auth.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Отсутствует токен устройства' });
    return;
  }

  const rawToken = auth.slice(7).trim();
  if (!rawToken) {
    res.status(401).json({ error: 'Пустой токен устройства' });
    return;
  }

  const tokenHash = hashToken(rawToken);
  let device = deviceAuthCache.get(tokenHash);
  if (!device) {
    const db = getDb();
    device = db
      .prepare('SELECT id, name, status, interval_sec FROM devices WHERE token_hash = ?')
      .get(tokenHash) as unknown as CachedDeviceAuth | undefined;

    if (!device) {
      writeAuditLog('device', 'auth_rejected', '', 'Неизвестный токен устройства', getClientIp(req));
      res.status(401).json({ error: 'Недействительный токен устройства' });
      return;
    }
    deviceAuthCache.set(tokenHash, device);
  }

  if (device.status === 'revoked') {
    res.status(403).json({ error: 'Доступ устройства отозван администратором' });
    return;
  }

  req.authDevice = { ...device };
  next();
}
