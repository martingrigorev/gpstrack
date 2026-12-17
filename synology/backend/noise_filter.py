import math
from typing import Any, Dict, List, Optional, Tuple


def haversine_meters(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    r = 6371000.0
    p1 = math.radians(lat1)
    p2 = math.radians(lat2)
    dp = math.radians(lat2 - lat1)
    dl = math.radians(lon2 - lon1)
    a = math.sin(dp / 2.0) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2.0) ** 2
    return 2.0 * r * math.atan2(math.sqrt(a), math.sqrt(1.0 - a))


def validate_coordinates(lat: float, lng: float) -> Optional[str]:
    if not (math.isfinite(lat) and math.isfinite(lng)):
        return "Координаты должны быть конечными числами"
    if lat < -90.0 or lat > 90.0 or lng < -180.0 or lng > 180.0:
        return "Координаты выходят за допустимый диапазон"
    if lat == 0.0 and lng == 0.0:
        return "Нулевые координаты (0, 0) отклонены"
    return None


def evaluate_point_noise(
    lat: float,
    lng: float,
    accuracy: Optional[float],
    recorded_at: int,
    prev_valid: Optional[Dict[str, Any]],
    settings: Dict[str, int],
) -> Tuple[bool, str]:
    if accuracy is not None and math.isfinite(accuracy) and accuracy > settings["max_accuracy_m"]:
        return True, f"Низкая точность ({round(accuracy)} м > {settings['max_accuracy_m']} м)"

    if prev_valid is not None:
        dt_sec = (recorded_at - prev_valid["recorded_at"]) / 1000.0
        dist = haversine_meters(prev_valid["lat"], prev_valid["lng"], lat, lng)
        if 0 < dt_sec < 3600:
            speed_mps = dist / dt_sec
            if speed_mps > settings["max_speed_mps"] and dist > 200:
                return True, f"Аномальный скачок ({round(speed_mps * 3.6)} км/ч)"

    return False, ""


def compute_stays(points: List[Dict[str, Any]], settings: Dict[str, int]) -> List[Dict[str, Any]]:
    valid = sorted((p for p in points if p["is_filtered"] == 0), key=lambda x: x["recorded_at"])
    if len(valid) < 2:
        return []

    stays: List[Dict[str, Any]] = []
    cluster = [valid[0]]
    anchor_lat = valid[0]["lat"]
    anchor_lng = valid[0]["lng"]

    def flush() -> None:
        if len(cluster) < 2:
            return
        started = cluster[0]["recorded_at"]
        ended = cluster[-1]["recorded_at"]
        duration_sec = round((ended - started) / 1000.0)
        if duration_sec >= settings["min_stay_duration_sec"]:
            avg_lat = sum(p["lat"] for p in cluster) / len(cluster)
            avg_lng = sum(p["lng"] for p in cluster) / len(cluster)
            stays.append(
                {
                    "lat": avg_lat,
                    "lng": avg_lng,
                    "started_at": started,
                    "ended_at": ended,
                    "duration_sec": duration_sec,
                    "points_count": len(cluster),
                }
            )

    for pt in valid[1:]:
        if haversine_meters(anchor_lat, anchor_lng, pt["lat"], pt["lng"]) <= settings["stay_radius_m"]:
            cluster.append(pt)
        else:
            flush()
            cluster = [pt]
            anchor_lat = pt["lat"]
            anchor_lng = pt["lng"]
    flush()
    return stays


def compute_route_distance_meters(points: List[Dict[str, Any]]) -> int:
    valid = sorted((p for p in points if p["is_filtered"] == 0), key=lambda x: x["recorded_at"])
    total = 0.0
    for i in range(1, len(valid)):
        seg = haversine_meters(valid[i - 1]["lat"], valid[i - 1]["lng"], valid[i]["lat"], valid[i]["lng"])
        if seg >= 3.0:
            total += seg
    return round(total)
