export const UNIQUE_COLOR_PALETTE: readonly string[] = [
  '#059669',
  '#2563eb',
  '#dc2626',
  '#d97706',
  '#7c3aed',
  '#0891b2',
  '#db2777',
  '#4f46e5',
  '#65a30d',
  '#ea580c',
  '#0d9488',
  '#be123c',
  '#0284c7',
  '#9333ea',
  '#b45309',
  '#15803d',
  '#4338ca',
  '#c026d3',
];

export const VALID_AVATAR_PRESETS = new Set<string>([
  'none',
  'preset:person',
  'preset:woman',
  'preset:child',
  'preset:car',
  'preset:truck',
  'preset:courier',
  'preset:bike',
  'preset:moto',
  'preset:phone',
  'preset:backpack',
  'preset:pet',
  'preset:star',
]);

export const DEFAULT_USER_AVATAR = 'preset:person';
export const DEFAULT_DEVICE_AVATAR = 'preset:phone';

const HEX_COLOR_RE = /^#[0-9a-f]{6}$/;
const DATA_IMAGE_RE = /^data:image\/(?:webp|jpeg|jpg|png);base64,[A-Za-z0-9+/=]+$/;
const MAX_AVATAR_DATA_URL_LEN = 140_000;

export function normalizeHexColor(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const cleaned = raw.trim().toLowerCase();
  return HEX_COLOR_RE.test(cleaned) ? cleaned : null;
}

export interface AvatarValidationResult {
  ok: boolean;
  value: string;
  error: string;
}

export function validateAvatarValue(raw: unknown): AvatarValidationResult {
  if (raw === undefined || raw === null || raw === '' || raw === 'none') {
    return { ok: true, value: '', error: '' };
  }
  if (typeof raw !== 'string') {
    return { ok: false, value: '', error: 'Некорректное значение аватара' };
  }
  const trimmed = raw.trim();
  if (VALID_AVATAR_PRESETS.has(trimmed)) {
    return { ok: true, value: trimmed, error: '' };
  }
  if (DATA_IMAGE_RE.test(trimmed)) {
    if (trimmed.length > MAX_AVATAR_DATA_URL_LEN) {
      return { ok: false, value: '', error: 'Изображение слишком велико (оптимизируйте до 256×256)' };
    }
    return { ok: true, value: trimmed, error: '' };
  }
  return { ok: false, value: '', error: 'Поддерживаются только встроенные иконки или изображения PNG/JPEG/WebP' };
}

function hslToHex(hDeg: number, sPct: number, lPct: number): string {
  const s = sPct / 100;
  const l = lPct / 100;
  const k = (n: number) => (n + hDeg / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  const toHex = (x: number) =>
    Math.round(x * 255)
      .toString(16)
      .padStart(2, '0');
  return `#${toHex(f(0))}${toHex(f(8))}${toHex(f(4))}`;
}

export function pickNextUniqueColor(usedColorsIterable: Iterable<string>): string {
  const used = new Set<string>();
  for (const c of usedColorsIterable) {
    const norm = normalizeHexColor(c);
    if (norm) used.add(norm);
  }
  for (const candidate of UNIQUE_COLOR_PALETTE) {
    if (!used.has(candidate)) {
      return candidate;
    }
  }
  // Golden-angle fallback if > 18 entries exist
  for (let i = 0; i < 200; i++) {
    const hue = Math.round((i * 137.508 + 23) % 360);
    const candidate = hslToHex(hue, 72, 44).toLowerCase();
    if (!used.has(candidate)) {
      return candidate;
    }
  }
  return '#059669';
}
