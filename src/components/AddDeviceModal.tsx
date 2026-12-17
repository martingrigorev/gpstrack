import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import QRCode from 'qrcode';
import { Check, Copy, Download, QrCode, Trash2, X } from 'lucide-react';
import { api } from '../api/client';
import type { ApkInfo, RegistrationLinkRecord, RegistrationLinkResult } from '../types/tracker';
import { formatDateTime } from '../utils/format';
import { getTranslations, type AppLang } from '../utils/i18n';

interface AddDeviceModalProps {
  open: boolean;
  apkInfo: ApkInfo | null;
  lang: AppLang;
  onClose: () => void;
}

export function AddDeviceModal({ open, apkInfo, lang, onClose }: AddDeviceModalProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const [deviceLabel, setDeviceLabel] = useState('');
  const [serverUrl, setServerUrl] = useState(() =>
    typeof window !== 'undefined' ? window.location.origin : '',
  );
  const [intervalSec, setIntervalSec] = useState(30);
  const [ttlMinutes, setTtlMinutes] = useState(30);
  const [generating, setGenerating] = useState(false);
  const [result, setResult] = useState<RegistrationLinkResult | null>(null);
  const [links, setLinks] = useState<RegistrationLinkRecord[]>([]);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [error, setError] = useState('');

  const t = getTranslations(lang);
  const apkUrl =
    apkInfo?.available && apkInfo.url
      ? apkInfo.url
      : 'https://github.com/martingrigorev/gpstrack/releases/latest/download/gpstrack.apk';

  const effectiveHost = (() => {
    try {
      return new URL(serverUrl.trim() || window.location.origin).hostname;
    } catch {
      return typeof window !== 'undefined' ? window.location.hostname : '';
    }
  })();
  const isPrivatePreviewUrl = effectiveHost.startsWith('ais-dev-');

  const loadLinks = useCallback(async () => {
    try {
      const res = await api.getRegistrationLinks();
      setLinks(res.links);
    } catch {
      // ignore modal list error
    }
  }, []);

  useEffect(() => {
    if (open) {
      loadLinks();
    }
  }, [open, loadLinks]);

  useEffect(() => {
    if (result && canvasRef.current) {
      QRCode.toCanvas(canvasRef.current, result.registration_uri, {
        width: 220,
        margin: 2,
        color: { dark: '#0f172a', light: '#ffffff' },
      }).catch(() => {});
    }
  }, [result]);

  if (!open) return null;

  const handleGenerate = async (e: FormEvent) => {
    e.preventDefault();
    setGenerating(true);
    setError('');
    try {
      const res = await api.createRegistrationLink({
        device_label: deviceLabel.trim() || t.addModal.defaultLabel,
        interval_sec: intervalSec,
        ttl_minutes: ttlMinutes,
        server_url: serverUrl.trim() || undefined,
      });
      setResult(res);
      await loadLinks();
    } catch (err) {
      setError(err instanceof Error ? err.message : t.addModal.errorGen);
    } finally {
      setGenerating(false);
    }
  };

  const copyText = async (key: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 1500);
    } catch {
      // ignore clipboard errors
    }
  };

  const deleteLink = async (id: string) => {
    try {
      await api.deleteRegistrationLink(id);
      await loadLinks();
    } catch {
      // ignore
    }
  };

  return (
    <div className="fixed inset-0 z-[1000] bg-slate-950/60 flex items-center justify-center p-4">
      <div className="w-full max-w-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shadow-lg max-h-[90vh] overflow-y-auto">
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2">
            <QrCode className="w-5 h-5 text-emerald-600" />
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              {t.addModal.title}
            </h2>
          </div>
          <div className="flex items-center gap-2">
            <a
              href={apkUrl}
              target={apkInfo?.available ? undefined : '_blank'}
              rel={apkInfo?.available ? undefined : 'noreferrer'}
              download={apkInfo?.available ? 'gpstrack.apk' : undefined}
              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-md whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
              <span>APK</span>
            </a>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 rounded-lg cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        <div className="p-6 space-y-6">
          {isPrivatePreviewUrl && (
            <div className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-xs text-amber-900 dark:text-amber-200 leading-relaxed">
              <strong>{t.addModal.previewWarningTitle}</strong> {t.addModal.previewWarningBody}
            </div>
          )}

          {/* QR generation form */}
          <form onSubmit={handleGenerate} className="grid grid-cols-1 sm:grid-cols-4 gap-3 items-end">
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                {t.addModal.deviceName}
              </label>
              <input
                type="text"
                value={deviceLabel}
                onChange={(e) => setDeviceLabel(e.target.value)}
                placeholder={t.addModal.devicePlaceholder}
                className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                {t.addModal.intervalSec}
              </label>
              <input
                type="number"
                min={5}
                max={3600}
                value={intervalSec}
                onChange={(e) => setIntervalSec(Number(e.target.value) || 30)}
                className="w-full px-3 py-2 text-sm font-mono bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                {t.addModal.ttlMin}
              </label>
              <input
                type="number"
                min={5}
                max={1440}
                value={ttlMinutes}
                onChange={(e) => setTtlMinutes(Number(e.target.value) || 30)}
                className="w-full px-3 py-2 text-sm font-mono bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
              />
            </div>

            <div className="sm:col-span-4 flex items-center gap-1.5 flex-wrap">
              <span className="text-[11px] text-slate-500 dark:text-slate-400 mr-1">
                {t.addModal.quickInterval}
              </span>
              {[5, 15, 30, 60, 120].map((sec) => (
                <button
                  key={sec}
                  type="button"
                  onClick={() => setIntervalSec(sec)}
                  className={`px-2.5 py-1 text-xs font-mono rounded-md border cursor-pointer transition-colors ${
                    intervalSec === sec
                      ? 'bg-emerald-600 text-white border-emerald-600'
                      : 'bg-slate-50 dark:bg-slate-950 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  {sec}
                  {t.map.secShort}
                </button>
              ))}
            </div>

            <div className="sm:col-span-4">
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                {t.addModal.serverUrlLabel}
              </label>
              <input
                type="url"
                value={serverUrl}
                onChange={(e) => setServerUrl(e.target.value)}
                placeholder="https://gps.example.com"
                className="w-full px-3 py-2 text-xs font-mono bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
              />
            </div>

            <div className="sm:col-span-4">
              <button
                type="submit"
                disabled={generating}
                className="w-full py-2.5 px-4 text-xs font-medium text-white bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 rounded-lg cursor-pointer"
              >
                {generating ? t.addModal.generating : t.addModal.generateBtn}
              </button>
            </div>
          </form>

          {error && (
            <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300">
              {error}
            </div>
          )}

          {result && (
            <div className="p-5 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl flex flex-col sm:flex-row items-center gap-6">
              <div className="p-2 bg-white rounded-lg border border-slate-200 shrink-0">
                <canvas ref={canvasRef} />
              </div>

              <div className="flex-1 min-w-0 space-y-3 text-xs w-full">
                <div>
                  <div className="font-semibold text-sm text-slate-900 dark:text-slate-100">
                    {result.device_label}
                  </div>
                  <div className="text-slate-500 dark:text-slate-400">
                    {t.addModal.oneTimeUntil(formatDateTime(result.expires_at, lang))}
                  </div>
                </div>

                <div>
                  <div className="text-slate-500 dark:text-slate-400 mb-1">{t.addModal.regUriLabel}</div>
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      readOnly
                      value={result.registration_uri}
                      className="flex-1 px-2.5 py-1.5 font-mono text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md"
                    />
                    <button
                      type="button"
                      onClick={() => copyText('uri', result.registration_uri)}
                      className="p-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                      title={t.addModal.copyUri}
                    >
                      {copiedKey === 'uri' ? (
                        <Check className="w-4 h-4 text-emerald-600" />
                      ) : (
                        <Copy className="w-4 h-4" />
                      )}
                    </button>
                  </div>
                </div>

                <div>
                  <div className="text-slate-500 dark:text-slate-400 mb-1">
                    {t.addModal.manualTokenLabel}
                  </div>
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      readOnly
                      value={result.token}
                      className="flex-1 px-2.5 py-1.5 font-mono text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md"
                    />
                    <button
                      type="button"
                      onClick={() => copyText('tok', result.token)}
                      className="p-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                      title={t.addModal.copyToken}
                    >
                      {copiedKey === 'tok' ? (
                        <Check className="w-4 h-4 text-emerald-600" />
                      ) : (
                        <Copy className="w-4 h-4" />
                      )}
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}

          {links.length > 0 && (
            <div className="space-y-2">
              <div className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                {t.addModal.recentLinks}
              </div>
              <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden text-xs">
                {links.slice(0, 8).map((l) => {
                  const expired = l.expires_at <= Date.now();
                  return (
                    <div key={l.id} className="px-3.5 py-2.5 flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <span className="font-medium text-slate-800 dark:text-slate-200">
                          {l.device_label}
                        </span>
                        <span className="text-slate-500 ml-2">
                          {l.used_at
                            ? t.addModal.usedAt(formatDateTime(l.used_at, lang))
                            : expired
                              ? t.addModal.expired
                              : t.addModal.activeUntil(formatDateTime(l.expires_at, lang))}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => deleteLink(l.id)}
                        className="p-1 text-slate-400 hover:text-red-600 cursor-pointer"
                        title={t.addModal.deleteTip}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
