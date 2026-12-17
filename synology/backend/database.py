import os
import sqlite3
import time
from pathlib import Path
from typing import Any, Dict

from .avatars import (
    DEFAULT_DEVICE_AVATAR,
    DEFAULT_USER_AVATAR,
    normalize_hex_color,
    pick_next_unique_color,
)

DEFAULT_SETTINGS: Dict[str, int] = {
    "retention_days": 90,
    "max_accuracy_m": 100,
    "max_speed_mps": 70,
    "min_stay_duration_sec": 120,
    "stay_radius_m": 35,
    "offline_threshold_sec": 300,
    "default_interval_sec": 30,
}


def get_db_path() -> Path:
    raw = os.environ.get("DB_PATH", "./data/tracker.db")
    return Path(raw).resolve()


def get_connection() -> sqlite3.Connection:
    db_path = get_db_path()
    db_path.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(str(db_path), timeout=5.0, check_same_thread=False)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA journal_mode = WAL;")
    conn.execute("PRAGMA synchronous = NORMAL;")
    conn.execute("PRAGMA foreign_keys = ON;")
    conn.execute("PRAGMA busy_timeout = 5000;")
    return conn


def _ensure_column(conn: sqlite3.Connection, table: str, column: str, definition_sql: str) -> None:
    cols = conn.execute(f"PRAGMA table_info({table})").fetchall()
    if not any(c["name"] == column for c in cols):
        conn.execute(f"ALTER TABLE {table} ADD COLUMN {column} {definition_sql}")


def _backfill_unique_colors(conn: sqlite3.Connection, table: str) -> None:
    rows = conn.execute(f"SELECT id, color FROM {table} ORDER BY created_at ASC").fetchall()
    used = set()
    to_assign = []
    for r in rows:
        norm = normalize_hex_color(r["color"])
        if norm and norm not in used:
            used.add(norm)
        else:
            to_assign.append(r["id"])
    for item_id in to_assign:
        nxt = pick_next_unique_color(used)
        used.add(nxt)
        conn.execute(f"UPDATE {table} SET color = ? WHERE id = ?", (nxt, item_id))


def init_db() -> None:
    conn = get_connection()
    try:
        conn.executescript(
            """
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

            CREATE TABLE IF NOT EXISTS sessions (
              token_hash TEXT PRIMARY KEY,
              user_id TEXT NOT NULL,
              user_json TEXT NOT NULL,
              created_at INTEGER NOT NULL,
              expires_at INTEGER NOT NULL
            );

            CREATE INDEX IF NOT EXISTS idx_sessions_expires
              ON sessions(expires_at);
            """
        )
        _ensure_column(conn, "devices", "avatar", f"TEXT NOT NULL DEFAULT '{DEFAULT_DEVICE_AVATAR}'")
        _ensure_column(conn, "devices", "color", "TEXT NOT NULL DEFAULT ''")
        _ensure_column(conn, "users", "avatar", f"TEXT NOT NULL DEFAULT '{DEFAULT_USER_AVATAR}'")
        _ensure_column(conn, "users", "color", "TEXT NOT NULL DEFAULT ''")
        _backfill_unique_colors(conn, "devices")
        _backfill_unique_colors(conn, "users")

        for key, val in DEFAULT_SETTINGS.items():
            conn.execute(
                "INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)",
                (key, str(val)),
            )
        conn.commit()
    finally:
        conn.close()


def get_settings(conn: sqlite3.Connection) -> Dict[str, int]:
    merged = dict(DEFAULT_SETTINGS)
    rows = conn.execute("SELECT key, value FROM settings").fetchall()
    for row in rows:
        if row["key"] in merged:
            try:
                num = int(float(row["value"]))
                if num > 0:
                    merged[row["key"]] = num
            except (ValueError, TypeError):
                pass
    return merged


def update_settings(conn: sqlite3.Connection, partial: Dict[str, Any]) -> Dict[str, int]:
    limits = {
        "retention_days": (1, 3650),
        "max_accuracy_m": (10, 5000),
        "max_speed_mps": (5, 300),
        "min_stay_duration_sec": (30, 7200),
        "stay_radius_m": (10, 500),
        "offline_threshold_sec": (60, 86400),
        "default_interval_sec": (5, 3600),
    }
    current = get_settings(conn)
    for k, (lo, hi) in limits.items():
        if k in partial and partial[k] is not None:
            try:
                val = int(round(float(partial[k])))
                current[k] = max(lo, min(hi, val))
            except (ValueError, TypeError):
                pass
    with conn:
        for k, v in current.items():
            conn.execute(
                "INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
                (k, str(v)),
            )
    return current


def write_audit_log(
    conn: sqlite3.Connection,
    actor: str,
    action: str,
    target: str = "",
    details: str = "",
    ip: str = "",
) -> None:
    now_ms = int(time.time() * 1000)
    with conn:
        conn.execute(
            "INSERT INTO audit_log (actor, action, target, details, ip, created_at) VALUES (?, ?, ?, ?, ?, ?)",
            (actor[:80], action[:80], target[:120], details[:300], ip[:64], now_ms),
        )


def run_retention_cleanup(conn: sqlite3.Connection) -> Dict[str, int]:
    settings = get_settings(conn)
    now_ms = int(time.time() * 1000)
    cutoff_ms = now_ms - settings["retention_days"] * 86400 * 1000
    token_cutoff_ms = now_ms - 86400 * 1000
    with conn:
        cur1 = conn.execute("DELETE FROM locations WHERE recorded_at < ?", (cutoff_ms,))
        cur2 = conn.execute(
            "DELETE FROM registration_tokens WHERE expires_at < ? AND used_at IS NULL",
            (token_cutoff_ms,),
        )
        conn.execute("DELETE FROM sessions WHERE expires_at <= ?", (now_ms,))
    return {
        "deleted_locations": cur1.rowcount if cur1.rowcount >= 0 else 0,
        "deleted_tokens": cur2.rowcount if cur2.rowcount >= 0 else 0,
    }


def create_hot_backup(conn: sqlite3.Connection, target_path: Path) -> None:
    target_path.parent.mkdir(parents=True, exist_ok=True)
    dst = sqlite3.connect(str(target_path))
    try:
        conn.backup(dst)
    finally:
        dst.close()
