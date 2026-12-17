import hashlib
import hmac
import json
import os
import secrets
import sqlite3
import time
from typing import Dict, Optional, Tuple
from urllib.parse import quote, unquote

from fastapi import Depends, HTTPException, Request, Response

SESSION_COOKIE_NAME = "gps_session"
SESSION_TTL_MS = 90 * 24 * 60 * 60 * 1000
SESSION_TTL_SEC = SESSION_TTL_MS // 1000
_login_buckets: Dict[str, Dict[str, float]] = {}


def hash_token(raw_token: str) -> str:
    return hashlib.sha256(raw_token.encode("utf-8")).hexdigest()


def generate_token(num_bytes: int = 32) -> str:
    return secrets.token_urlsafe(num_bytes)


def hash_password(password: str) -> str:
    salt = os.urandom(16)
    derived = hashlib.scrypt(password.encode("utf-8"), salt=salt, n=16384, r=8, p=1, dklen=64)
    return f"{salt.hex()}:{derived.hex()}"


def verify_password(password: str, stored_hash: str) -> bool:
    parts = stored_hash.split(":")
    if len(parts) != 2:
        return False
    try:
        salt = bytes.fromhex(parts[0])
        expected = bytes.fromhex(parts[1])
        derived = hashlib.scrypt(password.encode("utf-8"), salt=salt, n=16384, r=8, p=1, dklen=64)
        return hmac.compare_digest(expected, derived)
    except Exception:
        return False


def get_client_ip(request: Request) -> str:
    forwarded = request.headers.get("x-forwarded-for", "")
    if forwarded:
        return forwarded.split(",")[0].strip()[:64]
    return (request.client.host if request.client else "unknown")[:64]


def is_auth_configured(conn: sqlite3.Connection) -> bool:
    if len(os.environ.get("TRACKER_ADMIN_PASSWORD", "").strip()) >= 8:
        return True
    row = conn.execute(
        "SELECT COUNT(*) AS cnt FROM users WHERE role = 'admin' AND is_active = 1"
    ).fetchone()
    return bool(row and row["cnt"] > 0)


def _is_request_https(request: Request) -> bool:
    forwarded_proto = (request.headers.get("x-forwarded-proto") or "").split(",")[0].strip().lower()
    if forwarded_proto == "https":
        return True
    if request.url.scheme.lower() == "https":
        return True
    origin = (request.headers.get("origin") or "").lower()
    return origin.startswith("https://")


def set_session_cookie(request: Request, response: Response, raw_token: str) -> None:
    parts = [
        f"{SESSION_COOKIE_NAME}={quote(raw_token, safe='')}",
        "Path=/",
        f"Max-Age={SESSION_TTL_SEC}",
        "HttpOnly",
    ]
    if _is_request_https(request):
        parts.extend(["Secure", "SameSite=None", "Partitioned"])
    else:
        parts.append("SameSite=Lax")
    response.headers.append("Set-Cookie", "; ".join(parts))


def clear_session_cookie(request: Request, response: Response) -> None:
    parts = [
        f"{SESSION_COOKIE_NAME}=",
        "Path=/",
        "Max-Age=0",
        "HttpOnly",
    ]
    if _is_request_https(request):
        parts.extend(["Secure", "SameSite=None", "Partitioned"])
    else:
        parts.append("SameSite=Lax")
    response.headers.append("Set-Cookie", "; ".join(parts))


def extract_session_token(request: Request) -> Optional[str]:
    auth = request.headers.get("authorization", "")
    if auth.startswith("Bearer "):
        bearer = auth[7:].strip()
        if bearer:
            return bearer
    raw_cookie = request.cookies.get(SESSION_COOKIE_NAME)
    if raw_cookie and raw_cookie.strip():
        return unquote(raw_cookie.strip())
    return None


def create_session(user: Dict[str, str]) -> Tuple[str, int]:
    from .database import get_connection

    now_ms = int(time.time() * 1000)
    raw_token = generate_token(32)
    expires_at = now_ms + SESSION_TTL_MS
    conn = get_connection()
    try:
        with conn:
            conn.execute("DELETE FROM sessions WHERE expires_at <= ?", (now_ms,))
            conn.execute(
                "INSERT INTO sessions (token_hash, user_id, user_json, created_at, expires_at) VALUES (?, ?, ?, ?, ?)",
                (hash_token(raw_token), user["id"], json.dumps(dict(user)), now_ms, expires_at),
            )
    finally:
        conn.close()
    return raw_token, expires_at


def get_session(request: Request) -> Optional[Tuple[str, Dict[str, str], int]]:
    from .database import get_connection

    raw_token = extract_session_token(request)
    if not raw_token:
        return None
    token_hash = hash_token(raw_token)
    now_ms = int(time.time() * 1000)

    conn = get_connection()
    try:
        rec = conn.execute(
            "SELECT token_hash, user_id, user_json, expires_at FROM sessions WHERE token_hash = ?",
            (token_hash,),
        ).fetchone()
        if not rec:
            return None
        if rec["expires_at"] <= now_ms:
            with conn:
                conn.execute("DELETE FROM sessions WHERE token_hash = ?", (token_hash,))
            return None

        try:
            user = json.loads(rec["user_json"])
        except Exception:
            with conn:
                conn.execute("DELETE FROM sessions WHERE token_hash = ?", (token_hash,))
            return None

        if user.get("id") != "usr_env_admin":
            row = conn.execute(
                "SELECT id, username, display_name, role, avatar, color, is_active FROM users WHERE id = ?",
                (user.get("id"),),
            ).fetchone()
            if not row or row["is_active"] != 1:
                with conn:
                    conn.execute("DELETE FROM sessions WHERE token_hash = ?", (token_hash,))
                return None
            user = {
                "id": row["id"],
                "username": row["username"],
                "display_name": row["display_name"],
                "role": row["role"],
                "avatar": row["avatar"] or "none",
                "color": row["color"] or "#059669",
            }

        # Sliding expiration: extend TTL when more than 7 days elapsed
        if rec["expires_at"] - now_ms < SESSION_TTL_MS - 7 * 24 * 60 * 60 * 1000:
            next_expiry = now_ms + SESSION_TTL_MS
            with conn:
                conn.execute(
                    "UPDATE sessions SET expires_at = ?, user_json = ? WHERE token_hash = ?",
                    (next_expiry, json.dumps(user), token_hash),
                )
            return token_hash, user, next_expiry

        return token_hash, user, rec["expires_at"]
    finally:
        conn.close()


def invalidate_session(token_hash: str) -> None:
    from .database import get_connection

    conn = get_connection()
    try:
        with conn:
            conn.execute("DELETE FROM sessions WHERE token_hash = ?", (token_hash,))
    finally:
        conn.close()


def invalidate_user_sessions(user_id: str) -> None:
    from .database import get_connection

    conn = get_connection()
    try:
        with conn:
            conn.execute("DELETE FROM sessions WHERE user_id = ?", (user_id,))
    finally:
        conn.close()


def check_login_rate_limit(ip: str) -> Tuple[bool, int]:
    bucket = _login_buckets.get(ip)
    if not bucket:
        return True, 0
    now = time.time()
    if bucket["blocked_until"] > now:
        return False, int(bucket["blocked_until"] - now) + 1
    return True, 0


def record_login_failure(ip: str) -> None:
    bucket = _login_buckets.setdefault(ip, {"failures": 0, "blocked_until": 0.0})
    bucket["failures"] += 1
    if bucket["failures"] >= 5:
        bucket["blocked_until"] = time.time() + 300


def clear_login_failures(ip: str) -> None:
    _login_buckets.pop(ip, None)


def require_csrf_header(request: Request) -> None:
    if request.method in ("GET", "HEAD", "OPTIONS"):
        return
    if request.headers.get("x-requested-with") == "XMLHttpRequest":
        return
    origin = request.headers.get("origin", "")
    host = request.headers.get("x-forwarded-host") or request.headers.get("host") or ""
    if origin and host and origin.split("://")[-1].split("/")[0] == host:
        return
    raise HTTPException(status_code=403, detail="Запрос отклонён проверкой источника")


def get_current_user(request: Request) -> Dict[str, str]:
    session = get_session(request)
    if not session:
        raise HTTPException(status_code=401, detail="Требуется авторизация")
    _, user, _ = session
    require_csrf_header(request)
    return user


def require_admin_user(user: Dict[str, str] = Depends(get_current_user)) -> Dict[str, str]:
    if user.get("role") != "admin":
        raise HTTPException(status_code=403, detail="Доступ разрешён только администратору")
    return user


def user_can_access_device(conn: sqlite3.Connection, user: Dict[str, str], device_id: str) -> bool:
    if user.get("role") == "admin":
        return True
    row = conn.execute(
        "SELECT 1 AS ok FROM user_devices WHERE user_id = ? AND device_id = ?",
        (user["id"], device_id),
    ).fetchone()
    return bool(row)
