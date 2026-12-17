import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  BatteryCharging,
  Check,
  Database,
  Globe,
  HardDriveUpload,
  Navigation,
  Palette,
  Play,
  QrCode,
  RefreshCw,
  Save,
  ShieldAlert,
  Smartphone,
  Square,
  Trash2,
  Type,
} from 'lucide-react';
import { api } from '../api/client';
import type { AuditEntry, AuthUser, BufferStatus, TrackerSettings } from '../types/tracker';
import {
  androidBridge,
  getAndroidStatus,
  isAndroidApp,
  type AndroidTrackerStatus,
} from '../utils/androidBridge';
import { formatDateTime, formatRelativeTime } from '../utils/format';
import { APP_LANGS, getTranslations, type AppLang } from '../utils/i18n';
import { APP_THEMES, type AppTheme } from '../utils/themes';
import {
  APP_FONTS,
  APP_FONT_SIZES,
  type AppFontFamily,
  type AppFontSize,
} from '../utils/typography';

interface SettingsViewProps {
  user: AuthUser;
  theme: AppTheme;
  onSelectTheme: (theme: AppTheme) => void;
  lang: AppLang;
  onSelectLang: (lang: AppLang) => void;
  fontFamily: AppFontFamily;
  onSelectFontFamily: (font: AppFontFamily) => void;
  fontSize: AppFontSize;
  onSelectFontSize: (size: AppFontSize) => void;
}

export function SettingsView({
  user,
  theme,
  onSelectTheme,
  lang,
  onSelectLang,
  fontFamily,
  onSelectFontFamily,
  fontSize,
  onSelectFontSize,
}: SettingsViewProps) {
  const isAdmin = user.role === 'admin';
  const insideAndroid = isAndroidApp();
  const t = getTranslations(lang);

  // Android native tracker state
  const [nativeStatus, setNativeStatus] = useState<AndroidTrackerStatus | null>(() =>
    getAndroidStatus(),
  );
  const [nativeInterval, setNativeInterval] = useState<number>(
    () => getAndroidStatus()?.intervalSec || 30,
  );
  const [nativeServerUrl, setNativeServerUrl] = useState<string>(
    () =>
      getAndroidStatus()?.serverUrl || (typeof window !== 'undefined' ? window.location.origin : ''),
  );
  const [manualToken, setManualToken] = useState('');
  const [manualDeviceName, setManualDeviceName] = useState('');
  const [nativeFeedback, setNativeFeedback] = useState('');

  // Admin server settings & audit log
  const [settings, setSettings] = useState<TrackerSettings | null>(null);
  const [bufferStatus, setBufferStatus] = useState<BufferStatus | null>(null);
  const [auditEntries, setAuditEntries] = useState<AuditEntry[]>([]);
  const [saving, setSaving] = useState(false);
  const [cleaning, setCleaning] = useState(false);
  const [recalculating, setRecalculating] = useState(false);
  const [flushing, setFlushing] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  // Subscribe to live AndroidTracker updates
  useEffect(() => {
    if (!insideAndroid) return;

    const refreshNative = () => {
      const next = getAndroidStatus();
      if (next) {
        setNativeStatus(next);
        setNativeInterval(next.intervalSec);
        if (next.serverUrl) setNativeServerUrl(next.serverUrl);
      }
    };

    refreshNative();
    window.__onAndroidTrackerUpdate = (st) => {
      setNativeStatus(st);
      setNativeInterval(st.intervalSec);
      if (st.serverUrl) setNativeServerUrl(st.serverUrl);
    };
    window.__onAndroidTrackerMessage = (payload) => {
      setNativeFeedback(payload.message);
      refreshNative();
    };
    window.__onAndroidTrackerQr = (payload) => {
      if (payload.serverUrl) setNativeServerUrl(payload.serverUrl);
      if (payload.token) setManualToken(payload.token);
      if (payload.label) setManualDeviceName(payload.label);
      refreshNative();
    };

    const timer = setInterval(refreshNative, 4000);
    return () => {
      clearInterval(timer);
      delete window.__onAndroidTrackerUpdate;
      delete window.__onAndroidTrackerMessage;
      delete window.__onAndroidTrackerQr;
    };
  }, [insideAndroid]);

  const loadAdminAll = useCallback(async () => {
    if (!isAdmin) return;
    try {
      const [sRes, aRes] = await Promise.all([api.getSettings(), api.getAuditLog()]);
      setSettings(sRes.settings);
      if (sRes.buffer_status) setBufferStatus(sRes.buffer_status);
      setAuditEntries(aRes.entries);
    } catch (err) {
      setError(err instanceof Error ? err.message : t.settings.serverLoading);
    }
  }, [isAdmin, t.settings.serverLoading]);

  useEffect(() => {
    loadAdminAll();
  }, [loadAdminAll]);

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    if (!settings || !isAdmin) return;
    setSaving(true);
    setMessage('');
    setError('');
    try {
      const res = await api.updateSettings(settings);
      setSettings(res.settings);
      if (res.buffer_status) setBufferStatus(res.buffer_status);
      setMessage(t.settings.savedMsg);
      await loadAdminAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : t.settings.saving);
    } finally {
      setSaving(false);
    }
  };

  const handleFlushBuffer = async () => {
    setFlushing(true);
    setMessage('');
    setError('');
    try {
      const res = await api.flushBuffer();
      setBufferStatus(res.buffer_status);
      setMessage(t.settings.flushedMsg(res.flushed_locations, res.flushed_devices));
      await loadAdminAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : t.settings.flushing);
    } finally {
      setFlushing(false);
    }
  };

  const handleCleanup = async () => {
    setCleaning(true);
    setMessage('');
    setError('');
    try {
      const res = await api.runCleanup();
      setMessage(t.settings.cleanedMsg(res.deleted_locations, res.deleted_tokens));
      await loadAdminAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : t.settings.cleaning);
    } finally {
      setCleaning(false);
    }
  };

  const handleRecalculate = async () => {
    setRecalculating(true);
    setMessage('');
    setError('');
    try {
      const res = await api.recalculateFilters();
      setMessage(t.settings.recalculatedMsg(res.updated_points, res.filtered_points));
      await loadAdminAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : t.settings.recalculating);
    } finally {
      setRecalculating(false);
    }
  };

  const handleBackup = async () => {
    setError('');
    try {
      await api.downloadBlob(
        '/api/admin/backup',
        `gpstrack-backup-${new Date().toISOString().slice(0, 10)}.db`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : t.settings.downloadBackup);
    }
  };

  const bridge = androidBridge();

  const handleToggleTracking = () => {
    if (!bridge || !nativeStatus) return;
    if (nativeStatus.isTracking) {
      bridge.stopTracking();
      setNativeFeedback(t.settings.fbStopped);
    } else {
      bridge.startTracking();
      setNativeFeedback(t.settings.fbStarting);
    }
    const updated = getAndroidStatus();
    if (updated) setNativeStatus(updated);
  };

  const handleSelectInterval = (sec: number) => {
    setNativeInterval(sec);
    if (bridge) {
      bridge.setIntervalSec(sec);
      setNativeFeedback(t.settings.fbInterval(sec));
      const updated = getAndroidStatus();
      if (updated) setNativeStatus(updated);
    }
  };

  const handleManualRegister = (e: FormEvent) => {
    e.preventDefault();
    if (!bridge) return;
    if (!nativeServerUrl.trim() || !manualToken.trim()) {
      setNativeFeedback(t.settings.fbNeedFields);
      return;
    }
    bridge.registerDevice(nativeServerUrl.trim(), manualToken.trim(), manualDeviceName.trim());
    setNativeFeedback(t.settings.fbRegistering);
  };

  return (
    <div className="flex-1 overflow-y-auto p-4 sm:p-6">
      <div className="max-w-5xl mx-auto space-y-6">
        <h1 className="text-xl font-semibold text-slate-900 dark:text-slate-100">
          {t.settings.title}
        </h1>

        {error && (
          <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300">
            {error}
          </div>
        )}
        {message && (
          <div className="p-3 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 text-xs text-emerald-700 dark:text-emerald-300">
            {message}
          </div>
        )}

        {/* Unified Android Tracker Controls inside Settings */}
        {insideAndroid && nativeStatus && (
          <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 sm:p-6 space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <Smartphone className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                <div>
                  <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                    {t.settings.androidTitle}
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {nativeStatus.isConfigured
                      ? `${nativeStatus.deviceName || 'Android'} · ${
                          nativeStatus.isTracking
                            ? t.settings.androidTracking
                            : t.settings.androidStopped
                        }`
                      : t.settings.androidUnconfigured}
                  </p>
                </div>
              </div>

              {nativeStatus.isConfigured && (
                <button
                  type="button"
                  onClick={handleToggleTracking}
                  className={`inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    nativeStatus.isTracking
                      ? 'bg-red-600 hover:bg-red-700 text-white'
                      : 'bg-emerald-600 hover:bg-emerald-700 text-white'
                  }`}
                >
                  {nativeStatus.isTracking ? (
                    <>
                      <Square className="w-3.5 h-3.5 fill-current" />
                      <span>{t.settings.stopTracker}</span>
                    </>
                  ) : (
                    <>
                      <Play className="w-3.5 h-3.5 fill-current" />
                      <span>{t.settings.startTracker}</span>
                    </>
                  )}
                </button>
              )}
            </div>

            {nativeFeedback && (
              <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs text-slate-700 dark:text-slate-300">
                {nativeFeedback}
              </div>
            )}

            {(!nativeStatus.hasLocationPermission || !nativeStatus.hasBackgroundPermission) && (
              <div className="p-3.5 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-start gap-2 text-xs text-amber-900 dark:text-amber-200">
                  <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{t.settings.bgPermissionWarn}</span>
                </div>
                <button
                  type="button"
                  onClick={() => bridge?.requestPermissions()}
                  className="px-3 py-1.5 text-xs font-medium text-white bg-amber-600 hover:bg-amber-700 rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {t.settings.grantPermissions}
                </button>
              </div>
            )}

            {nativeStatus.isConfigured ? (
              <div className="space-y-4">
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                  <div className="p-3 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg">
                    <div className="text-slate-500 dark:text-slate-400">{t.settings.statusLabel}</div>
                    <div className="font-semibold text-slate-900 dark:text-slate-100 mt-0.5">
                      {nativeStatus.isTracking ? t.settings.statusRunningBg : t.settings.statusPaused}
                    </div>
                  </div>
                  <div className="p-3 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg">
                    <div className="text-slate-500 dark:text-slate-400">{t.settings.queueLabel}</div>
                    <div className="font-mono font-semibold text-slate-900 dark:text-slate-100 tabular-nums mt-0.5">
                      {t.settings.pointsSuffix(nativeStatus.pendingCount)}
                    </div>
                  </div>
                  <div className="p-3 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg">
                    <div className="text-slate-500 dark:text-slate-400">{t.settings.lastSyncLabel}</div>
                    <div className="font-medium text-slate-900 dark:text-slate-100 mt-0.5">
                      {nativeStatus.lastSendAt ? formatRelativeTime(nativeStatus.lastSendAt, lang) : '—'}
                    </div>
                  </div>
                  <div className="p-3 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg">
                    <div className="text-slate-500 dark:text-slate-400">{t.settings.batteryLabel}</div>
                    <div className="font-medium text-slate-900 dark:text-slate-100 mt-0.5">
                      {nativeStatus.batteryOptimized
                        ? t.settings.batteryUnrestricted
                        : t.settings.batteryRestricted}
                    </div>
                  </div>
                </div>

                <div>
                  <div className="text-xs font-medium text-slate-600 dark:text-slate-400 mb-2">
                    {t.settings.intervalLabel}
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {[5, 15, 30, 60, 120].map((sec) => (
                      <button
                        key={sec}
                        type="button"
                        onClick={() => handleSelectInterval(sec)}
                        className={`px-3 py-1.5 text-xs font-mono font-medium rounded-lg border transition-colors whitespace-nowrap cursor-pointer ${
                          nativeInterval === sec
                            ? 'bg-emerald-600 text-white border-emerald-600'
                            : 'bg-slate-50 dark:bg-slate-950 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800'
                        }`}
                      >
                        {sec} {t.devices.secUnit}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2.5 pt-2 border-t border-slate-100 dark:border-slate-800">
                  <button
                    type="button"
                    onClick={() => {
                      bridge?.syncNow();
                      setNativeFeedback(t.settings.fbSyncing);
                    }}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg cursor-pointer whitespace-nowrap"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>{t.settings.sendNow}</span>
                  </button>

                  {!nativeStatus.batteryOptimized && (
                    <button
                      type="button"
                      onClick={() => bridge?.requestBatteryOptimization()}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg cursor-pointer whitespace-nowrap"
                    >
                      <BatteryCharging className="w-3.5 h-3.5" />
                      <span>{t.settings.disableBatteryOpt}</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => bridge?.openQrScanner()}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg cursor-pointer whitespace-nowrap"
                  >
                    <QrCode className="w-3.5 h-3.5" />
                    <span>{t.settings.rebindQr}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => bridge?.openAutostartSettings?.()}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg cursor-pointer whitespace-nowrap"
                  >
                    <ShieldAlert className="w-3.5 h-3.5" />
                    <span>{t.settings.oemChecklistTitle}</span>
                  </button>
                </div>

                {nativeStatus.lastStatusMessage && (
                  <div className="text-xs text-slate-500 dark:text-slate-400">
                    {t.settings.transferState(nativeStatus.lastStatusMessage)}
                  </div>
                )}
              </div>
            ) : (
              <div className="space-y-4">
                <button
                  type="button"
                  onClick={() => bridge?.openQrScanner()}
                  className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-medium text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg cursor-pointer whitespace-nowrap"
                >
                  <QrCode className="w-4 h-4" />
                  <span>{t.settings.scanQrBtn}</span>
                </button>

                <form
                  onSubmit={handleManualRegister}
                  className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-3 border-t border-slate-100 dark:border-slate-800"
                >
                  <input
                    type="url"
                    value={nativeServerUrl}
                    onChange={(e) => setNativeServerUrl(e.target.value)}
                    placeholder={t.settings.serverPlaceholder}
                    className="px-3 py-2 text-xs font-mono bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
                  />
                  <input
                    type="text"
                    value={manualToken}
                    onChange={(e) => setManualToken(e.target.value)}
                    placeholder={t.settings.tokenPlaceholder}
                    className="px-3 py-2 text-xs font-mono bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
                  />
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={manualDeviceName}
                      onChange={(e) => setManualDeviceName(e.target.value)}
                      placeholder={t.settings.nameOptPlaceholder}
                      className="flex-1 min-w-0 px-3 py-2 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
                    />
                    <button
                      type="submit"
                      className="px-3.5 py-2 text-xs font-medium text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg cursor-pointer whitespace-nowrap shrink-0"
                    >
                      {t.settings.connectBtn}
                    </button>
                  </div>
                </form>
              </div>
            )}
          </section>
        )}

        {/* Unified Appearance, Language & Typography Section */}
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 sm:p-6 space-y-6">
          <div className="flex items-center gap-2.5">
            <Palette className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0" />
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              {t.settings.appearanceTitle}
            </h2>
          </div>

          {/* Color Theme + Language */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <div className="lg:col-span-8 space-y-2.5">
              <div className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                {t.settings.themeSectionTitle}
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                {APP_THEMES.map((item) => {
                  const active = theme === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => onSelectTheme(item.id)}
                      className={`flex items-center justify-between gap-2 px-3 py-2.5 rounded-lg border text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                        active
                          ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-600 text-slate-900 dark:text-slate-100'
                          : 'bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:border-slate-300 dark:hover:border-slate-700'
                      }`}
                    >
                      <span className="flex items-center gap-2 min-w-0">
                        <span
                          className="w-4 h-4 rounded-full border border-white/60 shadow-xs shrink-0"
                          style={{ backgroundColor: item.swatch }}
                        />
                        <span className="truncate">{item.labels[lang] || item.label}</span>
                      </span>
                      {active && (
                        <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                      )}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="lg:col-span-4 space-y-2.5">
              <div className="flex items-center gap-2">
                <Globe className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                <label
                  htmlFor="settings-lang-select"
                  className="text-xs font-semibold text-slate-800 dark:text-slate-200"
                >
                  {t.settings.languageSectionTitle}
                </label>
              </div>
              <select
                id="settings-lang-select"
                value={lang}
                onChange={(e) => onSelectLang(e.target.value as AppLang)}
                className="w-full px-3 py-2.5 text-xs font-medium bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-600 cursor-pointer"
              >
                {APP_LANGS.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.nativeLabel} ({item.shortLabel})
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Font Family & Font Size */}
          <div className="pt-5 border-t border-slate-100 dark:border-slate-800 grid grid-cols-1 lg:grid-cols-12 gap-5">
            <div className="lg:col-span-8 space-y-2.5">
              <div className="flex items-center gap-2">
                <Type className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                <div className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                  {t.settings.fontFamilyTitle}
                </div>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {APP_FONTS.map((item) => {
                  const active = fontFamily === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => onSelectFontFamily(item.id)}
                      style={{ fontFamily: item.cssValue }}
                      className={`flex items-center justify-between gap-2 px-3 py-2.5 rounded-lg border text-xs font-medium transition-colors cursor-pointer ${
                        active
                          ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-600 text-slate-900 dark:text-slate-100'
                          : 'bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:border-slate-300 dark:hover:border-slate-700'
                      }`}
                    >
                      <span className="truncate">{item.label}</span>
                      {active && (
                        <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                      )}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="lg:col-span-4 space-y-2.5">
              <div className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                {t.settings.fontSizeTitle}
              </div>
              <div className="grid grid-cols-2 gap-2">
                {APP_FONT_SIZES.map((item) => {
                  const active = fontSize === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => onSelectFontSize(item.id)}
                      className={`flex items-center justify-between gap-2 px-3 py-2.5 rounded-lg border text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                        active
                          ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-600 text-slate-900 dark:text-slate-100'
                          : 'bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:border-slate-300 dark:hover:border-slate-700'
                      }`}
                    >
                      <span className="truncate">{t.settings.fontSizes[item.id]}</span>
                      <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                        {item.px}px
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </section>

        {/* Admin-only Server GPS Settings, Backup & Audit Log */}
        {isAdmin && (
          <>
            {!settings ? (
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 text-sm text-slate-500 dark:text-slate-400">
                {t.settings.serverLoading}
              </div>
            ) : (
              <>
                <form
                  onSubmit={handleSave}
                  className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 sm:p-6 space-y-5"
                >
                  <div className="flex items-center gap-2">
                    <Navigation className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                    <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                      {t.settings.serverParamsTitle}
                    </h2>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                    <div>
                      <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                        {t.settings.retentionDays}
                      </label>
                      <input
                        type="number"
                        min={1}
                        max={3650}
                        value={settings.retention_days}
                        onChange={(e) =>
                          setSettings({ ...settings, retention_days: Number(e.target.value) })
                        }
                        className="w-full px-3 py-2 text-sm font-mono bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                        {t.settings.maxAccuracy}
                      </label>
                      <input
                        type="number"
                        min={10}
                        max={5000}
                        value={settings.max_accuracy_m}
                        onChange={(e) =>
                          setSettings({ ...settings, max_accuracy_m: Number(e.target.value) })
                        }
                        className="w-full px-3 py-2 text-sm font-mono bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                        {t.settings.maxSpeed}
                      </label>
                      <input
                        type="number"
                        min={5}
                        max={300}
                        value={settings.max_speed_mps}
                        onChange={(e) =>
                          setSettings({ ...settings, max_speed_mps: Number(e.target.value) })
                        }
                        className="w-full px-3 py-2 text-sm font-mono bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                        {t.settings.minStaySec}
                      </label>
                      <input
                        type="number"
                        min={30}
                        max={7200}
                        value={settings.min_stay_duration_sec}
                        onChange={(e) =>
                          setSettings({ ...settings, min_stay_duration_sec: Number(e.target.value) })
                        }
                        className="w-full px-3 py-2 text-sm font-mono bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                        {t.settings.stayRadius}
                      </label>
                      <input
                        type="number"
                        min={10}
                        max={500}
                        value={settings.stay_radius_m}
                        onChange={(e) =>
                          setSettings({ ...settings, stay_radius_m: Number(e.target.value) })
                        }
                        className="w-full px-3 py-2 text-sm font-mono bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                        {t.settings.defaultInterval}
                      </label>
                      <input
                        type="number"
                        min={5}
                        max={3600}
                        value={settings.default_interval_sec}
                        onChange={(e) =>
                          setSettings({ ...settings, default_interval_sec: Number(e.target.value) })
                        }
                        className="w-full px-3 py-2 text-sm font-mono bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
                      />
                      <div className="flex items-center gap-1 mt-1.5 flex-wrap">
                        {[5, 15, 30, 60, 120].map((sec) => (
                          <button
                            key={sec}
                            type="button"
                            onClick={() => setSettings({ ...settings, default_interval_sec: sec })}
                            className={`px-2 py-0.5 text-[11px] font-mono rounded border cursor-pointer ${
                              settings.default_interval_sec === sec
                                ? 'bg-emerald-600 text-white border-emerald-600'
                                : 'bg-slate-50 dark:bg-slate-950 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-800'
                            }`}
                          >
                            {sec}
                            {t.map.secShort}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                        {t.settings.bufferFlushMin}
                      </label>
                      <input
                        type="number"
                        min={0}
                        max={120}
                        value={settings.buffer_flush_interval_min}
                        onChange={(e) =>
                          setSettings({
                            ...settings,
                            buffer_flush_interval_min: Number(e.target.value),
                          })
                        }
                        className="w-full px-3 py-2 text-sm font-mono bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
                      />
                      <div className="flex items-center gap-1 mt-1.5 flex-wrap">
                        {[0, 5, 15, 30, 60].map((min) => (
                          <button
                            key={min}
                            type="button"
                            onClick={() => setSettings({ ...settings, buffer_flush_interval_min: min })}
                            className={`px-2 py-0.5 text-[11px] font-mono rounded border cursor-pointer ${
                              settings.buffer_flush_interval_min === min
                                ? 'bg-emerald-600 text-white border-emerald-600'
                                : 'bg-slate-50 dark:bg-slate-950 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-800'
                            }`}
                          >
                            {min === 0 ? t.settings.bufferImmediate : `${min}${t.settings.minShort}`}
                          </button>
                        ))}
                      </div>
                      {bufferStatus && (
                        <div className="mt-1.5 text-[11px] font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                          {t.settings.bufferStatusLine(
                            bufferStatus.pending_locations,
                            bufferStatus.max_buffer_points,
                          )}
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-slate-100 dark:border-slate-800">
                    <div className="flex items-center gap-2 flex-wrap">
                      <button
                        type="button"
                        disabled={flushing}
                        onClick={handleFlushBuffer}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg cursor-pointer whitespace-nowrap"
                      >
                        <HardDriveUpload className="w-4 h-4" />
                        <span>{flushing ? t.settings.flushing : t.settings.flushNowBtn}</span>
                      </button>

                      <button
                        type="button"
                        onClick={handleBackup}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg cursor-pointer whitespace-nowrap"
                      >
                        <Database className="w-4 h-4" />
                        <span>{t.settings.downloadBackup}</span>
                      </button>

                      <button
                        type="button"
                        disabled={cleaning}
                        onClick={handleCleanup}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg cursor-pointer whitespace-nowrap"
                      >
                        <Trash2 className="w-4 h-4" />
                        <span>{cleaning ? t.settings.cleaning : t.settings.cleanOld}</span>
                      </button>

                      <button
                        type="button"
                        disabled={recalculating}
                        onClick={handleRecalculate}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg cursor-pointer whitespace-nowrap"
                      >
                        <RefreshCw className={`w-4 h-4 ${recalculating ? 'animate-spin' : ''}`} />
                        <span>{recalculating ? t.settings.recalculating : t.settings.recalculateBtn}</span>
                      </button>
                    </div>

                    <button
                      type="submit"
                      disabled={saving}
                      className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 rounded-lg cursor-pointer whitespace-nowrap"
                    >
                      <Save className="w-4 h-4" />
                      <span>{saving ? t.settings.saving : t.settings.saveSettings}</span>
                    </button>
                  </div>
                </form>

                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
                  <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 text-sm font-semibold text-slate-900 dark:text-slate-100">
                    {t.settings.auditTitle}
                  </div>
                  <div className="overflow-x-auto max-h-80">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                          <th className="py-2.5 px-4">{t.settings.auditTime}</th>
                          <th className="py-2.5 px-4">{t.settings.auditActor}</th>
                          <th className="py-2.5 px-4">{t.settings.auditAction}</th>
                          <th className="py-2.5 px-4">{t.settings.auditTarget}</th>
                          <th className="py-2.5 px-4">{t.settings.auditDetails}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {auditEntries.map((entry) => (
                          <tr key={entry.id}>
                            <td className="py-2 px-4 font-mono text-slate-500 whitespace-nowrap tabular-nums">
                              {formatDateTime(entry.created_at, lang)}
                            </td>
                            <td className="py-2 px-4 font-medium text-slate-800 dark:text-slate-200 whitespace-nowrap">
                              {entry.actor}
                            </td>
                            <td className="py-2 px-4 font-mono text-slate-700 dark:text-slate-300 whitespace-nowrap">
                              {entry.action}
                            </td>
                            <td className="py-2 px-4 font-mono text-slate-500 whitespace-nowrap">
                              {entry.target || '—'}
                            </td>
                            <td className="py-2 px-4 text-slate-600 dark:text-slate-400">
                              {entry.details || '—'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </>
            )}
          </>
        )}
      </div>
    </div>
  );
}
