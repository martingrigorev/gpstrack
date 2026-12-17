import type { AppLang } from './i18n';

export type AppTheme = 'light' | 'dark' | 'monokai' | 'nord' | 'dracula' | 'midnight';

export interface ThemeMeta {
  id: AppTheme;
  label: string;
  labels: Record<AppLang, string>;
  isDark: boolean;
  themeColor: string;
  swatch: string;
}

export const APP_THEMES: ThemeMeta[] = [
  {
    id: 'light',
    label: 'Light',
    labels: { en: 'Light', ru: 'Светлая', es: 'Claro' },
    isDark: false,
    themeColor: '#f8fafc',
    swatch: '#059669',
  },
  {
    id: 'dark',
    label: 'Dark',
    labels: { en: 'Dark', ru: 'Тёмная', es: 'Oscuro' },
    isDark: true,
    themeColor: '#0f172a',
    swatch: '#334155',
  },
  {
    id: 'monokai',
    label: 'Monokai',
    labels: { en: 'Monokai', ru: 'Monokai', es: 'Monokai' },
    isDark: true,
    themeColor: '#272822',
    swatch: '#a6e22e',
  },
  {
    id: 'nord',
    label: 'Nord',
    labels: { en: 'Nord', ru: 'Nord', es: 'Nord' },
    isDark: true,
    themeColor: '#2e3440',
    swatch: '#88c0d0',
  },
  {
    id: 'dracula',
    label: 'Dracula',
    labels: { en: 'Dracula', ru: 'Dracula', es: 'Dracula' },
    isDark: true,
    themeColor: '#282a36',
    swatch: '#bd93f9',
  },
  {
    id: 'midnight',
    label: 'Midnight',
    labels: { en: 'Midnight', ru: 'Midnight', es: 'Midnight' },
    isDark: true,
    themeColor: '#070b18',
    swatch: '#3b82f6',
  },
];

const STORAGE_KEY = 'gps_tracker_theme';

export function isValidTheme(value: unknown): value is AppTheme {
  return typeof value === 'string' && APP_THEMES.some((t) => t.id === value);
}

export function getThemeMeta(theme: AppTheme, lang: AppLang = 'en'): ThemeMeta & { localizedLabel: string } {
  const meta = APP_THEMES.find((t) => t.id === theme) || APP_THEMES[0];
  return { ...meta, localizedLabel: meta.labels[lang] || meta.label };
}

export function getNextTheme(current: AppTheme): AppTheme {
  const idx = APP_THEMES.findIndex((t) => t.id === current);
  return APP_THEMES[(idx + 1) % APP_THEMES.length].id;
}

export function loadInitialTheme(): AppTheme {
  if (typeof window === 'undefined') return 'light';
  try {
    const nativeStatusRaw = window.AndroidTracker?.getStatusJson?.();
    if (nativeStatusRaw) {
      const parsed = JSON.parse(nativeStatusRaw) as { themeId?: string };
      if (isValidTheme(parsed?.themeId)) return parsed.themeId;
    }
  } catch {
    // ignore native bridge probe issues
  }
  try {
    const saved = window.localStorage.getItem(STORAGE_KEY);
    if (isValidTheme(saved)) return saved;
  } catch {
    // ignore storage access issues
  }
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

export function applyDocumentTheme(theme: AppTheme): void {
  if (typeof document === 'undefined') return;
  const meta = getThemeMeta(theme);
  const root = document.documentElement;
  root.dataset.theme = meta.id;
  root.classList.toggle('dark', meta.isDark);
  root.style.colorScheme = meta.isDark ? 'dark' : 'light';

  const metaEl = document.querySelector('meta[name="theme-color"]');
  if (metaEl) {
    metaEl.setAttribute('content', meta.themeColor);
  }

  try {
    window.localStorage.setItem(STORAGE_KEY, meta.id);
  } catch {
    // ignore storage access issues
  }

  try {
    window.AndroidTracker?.setTheme?.(meta.id, meta.isDark, meta.themeColor);
  } catch {
    // ignore native bridge error
  }
}
