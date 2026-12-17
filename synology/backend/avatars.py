import re
from typing import Iterable, Optional, Tuple

UNIQUE_COLOR_PALETTE = [
    "#059669",
    "#2563eb",
    "#dc2626",
    "#d97706",
    "#7c3aed",
    "#0891b2",
    "#db2777",
    "#4f46e5",
    "#65a30d",
    "#ea580c",
    "#0d9488",
    "#be123c",
    "#0284c7",
    "#9333ea",
    "#b45309",
    "#15803d",
    "#4338ca",
    "#c026d3",
]

VALID_AVATAR_PRESETS = {
    "none",
    "preset:person",
    "preset:woman",
    "preset:child",
    "preset:car",
    "preset:truck",
    "preset:courier",
    "preset:bike",
    "preset:moto",
    "preset:phone",
    "preset:backpack",
    "preset:pet",
    "preset:star",
}

DEFAULT_USER_AVATAR = "preset:person"
DEFAULT_DEVICE_AVATAR = "preset:phone"

HEX_COLOR_RE = re.compile(r"^#[0-9a-f]{6}$")
DATA_IMAGE_RE = re.compile(r"^data:image/(?:webp|jpeg|jpg|png);base64,[A-Za-z0-9+/=]+$")
MAX_AVATAR_DATA_URL_LEN = 140000


def normalize_hex_color(raw: Optional[str]) -> Optional[str]:
    if not isinstance(raw, str):
        return None
    cleaned = raw.strip().lower()
    return cleaned if HEX_COLOR_RE.match(cleaned) else None


def validate_avatar_value(raw: Optional[str]) -> Tuple[bool, str]:
    if raw is None or raw == "" or raw == "none":
        return True, ""
    if not isinstance(raw, str):
        return False, "Некорректное значение аватара"
    trimmed = raw.strip()
    if trimmed in VALID_AVATAR_PRESETS:
        return True, trimmed
    if DATA_IMAGE_RE.match(trimmed):
        if len(trimmed) > MAX_AVATAR_DATA_URL_LEN:
            return False, "Изображение слишком велико (оптимизируйте до 256×256)"
        return True, trimmed
    return False, "Поддерживаются только встроенные иконки или изображения PNG/JPEG/WebP"


def _hsl_to_hex(h_deg: float, s_pct: float, l_pct: float) -> str:
    s = s_pct / 100.0
    l_val = l_pct / 100.0

    def f(n: int) -> float:
        k = (n + h_deg / 30.0) % 12.0
        a = s * min(l_val, 1.0 - l_val)
        return l_val - a * max(-1.0, min(k - 3.0, min(9.0 - k, 1.0)))

    return f"#{round(f(0) * 255):02x}{round(f(8) * 255):02x}{round(f(4) * 255):02x}"


def pick_next_unique_color(used_colors: Iterable[Optional[str]]) -> str:
    used = set()
    for c in used_colors:
        norm = normalize_hex_color(c)
        if norm:
            used.add(norm)
    for candidate in UNIQUE_COLOR_PALETTE:
        if candidate not in used:
            return candidate
    for i in range(200):
        hue = round((i * 137.508 + 23) % 360)
        cand = _hsl_to_hex(hue, 72, 44).lower()
        if cand not in used:
            return cand
    return "#059669"
