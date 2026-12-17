import asyncio
import csv
import hmac
import io
import json
import os
import re
import time
import uuid
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any, Dict, List, Optional
from urllib.parse import quote, urlparse

from fastapi import Depends, FastAPI, HTTPException, Request, Response
from fastapi.responses import FileResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from .auth import (
    check_login_rate_limit,
    clear_login_failures,
    clear_session_cookie,
    create_session,
    extract_session_token,
    generate_token,
    get_client_ip,
    get_current_user,
    get_session,
    hash_password,
    hash_token,
    invalidate_session,
    invalidate_user_sessions,
    is_auth_configured,
    record_login_failure,
    require_admin_user,
    require_csrf_header,
    set_session_cookie,
    user_can_access_device,
    verify_password,
)
from .database import (
    create_hot_backup,
    get_connection,
    get_settings,
    init_db,
    run_retention_cleanup,
    update_settings,
    write_audit_log,
)
from .noise_filter import (
    compute_route_distance_meters,
    compute_stays,
    evaluate_point_noise,
    validate_coordinates,
)
from .avatars import (
    DEFAULT_DEVICE_AVATAR,
    DEFAULT_USER_AVATAR,
    normalize_hex_color,
    pick_next_unique_color,
    validate_avatar_value,
)

USERNAME_RE = re.compile(r"^[a-z0-9._-]{3,32}$")


@asynccontextmanager
async def lifespan(_app: FastAPI):
    init_db()
    conn = get_connection()
    try:
        run_retention_cleanup(conn)
    finally:
        conn.close()

    async def periodic_cleanup():
        while True:
            await asyncio.sleep(6 * 3600)
            c = get_connection()
            try:
                run_retention_cleanup(c)
            finally:
                c.close()

    task = asyncio.create_task(periodic_cleanup())
    try:
        yield
    finally:
        task.cancel()


app = FastAPI(title="gpstrack", lifespan=lifespan)


class SetupRequest(BaseModel):
    username: str = "admin"
    display_name: str = "Администратор"
    password: str


class LoginRequest(BaseModel):
    username: str = "admin"
    password: str


class RegisterDeviceRequest(BaseModel):
    registration_token: str
    device_name: str = ""
    device_model: str = ""
    os_version: str = ""
    app_version: str = ""


class LocationItem(BaseModel):
    lat: float
    lng: float
    accuracy: Optional[float] = None
    altitude: Optional[float] = None
    speed: Optional[float] = None
    bearing: Optional[float] = None
    battery: Optional[float] = None
    charging: Optional[bool] = None
    recorded_at: Optional[int] = None


class BatchLocationsRequest(BaseModel):
    locations: List[LocationItem] = Field(max_length=500)


class DeviceUpdateRequest(BaseModel):
    name: Optional[str] = None
    status: Optional[str] = None
    interval_sec: Optional[int] = None
    avatar: Optional[str] = None
    color: Optional[str] = None


class CreateRegistrationLinkRequest(BaseModel):
    device_label: str = "Новое устройство"
    ttl_minutes: int = 30
    interval_sec: int = 30
    server_url: Optional[str] = None


class CreateUserRequest(BaseModel):
    username: str
    display_name: str = ""
    password: str
    role: str = "user"
    avatar: Optional[str] = None
    color: Optional[str] = None
    device_ids: List[str] = Field(default_factory=list)


class UpdateUserRequest(BaseModel):
    display_name: Optional[str] = None
    role: Optional[str] = None
    is_active: Optional[bool] = None
    password: Optional[str] = None
    avatar: Optional[str] = None
    color: Optional[str] = None


class AssignDevicesRequest(BaseModel):
    device_ids: List[str] = Field(default_factory=list)


def get_public_base_url(request: Request) -> str:
    proto = (request.headers.get("x-forwarded-proto") or request.url.scheme or "http").split(",")[0].strip()
    host = (request.headers.get("x-forwarded-host") or request.headers.get("host") or "").split(",")[0].strip()
    if host and not re.match(r"^(localhost|127\.0\.0\.1)(:\d+)?$", host, re.IGNORECASE):
        return f"{proto}://{host}"
    env_url = os.environ.get("APP_URL", "").strip().rstrip("/")
    if env_url and env_url != "MY_APP_URL":
        return env_url
    return f"{proto}://{host or 'localhost:3029'}"


def decorate_device(row: Any, offline_threshold_sec: int) -> Dict[str, Any]:
    now_ms = int(time.time() * 1000)
    last_seen = row["last_seen_at"]
    is_online = (
        row["status"] != "revoked"
        and last_seen is not None
        and (now_ms - last_seen) <= offline_threshold_sec * 1000
    )
    return {
        "id": row["id"],
        "name": row["name"],
        "device_model": row["device_model"],
        "os_version": row["os_version"],
        "app_version": row["app_version"],
        "status": row["status"],
        "interval_sec": row["interval_sec"],
        "avatar": row["avatar"] or DEFAULT_DEVICE_AVATAR,
        "color": row["color"] or "#059669",
        "last_seen_at": last_seen,
        "last_lat": row["last_lat"],
        "last_lng": row["last_lng"],
        "last_accuracy": row["last_accuracy"],
        "last_speed": row["last_speed"],
        "last_battery": row["last_battery"],
        "last_charging": None if row["last_charging"] is None else bool(row["last_charging"]),
        "created_at": row["created_at"],
        "online": is_online,
    }


def require_device(request: Request) -> Dict[str, Any]:
    auth = request.headers.get("authorization", "")
    if not auth.startswith("Bearer "):
        raise HTTPException(status_code=401, detail="Отсутствует токен устройства")
    raw_token = auth[7:].strip()
    if not raw_token:
        raise HTTPException(status_code=401, detail="Пустой токен устройства")

    conn = get_connection()
    try:
        row = conn.execute(
            "SELECT id, name, status, interval_sec FROM devices WHERE token_hash = ?",
            (hash_token(raw_token),),
        ).fetchone()
        if not row:
            write_audit_log(conn, "device", "auth_rejected", "", "Неизвестный токен устройства", get_client_ip(request))
            raise HTTPException(status_code=401, detail="Недействительный токен устройства")
        if row["status"] == "revoked":
            raise HTTPException(status_code=403, detail="Доступ устройства отозван администратором")
        return dict(row)
    finally:
        conn.close()


@app.get("/api/health")
def api_health():
    conn = get_connection()
    try:
        d_cnt = conn.execute("SELECT COUNT(*) AS cnt FROM devices").fetchone()["cnt"]
        l_cnt = conn.execute("SELECT COUNT(*) AS cnt FROM locations").fetchone()["cnt"]
        return {
            "status": "ok",
            "database": "sqlite-wal",
            "devices_count": d_cnt,
            "locations_count": l_cnt,
            "timestamp": int(time.time() * 1000),
        }
    finally:
        conn.close()


@app.get("/api/map-config")
def api_map_config():
    return {
        "provider": "osm",
        "tile_url": "https://tile.openstreetmap.org/{z}/{x}/{y}.png",
        "attribution": "© OpenStreetMap contributors",
    }


DOWNLOADS_DIR = Path(__file__).resolve().parent.parent / "downloads"
APK_FILENAME = "gpstrack.apk"


def _resolve_apk_path() -> Optional[Path]:
    for candidate in (APK_FILENAME, "lightweight-gps-tracker.apk"):
        p = DOWNLOADS_DIR / candidate
        if p.exists() and p.is_file() and p.stat().st_size > 0:
            return p
    return None


@app.get("/api/apk-info")
def api_apk_info():
    apk_path = _resolve_apk_path()
    if not apk_path:
        return {
            "available": False,
            "filename": APK_FILENAME,
            "url": f"/downloads/{APK_FILENAME}",
            "size_bytes": 0,
            "updated_at": None,
        }
    st = apk_path.stat()
    return {
        "available": st.st_size > 0,
        "filename": APK_FILENAME,
        "url": f"/downloads/{APK_FILENAME}",
        "size_bytes": st.st_size,
        "updated_at": int(st.st_mtime * 1000),
    }


@app.api_route("/downloads/gpstrack.apk", methods=["GET", "HEAD"])
@app.api_route("/downloads/lightweight-gps-tracker.apk", methods=["GET", "HEAD"])
def download_apk(request: Request):
    apk_path = _resolve_apk_path()
    if not apk_path:
        raise HTTPException(status_code=404, detail="APK file not found")
    if request.method == "HEAD":
        st = apk_path.stat()
        return Response(
            status_code=200,
            headers={
                "Content-Type": "application/vnd.android.package-archive",
                "Content-Disposition": f'attachment; filename="{APK_FILENAME}"',
                "Content-Length": str(st.st_size),
                "Cache-Control": "no-cache",
            },
        )
    return FileResponse(
        path=str(apk_path),
        media_type="application/vnd.android.package-archive",
        filename=APK_FILENAME,
        headers={"Cache-Control": "no-cache"},
    )


@app.get("/api/auth/status")
def api_auth_status(request: Request, response: Response):
    conn = get_connection()
    try:
        configured = is_auth_configured(conn)
    finally:
        conn.close()
    session = get_session(request)
    if session:
        raw_tok = extract_session_token(request)
        if raw_tok:
            set_session_cookie(request, response, raw_tok)
    return {
        "configured": configured,
        "authenticated": session is not None,
        "user": session[1] if session else None,
        "env_admin_override": len(os.environ.get("TRACKER_ADMIN_PASSWORD", "").strip()) >= 8,
    }


@app.post("/api/auth/setup", status_code=201)
def api_auth_setup(body: SetupRequest, request: Request, response: Response):
    require_csrf_header(request)
    username = body.username.strip().lower() or "admin"
    display_name = body.display_name.strip()[:64] or "Администратор"
    if not USERNAME_RE.match(username):
        raise HTTPException(status_code=400, detail="Логин: 3-32 символа (a-z, 0-9, ., _, -)")
    if len(body.password) < 8:
        raise HTTPException(status_code=400, detail="Пароль должен содержать минимум 8 символов")

    conn = get_connection()
    try:
        if is_auth_configured(conn):
            raise HTTPException(status_code=409, detail="Администратор уже настроен")
        user_id = f"usr_{uuid.uuid4().hex[:8]}"
        now_ms = int(time.time() * 1000)
        color = "#059669"
        avatar = DEFAULT_USER_AVATAR
        with conn:
            conn.execute(
                """INSERT INTO users (id, username, display_name, role, avatar, color, password_hash, is_active, created_at, last_login_at)
                   VALUES (?, ?, ?, 'admin', ?, ?, ?, 1, ?, ?)""",
                (user_id, username, display_name, avatar, color, hash_password(body.password), now_ms, now_ms),
            )
        write_audit_log(conn, username, "admin_setup", user_id, "Первичная настройка администратора", get_client_ip(request))
    finally:
        conn.close()

    session_user = {
        "id": user_id,
        "username": username,
        "display_name": display_name,
        "role": "admin",
        "avatar": avatar,
        "color": color,
    }
    token, expires_at = create_session(session_user)
    set_session_cookie(request, response, token)
    return {"token": token, "expires_at": expires_at, "user": session_user}


@app.post("/api/auth/login")
def api_auth_login(body: LoginRequest, request: Request, response: Response):
    require_csrf_header(request)
    ip = get_client_ip(request)
    allowed, retry = check_login_rate_limit(ip)
    if not allowed:
        raise HTTPException(status_code=429, detail=f"Слишком много попыток входа. Повторите через {retry} сек.")

    username = body.username.strip().lower() or "admin"
    env_pw = os.environ.get("TRACKER_ADMIN_PASSWORD", "").strip()
    env_user = os.environ.get("TRACKER_ADMIN_USERNAME", "admin").strip().lower() or "admin"

    conn = get_connection()
    try:
        if not is_auth_configured(conn):
            raise HTTPException(status_code=400, detail="Система ещё не настроена")

        if len(env_pw) >= 8 and username == env_user and hmac.compare_digest(body.password.encode(), env_pw.encode()):
            clear_login_failures(ip)
            session_user = {
                "id": "usr_env_admin",
                "username": env_user,
                "display_name": "Администратор",
                "role": "admin",
                "avatar": DEFAULT_USER_AVATAR,
                "color": "#059669",
            }
            token, expires_at = create_session(session_user)
            set_session_cookie(request, response, token)
            write_audit_log(conn, env_user, "login", "env_admin", "Успешный вход", ip)
            return {"token": token, "expires_at": expires_at, "user": session_user}

        row = conn.execute("SELECT * FROM users WHERE username = ?", (username,)).fetchone()
        if not row or not verify_password(body.password, row["password_hash"]):
            record_login_failure(ip)
            write_audit_log(conn, username, "login_failed", username, "Неверный логин или пароль", ip)
            raise HTTPException(status_code=401, detail="Неверный логин или пароль")

        if row["is_active"] != 1:
            raise HTTPException(status_code=403, detail="Учётная запись заблокирована администратором")

        clear_login_failures(ip)
        now_ms = int(time.time() * 1000)
        with conn:
            conn.execute("UPDATE users SET last_login_at = ? WHERE id = ?", (now_ms, row["id"]))
        session_user = {
            "id": row["id"],
            "username": row["username"],
            "display_name": row["display_name"],
            "role": row["role"],
            "avatar": row["avatar"] or DEFAULT_USER_AVATAR,
            "color": row["color"] or "#059669",
        }
        token, expires_at = create_session(session_user)
        set_session_cookie(request, response, token)
        write_audit_log(conn, row["username"], "login", row["id"], f"Роль: {row['role']}", ip)
        return {"token": token, "expires_at": expires_at, "user": session_user}
    finally:
        conn.close()


@app.post("/api/auth/logout")
def api_auth_logout(request: Request, response: Response):
    require_csrf_header(request)
    session = get_session(request)
    if session:
        invalidate_session(session[0])
    clear_session_cookie(request, response)
    return {"ok": True}


@app.post("/api/register", status_code=201)
def api_register(body: RegisterDeviceRequest, request: Request):
    reg_token = body.registration_token.strip()
    if len(reg_token) < 16:
        raise HTTPException(status_code=400, detail="Некорректный токен регистрации")

    conn = get_connection()
    now_ms = int(time.time() * 1000)
    device_id = f"dev_{uuid.uuid4().hex[:12]}"
    device_token = generate_token(32)
    token_hash = hash_token(reg_token)

    try:
        conn.execute("BEGIN IMMEDIATE")
        row = conn.execute("SELECT * FROM registration_tokens WHERE token_hash = ?", (token_hash,)).fetchone()
        if not row:
            conn.rollback()
            raise HTTPException(status_code=404, detail="Токен регистрации не найден")
        if row["used_at"] is not None:
            conn.rollback()
            raise HTTPException(status_code=409, detail="Токен регистрации уже использован")
        if row["expires_at"] <= now_ms:
            conn.rollback()
            raise HTTPException(status_code=410, detail="Срок действия QR-кода истёк")

        device_name = body.device_name.strip()[:64] or row["device_label"] or "Android-устройство"
        interval_sec = row["default_interval_sec"] or 30
        used_colors = [r["color"] for r in conn.execute("SELECT color FROM devices").fetchall()]
        assigned_color = pick_next_unique_color(used_colors)

        conn.execute(
            """INSERT INTO devices (id, name, device_model, os_version, app_version, token_hash, status, interval_sec, avatar, color, created_at)
               VALUES (?, ?, ?, ?, ?, ?, 'active', ?, ?, ?, ?)""",
            (
                device_id,
                device_name,
                body.device_model.strip()[:80],
                body.os_version.strip()[:32],
                body.app_version.strip()[:32],
                hash_token(device_token),
                interval_sec,
                DEFAULT_DEVICE_AVATAR,
                assigned_color,
                now_ms,
            ),
        )
        cur = conn.execute(
            "UPDATE registration_tokens SET used_at = ?, used_by_device_id = ? WHERE id = ? AND used_at IS NULL",
            (now_ms, device_id, row["id"]),
        )
        if cur.rowcount != 1:
            conn.rollback()
            raise HTTPException(status_code=409, detail="Токен регистрации уже использован")
        conn.commit()
        write_audit_log(conn, "device_register", "register_device", device_id, device_name, get_client_ip(request))
        return {
            "device_id": device_id,
            "device_name": device_name,
            "device_token": device_token,
            "interval_sec": interval_sec,
        }
    except HTTPException:
        raise
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


@app.get("/api/device/config")
def api_device_config(dev: Dict[str, Any] = Depends(require_device)):
    return {
        "device_id": dev["id"],
        "device_name": dev["name"],
        "status": dev["status"],
        "interval_sec": dev["interval_sec"],
    }


def _ingest_points(conn, device_id: str, points: List[LocationItem]) -> Dict[str, int]:
    settings = get_settings(conn)
    now_ms = int(time.time() * 1000)
    prev_row = conn.execute(
        "SELECT lat, lng, recorded_at FROM locations WHERE device_id = ? AND is_filtered = 0 ORDER BY recorded_at DESC LIMIT 1",
        (device_id,),
    ).fetchone()
    prev_valid = dict(prev_row) if prev_row else None

    sorted_pts = sorted(points, key=lambda p: p.recorded_at or now_ms)
    accepted = filtered = rejected = 0
    latest_valid = None

    with conn:
        for pt in sorted_pts:
            if validate_coordinates(pt.lat, pt.lng):
                rejected += 1
                continue
            rec_at = pt.recorded_at if pt.recorded_at and pt.recorded_at > 946684800000 else now_ms
            rec_at = min(rec_at, now_ms + 300000)
            is_filt, reason = evaluate_point_noise(pt.lat, pt.lng, pt.accuracy, rec_at, prev_valid, settings)
            bat = None if pt.battery is None else max(0, min(100, round(pt.battery)))
            chg = None if pt.charging is None else (1 if pt.charging else 0)

            conn.execute(
                """INSERT INTO locations (device_id, lat, lng, accuracy, altitude, speed, bearing, battery, charging, recorded_at, received_at, is_filtered, filter_reason)
                   VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
                (device_id, pt.lat, pt.lng, pt.accuracy, pt.altitude, pt.speed, pt.bearing, bat, chg, rec_at, now_ms, 1 if is_filt else 0, reason),
            )
            accepted += 1
            if is_filt:
                filtered += 1
            else:
                prev_valid = {"lat": pt.lat, "lng": pt.lng, "recorded_at": rec_at}
                if not latest_valid or rec_at >= latest_valid["recorded_at"]:
                    latest_valid = {
                        "lat": pt.lat,
                        "lng": pt.lng,
                        "accuracy": pt.accuracy,
                        "speed": pt.speed,
                        "battery": bat,
                        "charging": chg,
                        "recorded_at": rec_at,
                    }

        if latest_valid:
            conn.execute(
                """UPDATE devices
                   SET last_seen_at = ?, last_lat = ?, last_lng = ?, last_accuracy = ?, last_speed = ?,
                       last_battery = COALESCE(?, last_battery), last_charging = COALESCE(?, last_charging)
                   WHERE id = ? AND (last_seen_at IS NULL OR last_seen_at <= ?)""",
                (
                    latest_valid["recorded_at"],
                    latest_valid["lat"],
                    latest_valid["lng"],
                    latest_valid["accuracy"],
                    latest_valid["speed"],
                    latest_valid["battery"],
                    latest_valid["charging"],
                    device_id,
                    latest_valid["recorded_at"],
                ),
            )

    return {"accepted": accepted, "filtered": filtered, "rejected": rejected}


@app.post("/api/location")
def api_post_location(point: LocationItem, response: Response, dev: Dict[str, Any] = Depends(require_device)):
    if dev["status"] == "paused":
        response.status_code = 202
        return {"accepted": 0, "filtered": 0, "rejected": 0, "status": "paused", "interval_sec": dev["interval_sec"]}
    conn = get_connection()
    try:
        res = _ingest_points(conn, dev["id"], [point])
        return {**res, "status": dev["status"], "interval_sec": dev["interval_sec"]}
    finally:
        conn.close()


@app.post("/api/locations/batch")
def api_post_batch(body: BatchLocationsRequest, response: Response, dev: Dict[str, Any] = Depends(require_device)):
    if dev["status"] == "paused":
        response.status_code = 202
        return {"accepted": 0, "filtered": 0, "rejected": 0, "status": "paused", "interval_sec": dev["interval_sec"]}
    conn = get_connection()
    try:
        res = _ingest_points(conn, dev["id"], body.locations)
        return {**res, "status": dev["status"], "interval_sec": dev["interval_sec"]}
    finally:
        conn.close()


@app.get("/api/devices")
def api_get_devices(user: Dict[str, str] = Depends(get_current_user)):
    conn = get_connection()
    try:
        settings = get_settings(conn)
        if user["role"] == "admin":
            rows = conn.execute("SELECT * FROM devices ORDER BY created_at DESC").fetchall()
        else:
            rows = conn.execute(
                """SELECT d.* FROM devices d
                   INNER JOIN user_devices ud ON ud.device_id = d.id
                   WHERE ud.user_id = ?
                   ORDER BY d.created_at DESC""",
                (user["id"],),
            ).fetchall()
        return {"devices": [decorate_device(r, settings["offline_threshold_sec"]) for r in rows]}
    finally:
        conn.close()


@app.get("/api/devices/{device_id}/history")
def api_device_history(
    device_id: str,
    from_ms: Optional[int] = None,
    to_ms: Optional[int] = None,
    include_filtered: str = "0",
    request: Request = None,
    user: Dict[str, str] = Depends(get_current_user),
):
    conn = get_connection()
    try:
        if not user_can_access_device(conn, user, device_id):
            raise HTTPException(status_code=403, detail="Нет доступа к выбранному устройству")
        dev = conn.execute("SELECT * FROM devices WHERE id = ?", (device_id,)).fetchone()
        if not dev:
            raise HTTPException(status_code=404, detail="Устройство не найдено")

        now_ms = int(time.time() * 1000)
        q_from = request.query_params.get("from") if request else None
        q_to = request.query_params.get("to") if request else None
        start_ms = int(q_from) if q_from else (from_ms or now_ms - 86400 * 1000)
        end_ms = int(q_to) if q_to else (to_ms or now_ms)
        show_filt = include_filtered in ("1", "true")

        rows = conn.execute(
            """SELECT id, device_id, lat, lng, accuracy, altitude, speed, bearing, battery, charging,
                      recorded_at, received_at, is_filtered, filter_reason
               FROM locations
               WHERE device_id = ? AND recorded_at >= ? AND recorded_at <= ?
               ORDER BY recorded_at ASC LIMIT 10000""",
            (device_id, start_ms, end_ms),
        ).fetchall()
        points = [dict(r) for r in rows]
        settings = get_settings(conn)
        stays = compute_stays(points, settings)
        distance = compute_route_distance_meters(points)
        filt_cnt = sum(1 for p in points if p["is_filtered"] == 1)
        visible = points if show_filt else [p for p in points if p["is_filtered"] == 0]

        return {
            "device": decorate_device(dev, settings["offline_threshold_sec"]),
            "points": visible,
            "stays": stays,
            "stats": {
                "total_points": len(points),
                "valid_points": len(points) - filt_cnt,
                "filtered_points": filt_cnt,
                "distance_meters": distance,
                "stays_count": len(stays),
            },
        }
    finally:
        conn.close()


@app.get("/api/devices/{device_id}/export.csv")
def api_export_csv(device_id: str, request: Request, user: Dict[str, str] = Depends(get_current_user)):
    conn = get_connection()
    try:
        if not user_can_access_device(conn, user, device_id):
            raise HTTPException(status_code=403, detail="Нет доступа к выбранному устройству")
        now_ms = int(time.time() * 1000)
        start_ms = int(request.query_params.get("from") or (now_ms - 86400 * 1000))
        end_ms = int(request.query_params.get("to") or now_ms)
        rows = conn.execute(
            """SELECT recorded_at, lat, lng, accuracy, altitude, speed, bearing, battery, charging, is_filtered, filter_reason
               FROM locations WHERE device_id = ? AND recorded_at >= ? AND recorded_at <= ?
               ORDER BY recorded_at ASC LIMIT 25000""",
            (device_id, start_ms, end_ms),
        ).fetchall()
        buf = io.StringIO()
        writer = csv.writer(buf)
        writer.writerow(["recorded_at_ms", "lat", "lng", "accuracy", "altitude", "speed", "bearing", "battery", "charging", "is_filtered", "filter_reason"])
        for r in rows:
            writer.writerow([r["recorded_at"], r["lat"], r["lng"], r["accuracy"], r["altitude"], r["speed"], r["bearing"], r["battery"], r["charging"], r["is_filtered"], r["filter_reason"]])
        return Response(
            content=buf.getvalue(),
            media_type="text/csv; charset=utf-8",
            headers={"Content-Disposition": f'attachment; filename="track-{device_id}.csv"'},
        )
    finally:
        conn.close()


@app.patch("/api/devices/{device_id}")
def api_update_device(device_id: str, body: DeviceUpdateRequest, request: Request, admin: Dict[str, str] = Depends(require_admin_user)):
    conn = get_connection()
    try:
        if not conn.execute("SELECT id FROM devices WHERE id = ?", (device_id,)).fetchone():
            raise HTTPException(status_code=404, detail="Устройство не найдено")
        updates = []
        params: List[Any] = []
        if body.name and body.name.strip():
            updates.append("name = ?")
            params.append(body.name.strip()[:64])
        if body.status in ("active", "paused"):
            updates.append("status = ?")
            params.append(body.status)
        if body.interval_sec is not None:
            updates.append("interval_sec = ?")
            params.append(max(5, min(3600, int(body.interval_sec))))
        if body.avatar is not None:
            ok, av_val = validate_avatar_value(body.avatar)
            if not ok:
                raise HTTPException(status_code=400, detail=av_val)
            updates.append("avatar = ?")
            params.append(av_val)
        if body.color is not None:
            norm_color = normalize_hex_color(body.color)
            if not norm_color:
                raise HTTPException(status_code=400, detail="Некорректный формат цвета (ожидается #rrggbb)")
            conflict = conn.execute(
                "SELECT id, name FROM devices WHERE LOWER(color) = ? AND id != ?",
                (norm_color, device_id),
            ).fetchone()
            if conflict:
                raise HTTPException(
                    status_code=409,
                    detail=f"Этот цвет уже используется устройством «{conflict['name']}»",
                )
            updates.append("color = ?")
            params.append(norm_color)
        if not updates:
            raise HTTPException(status_code=400, detail="Нет параметров для обновления")
        params.append(device_id)
        with conn:
            conn.execute(f"UPDATE devices SET {', '.join(updates)} WHERE id = ?", params)
        write_audit_log(conn, admin["username"], "update_device", device_id, ", ".join(updates), get_client_ip(request))
        row = conn.execute("SELECT * FROM devices WHERE id = ?", (device_id,)).fetchone()
        settings = get_settings(conn)
        return {"device": decorate_device(row, settings["offline_threshold_sec"])}
    finally:
        conn.close()


@app.post("/api/devices/{device_id}/revoke")
def api_revoke_device(device_id: str, request: Request, admin: Dict[str, str] = Depends(require_admin_user)):
    conn = get_connection()
    try:
        with conn:
            cur = conn.execute("UPDATE devices SET status = 'revoked' WHERE id = ?", (device_id,))
            if cur.rowcount == 0:
                raise HTTPException(status_code=404, detail="Устройство не найдено")
        write_audit_log(conn, admin["username"], "revoke_device", device_id, "Токен отозван", get_client_ip(request))
        return {"ok": True}
    finally:
        conn.close()


@app.delete("/api/devices/{device_id}")
def api_delete_device(device_id: str, request: Request, admin: Dict[str, str] = Depends(require_admin_user)):
    conn = get_connection()
    try:
        with conn:
            cur = conn.execute("DELETE FROM devices WHERE id = ?", (device_id,))
            if cur.rowcount == 0:
                raise HTTPException(status_code=404, detail="Устройство не найдено")
        write_audit_log(conn, admin["username"], "delete_device", device_id, "Удалено", get_client_ip(request))
        return {"ok": True}
    finally:
        conn.close()


@app.post("/api/admin/registration-link", status_code=201)
def api_create_reg_link(body: CreateRegistrationLinkRequest, request: Request, admin: Dict[str, str] = Depends(require_admin_user)):
    conn = get_connection()
    try:
        settings = get_settings(conn)
        label = body.device_label.strip()[:64] or "Новое устройство"
        ttl_min = max(5, min(1440, body.ttl_minutes))
        interval = max(5, min(3600, body.interval_sec or settings["default_interval_sec"]))
        link_id = f"reg_{uuid.uuid4().hex[:10]}"
        raw_token = generate_token(24)
        now_ms = int(time.time() * 1000)
        expires_at = now_ms + ttl_min * 60 * 1000
        with conn:
            conn.execute(
                """INSERT INTO registration_tokens (id, token_hash, device_label, default_interval_sec, created_by_user_id, created_at, expires_at)
                   VALUES (?, ?, ?, ?, ?, ?, ?)""",
                (link_id, hash_token(raw_token), label, interval, admin["id"], now_ms, expires_at),
            )
        server_url = get_public_base_url(request)
        if body.server_url and body.server_url.strip():
            candidate = body.server_url.strip().rstrip("/")
            parsed = urlparse(candidate)
            if parsed.scheme not in ("http", "https") or not parsed.netloc:
                raise HTTPException(status_code=400, detail="Некорректный URL сервера (укажите http:// или https://)")
            server_url = f"{parsed.scheme}://{parsed.netloc}{parsed.path.rstrip('/')}"
        reg_uri = f"gpstracker://register?server={quote(server_url, safe='')}&token={quote(raw_token, safe='')}&label={quote(label, safe='')}&interval={interval}"
        write_audit_log(conn, admin["username"], "create_qr_link", link_id, label, get_client_ip(request))
        return {
            "id": link_id,
            "device_label": label,
            "default_interval_sec": interval,
            "token": raw_token,
            "server_url": server_url,
            "registration_uri": reg_uri,
            "web_url": f"{server_url}/?register={quote(raw_token, safe='')}",
            "created_at": now_ms,
            "expires_at": expires_at,
        }
    finally:
        conn.close()


@app.get("/api/admin/registration-links")
def api_get_reg_links(_admin: Dict[str, str] = Depends(require_admin_user)):
    conn = get_connection()
    try:
        rows = conn.execute(
            "SELECT id, device_label, default_interval_sec, created_at, expires_at, used_at, used_by_device_id FROM registration_tokens ORDER BY created_at DESC LIMIT 30"
        ).fetchall()
        return {"links": [dict(r) for r in rows]}
    finally:
        conn.close()


@app.delete("/api/admin/registration-links/{link_id}")
def api_delete_reg_link(link_id: str, _admin: Dict[str, str] = Depends(require_admin_user)):
    conn = get_connection()
    try:
        with conn:
            cur = conn.execute("DELETE FROM registration_tokens WHERE id = ?", (link_id,))
            if cur.rowcount == 0:
                raise HTTPException(status_code=404, detail="Ссылка не найдена")
        return {"ok": True}
    finally:
        conn.close()


@app.get("/api/admin/users")
def api_get_users(_admin: Dict[str, str] = Depends(require_admin_user)):
    conn = get_connection()
    try:
        users = conn.execute(
            "SELECT id, username, display_name, role, avatar, color, is_active, created_at, last_login_at FROM users ORDER BY role ASC, created_at ASC"
        ).fetchall()
        assigns = conn.execute("SELECT user_id, device_id FROM user_devices").fetchall()
        mapping: Dict[str, List[str]] = {}
        for a in assigns:
            mapping.setdefault(a["user_id"], []).append(a["device_id"])
        return {
            "users": [
                {
                    **dict(u),
                    "avatar": u["avatar"] or DEFAULT_USER_AVATAR,
                    "color": u["color"] or "#059669",
                    "is_active": bool(u["is_active"]),
                    "device_ids": mapping.get(u["id"], []),
                }
                for u in users
            ]
        }
    finally:
        conn.close()


@app.post("/api/admin/users", status_code=201)
def api_create_user(body: CreateUserRequest, request: Request, admin: Dict[str, str] = Depends(require_admin_user)):
    username = body.username.strip().lower()
    if not USERNAME_RE.match(username):
        raise HTTPException(status_code=400, detail="Логин: 3-32 символа (a-z, 0-9, ., _, -)")
    if len(body.password) < 8:
        raise HTTPException(status_code=400, detail="Пароль должен содержать минимум 8 символов")
    role = "admin" if body.role == "admin" else "user"
    display_name = body.display_name.strip()[:64] or username

    avatar = DEFAULT_USER_AVATAR
    if body.avatar is not None:
        ok, av_val = validate_avatar_value(body.avatar)
        if not ok:
            raise HTTPException(status_code=400, detail=av_val)
        avatar = av_val

    conn = get_connection()
    try:
        if conn.execute("SELECT id FROM users WHERE username = ?", (username,)).fetchone():
            raise HTTPException(status_code=409, detail="Пользователь с таким логином уже существует")
        used_colors = [r["color"] for r in conn.execute("SELECT color FROM users").fetchall()]
        if body.color is not None:
            norm_color = normalize_hex_color(body.color)
            if not norm_color:
                raise HTTPException(status_code=400, detail="Некорректный формат цвета (ожидается #rrggbb)")
            if norm_color in {normalize_hex_color(c) for c in used_colors}:
                raise HTTPException(status_code=409, detail="Этот цвет уже занят другим пользователем")
            assigned_color = norm_color
        else:
            assigned_color = pick_next_unique_color(used_colors)

        user_id = f"usr_{uuid.uuid4().hex[:8]}"
        now_ms = int(time.time() * 1000)
        with conn:
            conn.execute(
                """INSERT INTO users (id, username, display_name, role, avatar, color, password_hash, is_active, created_at)
                   VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?)""",
                (user_id, username, display_name, role, avatar, assigned_color, hash_password(body.password), now_ms),
            )
            if role == "user":
                for dev_id in set(body.device_ids):
                    if conn.execute("SELECT id FROM devices WHERE id = ?", (dev_id,)).fetchone():
                        conn.execute(
                            "INSERT OR IGNORE INTO user_devices (user_id, device_id, assigned_at) VALUES (?, ?, ?)",
                            (user_id, dev_id, now_ms),
                        )
        assigned = [r["device_id"] for r in conn.execute("SELECT device_id FROM user_devices WHERE user_id = ?", (user_id,)).fetchall()]
        write_audit_log(conn, admin["username"], "create_user", user_id, f"{username} ({role})", get_client_ip(request))
        return {
            "user": {
                "id": user_id,
                "username": username,
                "display_name": display_name,
                "role": role,
                "avatar": avatar,
                "color": assigned_color,
                "is_active": True,
                "created_at": now_ms,
                "last_login_at": None,
                "device_ids": assigned,
            }
        }
    finally:
        conn.close()


@app.patch("/api/admin/users/{user_id}")
def api_update_user(user_id: str, body: UpdateUserRequest, request: Request, admin: Dict[str, str] = Depends(require_admin_user)):
    conn = get_connection()
    try:
        target = conn.execute("SELECT * FROM users WHERE id = ?", (user_id,)).fetchone()
        if not target:
            raise HTTPException(status_code=404, detail="Пользователь не найден")
        updates = []
        params: List[Any] = []
        if body.display_name and body.display_name.strip():
            updates.append("display_name = ?")
            params.append(body.display_name.strip()[:64])
        if body.role in ("admin", "user"):
            if user_id == admin["id"] and body.role != "admin":
                raise HTTPException(status_code=400, detail="Нельзя понизить собственную роль")
            updates.append("role = ?")
            params.append(body.role)
        if body.is_active is not None:
            if user_id == admin["id"] and not body.is_active:
                raise HTTPException(status_code=400, detail="Нельзя заблокировать собственную учётную запись")
            updates.append("is_active = ?")
            params.append(1 if body.is_active else 0)
            if not body.is_active:
                invalidate_user_sessions(user_id)
        if body.password:
            if len(body.password) < 8:
                raise HTTPException(status_code=400, detail="Новый пароль должен содержать минимум 8 символов")
            updates.append("password_hash = ?")
            params.append(hash_password(body.password))
        if body.avatar is not None:
            ok, av_val = validate_avatar_value(body.avatar)
            if not ok:
                raise HTTPException(status_code=400, detail=av_val)
            updates.append("avatar = ?")
            params.append(av_val)
        if body.color is not None:
            norm_color = normalize_hex_color(body.color)
            if not norm_color:
                raise HTTPException(status_code=400, detail="Некорректный формат цвета (ожидается #rrggbb)")
            conflict = conn.execute(
                "SELECT id, display_name FROM users WHERE LOWER(color) = ? AND id != ?",
                (norm_color, user_id),
            ).fetchone()
            if conflict:
                raise HTTPException(
                    status_code=409,
                    detail=f"Этот цвет уже занят пользователем «{conflict['display_name']}»",
                )
            updates.append("color = ?")
            params.append(norm_color)
        if not updates:
            raise HTTPException(status_code=400, detail="Нет изменений")
        params.append(user_id)
        with conn:
            conn.execute(f"UPDATE users SET {', '.join(updates)} WHERE id = ?", params)
        write_audit_log(conn, admin["username"], "update_user", user_id, target["username"], get_client_ip(request))
        row = conn.execute("SELECT id, username, display_name, role, avatar, color, is_active, created_at, last_login_at FROM users WHERE id = ?", (user_id,)).fetchone()
        assigned = [r["device_id"] for r in conn.execute("SELECT device_id FROM user_devices WHERE user_id = ?", (user_id,)).fetchall()]
        return {
            "user": {
                **dict(row),
                "avatar": row["avatar"] or DEFAULT_USER_AVATAR,
                "color": row["color"] or "#059669",
                "is_active": bool(row["is_active"]),
                "device_ids": assigned,
            }
        }
    finally:
        conn.close()


@app.put("/api/admin/users/{user_id}/devices")
def api_assign_devices(user_id: str, body: AssignDevicesRequest, request: Request, admin: Dict[str, str] = Depends(require_admin_user)):
    conn = get_connection()
    try:
        target = conn.execute("SELECT id, username FROM users WHERE id = ?", (user_id,)).fetchone()
        if not target:
            raise HTTPException(status_code=404, detail="Пользователь не найден")
        now_ms = int(time.time() * 1000)
        valid_ids: List[str] = []
        with conn:
            conn.execute("DELETE FROM user_devices WHERE user_id = ?", (user_id,))
            for dev_id in set(body.device_ids):
                if conn.execute("SELECT id FROM devices WHERE id = ?", (dev_id,)).fetchone():
                    conn.execute(
                        "INSERT INTO user_devices (user_id, device_id, assigned_at) VALUES (?, ?, ?)",
                        (user_id, dev_id, now_ms),
                    )
                    valid_ids.append(dev_id)
        write_audit_log(conn, admin["username"], "assign_user_devices", user_id, f"{target['username']}: {len(valid_ids)}", get_client_ip(request))
        return {"user_id": user_id, "device_ids": valid_ids}
    finally:
        conn.close()


@app.delete("/api/admin/users/{user_id}")
def api_delete_user(user_id: str, request: Request, admin: Dict[str, str] = Depends(require_admin_user)):
    if user_id == admin["id"]:
        raise HTTPException(status_code=400, detail="Нельзя удалить собственную учётную запись")
    conn = get_connection()
    try:
        target = conn.execute("SELECT id, username, role FROM users WHERE id = ?", (user_id,)).fetchone()
        if not target:
            raise HTTPException(status_code=404, detail="Пользователь не найден")
        if target["role"] == "admin":
            cnt = conn.execute("SELECT COUNT(*) AS cnt FROM users WHERE role = 'admin' AND is_active = 1").fetchone()["cnt"]
            if cnt <= 1:
                raise HTTPException(status_code=400, detail="Нельзя удалить единственного администратора")
        invalidate_user_sessions(user_id)
        with conn:
            conn.execute("DELETE FROM users WHERE id = ?", (user_id,))
        write_audit_log(conn, admin["username"], "delete_user", user_id, target["username"], get_client_ip(request))
        return {"ok": True}
    finally:
        conn.close()


@app.get("/api/admin/settings")
def api_get_settings(_admin: Dict[str, str] = Depends(require_admin_user)):
    conn = get_connection()
    try:
        return {"settings": get_settings(conn)}
    finally:
        conn.close()


@app.put("/api/admin/settings")
def api_put_settings(body: Dict[str, Any], request: Request, admin: Dict[str, str] = Depends(require_admin_user)):
    conn = get_connection()
    try:
        nxt = update_settings(conn, body)
        write_audit_log(conn, admin["username"], "update_settings", "system", json.dumps(nxt), get_client_ip(request))
        return {"settings": nxt}
    finally:
        conn.close()


@app.post("/api/admin/cleanup")
def api_cleanup(request: Request, admin: Dict[str, str] = Depends(require_admin_user)):
    conn = get_connection()
    try:
        res = run_retention_cleanup(conn)
        write_audit_log(conn, admin["username"], "retention_cleanup", "locations", json.dumps(res), get_client_ip(request))
        return res
    finally:
        conn.close()


@app.get("/api/admin/backup")
def api_backup(request: Request, admin: Dict[str, str] = Depends(require_admin_user)):
    conn = get_connection()
    target = Path("/app/backups") / f"tracker-backup-{int(time.time())}.db"
    try:
        create_hot_backup(conn, target)
        write_audit_log(conn, admin["username"], "download_backup", "sqlite", target.name, get_client_ip(request))

        def iterfile():
            try:
                with open(target, "rb") as f:
                    while chunk := f.read(65536):
                        yield chunk
            finally:
                if target.exists():
                    target.unlink()

        return StreamingResponse(
            iterfile(),
            media_type="application/octet-stream",
            headers={"Content-Disposition": 'attachment; filename="gps-tracker-backup.db"'},
        )
    finally:
        conn.close()


@app.get("/api/admin/audit-log")
def api_audit_log(_admin: Dict[str, str] = Depends(require_admin_user)):
    conn = get_connection()
    try:
        rows = conn.execute(
            "SELECT id, actor, action, target, details, ip, created_at FROM audit_log ORDER BY created_at DESC LIMIT 100"
        ).fetchall()
        return {"entries": [dict(r) for r in rows]}
    finally:
        conn.close()


frontend_dir = Path(__file__).resolve().parent.parent / "frontend"
if frontend_dir.exists():
    app.mount("/", StaticFiles(directory=str(frontend_dir), html=True), name="frontend")
