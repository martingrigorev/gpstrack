import type { DatabaseSync } from 'node:sqlite';
import { getDb, type DbSettings } from './db.ts';
import type { StoredLocationPoint, ValidPointRef } from './noiseFilter.ts';

export const MAX_BUFFER_POINTS = 2000;

export interface BufferedLocation {
  synthetic_id: number;
  device_id: string;
  lat: number;
  lng: number;
  accuracy: number | null;
  altitude: number | null;
  speed: number | null;
  bearing: number | null;
  battery: number | null;
  charging: number | null;
  recorded_at: number;
  received_at: number;
  is_filtered: number;
  filter_reason: string;
}

export interface DeviceLiveOverlay {
  last_seen_at: number | null;
  last_lat: number | null;
  last_lng: number | null;
  last_accuracy: number | null;
  last_speed: number | null;
  last_bearing: number | null;
  last_battery: number | null;
  last_charging: number | null;
  has_location_update: boolean;
  dirty: boolean;
}

export interface BufferStatusSnapshot {
  pending_locations: number;
  dirty_devices: number;
  flush_interval_min: number;
  max_buffer_points: number;
  last_flush_at: number | null;
  last_flush_reason: string;
  last_flushed_count: number;
  total_flushed_points: number;
}

let pendingLocations: BufferedLocation[] = [];
const pendingDedupKeys = new Set<string>();
const liveDeviceOverlay = new Map<string, DeviceLiveOverlay>();
const recentValidCache = new Map<string, ValidPointRef[]>();

let nextSyntheticId = -1;
let lastFlushAt: number | null = null;
let lastFlushReason = 'startup';
let lastFlushedCount = 0;
let totalFlushedPoints = 0;
let flushTimer: ReturnType<typeof setInterval> | null = null;

function makeDedupKey(deviceId: string, recordedAt: number): string {
  return `${deviceId}:${recordedAt}`;
}

export function getRecentValidForDevice(deviceId: string, db: DatabaseSync = getDb()): ValidPointRef[] {
  const cached = recentValidCache.get(deviceId);
  if (cached) {
    return cached.map((p) => ({ ...p }));
  }

  const rows = (
    db
      .prepare(
        'SELECT lat, lng, recorded_at, speed FROM locations WHERE device_id = ? AND is_filtered = 0 ORDER BY recorded_at DESC LIMIT 3',
      )
      .all(deviceId) as unknown as ValidPointRef[]
  ).reverse();

  recentValidCache.set(deviceId, rows);
  return rows.map((p) => ({ ...p }));
}

export function setRecentValidForDevice(deviceId: string, points: ValidPointRef[]): void {
  recentValidCache.set(deviceId, points.slice(-3).map((p) => ({ ...p })));
}

export function clearRecentValidCache(deviceId?: string): void {
  if (deviceId) {
    recentValidCache.delete(deviceId);
  } else {
    recentValidCache.clear();
  }
}

export function hasBufferedPoint(deviceId: string, recordedAt: number): boolean {
  return pendingDedupKeys.has(makeDedupKey(deviceId, recordedAt));
}

export function enqueueBufferedLocation(loc: Omit<BufferedLocation, 'synthetic_id'>): boolean {
  const key = makeDedupKey(loc.device_id, loc.recorded_at);
  if (pendingDedupKeys.has(key)) {
    return false;
  }
  pendingDedupKeys.add(key);
  pendingLocations.push({
    ...loc,
    synthetic_id: nextSyntheticId--,
  });
  return true;
}

export function updateDeviceLiveLocation(
  deviceId: string,
  patch: {
    recorded_at: number;
    lat: number;
    lng: number;
    accuracy: number | null;
    speed: number | null;
    bearing: number | null;
    battery: number | null;
    charging: number | null;
  },
): void {
  const existing = liveDeviceOverlay.get(deviceId);
  if (!existing) {
    liveDeviceOverlay.set(deviceId, {
      last_seen_at: patch.recorded_at,
      last_lat: patch.lat,
      last_lng: patch.lng,
      last_accuracy: patch.accuracy,
      last_speed: patch.speed,
      last_bearing: patch.bearing,
      last_battery: patch.battery,
      last_charging: patch.charging,
      has_location_update: true,
      dirty: true,
    });
    return;
  }

  if (existing.last_seen_at === null || patch.recorded_at >= existing.last_seen_at) {
    existing.last_seen_at = patch.recorded_at;
    existing.last_lat = patch.lat;
    existing.last_lng = patch.lng;
    existing.last_accuracy = patch.accuracy;
    existing.last_speed = patch.speed;
    if (patch.bearing !== null) {
      existing.last_bearing = patch.bearing;
    }
    if (patch.battery !== null) {
      existing.last_battery = patch.battery;
    }
    if (patch.charging !== null) {
      existing.last_charging = patch.charging;
    }
    existing.has_location_update = true;
    existing.dirty = true;
  }
}

export function updateDeviceLiveHeartbeat(
  deviceId: string,
  recordedAt: number,
  battery: number | null,
  charging: number | null,
): void {
  const existing = liveDeviceOverlay.get(deviceId);
  if (!existing) {
    liveDeviceOverlay.set(deviceId, {
      last_seen_at: recordedAt,
      last_lat: null,
      last_lng: null,
      last_accuracy: null,
      last_speed: null,
      last_bearing: null,
      last_battery: battery,
      last_charging: charging,
      has_location_update: false,
      dirty: true,
    });
    return;
  }

  if (existing.last_seen_at === null || recordedAt >= existing.last_seen_at) {
    existing.last_seen_at = recordedAt;
    if (battery !== null) existing.last_battery = battery;
    if (charging !== null) existing.last_charging = charging;
    existing.dirty = true;
  }
}

export function mergeDeviceRowWithLive<
  T extends {
    id: string;
    last_seen_at: number | null;
    last_lat: number | null;
    last_lng: number | null;
    last_accuracy: number | null;
    last_speed: number | null;
    last_bearing: number | null;
    last_battery: number | null;
    last_charging: number | null;
  },
>(row: T): T {
  const live = liveDeviceOverlay.get(row.id);
  if (!live) return row;

  const rowSeen = row.last_seen_at ?? -1;
  const liveSeen = live.last_seen_at ?? -1;
  const merged = { ...row };

  if (live.last_seen_at !== null && liveSeen >= rowSeen) {
    merged.last_seen_at = live.last_seen_at;
    if (live.has_location_update && live.last_lat !== null && live.last_lng !== null) {
      merged.last_lat = live.last_lat;
      merged.last_lng = live.last_lng;
      merged.last_accuracy = live.last_accuracy;
      merged.last_speed = live.last_speed;
      if (live.last_bearing !== null) {
        merged.last_bearing = live.last_bearing;
      }
    }
    if (live.last_battery !== null) {
      merged.last_battery = live.last_battery;
    }
    if (live.last_charging !== null) {
      merged.last_charging = live.last_charging;
    }
  }

  return merged;
}

export function getBufferedLocationCount(): number {
  return pendingLocations.length;
}

export function getMergedDeviceLocations(
  deviceId: string,
  fromMs: number,
  toMs: number,
  options: { onlyValid?: boolean; limit?: number } = {},
  db: DatabaseSync = getDb(),
): StoredLocationPoint[] {
  const limit = options.limit ?? 10000;
  const sql = options.onlyValid
    ? `SELECT id, device_id, lat, lng, accuracy, altitude, speed, bearing, battery, charging,
              recorded_at, received_at, is_filtered, filter_reason
       FROM locations
       WHERE device_id = ? AND is_filtered = 0 AND recorded_at >= ? AND recorded_at <= ?
       ORDER BY recorded_at ASC
       LIMIT ?`
    : `SELECT id, device_id, lat, lng, accuracy, altitude, speed, bearing, battery, charging,
              recorded_at, received_at, is_filtered, filter_reason
       FROM locations
       WHERE device_id = ? AND recorded_at >= ? AND recorded_at <= ?
       ORDER BY recorded_at ASC
       LIMIT ?`;

  const dbRows = db.prepare(sql).all(deviceId, fromMs, toMs, limit) as unknown as StoredLocationPoint[];

  const bufferedForDevice: StoredLocationPoint[] = [];
  for (const pt of pendingLocations) {
    if (pt.device_id !== deviceId) continue;
    if (pt.recorded_at < fromMs || pt.recorded_at > toMs) continue;
    if (options.onlyValid && pt.is_filtered !== 0) continue;
    bufferedForDevice.push({
      id: pt.synthetic_id,
      device_id: pt.device_id,
      lat: pt.lat,
      lng: pt.lng,
      accuracy: pt.accuracy,
      altitude: pt.altitude,
      speed: pt.speed,
      bearing: pt.bearing,
      battery: pt.battery,
      charging: pt.charging,
      recorded_at: pt.recorded_at,
      received_at: pt.received_at,
      is_filtered: pt.is_filtered,
      filter_reason: pt.filter_reason,
    });
  }

  if (bufferedForDevice.length === 0) {
    return dbRows;
  }

  const seenRecordedAt = new Set<number>(dbRows.map((r) => r.recorded_at));
  const combined = [...dbRows];
  for (const pt of bufferedForDevice) {
    if (!seenRecordedAt.has(pt.recorded_at)) {
      seenRecordedAt.add(pt.recorded_at);
      combined.push(pt);
    }
  }
  combined.sort((a, b) => a.recorded_at - b.recorded_at);
  return combined.length > limit ? combined.slice(-limit) : combined;
}

export function flushBufferToDisk(
  reason = 'scheduled',
  db: DatabaseSync = getDb(),
  truncateWal = false,
): { flushed_locations: number; flushed_devices: number } {
  const dirtyDevices = Array.from(liveDeviceOverlay.entries()).filter(([, ov]) => ov.dirty);
  const pointsToFlush = pendingLocations;

  if (pointsToFlush.length === 0 && dirtyDevices.length === 0) {
    lastFlushAt = Date.now();
    lastFlushReason = reason;
    lastFlushedCount = 0;
    if (truncateWal) {
      try {
        db.exec('PRAGMA wal_checkpoint(TRUNCATE);');
      } catch {
        // ignore checkpoint error on shutdown
      }
    }
    return { flushed_locations: 0, flushed_devices: 0 };
  }

  const insertStmt = db.prepare(
    `INSERT OR IGNORE INTO locations
       (device_id, lat, lng, accuracy, altitude, speed, bearing, battery, charging, recorded_at, received_at, is_filtered, filter_reason)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );

  const updateDeviceLocStmt = db.prepare(
    `UPDATE devices
     SET last_seen_at = ?, last_lat = ?, last_lng = ?, last_accuracy = ?, last_speed = ?,
         last_bearing = COALESCE(?, last_bearing),
         last_battery = COALESCE(?, last_battery), last_charging = COALESCE(?, last_charging)
     WHERE id = ? AND (last_seen_at IS NULL OR last_seen_at <= ?)`,
  );

  const updateDeviceHeartbeatStmt = db.prepare(
    `UPDATE devices
     SET last_seen_at = COALESCE(MAX(last_seen_at, ?), ?),
         last_battery = COALESCE(?, last_battery),
         last_charging = COALESCE(?, last_charging)
     WHERE id = ?`,
  );

  let insertedCount = 0;

  db.exec('BEGIN IMMEDIATE');
  try {
    for (const pt of pointsToFlush) {
      const info = insertStmt.run(
        pt.device_id,
        pt.lat,
        pt.lng,
        pt.accuracy,
        pt.altitude,
        pt.speed,
        pt.bearing,
        pt.battery,
        pt.charging,
        pt.recorded_at,
        pt.received_at,
        pt.is_filtered,
        pt.filter_reason,
      );
      if (Number(info.changes ?? 0) > 0) {
        insertedCount += 1;
      }
    }

    for (const [deviceId, ov] of dirtyDevices) {
      if (ov.has_location_update && ov.last_lat !== null && ov.last_lng !== null && ov.last_seen_at !== null) {
        updateDeviceLocStmt.run(
          ov.last_seen_at,
          ov.last_lat,
          ov.last_lng,
          ov.last_accuracy,
          ov.last_speed,
          ov.last_bearing,
          ov.last_battery,
          ov.last_charging,
          deviceId,
          ov.last_seen_at,
        );
      } else if (ov.last_seen_at !== null) {
        updateDeviceHeartbeatStmt.run(
          ov.last_seen_at,
          ov.last_seen_at,
          ov.last_battery,
          ov.last_charging,
          deviceId,
        );
      }
    }

    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  pendingLocations = [];
  pendingDedupKeys.clear();
  for (const [deviceId] of dirtyDevices) {
    liveDeviceOverlay.delete(deviceId);
  }

  lastFlushAt = Date.now();
  lastFlushReason = reason;
  lastFlushedCount = insertedCount;
  totalFlushedPoints += insertedCount;

  try {
    db.exec(truncateWal ? 'PRAGMA wal_checkpoint(TRUNCATE);' : 'PRAGMA wal_checkpoint(PASSIVE);');
  } catch {
    // ignore checkpoint error if another connection holds a lock
  }

  return { flushed_locations: insertedCount, flushed_devices: dirtyDevices.length };
}

export function purgeDeviceFromBuffer(deviceId: string): void {
  if (pendingLocations.length > 0) {
    pendingLocations = pendingLocations.filter((pt) => {
      if (pt.device_id === deviceId) {
        pendingDedupKeys.delete(makeDedupKey(pt.device_id, pt.recorded_at));
        return false;
      }
      return true;
    });
  }
  liveDeviceOverlay.delete(deviceId);
  recentValidCache.delete(deviceId);
}

export function configureBufferFlushScheduler(intervalMin: number): void {
  if (flushTimer) {
    clearInterval(flushTimer);
    flushTimer = null;
  }

  if (!Number.isFinite(intervalMin) || intervalMin <= 0) {
    return;
  }

  const intervalMs = Math.max(60_000, Math.round(intervalMin) * 60 * 1000);
  flushTimer = setInterval(() => {
    try {
      flushBufferToDisk('scheduled');
    } catch (err) {
      console.error('Scheduled buffer flush failed:', err);
    }
  }, intervalMs);
  flushTimer.unref?.();
}

export function getBufferStatus(settings: DbSettings): BufferStatusSnapshot {
  let dirtyDevices = 0;
  for (const ov of liveDeviceOverlay.values()) {
    if (ov.dirty) dirtyDevices += 1;
  }
  return {
    pending_locations: pendingLocations.length,
    dirty_devices: dirtyDevices,
    flush_interval_min: settings.buffer_flush_interval_min,
    max_buffer_points: MAX_BUFFER_POINTS,
    last_flush_at: lastFlushAt,
    last_flush_reason: lastFlushReason,
    last_flushed_count: lastFlushedCount,
    total_flushed_points: totalFlushedPoints,
  };
}

export function resetBufferForTest(): void {
  if (flushTimer) {
    clearInterval(flushTimer);
    flushTimer = null;
  }
  pendingLocations = [];
  pendingDedupKeys.clear();
  liveDeviceOverlay.clear();
  recentValidCache.clear();
  nextSyntheticId = -1;
  lastFlushAt = null;
  lastFlushReason = 'startup';
  lastFlushedCount = 0;
  totalFlushedPoints = 0;
}
