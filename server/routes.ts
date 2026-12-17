import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { Express, Request, Response } from 'express';
import {
  clearLoginFailures,
  clearSessionCookie,
  createSession,
  extractSessionToken,
  generateRandomToken,
  getClientIp,
  getSessionFromRequest,
  hashPassword,
  hashToken,
  invalidateDeviceAuthCache,
  invalidateSession,
  invalidateSessionCacheForUser,
  invalidateSessionsForUser,
  isAuthConfigured,
  recordLoginFailure,
  requireAdmin,
  requireAuth,
  requireDeviceAuth,
  setSessionCookie,
  userCanAccessDevice,
  verifyCsrfOrCustomHeader,
  verifyPassword,
  checkLoginRateLimit,
  type AuthenticatedRequest,
  type SessionUser,
  type UserRole,
} from './auth.ts';
import {
  MAX_BUFFER_POINTS,
  clearRecentValidCache,
  configureBufferFlushScheduler,
  enqueueBufferedLocation,
  flushBufferToDisk,
  getBufferStatus,
  getBufferedLocationCount,
  getMergedDeviceLocations,
  getRecentValidForDevice,
  hasBufferedPoint,
  mergeDeviceRowWithLive,
  purgeDeviceFromBuffer,
  setRecentValidForDevice,
  updateDeviceLiveHeartbeat,
  updateDeviceLiveLocation,
} from './buffer.ts';
import {
  createBackupFile,
  getDb,
  getSettings,
  runRetentionCleanup,
  updateSettings,
  writeAuditLog,
} from './db.ts';
import {
  DEFAULT_DEVICE_AVATAR,
  DEFAULT_USER_AVATAR,
  normalizeHexColor,
  pickNextUniqueColor,
  validateAvatarValue,
} from './avatars.ts';
import {
  collapseStayPoints,
  computeRouteDistanceMeters,
  computeStays,
  computeTrips,
  evaluatePointNoise,
  validateCoordinates,
  type IncomingLocationPoint,
  type StoredLocationPoint,
  type ValidPointRef,
} from './noiseFilter.ts';
import { getCachedAddress, scheduleGeocodePrefetch } from './geocode.ts';

interface DeviceRow {
  id: string;
  name: string;
  device_model: string;
  os_version: string;
  app_version: string;
  status: 'active' | 'paused' | 'revoked';
  interval_sec: number;
  avatar: string;
  color: string;
  last_seen_at: number | null;
  last_lat: number | null;
  last_lng: number | null;
  last_accuracy: number | null;
  last_speed: number | null;
  last_bearing: number | null;
  last_battery: number | null;
  last_charging: number | null;
  created_at: number;
}

interface UserRow {
  id: string;
  username: string;
  display_name: string;
  role: UserRole;
  avatar: string;
  color: string;
  password_hash: string;
  is_active: number;
  created_at: number;
  last_login_at: number | null;
}

function getApkStats(): {
  available: boolean;
  filename: string;
  url: string;
  size_bytes: number;
  updated_at: number | null;
} {
  const filename = 'gpstrack.apk';
  const downloadsDir = path.resolve(process.cwd(), 'public', 'downloads');
  const primaryPath = path.join(downloadsDir, filename);
  const legacyPath = path.join(downloadsDir, 'lightweight-gps-tracker.apk');
  const apkPath = fs.existsSync(primaryPath) ? primaryPath : legacyPath;
  if (!fs.existsSync(apkPath)) {
    return {
      available: false,
      filename,
      url: `/downloads/${filename}`,
      size_bytes: 0,
      updated_at: null,
    };
  }
  const st = fs.statSync(apkPath);
  return {
    available: st.size > 0,
    filename,
    url: `/downloads/${filename}`,
    size_bytes: st.size,
    updated_at: Math.round(st.mtimeMs),
  };
}

function getPublicBaseUrl(req: Request): string {
  const proto = (req.headers['x-forwarded-proto'] as string)?.split(',')[0]?.trim() || req.protocol || 'http';
  const host = (req.headers['x-forwarded-host'] as string)?.split(',')[0]?.trim() || req.headers.host || '';
  if (host && !/^(localhost|127\.0\.0\.1)(:\d+)?$/i.test(host)) {
    return `${proto}://${host}`;
  }
  const envUrl = (process.env.APP_URL || '').trim().replace(/\/+$/, '');
  if (envUrl && envUrl !== 'MY_APP_URL') {
    return envUrl;
  }
  return host ? `${proto}://${host}` : 'http://localhost:3000';
}

function decorateDevice(device: DeviceRow, offlineThresholdSec: number) {
  const now = Date.now();
  const isOnline =
    device.status !== 'revoked' &&
    device.last_seen_at !== null &&
    now - device.last_seen_at <= offlineThresholdSec * 1000;

  let lastAddress: string | null = null;
  if (device.last_lat !== null && device.last_lng !== null) {
    lastAddress = getCachedAddress(device.last_lat, device.last_lng);
    if (lastAddress === null) {
      scheduleGeocodePrefetch(device.last_lat, device.last_lng);
    }
  }

  return {
    ...device,
    avatar: device.avatar || DEFAULT_DEVICE_AVATAR,
    color: device.color || '#059669',
    last_charging: device.last_charging === null ? null : Boolean(device.last_charging),
    last_address: lastAddress,
    online: isOnline,
  };
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function normalizeUsername(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw.trim().toLowerCase();
}

function isValidUsername(username: string): boolean {
  return /^[a-z0-9._-]{3,32}$/.test(username);
}

export function registerRoutes(app: Express): void {
  const sseClients = new Set<{ user: SessionUser; res: Response }>();
  configureBufferFlushScheduler(getSettings().buffer_flush_interval_min);

  const broadcastDeviceUpdate = (deviceId: string, kind: 'location' | 'heartbeat' | 'device' = 'location') => {
    if (sseClients.size === 0) return;
    const payload = `event: device_update\ndata: ${JSON.stringify({ device_id: deviceId, kind, ts: Date.now() })}\n\n`;
    for (const client of sseClients) {
      try {
        if (!deviceId || userCanAccessDevice(client.user, deviceId)) {
          client.res.write(payload);
        }
      } catch {
        sseClients.delete(client);
      }
    }
  };

  // Health endpoint
  app.get('/api/health', (_req, res) => {
    const db = getDb();
    const settings = getSettings(db);
    const devicesCnt = (db.prepare('SELECT COUNT(*) AS cnt FROM devices').get() as { cnt: number }).cnt;
    const dbLocationsCnt = (db.prepare('SELECT COUNT(*) AS cnt FROM locations').get() as { cnt: number }).cnt;
    const bufferedCnt = getBufferedLocationCount();
    res.json({
      status: 'ok',
      database: 'sqlite-wal',
      devices_count: devicesCnt,
      locations_count: dbLocationsCnt + bufferedCnt,
      buffered_locations_count: bufferedCnt,
      buffer_status: getBufferStatus(settings),
      timestamp: Date.now(),
    });
  });

  // APK availability info
  app.get('/api/apk-info', (_req, res) => {
    res.json(getApkStats());
  });

  // OpenStreetMap only map configuration
  app.get('/api/map-config', (_req, res) => {
    res.json({
      provider: 'osm',
      tile_url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
      attribution: '© OpenStreetMap contributors',
    });
  });

  // Auth status
  app.get('/api/auth/status', (req, res) => {
    const configured = isAuthConfigured();
    const session = getSessionFromRequest(req);
    if (session) {
      const token = extractSessionToken(req);
      if (token) setSessionCookie(req, res, token);
    }
    const hasEnvOverride = (process.env.TRACKER_ADMIN_PASSWORD || '').trim().length >= 8;
    res.json({
      configured,
      authenticated: Boolean(session),
      user: session?.user ?? null,
      env_admin_override: hasEnvOverride,
    });
  });

  // First-run admin setup
  app.post('/api/auth/setup', (req, res) => {
    if (!verifyCsrfOrCustomHeader(req, res)) return;
    if (isAuthConfigured()) {
      res.status(409).json({ error: 'Администратор уже настроен' });
      return;
    }

    const username = normalizeUsername(req.body?.username) || 'admin';
    const displayName =
      typeof req.body?.display_name === 'string' && req.body.display_name.trim()
        ? req.body.display_name.trim().slice(0, 64)
        : 'Администратор';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';

    if (!isValidUsername(username)) {
      res.status(400).json({ error: 'Логин: от 3 до 32 символов (a-z, 0-9, ., _, -)' });
      return;
    }
    if (password.length < 8) {
      res.status(400).json({ error: 'Пароль должен содержать минимум 8 символов' });
      return;
    }

    const db = getDb();
    const userId = `usr_${crypto.randomUUID().slice(0, 8)}`;
    const now = Date.now();
    const passHash = hashPassword(password);

    db.exec('BEGIN IMMEDIATE');
    try {
      const cnt = (db.prepare("SELECT COUNT(*) AS cnt FROM users WHERE role = 'admin'").get() as { cnt: number }).cnt;
      if (cnt > 0) {
        db.exec('ROLLBACK');
        res.status(409).json({ error: 'Администратор уже настроен' });
        return;
      }
      db.prepare(
        `INSERT INTO users (id, username, display_name, role, avatar, color, password_hash, is_active, created_at, last_login_at)
         VALUES (?, ?, ?, 'admin', ?, ?, ?, 1, ?, ?)`,
      ).run(userId, username, displayName, DEFAULT_USER_AVATAR, '#059669', passHash, now, now);
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }

    const sessionUser: SessionUser = {
      id: userId,
      username,
      display_name: displayName,
      role: 'admin',
      avatar: DEFAULT_USER_AVATAR,
      color: '#059669',
    };
    const { token, expiresAt } = createSession(sessionUser);
    setSessionCookie(req, res, token);
    writeAuditLog(username, 'admin_setup', userId, 'Первичная настройка администратора', getClientIp(req));

    res.status(201).json({
      token,
      expires_at: expiresAt,
      user: sessionUser,
    });
  });

  // Login (supports env admin override + DB users)
  app.post('/api/auth/login', (req, res) => {
    if (!verifyCsrfOrCustomHeader(req, res)) return;

    const ip = getClientIp(req);
    const rate = checkLoginRateLimit(ip);
    if (!rate.allowed) {
      res.status(429).json({ error: `Слишком много попыток входа. Повторите через ${rate.retryAfterSec} сек.` });
      return;
    }

    if (!isAuthConfigured()) {
      res.status(400).json({ error: 'Система ещё не настроена. Задайте пароль администратора.' });
      return;
    }

    const username = normalizeUsername(req.body?.username) || 'admin';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    if (!password) {
      res.status(400).json({ error: 'Введите пароль' });
      return;
    }

    const envAdminPassword = (process.env.TRACKER_ADMIN_PASSWORD || '').trim();
    const envAdminUsername = normalizeUsername(process.env.TRACKER_ADMIN_USERNAME) || 'admin';

    if (envAdminPassword.length >= 8 && username === envAdminUsername) {
      const a = Buffer.from(password, 'utf8');
      const b = Buffer.from(envAdminPassword, 'utf8');
      if (a.length === b.length && crypto.timingSafeEqual(a, b)) {
        clearLoginFailures(ip);
        const sessionUser: SessionUser = {
          id: 'usr_env_admin',
          username: envAdminUsername,
          display_name: 'Администратор',
          role: 'admin',
          avatar: DEFAULT_USER_AVATAR,
          color: '#059669',
        };
        const { token, expiresAt } = createSession(sessionUser);
        setSessionCookie(req, res, token);
        writeAuditLog(envAdminUsername, 'login', 'env_admin', 'Успешный вход', ip);
        res.json({ token, expires_at: expiresAt, user: sessionUser });
        return;
      }
    }

    const db = getDb();
    const userRow = db
      .prepare('SELECT * FROM users WHERE username = ?')
      .get(username) as unknown as UserRow | undefined;

    if (!userRow || !verifyPassword(password, userRow.password_hash)) {
      recordLoginFailure(ip);
      writeAuditLog(username, 'login_failed', username, 'Неверный логин или пароль', ip);
      res.status(401).json({ error: 'Неверный логин или пароль' });
      return;
    }

    if (userRow.is_active !== 1) {
      writeAuditLog(username, 'login_blocked', userRow.id, 'Попытка входа заблокированного пользователя', ip);
      res.status(403).json({ error: 'Учётная запись заблокирована администратором' });
      return;
    }

    clearLoginFailures(ip);
    db.prepare('UPDATE users SET last_login_at = ? WHERE id = ?').run(Date.now(), userRow.id);

    const sessionUser: SessionUser = {
      id: userRow.id,
      username: userRow.username,
      display_name: userRow.display_name,
      role: userRow.role,
      avatar: userRow.avatar || DEFAULT_USER_AVATAR,
      color: userRow.color || '#059669',
    };
    const { token, expiresAt } = createSession(sessionUser);
    setSessionCookie(req, res, token);
    writeAuditLog(userRow.username, 'login', userRow.id, `Роль: ${userRow.role}`, ip);

    res.json({ token, expires_at: expiresAt, user: sessionUser });
  });

  app.post('/api/auth/logout', (req, res) => {
    if (!verifyCsrfOrCustomHeader(req, res)) return;
    const session = getSessionFromRequest(req);
    if (session) {
      invalidateSession(session.tokenHash);
      writeAuditLog(session.user.username, 'logout', session.user.id, '', getClientIp(req));
    }
    clearSessionCookie(req, res);
    res.json({ ok: true });
  });

  // =========================================================================
  // DEVICE ONBOARDING & INGESTION (Android client API)
  // =========================================================================
  app.post('/api/register', (req, res) => {
    const regToken = typeof req.body?.registration_token === 'string' ? req.body.registration_token.trim() : '';
    const deviceNameInput = typeof req.body?.device_name === 'string' ? req.body.device_name.trim().slice(0, 64) : '';
    const deviceModel = typeof req.body?.device_model === 'string' ? req.body.device_model.trim().slice(0, 80) : '';
    const osVersion = typeof req.body?.os_version === 'string' ? req.body.os_version.trim().slice(0, 32) : '';
    const appVersion = typeof req.body?.app_version === 'string' ? req.body.app_version.trim().slice(0, 32) : '';

    if (!regToken || regToken.length < 16) {
      res.status(400).json({ error: 'Некорректный токен регистрации' });
      return;
    }

    const db = getDb();
    const tokenHash = hashToken(regToken);
    const now = Date.now();
    const deviceId = `dev_${crypto.randomUUID().slice(0, 12)}`;
    const deviceToken = generateRandomToken(32);
    const deviceTokenHash = hashToken(deviceToken);

    let registeredDeviceName = '';
    let intervalSec = 30;

    db.exec('BEGIN IMMEDIATE');
    try {
      const row = db
        .prepare('SELECT * FROM registration_tokens WHERE token_hash = ?')
        .get(tokenHash) as
        | {
            id: string;
            device_label: string;
            default_interval_sec: number;
            expires_at: number;
            used_at: number | null;
          }
        | undefined;

      if (!row) {
        db.exec('ROLLBACK');
        res.status(404).json({ error: 'Токен регистрации не найден' });
        return;
      }

      if (row.used_at !== null) {
        db.exec('ROLLBACK');
        res.status(409).json({ error: 'Токен регистрации уже был использован' });
        return;
      }

      if (row.expires_at <= now) {
        db.exec('ROLLBACK');
        res.status(410).json({ error: 'Срок действия QR-кода истёк' });
        return;
      }

      registeredDeviceName = deviceNameInput || row.device_label || 'Android-устройство';
      intervalSec = row.default_interval_sec || 30;
      const usedDeviceColors = (
        db.prepare('SELECT color FROM devices').all() as Array<{ color: string }>
      ).map((r) => r.color);
      const assignedColor = pickNextUniqueColor(usedDeviceColors);

      // Insert device BEFORE updating registration_tokens.used_by_device_id (FK constraint)
      db.prepare(
        `INSERT INTO devices (id, name, device_model, os_version, app_version, token_hash, status, interval_sec, avatar, color, created_at)
         VALUES (?, ?, ?, ?, ?, ?, 'active', ?, ?, ?, ?)`,
      ).run(
        deviceId,
        registeredDeviceName,
        deviceModel,
        osVersion,
        appVersion,
        deviceTokenHash,
        intervalSec,
        DEFAULT_DEVICE_AVATAR,
        assignedColor,
        now,
      );

      const upd = db
        .prepare('UPDATE registration_tokens SET used_at = ?, used_by_device_id = ? WHERE id = ? AND used_at IS NULL')
        .run(now, deviceId, row.id);

      if (Number(upd.changes ?? 0) !== 1) {
        db.exec('ROLLBACK');
        res.status(409).json({ error: 'Токен регистрации уже использован' });
        return;
      }

      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }

    writeAuditLog('device_register', 'register_device', deviceId, registeredDeviceName, getClientIp(req));

    res.status(201).json({
      device_id: deviceId,
      device_name: registeredDeviceName,
      device_token: deviceToken,
      interval_sec: intervalSec,
    });
  });

  app.get('/api/device/config', requireDeviceAuth, (req: AuthenticatedRequest, res) => {
    const dev = req.authDevice!;
    res.json({
      device_id: dev.id,
      device_name: dev.name,
      status: dev.status,
      interval_sec: dev.interval_sec,
    });
  });

  const ingestPoints = (deviceId: string, rawPoints: IncomingLocationPoint[]) => {
    const db = getDb();
    const settings = getSettings(db);
    const now = Date.now();
    const recentValid = getRecentValidForDevice(deviceId, db);
    const sorted = [...rawPoints].sort((a, b) => (a.recorded_at ?? now) - (b.recorded_at ?? now));

    let accepted = 0;
    let filtered = 0;
    let rejected = 0;
    let latestValid: {
      lat: number;
      lng: number;
      accuracy: number | null;
      speed: number | null;
      bearing: number | null;
      battery: number | null;
      charging: number | null;
      recorded_at: number;
    } | null = null;
    let latestAnyBattery: { battery: number | null; charging: number | null; recorded_at: number } | null = null;

    for (const pt of sorted) {
      const validationErr = validateCoordinates(pt);
      if (validationErr) {
        rejected += 1;
        continue;
      }

      const recordedAt =
        typeof pt.recorded_at === 'number' && Number.isFinite(pt.recorded_at) && pt.recorded_at > 946684800000
          ? Math.min(pt.recorded_at, now + 5 * 60 * 1000)
          : now;

      if (hasBufferedPoint(deviceId, recordedAt)) {
        accepted += 1;
        continue;
      }

      const { isFiltered, reason } = evaluatePointNoise({ ...pt, recorded_at: recordedAt }, recentValid, settings);
      const accuracy = pt.accuracy !== undefined && pt.accuracy !== null && Number.isFinite(pt.accuracy) ? pt.accuracy : null;
      const altitude = pt.altitude !== undefined && pt.altitude !== null && Number.isFinite(pt.altitude) ? pt.altitude : null;
      const speed = pt.speed !== undefined && pt.speed !== null && Number.isFinite(pt.speed) ? pt.speed : null;
      const bearing = pt.bearing !== undefined && pt.bearing !== null && Number.isFinite(pt.bearing) ? pt.bearing : null;
      const battery =
        pt.battery !== undefined && pt.battery !== null && Number.isFinite(pt.battery)
          ? Math.max(0, Math.min(100, Math.round(pt.battery)))
          : null;
      const charging = pt.charging === undefined || pt.charging === null ? null : pt.charging ? 1 : 0;

      const enqueued = enqueueBufferedLocation({
        device_id: deviceId,
        lat: pt.lat,
        lng: pt.lng,
        accuracy,
        altitude,
        speed,
        bearing,
        battery,
        charging,
        recorded_at: recordedAt,
        received_at: now,
        is_filtered: isFiltered ? 1 : 0,
        filter_reason: reason,
      });

      accepted += 1;
      if (!enqueued) {
        continue;
      }

      latestAnyBattery = { battery, charging, recorded_at: recordedAt };
      if (isFiltered) {
        filtered += 1;
      } else {
        const lastValidTs = recentValid[recentValid.length - 1]?.recorded_at ?? 0;
        if (recordedAt >= lastValidTs) {
          recentValid.push({ lat: pt.lat, lng: pt.lng, recorded_at: recordedAt, speed });
          if (recentValid.length > 3) recentValid.shift();
        }
        if (!latestValid || recordedAt >= latestValid.recorded_at) {
          latestValid = { lat: pt.lat, lng: pt.lng, accuracy, speed, bearing, battery, charging, recorded_at: recordedAt };
        }
      }
    }

    setRecentValidForDevice(deviceId, recentValid);

    if (latestValid) {
      updateDeviceLiveLocation(deviceId, latestValid);
      scheduleGeocodePrefetch(latestValid.lat, latestValid.lng);
    } else if (latestAnyBattery) {
      updateDeviceLiveHeartbeat(
        deviceId,
        latestAnyBattery.recorded_at,
        latestAnyBattery.battery,
        latestAnyBattery.charging,
      );
    }

    if (settings.buffer_flush_interval_min === 0) {
      flushBufferToDisk('immediate', db);
    } else if (getBufferedLocationCount() >= MAX_BUFFER_POINTS) {
      flushBufferToDisk('threshold', db);
    }

    if (accepted > 0) {
      broadcastDeviceUpdate(deviceId, 'location');
    }

    return { accepted, filtered, rejected };
  };

  app.post('/api/device/heartbeat', requireDeviceAuth, (req: AuthenticatedRequest, res) => {
    const dev = req.authDevice!;
    const db = getDb();
    const settings = getSettings(db);
    const now = Date.now();
    const battery =
      req.body?.battery !== undefined && req.body?.battery !== null && Number.isFinite(Number(req.body.battery))
        ? Math.max(0, Math.min(100, Math.round(Number(req.body.battery))))
        : null;
    const charging =
      req.body?.charging === undefined || req.body?.charging === null ? null : req.body.charging ? 1 : 0;

    updateDeviceLiveHeartbeat(dev.id, now, battery, charging);

    if (settings.buffer_flush_interval_min === 0) {
      flushBufferToDisk('immediate', db);
    }

    broadcastDeviceUpdate(dev.id, 'heartbeat');
    res.json({
      ok: true,
      status: dev.status,
      interval_sec: dev.interval_sec,
      timestamp: now,
    });
  });

  app.post('/api/location', requireDeviceAuth, (req: AuthenticatedRequest, res) => {
    const dev = req.authDevice!;
    if (dev.status === 'paused') {
      res.status(202).json({
        accepted: 0,
        filtered: 0,
        rejected: 0,
        status: 'paused',
        interval_sec: dev.interval_sec,
      });
      return;
    }

    const pt: IncomingLocationPoint = {
      lat: Number(req.body?.lat),
      lng: Number(req.body?.lng),
      accuracy: req.body?.accuracy !== undefined && req.body?.accuracy !== null ? Number(req.body.accuracy) : null,
      altitude: req.body?.altitude !== undefined && req.body?.altitude !== null ? Number(req.body.altitude) : null,
      speed: req.body?.speed !== undefined && req.body?.speed !== null ? Number(req.body.speed) : null,
      bearing: req.body?.bearing !== undefined && req.body?.bearing !== null ? Number(req.body.bearing) : null,
      battery: req.body?.battery !== undefined && req.body?.battery !== null ? Number(req.body.battery) : null,
      charging: req.body?.charging ?? null,
      recorded_at: req.body?.recorded_at ? Number(req.body.recorded_at) : Date.now(),
    };

    const result = ingestPoints(dev.id, [pt]);
    res.json({
      ...result,
      status: dev.status,
      interval_sec: dev.interval_sec,
    });
  });

  app.post('/api/locations/batch', requireDeviceAuth, (req: AuthenticatedRequest, res) => {
    const dev = req.authDevice!;
    const rawList = Array.isArray(req.body?.locations) ? req.body.locations : null;
    if (!rawList) {
      res.status(400).json({ error: 'Ожидается массив locations' });
      return;
    }
    if (rawList.length > 500) {
      res.status(400).json({ error: 'Максимум 500 точек в одном пакете' });
      return;
    }
    if (dev.status === 'paused') {
      res.status(202).json({
        accepted: 0,
        filtered: 0,
        rejected: 0,
        status: 'paused',
        interval_sec: dev.interval_sec,
      });
      return;
    }

    const points: IncomingLocationPoint[] = rawList.map((item: Record<string, unknown>) => ({
      lat: Number(item?.lat),
      lng: Number(item?.lng),
      accuracy: item?.accuracy !== undefined && item?.accuracy !== null ? Number(item.accuracy) : null,
      altitude: item?.altitude !== undefined && item?.altitude !== null ? Number(item.altitude) : null,
      speed: item?.speed !== undefined && item?.speed !== null ? Number(item.speed) : null,
      bearing: item?.bearing !== undefined && item?.bearing !== null ? Number(item.bearing) : null,
      battery: item?.battery !== undefined && item?.battery !== null ? Number(item.battery) : null,
      charging: (item?.charging as boolean | number | null | undefined) ?? null,
      recorded_at: item?.recorded_at ? Number(item.recorded_at) : Date.now(),
    }));

    const result = ingestPoints(dev.id, points);
    res.json({
      ...result,
      status: dev.status,
      interval_sec: dev.interval_sec,
    });
  });

  // =========================================================================
  // AUTHENTICATED DASHBOARD ROUTES (Role-filtered)
  // =========================================================================
  app.get('/api/events', requireAuth, (req: AuthenticatedRequest, res) => {
    req.setTimeout?.(0);
    res.setTimeout?.(0);
    req.socket?.setTimeout?.(0);
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    const client = { user: req.authUser!, res };
    sseClients.add(client);
    res.write(`event: connected\ndata: ${JSON.stringify({ ok: true, ts: Date.now() })}\n\n`);

    const keepAlive = setInterval(() => {
      try {
        res.write(': ping\n\n');
      } catch {
        clearInterval(keepAlive);
        sseClients.delete(client);
      }
    }, 15_000);
    keepAlive.unref?.();

    req.on('close', () => {
      clearInterval(keepAlive);
      sseClients.delete(client);
    });
  });

  app.get('/api/devices', requireAuth, (req: AuthenticatedRequest, res) => {
    const db = getDb();
    const settings = getSettings(db);
    const user = req.authUser!;

    let rows: DeviceRow[];
    if (user.role === 'admin') {
      rows = db
        .prepare(
          `SELECT id, name, device_model, os_version, app_version, status, interval_sec, avatar, color,
                  last_seen_at, last_lat, last_lng, last_accuracy, last_speed, last_bearing, last_battery, last_charging, created_at
           FROM devices ORDER BY created_at DESC`,
        )
        .all() as unknown as DeviceRow[];
    } else {
      rows = db
        .prepare(
          `SELECT d.id, d.name, d.device_model, d.os_version, d.app_version, d.status, d.interval_sec, d.avatar, d.color,
                  d.last_seen_at, d.last_lat, d.last_lng, d.last_accuracy, d.last_speed, d.last_bearing, d.last_battery, d.last_charging, d.created_at
           FROM devices d
           INNER JOIN user_devices ud ON ud.device_id = d.id
           WHERE ud.user_id = ?
           ORDER BY d.created_at DESC`,
        )
        .all(user.id) as unknown as DeviceRow[];
    }

    res.json({
      devices: rows.map((d) => decorateDevice(mergeDeviceRowWithLive(d), settings.offline_threshold_sec)),
    });
  });

  app.get('/api/devices/:id/history', requireAuth, (req: AuthenticatedRequest, res) => {
    const deviceId = String(req.params.id || '');
    if (!userCanAccessDevice(req.authUser!, deviceId)) {
      res.status(403).json({ error: 'Нет доступа к выбранному устройству' });
      return;
    }

    const db = getDb();
    const device = db
      .prepare(
        `SELECT id, name, device_model, os_version, app_version, status, interval_sec, avatar, color,
                last_seen_at, last_lat, last_lng, last_accuracy, last_speed, last_bearing, last_battery, last_charging, created_at
         FROM devices WHERE id = ?`,
      )
      .get(deviceId) as unknown as DeviceRow | undefined;

    if (!device) {
      res.status(404).json({ error: 'Устройство не найдено' });
      return;
    }

    const now = Date.now();
    const fromMs = req.query.from ? Number(req.query.from) : now - 24 * 60 * 60 * 1000;
    const toMs = req.query.to ? Number(req.query.to) : now;
    const includeFiltered = req.query.include_filtered === '1' || req.query.include_filtered === 'true';

    const points = getMergedDeviceLocations(deviceId, fromMs, toMs, { onlyValid: false, limit: 10000 }, db);

    const settings = getSettings(db);
    const stays = computeStays(points, settings).map((s) => {
      const address = getCachedAddress(s.lat, s.lng);
      if (address === null) scheduleGeocodePrefetch(s.lat, s.lng);
      return { ...s, address };
    });
    const trips = computeTrips(points, stays, settings).map((tr) => {
      const startAddr = getCachedAddress(tr.start_lat, tr.start_lng);
      const endAddr = getCachedAddress(tr.end_lat, tr.end_lng);
      if (startAddr === null) scheduleGeocodePrefetch(tr.start_lat, tr.start_lng);
      if (endAddr === null) scheduleGeocodePrefetch(tr.end_lat, tr.end_lng);
      return { ...tr, start_address: startAddr, end_address: endAddr };
    });
    const distanceMeters = computeRouteDistanceMeters(points, stays);
    const filteredCount = points.filter((p) => p.is_filtered === 1).length;
    const visiblePoints = includeFiltered ? points : points.filter((p) => p.is_filtered === 0);

    res.json({
      device: decorateDevice(mergeDeviceRowWithLive(device), settings.offline_threshold_sec),
      points: visiblePoints,
      stays,
      trips,
      stats: {
        total_points: points.length,
        valid_points: points.length - filteredCount,
        filtered_points: filteredCount,
        distance_meters: distanceMeters,
        stays_count: stays.length,
        trips_count: trips.length,
      },
    });
  });

  app.post('/api/devices/:id/snap-route', requireAuth, async (req: AuthenticatedRequest, res) => {
    const deviceId = String(req.params.id || '');
    if (!userCanAccessDevice(req.authUser!, deviceId)) {
      res.status(403).json({ error: 'Нет доступа к выбранному устройству' });
      return;
    }

    const db = getDb();
    const now = Date.now();
    const fromMs = req.body?.from ? Number(req.body.from) : now - 24 * 60 * 60 * 1000;
    const toMs = req.body?.to ? Number(req.body.to) : now;

    const rawPoints = getMergedDeviceLocations(deviceId, fromMs, toMs, { onlyValid: true, limit: 5000 }, db);

    const settings = getSettings(db);
    const stays = computeStays(rawPoints, settings);
    const cleanPoints = collapseStayPoints(rawPoints, stays);

    if (cleanPoints.length < 2) {
      res.json({ coordinates: cleanPoints.map((p) => [p.lng, p.lat]), matched_points: cleanPoints.length });
      return;
    }

    // Downsample to max 360 points (4 OSRM chunks of 90) to stay fast & polite to public OSRM
    const maxPts = 360;
    const step = cleanPoints.length > maxPts ? Math.ceil(cleanPoints.length / maxPts) : 1;
    const sampled = cleanPoints.filter((_, idx) => idx % step === 0 || idx === cleanPoints.length - 1);

    const chunkSize = 85;
    const snappedCoords: Array<[number, number]> = [];
    let matchedCount = 0;

    try {
      for (let i = 0; i < sampled.length; i += chunkSize - 1) {
        const chunk = sampled.slice(i, i + chunkSize);
        if (chunk.length < 2) break;

        const coordStr = chunk.map((p) => `${p.lng.toFixed(6)},${p.lat.toFixed(6)}`).join(';');
        const tsStr = chunk.map((p) => Math.floor(p.recorded_at / 1000)).join(';');
        const radStr = chunk
          .map((p) => Math.min(50, Math.max(8, Math.round(p.accuracy ?? 20))))
          .join(';');

        const url = `https://router.project-osrm.org/match/v1/driving/${coordStr}?overview=full&geometries=geojson&tidy=true&timestamps=${tsStr}&radiuses=${radStr}`;
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 8000);
        try {
          const resp = await fetch(url, {
            signal: controller.signal,
            headers: { 'User-Agent': 'gpstrack-selfhosted/2.1' },
          });
          if (!resp.ok) {
            throw new Error(`OSRM HTTP ${resp.status}`);
          }
          const json = (await resp.json()) as {
            code?: string;
            matchings?: Array<{ geometry?: { coordinates?: Array<[number, number]> } }>;
          };
          if (json.code === 'Ok' && Array.isArray(json.matchings) && json.matchings.length > 0) {
            for (const m of json.matchings) {
              const coords = m.geometry?.coordinates || [];
              if (coords.length > 0) {
                if (snappedCoords.length > 0) {
                  snappedCoords.push(...coords.slice(1));
                } else {
                  snappedCoords.push(...coords);
                }
                matchedCount += coords.length;
              }
            }
          } else {
            const fallback = chunk.map((p) => [p.lng, p.lat] as [number, number]);
            snappedCoords.push(...(snappedCoords.length > 0 ? fallback.slice(1) : fallback));
          }
        } finally {
          clearTimeout(timer);
        }
      }

      res.json({
        coordinates: snappedCoords.length >= 2 ? snappedCoords : sampled.map((p) => [p.lng, p.lat]),
        matched_points: matchedCount,
      });
    } catch {
      res.status(502).json({ error: 'Сервис привязки к дорогам временно недоступен' });
    }
  });

  app.get('/api/devices/:id/export.csv', requireAuth, (req: AuthenticatedRequest, res) => {
    const deviceId = String(req.params.id || '');
    if (!userCanAccessDevice(req.authUser!, deviceId)) {
      res.status(403).json({ error: 'Нет доступа к выбранному устройству' });
      return;
    }

    const db = getDb();
    const device = db.prepare('SELECT id, name FROM devices WHERE id = ?').get(deviceId) as
      | { id: string; name: string }
      | undefined;
    if (!device) {
      res.status(404).json({ error: 'Устройство не найдено' });
      return;
    }

    const now = Date.now();
    const fromMs = req.query.from ? Number(req.query.from) : now - 24 * 60 * 60 * 1000;
    const toMs = req.query.to ? Number(req.query.to) : now;
    const points = getMergedDeviceLocations(deviceId, fromMs, toMs, { onlyValid: false, limit: 25000 }, db);

    const lines = [
      'recorded_at_iso,lat,lng,accuracy_m,altitude_m,speed_mps,bearing_deg,battery_pct,charging,is_filtered,filter_reason',
      ...points.map((p) =>
        [
          new Date(p.recorded_at).toISOString(),
          p.lat,
          p.lng,
          p.accuracy ?? '',
          p.altitude ?? '',
          p.speed ?? '',
          p.bearing ?? '',
          p.battery ?? '',
          p.charging === null ? '' : Boolean(p.charging),
          p.is_filtered,
          `"${String(p.filter_reason || '').replace(/"/g, '""')}"`,
        ].join(','),
      ),
    ];

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="track-${device.id}.csv"`);
    res.send(lines.join('\n'));
  });

  app.get('/api/devices/:id/export.gpx', requireAuth, (req: AuthenticatedRequest, res) => {
    const deviceId = String(req.params.id || '');
    if (!userCanAccessDevice(req.authUser!, deviceId)) {
      res.status(403).json({ error: 'Нет доступа к выбранному устройству' });
      return;
    }

    const db = getDb();
    const device = db.prepare('SELECT id, name FROM devices WHERE id = ?').get(deviceId) as
      | { id: string; name: string }
      | undefined;
    if (!device) {
      res.status(404).json({ error: 'Устройство не найдено' });
      return;
    }

    const now = Date.now();
    const fromMs = req.query.from ? Number(req.query.from) : now - 24 * 60 * 60 * 1000;
    const toMs = req.query.to ? Number(req.query.to) : now;
    const points = getMergedDeviceLocations(deviceId, fromMs, toMs, { onlyValid: true, limit: 25000 }, db);

    const trkpts = points
      .map((p) => {
        const ele = p.altitude !== null ? `<ele>${p.altitude.toFixed(1)}</ele>` : '';
        const spd = p.speed !== null ? `<extensions><speed>${p.speed.toFixed(2)}</speed></extensions>` : '';
        return `      <trkpt lat="${p.lat.toFixed(6)}" lon="${p.lng.toFixed(6)}">${ele}<time>${new Date(
          p.recorded_at,
        ).toISOString()}</time>${spd}</trkpt>`;
      })
      .join('\n');

    const gpx = `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="GpsTrack" xmlns="http://www.topografix.com/GPX/1/1">
  <metadata>
    <name>${escapeXml(device.name)}</name>
    <time>${new Date().toISOString()}</time>
  </metadata>
  <trk>
    <name>${escapeXml(device.name)}</name>
    <trkseg>
${trkpts}
    </trkseg>
  </trk>
</gpx>
`;

    res.setHeader('Content-Type', 'application/gpx+xml; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="track-${device.id}.gpx"`);
    res.send(gpx);
  });

  app.get('/api/devices/:id/export.kml', requireAuth, (req: AuthenticatedRequest, res) => {
    const deviceId = String(req.params.id || '');
    if (!userCanAccessDevice(req.authUser!, deviceId)) {
      res.status(403).json({ error: 'Нет доступа к выбранному устройству' });
      return;
    }

    const db = getDb();
    const device = db.prepare('SELECT id, name FROM devices WHERE id = ?').get(deviceId) as
      | { id: string; name: string }
      | undefined;
    if (!device) {
      res.status(404).json({ error: 'Устройство не найдено' });
      return;
    }

    const now = Date.now();
    const fromMs = req.query.from ? Number(req.query.from) : now - 24 * 60 * 60 * 1000;
    const toMs = req.query.to ? Number(req.query.to) : now;
    const points = getMergedDeviceLocations(deviceId, fromMs, toMs, { onlyValid: true, limit: 25000 }, db);

    const coords = points
      .map((p) => `${p.lng.toFixed(6)},${p.lat.toFixed(6)},${p.altitude !== null ? p.altitude.toFixed(1) : '0'}`)
      .join(' ');

    const kml = `<?xml version="1.0" encoding="UTF-8"?>
<kml xmlns="http://www.opengis.net/kml/2.2">
  <Document>
    <name>${escapeXml(device.name)}</name>
    <Placemark>
      <name>${escapeXml(device.name)}</name>
      <LineString>
        <tessellate>1</tessellate>
        <coordinates>${coords}</coordinates>
      </LineString>
    </Placemark>
  </Document>
</kml>
`;

    res.setHeader('Content-Type', 'application/vnd.google-earth.kml+xml; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="track-${device.id}.kml"`);
    res.send(kml);
  });

  // =========================================================================
  // ADMIN-ONLY DEVICE MANAGEMENT & QR ONBOARDING
  // =========================================================================
  app.patch('/api/devices/:id', requireAuth, requireAdmin, (req: AuthenticatedRequest, res) => {
    const deviceId = String(req.params.id || '');
    const db = getDb();
    const existing = db.prepare('SELECT id FROM devices WHERE id = ?').get(deviceId) as { id: string } | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Устройство не найдено' });
      return;
    }

    const updates: string[] = [];
    const params: Array<string | number> = [];

    if (typeof req.body?.name === 'string' && req.body.name.trim()) {
      updates.push('name = ?');
      params.push(req.body.name.trim().slice(0, 64));
    }
    if (req.body?.status === 'active' || req.body?.status === 'paused') {
      updates.push('status = ?');
      params.push(req.body.status);
    }
    if (req.body?.interval_sec !== undefined) {
      const interval = Math.min(3600, Math.max(5, Math.round(Number(req.body.interval_sec))));
      if (Number.isFinite(interval)) {
        updates.push('interval_sec = ?');
        params.push(interval);
      }
    }
    if (req.body?.avatar !== undefined) {
      const av = validateAvatarValue(req.body.avatar);
      if (!av.ok) {
        res.status(400).json({ error: av.error });
        return;
      }
      updates.push('avatar = ?');
      params.push(av.value);
    }
    if (req.body?.color !== undefined) {
      const normColor = normalizeHexColor(req.body.color);
      if (!normColor) {
        res.status(400).json({ error: 'Некорректный формат цвета (ожидается #rrggbb)' });
        return;
      }
      const conflict = db
        .prepare('SELECT id, name FROM devices WHERE LOWER(color) = ? AND id != ?')
        .get(normColor, deviceId) as { id: string; name: string } | undefined;
      if (conflict) {
        res.status(409).json({ error: `Этот цвет уже используется устройством «${conflict.name}»` });
        return;
      }
      updates.push('color = ?');
      params.push(normColor);
    }

    if (updates.length === 0) {
      res.status(400).json({ error: 'Нет параметров для обновления' });
      return;
    }

    params.push(deviceId);
    db.prepare(`UPDATE devices SET ${updates.join(', ')} WHERE id = ?`).run(...params);
    invalidateDeviceAuthCache(deviceId);
    writeAuditLog(req.authUser!.username, 'update_device', deviceId, updates.join(', '), getClientIp(req));

    const settings = getSettings(db);
    const updated = db
      .prepare(
        `SELECT id, name, device_model, os_version, app_version, status, interval_sec, avatar, color,
                last_seen_at, last_lat, last_lng, last_accuracy, last_speed, last_bearing, last_battery, last_charging, created_at
         FROM devices WHERE id = ?`,
      )
      .get(deviceId) as unknown as DeviceRow;

    broadcastDeviceUpdate(deviceId, 'device');
    res.json({ device: decorateDevice(mergeDeviceRowWithLive(updated), settings.offline_threshold_sec) });
  });

  app.post('/api/devices/:id/revoke', requireAuth, requireAdmin, (req: AuthenticatedRequest, res) => {
    const deviceId = String(req.params.id || '');
    const db = getDb();
    const result = db.prepare("UPDATE devices SET status = 'revoked' WHERE id = ?").run(deviceId);
    if (Number(result.changes ?? 0) === 0) {
      res.status(404).json({ error: 'Устройство не найдено' });
      return;
    }
    invalidateDeviceAuthCache(deviceId);
    writeAuditLog(req.authUser!.username, 'revoke_device', deviceId, 'Токен устройства отозван', getClientIp(req));
    res.json({ ok: true });
  });

  app.delete('/api/devices/:id', requireAuth, requireAdmin, (req: AuthenticatedRequest, res) => {
    const deviceId = String(req.params.id || '');
    const db = getDb();
    purgeDeviceFromBuffer(deviceId);
    invalidateDeviceAuthCache(deviceId);
    const result = db.prepare('DELETE FROM devices WHERE id = ?').run(deviceId);
    if (Number(result.changes ?? 0) === 0) {
      res.status(404).json({ error: 'Устройство не найдено' });
      return;
    }
    writeAuditLog(req.authUser!.username, 'delete_device', deviceId, 'Устройство и история удалены', getClientIp(req));
    res.json({ ok: true });
  });

  app.post('/api/admin/registration-link', requireAuth, requireAdmin, (req: AuthenticatedRequest, res) => {
    const db = getDb();
    const settings = getSettings(db);
    const deviceLabel =
      typeof req.body?.device_label === 'string' && req.body.device_label.trim()
        ? req.body.device_label.trim().slice(0, 64)
        : 'Новое устройство';
    const ttlMinutes = Math.min(1440, Math.max(5, Math.round(Number(req.body?.ttl_minutes ?? 30)) || 30));
    const intervalSec = Math.min(
      3600,
      Math.max(5, Math.round(Number(req.body?.interval_sec ?? settings.default_interval_sec)) || 30),
    );

    const id = `reg_${crypto.randomUUID().slice(0, 10)}`;
    const rawToken = generateRandomToken(24);
    const now = Date.now();
    const expiresAt = now + ttlMinutes * 60 * 1000;

    db.prepare(
      `INSERT INTO registration_tokens (id, token_hash, device_label, default_interval_sec, created_by_user_id, created_at, expires_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    ).run(id, hashToken(rawToken), deviceLabel, intervalSec, req.authUser!.id, now, expiresAt);

    let serverUrl = getPublicBaseUrl(req);
    if (typeof req.body?.server_url === 'string' && req.body.server_url.trim()) {
      const candidate = req.body.server_url.trim().replace(/\/+$/, '');
      try {
        const parsed = new URL(candidate);
        if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
          serverUrl = parsed.origin + (parsed.pathname === '/' ? '' : parsed.pathname.replace(/\/+$/, ''));
        }
      } catch {
        res.status(400).json({ error: 'Некорректный URL сервера (укажите http:// или https://)' });
        return;
      }
    }
    const registrationUri = `gpstracker://register?server=${encodeURIComponent(serverUrl)}&token=${encodeURIComponent(rawToken)}&label=${encodeURIComponent(deviceLabel)}&interval=${intervalSec}`;
    const webRegisterUrl = `${serverUrl}/?register=${encodeURIComponent(rawToken)}`;

    writeAuditLog(req.authUser!.username, 'create_qr_link', id, deviceLabel, getClientIp(req));

    res.status(201).json({
      id,
      device_label: deviceLabel,
      default_interval_sec: intervalSec,
      token: rawToken,
      server_url: serverUrl,
      registration_uri: registrationUri,
      web_url: webRegisterUrl,
      created_at: now,
      expires_at: expiresAt,
    });
  });

  app.get('/api/admin/registration-links', requireAuth, requireAdmin, (_req, res) => {
    const db = getDb();
    const rows = db
      .prepare(
        `SELECT id, device_label, default_interval_sec, created_at, expires_at, used_at, used_by_device_id
         FROM registration_tokens ORDER BY created_at DESC LIMIT 30`,
      )
      .all();
    res.json({ links: rows });
  });

  app.delete('/api/admin/registration-links/:id', requireAuth, requireAdmin, (req: AuthenticatedRequest, res) => {
    const id = String(req.params.id || '');
    const db = getDb();
    const result = db.prepare('DELETE FROM registration_tokens WHERE id = ?').run(id);
    if (Number(result.changes ?? 0) === 0) {
      res.status(404).json({ error: 'Ссылка регистрации не найдена' });
      return;
    }
    writeAuditLog(req.authUser!.username, 'delete_qr_link', id, '', getClientIp(req));
    res.json({ ok: true });
  });

  // =========================================================================
  // ADMIN-ONLY USER MANAGEMENT & CHECKBOX DEVICE ASSIGNMENT
  // =========================================================================
  app.get('/api/admin/users', requireAuth, requireAdmin, (_req, res) => {
    const db = getDb();
    const users = db
      .prepare(
        `SELECT id, username, display_name, role, avatar, color, is_active, created_at, last_login_at
         FROM users ORDER BY role ASC, created_at ASC`,
      )
      .all() as Array<Omit<UserRow, 'password_hash'>>;

    const assignments = db
      .prepare('SELECT user_id, device_id FROM user_devices')
      .all() as Array<{ user_id: string; device_id: string }>;

    const deviceMap = new Map<string, string[]>();
    for (const row of assignments) {
      const list = deviceMap.get(row.user_id) || [];
      list.push(row.device_id);
      deviceMap.set(row.user_id, list);
    }

    res.json({
      users: users.map((u) => ({
        ...u,
        avatar: u.avatar || DEFAULT_USER_AVATAR,
        color: u.color || '#059669',
        is_active: Boolean(u.is_active),
        device_ids: deviceMap.get(u.id) || [],
      })),
    });
  });

  app.post('/api/admin/users', requireAuth, requireAdmin, (req: AuthenticatedRequest, res) => {
    const username = normalizeUsername(req.body?.username);
    const displayName =
      typeof req.body?.display_name === 'string' && req.body.display_name.trim()
        ? req.body.display_name.trim().slice(0, 64)
        : username;
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const role: UserRole = req.body?.role === 'admin' ? 'admin' : 'user';
    const deviceIds: string[] = Array.isArray(req.body?.device_ids)
      ? req.body.device_ids.filter((x: unknown): x is string => typeof x === 'string')
      : [];

    if (!isValidUsername(username)) {
      res.status(400).json({ error: 'Логин: от 3 до 32 символов (латиница, цифры, ., _, -)' });
      return;
    }
    if (password.length < 8) {
      res.status(400).json({ error: 'Пароль должен содержать минимум 8 символов' });
      return;
    }

    let avatarValue = DEFAULT_USER_AVATAR;
    if (req.body?.avatar !== undefined) {
      const av = validateAvatarValue(req.body.avatar);
      if (!av.ok) {
        res.status(400).json({ error: av.error });
        return;
      }
      avatarValue = av.value;
    }

    const db = getDb();
    const existing = db.prepare('SELECT id FROM users WHERE username = ?').get(username) as { id: string } | undefined;
    if (existing) {
      res.status(409).json({ error: 'Пользователь с таким логином уже существует' });
      return;
    }

    const usedUserColors = (db.prepare('SELECT color FROM users').all() as Array<{ color: string }>).map(
      (r) => r.color,
    );
    let colorValue: string;
    if (req.body?.color !== undefined && String(req.body.color).trim() !== '') {
      const norm = normalizeHexColor(req.body.color);
      if (!norm) {
        res.status(400).json({ error: 'Некорректный формат цвета' });
        return;
      }
      const colorConflict = db
        .prepare('SELECT display_name FROM users WHERE LOWER(color) = ?')
        .get(norm) as { display_name: string } | undefined;
      if (colorConflict) {
        res.status(409).json({ error: `Этот цвет уже занят пользователем «${colorConflict.display_name}»` });
        return;
      }
      colorValue = norm;
    } else {
      colorValue = pickNextUniqueColor(usedUserColors);
    }

    const userId = `usr_${crypto.randomUUID().slice(0, 8)}`;
    const now = Date.now();
    const passHash = hashPassword(password);

    db.exec('BEGIN IMMEDIATE');
    try {
      db.prepare(
        `INSERT INTO users (id, username, display_name, role, avatar, color, password_hash, is_active, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?)`,
      ).run(userId, username, displayName, role, avatarValue, colorValue, passHash, now);

      if (role === 'user' && deviceIds.length > 0) {
        const checkDevice = db.prepare('SELECT id FROM devices WHERE id = ?');
        const insertAssign = db.prepare(
          'INSERT OR IGNORE INTO user_devices (user_id, device_id, assigned_at) VALUES (?, ?, ?)',
        );
        for (const devId of deviceIds) {
          if (checkDevice.get(devId)) {
            insertAssign.run(userId, devId, now);
          }
        }
      }
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }

    writeAuditLog(
      req.authUser!.username,
      'create_user',
      userId,
      `${username} (${role}), устройств: ${role === 'admin' ? 'все' : deviceIds.length}`,
      getClientIp(req),
    );

    const assignedRows = db
      .prepare('SELECT device_id FROM user_devices WHERE user_id = ?')
      .all(userId) as Array<{ device_id: string }>;

    res.status(201).json({
      user: {
        id: userId,
        username,
        display_name: displayName,
        role,
        avatar: avatarValue,
        color: colorValue,
        is_active: true,
        created_at: now,
        last_login_at: null,
        device_ids: assignedRows.map((r) => r.device_id),
      },
    });
  });

  app.patch('/api/admin/users/:userId', requireAuth, requireAdmin, (req: AuthenticatedRequest, res) => {
    const userId = String(req.params.userId || '');
    const db = getDb();
    const target = db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as unknown as UserRow | undefined;
    if (!target) {
      res.status(404).json({ error: 'Пользователь не найден' });
      return;
    }

    const updates: string[] = [];
    const params: Array<string | number> = [];

    if (typeof req.body?.display_name === 'string' && req.body.display_name.trim()) {
      updates.push('display_name = ?');
      params.push(req.body.display_name.trim().slice(0, 64));
    }

    if (req.body?.avatar !== undefined) {
      const av = validateAvatarValue(req.body.avatar);
      if (!av.ok) {
        res.status(400).json({ error: av.error });
        return;
      }
      updates.push('avatar = ?');
      params.push(av.value);
    }

    if (req.body?.color !== undefined) {
      const normColor = normalizeHexColor(req.body.color);
      if (!normColor) {
        res.status(400).json({ error: 'Некорректный формат цвета (ожидается #rrggbb)' });
        return;
      }
      const conflict = db
        .prepare('SELECT display_name FROM users WHERE LOWER(color) = ? AND id != ?')
        .get(normColor, userId) as { display_name: string } | undefined;
      if (conflict) {
        res.status(409).json({ error: `Этот цвет уже занят пользователем «${conflict.display_name}»` });
        return;
      }
      updates.push('color = ?');
      params.push(normColor);
    }

    if (req.body?.role === 'admin' || req.body?.role === 'user') {
      if (target.id === req.authUser!.id && req.body.role !== 'admin') {
        res.status(400).json({ error: 'Нельзя понизить роль собственной учётной записи' });
        return;
      }
      updates.push('role = ?');
      params.push(req.body.role);
    }

    if (typeof req.body?.is_active === 'boolean') {
      if (target.id === req.authUser!.id && !req.body.is_active) {
        res.status(400).json({ error: 'Нельзя заблокировать собственную учётную запись' });
        return;
      }
      updates.push('is_active = ?');
      params.push(req.body.is_active ? 1 : 0);
      if (!req.body.is_active) {
        invalidateSessionsForUser(target.id);
      }
    }

    if (typeof req.body?.password === 'string' && req.body.password.length > 0) {
      if (req.body.password.length < 8) {
        res.status(400).json({ error: 'Новый пароль должен содержать минимум 8 символов' });
        return;
      }
      updates.push('password_hash = ?');
      params.push(hashPassword(req.body.password));
    }

    if (updates.length === 0) {
      res.status(400).json({ error: 'Нет изменений' });
      return;
    }

    params.push(userId);
    db.prepare(`UPDATE users SET ${updates.join(', ')} WHERE id = ?`).run(...params);
    invalidateSessionCacheForUser(userId);
    writeAuditLog(req.authUser!.username, 'update_user', userId, target.username, getClientIp(req));

    const updated = db
      .prepare('SELECT id, username, display_name, role, avatar, color, is_active, created_at, last_login_at FROM users WHERE id = ?')
      .get(userId) as Omit<UserRow, 'password_hash'>;
    const assigned = db
      .prepare('SELECT device_id FROM user_devices WHERE user_id = ?')
      .all(userId) as Array<{ device_id: string }>;

    res.json({
      user: {
        ...updated,
        avatar: updated.avatar || DEFAULT_USER_AVATAR,
        color: updated.color || '#059669',
        is_active: Boolean(updated.is_active),
        device_ids: assigned.map((r) => r.device_id),
      },
    });
  });

  // Checkbox device assignment endpoint
  app.put('/api/admin/users/:userId/devices', requireAuth, requireAdmin, (req: AuthenticatedRequest, res) => {
    const userId = String(req.params.userId || '');
    const deviceIds: string[] = Array.isArray(req.body?.device_ids)
      ? Array.from(new Set(req.body.device_ids.filter((x: unknown): x is string => typeof x === 'string')))
      : [];

    const db = getDb();
    const target = db.prepare('SELECT id, username, role FROM users WHERE id = ?').get(userId) as
      | { id: string; username: string; role: UserRole }
      | undefined;

    if (!target) {
      res.status(404).json({ error: 'Пользователь не найден' });
      return;
    }

    const now = Date.now();
    const validIds: string[] = [];

    db.exec('BEGIN IMMEDIATE');
    try {
      db.prepare('DELETE FROM user_devices WHERE user_id = ?').run(userId);
      const checkDevice = db.prepare('SELECT id FROM devices WHERE id = ?');
      const insertAssign = db.prepare(
        'INSERT INTO user_devices (user_id, device_id, assigned_at) VALUES (?, ?, ?)',
      );
      for (const devId of deviceIds) {
        if (checkDevice.get(devId)) {
          insertAssign.run(userId, devId, now);
          validIds.push(devId);
        }
      }
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }

    writeAuditLog(
      req.authUser!.username,
      'assign_user_devices',
      userId,
      `${target.username}: ${validIds.length} устр.`,
      getClientIp(req),
    );

    res.json({ user_id: userId, device_ids: validIds });
  });

  app.delete('/api/admin/users/:userId', requireAuth, requireAdmin, (req: AuthenticatedRequest, res) => {
    const userId = String(req.params.userId || '');
    if (userId === req.authUser!.id) {
      res.status(400).json({ error: 'Нельзя удалить собственную учётную запись' });
      return;
    }

    const db = getDb();
    const target = db.prepare('SELECT id, username, role FROM users WHERE id = ?').get(userId) as
      | { id: string; username: string; role: UserRole }
      | undefined;
    if (!target) {
      res.status(404).json({ error: 'Пользователь не найден' });
      return;
    }

    if (target.role === 'admin') {
      const adminsCount = (
        db.prepare("SELECT COUNT(*) AS cnt FROM users WHERE role = 'admin' AND is_active = 1").get() as { cnt: number }
      ).cnt;
      if (adminsCount <= 1) {
        res.status(400).json({ error: 'Нельзя удалить единственного администратора' });
        return;
      }
    }

    invalidateSessionsForUser(userId);
    db.prepare('DELETE FROM users WHERE id = ?').run(userId);
    writeAuditLog(req.authUser!.username, 'delete_user', userId, target.username, getClientIp(req));
    res.json({ ok: true });
  });

  // =========================================================================
  // ADMIN SETTINGS, CLEANUP, BACKUP, AUDIT LOG
  // =========================================================================
  app.get('/api/admin/settings', requireAuth, requireAdmin, (_req, res) => {
    const settings = getSettings();
    res.json({ settings, buffer_status: getBufferStatus(settings) });
  });

  app.put('/api/admin/settings', requireAuth, requireAdmin, (req: AuthenticatedRequest, res) => {
    const next = updateSettings(req.body || {});
    configureBufferFlushScheduler(next.buffer_flush_interval_min);
    if (next.buffer_flush_interval_min === 0) {
      flushBufferToDisk('immediate_setting');
    }
    writeAuditLog(req.authUser!.username, 'update_settings', 'system', JSON.stringify(next), getClientIp(req));
    res.json({ settings: next, buffer_status: getBufferStatus(next) });
  });

  app.post('/api/admin/flush', requireAuth, requireAdmin, (req: AuthenticatedRequest, res) => {
    const flushed = flushBufferToDisk('manual');
    const settings = getSettings();
    writeAuditLog(
      req.authUser!.username,
      'flush_buffer',
      'locations',
      `Сброшено на диск: ${flushed.flushed_locations} точ., ${flushed.flushed_devices} устр.`,
      getClientIp(req),
    );
    res.json({
      ...flushed,
      buffer_status: getBufferStatus(settings),
    });
  });

  app.post('/api/admin/cleanup', requireAuth, requireAdmin, (req: AuthenticatedRequest, res) => {
    flushBufferToDisk('pre_cleanup');
    const result = runRetentionCleanup();
    writeAuditLog(
      req.authUser!.username,
      'retention_cleanup',
      'locations',
      `Удалено точек: ${result.deleted_locations}, токенов: ${result.deleted_tokens}`,
      getClientIp(req),
    );
    res.json(result);
  });

  app.post('/api/admin/recalculate', requireAuth, requireAdmin, (req: AuthenticatedRequest, res) => {
    const db = getDb();
    flushBufferToDisk('pre_recalculate', db);
    clearRecentValidCache();
    const settings = getSettings(db);
    const deviceId = typeof req.body?.device_id === 'string' ? req.body.device_id.trim() : '';
    const devices = deviceId
      ? (db.prepare('SELECT id FROM devices WHERE id = ?').all(deviceId) as Array<{ id: string }>)
      : (db.prepare('SELECT id FROM devices').all() as Array<{ id: string }>);

    let updatedPoints = 0;
    let filteredCount = 0;

    const selectPts = db.prepare(
      `SELECT id, lat, lng, accuracy, speed, recorded_at, is_filtered
       FROM locations WHERE device_id = ? ORDER BY recorded_at ASC`,
    );
    const updatePt = db.prepare('UPDATE locations SET is_filtered = ?, filter_reason = ? WHERE id = ?');

    db.exec('BEGIN IMMEDIATE');
    try {
      for (const dev of devices) {
        const pts = selectPts.all(dev.id) as Array<{
          id: number;
          lat: number;
          lng: number;
          accuracy: number | null;
          speed: number | null;
          recorded_at: number;
          is_filtered: number;
        }>;
        const recentValid: ValidPointRef[] = [];
        for (const pt of pts) {
          const { isFiltered, reason } = evaluatePointNoise(pt, recentValid, settings);
          const nextFlag = isFiltered ? 1 : 0;
          if (nextFlag) filteredCount += 1;
          else {
            recentValid.push({ lat: pt.lat, lng: pt.lng, recorded_at: pt.recorded_at, speed: pt.speed });
            if (recentValid.length > 3) recentValid.shift();
          }
          if (pt.is_filtered !== nextFlag || nextFlag === 1) {
            updatePt.run(nextFlag, reason, pt.id);
            updatedPoints += 1;
          }
        }
      }
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }

    writeAuditLog(
      req.authUser!.username,
      'recalculate_filters',
      deviceId || 'all',
      `Обновлено точек: ${updatedPoints}, отфильтровано: ${filteredCount}`,
      getClientIp(req),
    );
    res.json({ updated_points: updatedPoints, filtered_points: filteredCount });
  });

  app.get('/api/admin/backup', requireAuth, requireAdmin, async (req: AuthenticatedRequest, res) => {
    try {
      flushBufferToDisk('pre_backup');
      const backupPath = await createBackupFile();
      writeAuditLog(req.authUser!.username, 'download_backup', 'sqlite', path.basename(backupPath), getClientIp(req));
      res.download(backupPath, `gps-tracker-backup-${new Date().toISOString().slice(0, 10)}.db`, () => {
        try {
          if (fs.existsSync(backupPath)) fs.unlinkSync(backupPath);
        } catch {
          // ignore cleanup failure
        }
      });
    } catch (err) {
      console.error('Backup error:', err);
      res.status(500).json({ error: 'Не удалось создать резервную копию базы данных' });
    }
  });

  app.get('/api/admin/audit-log', requireAuth, requireAdmin, (_req, res) => {
    const db = getDb();
    const entries = db
      .prepare('SELECT id, actor, action, target, details, ip, created_at FROM audit_log ORDER BY created_at DESC LIMIT 100')
      .all();
    res.json({ entries });
  });
}
