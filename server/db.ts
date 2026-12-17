import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { DEFAULT_DEVICE_AVATAR, DEFAULT_USER_AVATAR, normalizeHexColor, pickNextUniqueColor } from './avatars.ts';

export interface DbSettings {
  retention_days: number;
  max_accuracy_m: number;
  max_speed_mps: number;
  min_stay_duration_sec: number;
  stay_radius_m: number;
  offline_threshold_sec: number;
  default_interval_sec: number;
  buffer_flush_interval_min: number;
}

const envFlushMinRaw = process.env.DB_FLUSH_INTERVAL_MIN;
const envFlushMin =
  envFlushMinRaw !== undefined && envFlushMinRaw.trim() !== '' ? Number(envFlushMinRaw) : NaN;
const DEFAULT_BUFFER_FLUSH_MIN =
  Number.isFinite(envFlushMin) && envFlushMin >= 0 && envFlushMin <= 120 ? Math.round(envFlushMin) : 30;

export const DEFAULT_SETTINGS: DbSettings = {
  retention_days: 90,
  max_accuracy_m: 100,
  max_speed_mps: 70,
  min_stay_duration_sec: 120,
  stay_radius_m: 35,
  offline_threshold_sec: 300,
  default_interval_sec: 30,
  buffer_flush_interval_min: DEFAULT_BUFFER_FLUSH_MIN,
};

let dbInstance: DatabaseSync | null = null;
let resolvedDbPath = '';
let cachedSettings: DbSettings | null = null;

export function getDatabasePath(customPath?: string): string {
  const target = customPath || process.env.DB_PATH || path.resolve(process.cwd(), 'database', 'tracker.db');
  return path.resolve(target);
}

function ensureColumn(db: DatabaseSync, table: string, column: string, definitionSql: string): void {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
  if (!cols.some((c) => c.name === column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definitionSql}`);
  }
}

function backfillUniqueColors(db: DatabaseSync, table: 'devices' | 'users'): void {
  const rows = db.prepare(`SELECT id, color FROM ${table} ORDER BY created_at ASC`).all() as Array<{
    id: string;
    color: string | null;
  }>;
  const used = new Set<string>();
  const toAssign: string[] = [];

  for (const r of rows) {
    const norm = normalizeHexColor(r.color);
    if (norm && !used.has(norm)) {
      used.add(norm);
    } else {
      toAssign.push(r.id);
    }
  }

  if (toAssign.length === 0) return;
  const upd = db.prepare(`UPDATE ${table} SET color = ? WHERE id = ?`);
  for (const id of toAssign) {
    const nextColor = pickNextUniqueColor(used);
    used.add(nextColor);
    upd.run(nextColor, id);
  }
}

export function initDatabase(customPath?: string): DatabaseSync {
  const dbPath = getDatabasePath(customPath);
  if (dbInstance && resolvedDbPath === dbPath) {
    return dbInstance;
  }

  fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA synchronous = NORMAL;');
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec('PRAGMA busy_timeout = 5000;');
  db.exec('PRAGMA cache_size = -16384;');
  db.exec('PRAGMA temp_store = MEMORY;');
  db.exec('PRAGMA mmap_size = 67108864;');

  db.exec(`
    CREATE TABLE IF NOT EXISTS devices (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      device_model TEXT DEFAULT '',
      os_version TEXT DEFAULT '',
      app_version TEXT DEFAULT '',
      token_hash TEXT NOT NULL UNIQUE,
      status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'paused', 'revoked')),
      interval_sec INTEGER NOT NULL DEFAULT 30,
      avatar TEXT NOT NULL DEFAULT 'preset:phone',
      color TEXT NOT NULL DEFAULT '',
      last_seen_at INTEGER,
      last_lat REAL,
      last_lng REAL,
      last_accuracy REAL,
      last_speed REAL,
      last_bearing REAL,
      last_battery INTEGER,
      last_charging INTEGER,
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS locations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      device_id TEXT NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
      lat REAL NOT NULL,
      lng REAL NOT NULL,
      accuracy REAL,
      altitude REAL,
      speed REAL,
      bearing REAL,
      battery INTEGER,
      charging INTEGER,
      recorded_at INTEGER NOT NULL,
      received_at INTEGER NOT NULL,
      is_filtered INTEGER NOT NULL DEFAULT 0,
      filter_reason TEXT DEFAULT ''
    );

    CREATE INDEX IF NOT EXISTS idx_locations_device_recorded
      ON locations(device_id, recorded_at DESC);

    CREATE INDEX IF NOT EXISTS idx_locations_recorded
      ON locations(recorded_at DESC);

    CREATE TABLE IF NOT EXISTS registration_tokens (
      id TEXT PRIMARY KEY,
      token_hash TEXT NOT NULL UNIQUE,
      device_label TEXT NOT NULL,
      default_interval_sec INTEGER NOT NULL DEFAULT 30,
      created_by_user_id TEXT,
      created_at INTEGER NOT NULL,
      expires_at INTEGER NOT NULL,
      used_at INTEGER,
      used_by_device_id TEXT REFERENCES devices(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      username TEXT NOT NULL UNIQUE,
      display_name TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'user' CHECK (role IN ('admin', 'user')),
      avatar TEXT NOT NULL DEFAULT 'preset:person',
      color TEXT NOT NULL DEFAULT '',
      password_hash TEXT NOT NULL,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at INTEGER NOT NULL,
      last_login_at INTEGER
    );

    CREATE TABLE IF NOT EXISTS user_devices (
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      device_id TEXT NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
      assigned_at INTEGER NOT NULL,
      PRIMARY KEY (user_id, device_id)
    );

    CREATE INDEX IF NOT EXISTS idx_user_devices_device
      ON user_devices(device_id);

    CREATE TABLE IF NOT EXISTS audit_log (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      actor TEXT NOT NULL,
      action TEXT NOT NULL,
      target TEXT DEFAULT '',
      details TEXT DEFAULT '',
      ip TEXT DEFAULT '',
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS admin_auth (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      username TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      updated_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      user_json TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      expires_at INTEGER NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_sessions_expires
      ON sessions(expires_at);

    CREATE TABLE IF NOT EXISTS geocode_cache (
      coord_key TEXT PRIMARY KEY,
      lat REAL NOT NULL,
      lng REAL NOT NULL,
      address TEXT NOT NULL,
      updated_at INTEGER NOT NULL
    );
  `);

  ensureColumn(db, 'devices', 'avatar', `TEXT NOT NULL DEFAULT '${DEFAULT_DEVICE_AVATAR}'`);
  ensureColumn(db, 'devices', 'color', "TEXT NOT NULL DEFAULT ''");
  ensureColumn(db, 'devices', 'last_bearing', 'REAL');
  ensureColumn(db, 'users', 'avatar', `TEXT NOT NULL DEFAULT '${DEFAULT_USER_AVATAR}'`);
  ensureColumn(db, 'users', 'color', "TEXT NOT NULL DEFAULT ''");

  // Deduplicate existing (device_id, recorded_at) rows before enforcing unique index
  db.exec(`
    DELETE FROM locations
    WHERE id NOT IN (
      SELECT MIN(id) FROM locations GROUP BY device_id, recorded_at
    );
    CREATE UNIQUE INDEX IF NOT EXISTS idx_locations_device_recorded_uniq
      ON locations(device_id, recorded_at);
  `);

  const insertSetting = db.prepare('INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)');
  for (const [key, value] of Object.entries(DEFAULT_SETTINGS)) {
    insertSetting.run(key, String(value));
  }

  // Migrate legacy single-admin row into users table if users is empty
  const userCountRow = db.prepare('SELECT COUNT(*) AS cnt FROM users').get() as { cnt: number };
  if (userCountRow.cnt === 0) {
    const legacyAdmin = db
      .prepare('SELECT username, password_hash, updated_at FROM admin_auth WHERE id = 1')
      .get() as { username: string; password_hash: string; updated_at: number } | undefined;
    if (legacyAdmin) {
      db.prepare(
        `INSERT OR IGNORE INTO users (id, username, display_name, role, avatar, color, password_hash, is_active, created_at)
         VALUES (?, ?, ?, 'admin', ?, ?, ?, 1, ?)`,
      ).run(
        'usr_admin_legacy',
        legacyAdmin.username,
        'Администратор',
        DEFAULT_USER_AVATAR,
        '#059669',
        legacyAdmin.password_hash,
        legacyAdmin.updated_at,
      );
    }
  }

  backfillUniqueColors(db, 'devices');
  backfillUniqueColors(db, 'users');

  dbInstance = db;
  resolvedDbPath = dbPath;
  cachedSettings = null;
  return db;
}

export function getDb(): DatabaseSync {
  if (!dbInstance) {
    return initDatabase();
  }
  return dbInstance;
}

export function resetDatabaseForTest(): void {
  if (dbInstance) {
    dbInstance.close();
  }
  dbInstance = null;
  resolvedDbPath = '';
  cachedSettings = null;
}

export function getSettings(db: DatabaseSync = getDb()): DbSettings {
  if (db === dbInstance && cachedSettings) {
    return { ...cachedSettings };
  }

  const rows = db.prepare('SELECT key, value FROM settings').all() as Array<{ key: string; value: string }>;
  const merged: DbSettings = { ...DEFAULT_SETTINGS };
  for (const row of rows) {
    if (row.key in merged) {
      const parsed = Number(row.value);
      const allowZero = row.key === 'buffer_flush_interval_min';
      if (Number.isFinite(parsed) && (allowZero ? parsed >= 0 : parsed > 0)) {
        (merged as unknown as Record<string, number>)[row.key] = parsed;
      }
    }
  }
  if (db === dbInstance) {
    cachedSettings = { ...merged };
  }
  return merged;
}

export function updateSettings(partial: Partial<DbSettings>, db: DatabaseSync = getDb()): DbSettings {
  const upsert = db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value');
  const clamp = (val: unknown, min: number, max: number, fallback: number): number => {
    const num = Number(val);
    if (!Number.isFinite(num)) return fallback;
    return Math.min(max, Math.max(min, Math.round(num)));
  };

  const current = getSettings(db);
  const next: DbSettings = {
    retention_days: partial.retention_days !== undefined ? clamp(partial.retention_days, 1, 3650, current.retention_days) : current.retention_days,
    max_accuracy_m: partial.max_accuracy_m !== undefined ? clamp(partial.max_accuracy_m, 10, 5000, current.max_accuracy_m) : current.max_accuracy_m,
    max_speed_mps: partial.max_speed_mps !== undefined ? clamp(partial.max_speed_mps, 5, 300, current.max_speed_mps) : current.max_speed_mps,
    min_stay_duration_sec: partial.min_stay_duration_sec !== undefined ? clamp(partial.min_stay_duration_sec, 30, 7200, current.min_stay_duration_sec) : current.min_stay_duration_sec,
    stay_radius_m: partial.stay_radius_m !== undefined ? clamp(partial.stay_radius_m, 10, 500, current.stay_radius_m) : current.stay_radius_m,
    offline_threshold_sec: partial.offline_threshold_sec !== undefined ? clamp(partial.offline_threshold_sec, 60, 86400, current.offline_threshold_sec) : current.offline_threshold_sec,
    default_interval_sec: partial.default_interval_sec !== undefined ? clamp(partial.default_interval_sec, 5, 3600, current.default_interval_sec) : current.default_interval_sec,
    buffer_flush_interval_min:
      partial.buffer_flush_interval_min !== undefined
        ? clamp(partial.buffer_flush_interval_min, 0, 120, current.buffer_flush_interval_min)
        : current.buffer_flush_interval_min,
  };

  db.exec('BEGIN IMMEDIATE');
  try {
    for (const [k, v] of Object.entries(next)) {
      upsert.run(k, String(v));
    }
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  if (db === dbInstance) {
    cachedSettings = { ...next };
  }
  return next;
}

export function writeAuditLog(
  actor: string,
  action: string,
  target = '',
  details = '',
  ip = '',
  db: DatabaseSync = getDb(),
): void {
  db.prepare(
    'INSERT INTO audit_log (actor, action, target, details, ip, created_at) VALUES (?, ?, ?, ?, ?, ?)',
  ).run(actor.slice(0, 80), action.slice(0, 80), target.slice(0, 120), details.slice(0, 300), ip.slice(0, 64), Date.now());
}

export function runRetentionCleanup(db: DatabaseSync = getDb()): { deleted_locations: number; deleted_tokens: number } {
  const settings = getSettings(db);
  const cutoffMs = Date.now() - settings.retention_days * 24 * 60 * 60 * 1000;
  const expiredTokenCutoffMs = Date.now() - 24 * 60 * 60 * 1000;

  const locRes = db.prepare('DELETE FROM locations WHERE recorded_at < ?').run(cutoffMs);
  const tokRes = db
    .prepare('DELETE FROM registration_tokens WHERE expires_at < ? AND used_at IS NULL')
    .run(expiredTokenCutoffMs);

  return {
    deleted_locations: Number(locRes.changes ?? 0),
    deleted_tokens: Number(tokRes.changes ?? 0),
  };
}

export async function createBackupFile(db: DatabaseSync = getDb()): Promise<string> {
  const backupDir = path.join(path.dirname(getDatabasePath()), 'backups');
  fs.mkdirSync(backupDir, { recursive: true });
  const target = path.join(backupDir, `tracker-backup-${Date.now()}.db`);
  // Use node:sqlite native online backup API
  const { backup } = await import('node:sqlite');
  await backup(db, target);
  return target;
}
