export type AppFontFamily =
  | 'open-sans'
  | 'verdana'
  | 'pt-sans'
  | 'roboto'
  | 'montserrat'
  | 'plus-jakarta'
  | 'tahoma'
  | 'system';

export type AppFontSize = 'small' | 'medium' | 'large' | 'xlarge';

export interface FontFamilyMeta {
  id: AppFontFamily;
  label: string;
  cssValue: string;
}

export interface FontSizeMeta {
  id: AppFontSize;
  px: number;
  androidTextZoom: number;
  androidScaleFactor: number;
}

export const APP_FONTS: FontFamilyMeta[] = [
  {
    id: 'open-sans',
    label: 'Open Sans',
    cssValue: '"Open Sans", system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
  },
  {
    id: 'verdana',
    label: 'Verdana',
    cssValue: 'Verdana, Geneva, Tahoma, sans-serif',
  },
  {
    id: 'pt-sans',
    label: 'PT Sans',
    cssValue: '"PT Sans", "Open Sans", system-ui, sans-serif',
  },
  {
    id: 'roboto',
    label: 'Roboto',
    cssValue: '"Roboto", "Open Sans", system-ui, sans-serif',
  },
  {
    id: 'montserrat',
    label: 'Montserrat',
    cssValue: '"Montserrat", "Open Sans", system-ui, sans-serif',
  },
  {
    id: 'plus-jakarta',
    label: 'Plus Jakarta Sans',
    cssValue: '"Plus Jakarta Sans", "Open Sans", system-ui, sans-serif',
  },
  {
    id: 'tahoma',
    label: 'Tahoma',
    cssValue: 'Tahoma, Verdana, Geneva, sans-serif',
  },
  {
    id: 'system',
    label: 'System UI',
    cssValue: 'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
  },
];

export const APP_FONT_SIZES: FontSizeMeta[] = [
  { id: 'small', px: 15, androidTextZoom: 95, androidScaleFactor: 0.94 },
  { id: 'medium', px: 17, androidTextZoom: 108, androidScaleFactor: 1.08 },
  { id: 'large', px: 18.5, androidTextZoom: 118, androidScaleFactor: 1.18 },
  { id: 'xlarge', px: 20, androidTextZoom: 128, androidScaleFactor: 1.28 },
];

const FONT_FAMILY_KEY = 'gpstrack_font_family';
const FONT_SIZE_KEY = 'gpstrack_font_size';

export function isValidFontFamily(value: unknown): value is AppFontFamily {
  return typeof value === 'string' && APP_FONTS.some((f) => f.id === value);
}

export function isValidFontSize(value: unknown): value is AppFontSize {
  return typeof value === 'string' && APP_FONT_SIZES.some((s) => s.id === value);
}

export function getFontFamilyMeta(id: AppFontFamily): FontFamilyMeta {
  return APP_FONTS.find((f) => f.id === id) || APP_FONTS[0];
}

export function getFontSizeMeta(id: AppFontSize): FontSizeMeta {
  return APP_FONT_SIZES.find((s) => s.id === id) || APP_FONT_SIZES[0];
}

export function loadInitialFontFamily(): AppFontFamily {
  if (typeof window === 'undefined') return 'open-sans';
  try {
    const nativeRaw = window.AndroidTracker?.getStatusJson?.();
    if (nativeRaw) {
      const parsed = JSON.parse(nativeRaw) as { fontFamily?: string };
      if (isValidFontFamily(parsed?.fontFamily)) return parsed.fontFamily;
    }
  } catch {
    // ignore native probe
  }
  try {
    const saved = window.localStorage.getItem(FONT_FAMILY_KEY);
    if (isValidFontFamily(saved)) return saved;
  } catch {
    // ignore storage
  }
  return 'open-sans';
}

export function loadInitialFontSize(): AppFontSize {
  if (typeof window === 'undefined') return 'small';
  try {
    const nativeRaw = window.AndroidTracker?.getStatusJson?.();
    if (nativeRaw) {
      const parsed = JSON.parse(nativeRaw) as { fontSize?: string };
      if (isValidFontSize(parsed?.fontSize)) return parsed.fontSize;
    }
  } catch {
    // ignore native probe
  }
  try {
    const saved = window.localStorage.getItem(FONT_SIZE_KEY);
    if (isValidFontSize(saved)) return saved;
  } catch {
    // ignore storage
  }
  return 'small';
}

export function applyDocumentTypography(fontFamily: AppFontFamily, fontSize: AppFontSize): void {
  if (typeof document === 'undefined') return;
  const fMeta = getFontFamilyMeta(fontFamily);
  const sMeta = getFontSizeMeta(fontSize);
  const root = document.documentElement;
  root.style.setProperty('--app-font-family', fMeta.cssValue);
  root.style.setProperty('--app-font-size', `${sMeta.px}px`);
  root.dataset.fontFamily = fMeta.id;
  root.dataset.fontSize = sMeta.id;

  try {
    window.localStorage.setItem(FONT_FAMILY_KEY, fMeta.id);
    window.localStorage.setItem(FONT_SIZE_KEY, sMeta.id);
  } catch {
    // ignore storage write
  }

  try {
    window.AndroidTracker?.setTypography?.(fMeta.id, sMeta.id);
  } catch {
    // ignore native bridge error
  }
}
