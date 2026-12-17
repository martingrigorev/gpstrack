import type { AppLang } from './i18n';

const LOCALES: Record<AppLang, string> = {
  en: 'en-US',
  ru: 'ru-RU',
  es: 'es-ES',
};

export function formatRelativeTime(timestampMs: number | null, lang: AppLang = 'en'): string {
  if (!timestampMs) {
    return lang === 'ru' ? 'Нет данных' : lang === 'es' ? 'Sin datos' : 'No data';
  }
  const diffSec = Math.max(0, Math.floor((Date.now() - timestampMs) / 1000));
  if (diffSec < 60) {
    return lang === 'ru'
      ? `${diffSec} сек. назад`
      : lang === 'es'
        ? `hace ${diffSec} s`
        : `${diffSec}s ago`;
  }
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) {
    return lang === 'ru'
      ? `${diffMin} мин. назад`
      : lang === 'es'
        ? `hace ${diffMin} min`
        : `${diffMin}m ago`;
  }
  const diffHours = Math.floor(diffMin / 60);
  if (diffHours < 24) {
    return lang === 'ru'
      ? `${diffHours} ч. назад`
      : lang === 'es'
        ? `hace ${diffHours} h`
        : `${diffHours}h ago`;
  }
  const diffDays = Math.floor(diffHours / 24);
  return lang === 'ru'
    ? `${diffDays} дн. назад`
    : lang === 'es'
      ? `hace ${diffDays} d`
      : `${diffDays}d ago`;
}

export function formatDateTime(timestampMs: number | null, lang: AppLang = 'en'): string {
  if (!timestampMs) return '—';
  return new Date(timestampMs).toLocaleString(LOCALES[lang] || 'en-US', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

export function formatDuration(seconds: number, lang: AppLang = 'en'): string {
  const sec = Math.max(0, Math.round(seconds));
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  if (lang === 'ru') {
    if (h > 0) return `${h} ч ${m} мин`;
    if (m > 0) return `${m} мин ${s} сек`;
    return `${s} сек`;
  }
  if (lang === 'es') {
    if (h > 0) return `${h} h ${m} min`;
    if (m > 0) return `${m} min ${s} s`;
    return `${s} s`;
  }
  if (h > 0) return `${h}h ${m}m`;
  if (m > 0) return `${m}m ${s}s`;
  return `${s}s`;
}

export function formatDistance(meters: number, lang: AppLang = 'en'): string {
  if (meters < 1000) {
    return `${Math.round(meters)} m`.replace('m', lang === 'ru' ? 'м' : 'm');
  }
  return `${(meters / 1000).toFixed(2)} ${lang === 'ru' ? 'км' : 'km'}`;
}

export function formatSpeedKmh(speedMps: number | null, lang: AppLang = 'en'): string {
  if (speedMps === null || speedMps === undefined || !Number.isFinite(speedMps)) return '—';
  const unit = lang === 'ru' ? 'км/ч' : 'km/h';
  return `${Math.round(speedMps * 3.6)} ${unit}`;
}

export function formatCoords(lat: number | null, lng: number | null, lang: AppLang = 'en'): string {
  if (lat === null || lng === null) {
    return lang === 'ru' ? 'Координаты не получены' : lang === 'es' ? 'Sin coordenadas' : 'No coordinates';
  }
  return `${lat.toFixed(5)}, ${lng.toFixed(5)}`;
}

export function formatBytes(bytes: number, lang: AppLang = 'en'): string {
  if (!bytes || bytes <= 0) return lang === 'ru' ? '0 Б' : '0 B';
  if (bytes < 1024) return `${bytes} ${lang === 'ru' ? 'Б' : 'B'}`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} ${lang === 'ru' ? 'КБ' : 'KB'}`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} ${lang === 'ru' ? 'МБ' : 'MB'}`;
}
