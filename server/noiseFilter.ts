import type { DbSettings } from './db.ts';

export interface IncomingLocationPoint {
  lat: number;
  lng: number;
  accuracy?: number | null;
  altitude?: number | null;
  speed?: number | null;
  bearing?: number | null;
  battery?: number | null;
  charging?: boolean | number | null;
  recorded_at?: number;
}

export interface StoredLocationPoint {
  id: number;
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

export interface StayPoint {
  lat: number;
  lng: number;
  started_at: number;
  ended_at: number;
  duration_sec: number;
  points_count: number;
  address?: string | null;
}

export interface TripSegment {
  started_at: number;
  ended_at: number;
  duration_sec: number;
  distance_meters: number;
  avg_speed_kmh: number;
  max_speed_kmh: number;
  points_count: number;
  start_lat: number;
  start_lng: number;
  end_lat: number;
  end_lng: number;
  start_address?: string | null;
  end_address?: string | null;
}

export interface ValidPointRef {
  lat: number;
  lng: number;
  recorded_at: number;
  speed?: number | null;
}

export function haversineMeters(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function validateCoordinates(point: IncomingLocationPoint): string | null {
  if (!Number.isFinite(point.lat) || !Number.isFinite(point.lng)) {
    return 'Координаты должны быть конечными числами';
  }
  if (point.lat < -90 || point.lat > 90 || point.lng < -180 || point.lng > 180) {
    return 'Координаты выходят за допустимый диапазон';
  }
  if (point.lat === 0 && point.lng === 0) {
    return 'Нулевые координаты (0, 0) отклонены';
  }
  return null;
}

export function evaluatePointNoise(
  point: IncomingLocationPoint,
  recentValid: ValidPointRef | ValidPointRef[] | null,
  settings: DbSettings,
): { isFiltered: boolean; reason: string } {
  const recordedAt = point.recorded_at ?? Date.now();
  const acc =
    point.accuracy !== null && point.accuracy !== undefined && Number.isFinite(point.accuracy)
      ? point.accuracy
      : null;

  if (acc !== null && acc > settings.max_accuracy_m) {
    return {
      isFiltered: true,
      reason: `Низкая точность (${Math.round(acc)} м > ${settings.max_accuracy_m} м)`,
    };
  }

  const history = Array.isArray(recentValid)
    ? recentValid
    : recentValid
      ? [recentValid]
      : [];

  if (history.length > 0) {
    const prev1 = history[history.length - 1];
    const dt1 = (recordedAt - prev1.recorded_at) / 1000;
    const dist1 = haversineMeters(prev1.lat, prev1.lng, point.lat, point.lng);

    // Indoor GPS drift suppression: near-zero reported GPS speed with coarse jump within accuracy radius
    if (
      point.speed !== null &&
      point.speed !== undefined &&
      Number.isFinite(point.speed) &&
      point.speed < 0.35 &&
      acc !== null &&
      acc > 20 &&
      dist1 > 10 &&
      dist1 <= Math.max(35, acc * 1.4) &&
      dt1 > 0 &&
      dt1 < 180
    ) {
      return {
        isFiltered: true,
        reason: `Дрейф в помещении (±${Math.round(acc)} м)`,
      };
    }

    if (dt1 > 0 && dt1 < 3600) {
      const impliedSpeed1 = dist1 / dt1;
      const minJumpDist = dt1 <= 20 ? 120 : 200;
      if (impliedSpeed1 > settings.max_speed_mps && dist1 > minJumpDist) {
        // Anti-sticking check: if an earlier valid point (prev2) matches this trajectory, accept!
        const prev2 = history.length >= 2 ? history[history.length - 2] : null;
        if (prev2) {
          const dt2 = (recordedAt - prev2.recorded_at) / 1000;
          const dist2 = haversineMeters(prev2.lat, prev2.lng, point.lat, point.lng);
          const implied2 = dt2 > 0 ? dist2 / dt2 : Number.POSITIVE_INFINITY;
          if (implied2 <= settings.max_speed_mps || dist2 <= minJumpDist) {
            return { isFiltered: false, reason: '' };
          }
        }

        return {
          isFiltered: true,
          reason: `Аномальный скачок (${Math.round(impliedSpeed1 * 3.6)} км/ч)`,
        };
      }
    }
  }

  return { isFiltered: false, reason: '' };
}

export function computeStays(points: StoredLocationPoint[], settings: DbSettings): StayPoint[] {
  const valid = points.filter((p) => p.is_filtered === 0).sort((a, b) => a.recorded_at - b.recorded_at);
  if (valid.length < 2) return [];

  const rawStays: StayPoint[] = [];
  let cluster: StoredLocationPoint[] = [valid[0]];
  let coreCount = 1;
  let sumLat = valid[0].lat;
  let sumLng = valid[0].lng;

  const flushCluster = () => {
    if (cluster.length < 2) return;
    const startedAt = cluster[0].recorded_at;
    const endedAt = cluster[cluster.length - 1].recorded_at;
    const durationSec = Math.round((endedAt - startedAt) / 1000);
    if (durationSec >= settings.min_stay_duration_sec) {
      rawStays.push({
        lat: sumLat / coreCount,
        lng: sumLng / coreCount,
        started_at: startedAt,
        ended_at: endedAt,
        duration_sec: durationSec,
        points_count: cluster.length,
      });
    }
  };

  const maxExcursionMeters = Math.max(100, settings.stay_radius_m * 3);

  for (let i = 1; i < valid.length; i++) {
    const pt = valid[i];
    const centroidLat = sumLat / coreCount;
    const centroidLng = sumLng / coreCount;
    const dist = haversineMeters(centroidLat, centroidLng, pt.lat, pt.lng);

    if (dist <= settings.stay_radius_m) {
      cluster.push(pt);
      sumLat += pt.lat;
      sumLng += pt.lng;
      coreCount += 1;
    } else if (dist <= maxExcursionMeters) {
      // Bridge short 1-2 point indoor drift spikes that immediately return inside stay_radius_m
      let returnsToStay = false;
      const lastInCluster = cluster[cluster.length - 1];
      for (let j = i + 1; j < Math.min(valid.length, i + 4); j++) {
        const nextPt = valid[j];
        if (nextPt.recorded_at - lastInCluster.recorded_at > 180_000) break;
        const nextDist = haversineMeters(centroidLat, centroidLng, nextPt.lat, nextPt.lng);
        if (nextDist > maxExcursionMeters) break;
        if (nextDist <= settings.stay_radius_m) {
          returnsToStay = true;
          break;
        }
      }

      if (returnsToStay) {
        cluster.push(pt);
      } else {
        flushCluster();
        cluster = [pt];
        sumLat = pt.lat;
        sumLng = pt.lng;
        coreCount = 1;
      }
    } else {
      flushCluster();
      cluster = [pt];
      sumLat = pt.lat;
      sumLng = pt.lng;
      coreCount = 1;
    }
  }
  flushCluster();

  // Merge adjacent stays in the same place separated by brief GPS drift (up to 5 min)
  const merged: StayPoint[] = [];
  for (const st of rawStays) {
    const last = merged[merged.length - 1];
    let canMerge = false;
    if (
      last &&
      st.started_at - last.ended_at <= 5 * 60 * 1000 &&
      haversineMeters(last.lat, last.lng, st.lat, st.lng) <= settings.stay_radius_m * 1.5
    ) {
      canMerge = true;
      for (let i = 0; i < valid.length; i++) {
        const p = valid[i];
        if (p.recorded_at > last.ended_at && p.recorded_at < st.started_at) {
          if (haversineMeters(last.lat, last.lng, p.lat, p.lng) > maxExcursionMeters) {
            canMerge = false;
            break;
          }
        }
      }
    }

    if (last && canMerge) {
      const totalPts = last.points_count + st.points_count;
      last.lat = (last.lat * last.points_count + st.lat * st.points_count) / totalPts;
      last.lng = (last.lng * last.points_count + st.lng * st.points_count) / totalPts;
      last.ended_at = st.ended_at;
      last.duration_sec = Math.round((last.ended_at - last.started_at) / 1000);
      last.points_count = totalPts;
    } else {
      merged.push({ ...st });
    }
  }

  return merged;
}

export function collapseStayPoints<T extends { lat: number; lng: number; recorded_at: number }>(
  points: T[],
  stays: StayPoint[],
): T[] {
  if (points.length === 0 || stays.length === 0) return points;
  const collapsed: T[] = [];
  let activeStayIdx = -1;

  for (let i = 0; i < points.length; i++) {
    const pt = points[i];
    const stayIdx = stays.findIndex((s) => pt.recorded_at >= s.started_at && pt.recorded_at <= s.ended_at);
    if (stayIdx !== -1) {
      if (activeStayIdx !== stayIdx) {
        const st = stays[stayIdx];
        collapsed.push({
          ...pt,
          lat: st.lat,
          lng: st.lng,
        });
        activeStayIdx = stayIdx;
      }
    } else {
      activeStayIdx = -1;
      collapsed.push(pt);
    }
  }

  return collapsed;
}

export function computeRouteDistanceMeters(
  points: StoredLocationPoint[],
  stays: StayPoint[] = [],
): number {
  const valid = points.filter((p) => p.is_filtered === 0).sort((a, b) => a.recorded_at - b.recorded_at);
  const effective = stays.length > 0 ? collapseStayPoints(valid, stays) : valid;
  let total = 0;
  for (let i = 1; i < effective.length; i++) {
    const prev = effective[i - 1];
    const curr = effective[i];
    const seg = haversineMeters(prev.lat, prev.lng, curr.lat, curr.lng);
    // Ignore sub-4m noise or stationary GPS wobble
    if (seg < 4) continue;
    if (
      curr.speed !== null &&
      curr.speed < 0.4 &&
      prev.speed !== null &&
      prev.speed < 0.4 &&
      seg < 15
    ) {
      continue;
    }
    total += seg;
  }
  return Math.round(total);
}

export function computeTrips(
  points: StoredLocationPoint[],
  stays: StayPoint[],
  settings: DbSettings,
): TripSegment[] {
  const valid = points.filter((p) => p.is_filtered === 0).sort((a, b) => a.recorded_at - b.recorded_at);
  if (valid.length < 2) return [];

  const GAP_SPLIT_MS = 15 * 60 * 1000;
  const segments: StoredLocationPoint[][] = [];
  let current: StoredLocationPoint[] = [];

  const isInsideStay = (ts: number): boolean =>
    stays.some((s) => ts > s.started_at && ts < s.ended_at);

  for (let i = 0; i < valid.length; i++) {
    const pt = valid[i];
    if (isInsideStay(pt.recorded_at)) {
      if (current.length >= 2) segments.push(current);
      current = [];
      continue;
    }
    const prev = current[current.length - 1];
    if (prev && pt.recorded_at - prev.recorded_at > GAP_SPLIT_MS) {
      if (current.length >= 2) segments.push(current);
      current = [pt];
    } else {
      current.push(pt);
    }
  }
  if (current.length >= 2) segments.push(current);

  const trips: TripSegment[] = [];
  for (const seg of segments) {
    const dist = computeRouteDistanceMeters(seg);
    const minTripDist = Math.max(80, settings.stay_radius_m * 2.2);
    if (dist < minTripDist) continue;

    const startedAt = seg[0].recorded_at;
    const endedAt = seg[seg.length - 1].recorded_at;
    const durationSec = Math.max(1, Math.round((endedAt - startedAt) / 1000));
    const avgSpeedKmh = Math.round(((dist / durationSec) * 3.6) * 10) / 10;

    let maxSpeedMps = 0;
    for (let i = 0; i < seg.length; i++) {
      const s = seg[i].speed;
      if (s !== null && Number.isFinite(s) && s > maxSpeedMps) {
        maxSpeedMps = s;
      }
      if (i > 0) {
        const dt = (seg[i].recorded_at - seg[i - 1].recorded_at) / 1000;
        if (dt >= 2 && dt < 300) {
          const d = haversineMeters(seg[i - 1].lat, seg[i - 1].lng, seg[i].lat, seg[i].lng);
          const implied = d / dt;
          if (implied <= settings.max_speed_mps && implied > maxSpeedMps) {
            maxSpeedMps = implied;
          }
        }
      }
    }

    trips.push({
      started_at: startedAt,
      ended_at: endedAt,
      duration_sec: durationSec,
      distance_meters: dist,
      avg_speed_kmh: avgSpeedKmh,
      max_speed_kmh: Math.round(maxSpeedMps * 3.6 * 10) / 10,
      points_count: seg.length,
      start_lat: seg[0].lat,
      start_lng: seg[0].lng,
      end_lat: seg[seg.length - 1].lat,
      end_lng: seg[seg.length - 1].lng,
    });
  }

  return trips;
}
