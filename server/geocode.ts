import { getDb } from './db.ts';

const CACHE_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const NEGATIVE_TTL_MS = 6 * 60 * 60 * 1000;
const MIN_NOMINATIM_GAP_MS = 1200;

let lastRequestAtMs = 0;
const pendingKeys = new Set<string>();
const queue: Array<{ key: string; lat: number; lng: number }> = [];
let workerRunning = false;
const MAX_MEM_CACHE = 2000;
const addressMemCache = new Map<string, { address: string; updatedAt: number }>();

function setMemCache(key: string, address: string, updatedAt: number): void {
  if (addressMemCache.size >= MAX_MEM_CACHE && !addressMemCache.has(key)) {
    const oldestKey = addressMemCache.keys().next().value;
    if (oldestKey !== undefined) addressMemCache.delete(oldestKey);
  }
  addressMemCache.set(key, { address, updatedAt });
}

export function makeCoordKey(lat: number, lng: number): string {
  // ~40 meter grid
  const rLat = (Math.round(lat * 2500) / 2500).toFixed(4);
  const rLng = (Math.round(lng * 2500) / 2500).toFixed(4);
  return `${rLat},${rLng}`;
}

export function getCachedAddress(lat: number | null | undefined, lng: number | null | undefined): string | null {
  if (lat === null || lat === undefined || lng === null || lng === undefined) return null;
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  const key = makeCoordKey(lat, lng);
  const now = Date.now();

  const memHit = addressMemCache.get(key);
  if (memHit) {
    const ttl = memHit.address ? CACHE_TTL_MS : NEGATIVE_TTL_MS;
    if (now - memHit.updatedAt <= ttl) {
      return memHit.address || null;
    }
    addressMemCache.delete(key);
  }

  const db = getDb();
  const row = db
    .prepare('SELECT address, updated_at FROM geocode_cache WHERE coord_key = ?')
    .get(key) as { address: string; updated_at: number } | undefined;
  if (!row) return null;
  const ttl = row.address ? CACHE_TTL_MS : NEGATIVE_TTL_MS;
  if (now - row.updated_at > ttl) return null;
  setMemCache(key, row.address, row.updated_at);
  return row.address || null;
}

function formatNominatimAddress(data: {
  display_name?: string;
  address?: Record<string, string | undefined>;
}): string {
  const addr = data?.address;
  if (!addr) {
    return (data?.display_name || '').split(',').slice(0, 2).join(',').trim();
  }
  const road = addr.road || addr.pedestrian || addr.footway || addr.path || addr.suburb || '';
  const house = addr.house_number || '';
  const city = addr.city || addr.town || addr.village || addr.municipality || addr.state || '';
  const streetPart = [road, house].filter(Boolean).join(', ');
  const combined = [streetPart, city].filter(Boolean).join(' · ');
  if (combined) return combined.slice(0, 120);
  return (data.display_name || '').split(',').slice(0, 2).join(',').trim().slice(0, 120);
}

async function fetchNominatim(lat: number, lng: number): Promise<string> {
  const now = Date.now();
  const wait = MIN_NOMINATIM_GAP_MS - (now - lastRequestAtMs);
  if (wait > 0) {
    await new Promise((r) => setTimeout(r, wait));
  }
  lastRequestAtMs = Date.now();

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${encodeURIComponent(
      lat.toFixed(5),
    )}&lon=${encodeURIComponent(lng.toFixed(5))}&zoom=18&addressdetails=1`;
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        'User-Agent': 'gpstrack-selfhosted/2.1',
        'Accept-Language': 'ru,en,es',
      },
    });
    if (!res.ok) return '';
    const json = (await res.json()) as {
      display_name?: string;
      address?: Record<string, string | undefined>;
    };
    return formatNominatimAddress(json);
  } catch {
    return '';
  } finally {
    clearTimeout(timer);
  }
}

async function drainGeocodeQueue(): Promise<void> {
  if (workerRunning) return;
  workerRunning = true;
  try {
    while (queue.length > 0) {
      const item = queue.shift()!;
      try {
        const db = getDb();
        const existing = db
          .prepare('SELECT updated_at, address FROM geocode_cache WHERE coord_key = ?')
          .get(item.key) as { updated_at: number; address: string } | undefined;
        const fresh =
          existing &&
          Date.now() - existing.updated_at <= (existing.address ? CACHE_TTL_MS : NEGATIVE_TTL_MS);
        if (!fresh) {
          const address = await fetchNominatim(item.lat, item.lng);
          const updatedAt = Date.now();
          db.prepare(
            `INSERT INTO geocode_cache (coord_key, lat, lng, address, updated_at)
             VALUES (?, ?, ?, ?, ?)
             ON CONFLICT(coord_key) DO UPDATE SET address = excluded.address, updated_at = excluded.updated_at`,
          ).run(item.key, item.lat, item.lng, address, updatedAt);
          setMemCache(item.key, address, updatedAt);
        } else if (existing) {
          setMemCache(item.key, existing.address, existing.updated_at);
        }
      } catch {
        // ignore background geocode errors
      } finally {
        pendingKeys.delete(item.key);
      }
    }
  } finally {
    workerRunning = false;
  }
}

export function scheduleGeocodePrefetch(
  lat: number | null | undefined,
  lng: number | null | undefined,
): void {
  if (lat === null || lat === undefined || lng === null || lng === undefined) return;
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;
  const key = makeCoordKey(lat, lng);
  if (pendingKeys.has(key) || queue.length >= 40) return;

  const now = Date.now();
  const memHit = addressMemCache.get(key);
  if (memHit && now - memHit.updatedAt <= (memHit.address ? CACHE_TTL_MS : NEGATIVE_TTL_MS)) {
    return;
  }

  const db = getDb();
  const existing = db
    .prepare('SELECT updated_at, address FROM geocode_cache WHERE coord_key = ?')
    .get(key) as { updated_at: number; address: string } | undefined;
  if (
    existing &&
    now - existing.updated_at <= (existing.address ? CACHE_TTL_MS : NEGATIVE_TTL_MS)
  ) {
    setMemCache(key, existing.address, existing.updated_at);
    return;
  }

  pendingKeys.add(key);
  queue.push({ key, lat, lng });
  void drainGeocodeQueue();
}
