import { Fragment, useState } from 'react';
import { Download, Pause, Pencil, Play, Plus, ShieldOff, Smartphone, Trash2 } from 'lucide-react';
import { api } from '../api/client';
import type { ApkInfo, Device } from '../types/tracker';
import { formatCoords, formatRelativeTime } from '../utils/format';
import { getTranslations, type AppLang } from '../utils/i18n';
import { ColorDot } from './ColorDot';
import { ColorPicker } from './ColorPicker';

interface DevicesViewProps {
  devices: Device[];
  apkInfo: ApkInfo | null;
  onRefresh: () => void;
  onOpenAddDevice: () => void;
  lang: AppLang;
}

export function DevicesView({
  devices,
  apkInfo,
  onRefresh,
  onOpenAddDevice,
  lang,
}: DevicesViewProps) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [editInterval, setEditInterval] = useState('30');
  const [editColor, setEditColor] = useState('#059669');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState('');

  const t = getTranslations(lang);
  const apkUrl =
    apkInfo?.available && apkInfo.url
      ? apkInfo.url
      : 'https://github.com/martingrigorev/gpstrack/releases/latest/download/gpstrack.apk';

  const startEdit = (dev: Device) => {
    setEditingId(dev.id);
    setEditName(dev.name);
    setEditInterval(String(dev.interval_sec));
    setEditColor(dev.color || '#059669');
    setError('');
  };

  const saveEdit = async (deviceId: string) => {
    setBusyId(deviceId);
    setError('');
    try {
      await api.updateDevice(deviceId, {
        name: editName.trim(),
        interval_sec: Number(editInterval) || 30,
        color: editColor,
      });
      setEditingId(null);
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : t.devices.saveError);
    } finally {
      setBusyId(null);
    }
  };

  const togglePause = async (dev: Device) => {
    setBusyId(dev.id);
    setError('');
    try {
      await api.updateDevice(dev.id, { status: dev.status === 'paused' ? 'active' : 'paused' });
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : t.devices.statusError);
    } finally {
      setBusyId(null);
    }
  };

  const handleRevoke = async (dev: Device) => {
    setBusyId(dev.id);
    setError('');
    try {
      await api.revokeDevice(dev.id);
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : t.devices.revokeError);
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (dev: Device) => {
    setBusyId(dev.id);
    setError('');
    try {
      await api.deleteDevice(dev.id);
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : t.devices.deleteError);
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="flex-1 overflow-y-auto p-4 sm:p-6">
      <div className="max-w-6xl mx-auto space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <h1 className="text-xl font-semibold text-slate-900 dark:text-slate-100">
            {t.devices.title}
          </h1>

          <div className="flex items-center gap-2.5 flex-wrap">
            <a
              href={apkUrl}
              target={apkInfo?.available ? undefined : '_blank'}
              rel={apkInfo?.available ? undefined : 'noreferrer'}
              download={apkInfo?.available ? 'gpstrack.apk' : undefined}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <Download className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
              <span>gpstrack.apk</span>
            </a>

            <button
              type="button"
              onClick={onOpenAddDevice}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>{t.addDevice}</span>
            </button>
          </div>
        </div>

        {error && (
          <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300">
            {error}
          </div>
        )}

        {devices.length === 0 ? (
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-10 text-center space-y-3">
            <Smartphone className="w-10 h-10 text-slate-300 dark:text-slate-700 mx-auto" />
            <div className="text-base font-semibold text-slate-900 dark:text-slate-100">
              {t.devices.emptyTitle}
            </div>
            <p className="text-sm text-slate-500 dark:text-slate-400 max-w-md mx-auto">
              {t.devices.emptyHint}
            </p>
            <div className="pt-2">
              <button
                type="button"
                onClick={onOpenAddDevice}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg cursor-pointer whitespace-nowrap"
              >
                <Plus className="w-4 h-4" />
                <span>{t.devices.createQr}</span>
              </button>
            </div>
          </div>
        ) : (
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-500 dark:text-slate-400">
                  <th className="py-3 px-4">{t.devices.colDevice}</th>
                  <th className="py-3 px-4">{t.devices.colStatus}</th>
                  <th className="py-3 px-4">{t.devices.colInterval}</th>
                  <th className="py-3 px-4">{t.devices.colCoords}</th>
                  <th className="py-3 px-4">{t.devices.colActivity}</th>
                  <th className="py-3 px-4 text-right">{t.devices.colActions}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {devices.map((dev) => {
                  const isEditing = editingId === dev.id;
                  const busy = busyId === dev.id;
                  const takenByOthers = devices
                    .filter((other) => other.id !== dev.id && other.color)
                    .map((other) => ({ color: other.color, ownerLabel: other.name }));

                  return (
                    <Fragment key={dev.id}>
                      <tr className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                        <td className="py-3 px-4">
                          {isEditing ? (
                            <input
                              type="text"
                              value={editName}
                              onChange={(e) => setEditName(e.target.value)}
                              className="w-48 px-2.5 py-1.5 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md"
                            />
                          ) : (
                            <div className="flex items-center gap-3">
                              <ColorDot color={dev.color} size="md" />
                              <div>
                                <div className="font-medium text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                                  <span>{dev.name}</span>
                                </div>
                                <div className="text-xs text-slate-500 dark:text-slate-400">
                                  {dev.device_model || 'Android'} · <span className="font-mono">{dev.id}</span>
                                </div>
                              </div>
                            </div>
                          )}
                        </td>

                        <td className="py-3 px-4 whitespace-nowrap text-xs font-medium">
                          {dev.status === 'revoked' ? (
                            <span className="text-red-600 dark:text-red-400">{t.devices.statusRevoked}</span>
                          ) : dev.status === 'paused' ? (
                            <span className="text-amber-600 dark:text-amber-400">{t.devices.statusPaused}</span>
                          ) : dev.online ? (
                            <span className="text-emerald-600 dark:text-emerald-400">{t.devices.statusOnline}</span>
                          ) : (
                            <span className="text-slate-500 dark:text-slate-400">{t.devices.statusOffline}</span>
                          )}
                        </td>

                        <td className="py-3 px-4 whitespace-nowrap font-mono text-xs tabular-nums">
                          {isEditing ? (
                            <div className="flex items-center gap-1.5">
                              <input
                                type="number"
                                min={5}
                                max={3600}
                                value={editInterval}
                                onChange={(e) => setEditInterval(e.target.value)}
                                className="w-20 px-2 py-1 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md"
                              />
                              {[5, 15, 30, 60].map((sec) => (
                                <button
                                  key={sec}
                                  type="button"
                                  onClick={() => setEditInterval(String(sec))}
                                  className={`px-1.5 py-1 text-[11px] rounded border cursor-pointer whitespace-nowrap ${
                                    Number(editInterval) === sec
                                      ? 'bg-emerald-600 text-white border-emerald-600'
                                      : 'bg-slate-50 dark:bg-slate-950 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                                  }`}
                                >
                                  {sec}
                                  {t.map.secShort}
                                </button>
                              ))}
                            </div>
                          ) : (
                            `${dev.interval_sec} ${t.devices.secUnit}`
                          )}
                        </td>

                        <td className="py-3 px-4 font-mono text-xs text-slate-600 dark:text-slate-400 tabular-nums whitespace-nowrap">
                          {formatCoords(dev.last_lat, dev.last_lng, lang)}
                        </td>

                        <td className="py-3 px-4 text-xs text-slate-600 dark:text-slate-400 whitespace-nowrap">
                          {formatRelativeTime(dev.last_seen_at, lang)}
                          {dev.last_battery !== null ? ` · ${dev.last_battery}%` : ''}
                        </td>

                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          {isEditing ? (
                            <div className="inline-flex items-center gap-2">
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => saveEdit(dev.id)}
                                className="px-2.5 py-1 text-xs font-medium text-white bg-emerald-600 hover:bg-emerald-700 rounded-md cursor-pointer whitespace-nowrap"
                              >
                                {t.devices.save}
                              </button>
                              <button
                                type="button"
                                onClick={() => setEditingId(null)}
                                className="px-2.5 py-1 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-md cursor-pointer whitespace-nowrap"
                              >
                                {t.devices.cancel}
                              </button>
                            </div>
                          ) : (
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => startEdit(dev)}
                                className="p-1.5 text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 rounded-md hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                                title={t.devices.editTip}
                              >
                                <Pencil className="w-4 h-4" />
                              </button>
                              {dev.status !== 'revoked' && (
                                <>
                                  <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() => togglePause(dev)}
                                    className="p-1.5 text-slate-500 hover:text-amber-600 rounded-md hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                                    title={dev.status === 'paused' ? t.devices.resumeTip : t.devices.pauseTip}
                                  >
                                    {dev.status === 'paused' ? (
                                      <Play className="w-4 h-4" />
                                    ) : (
                                      <Pause className="w-4 h-4" />
                                    )}
                                  </button>
                                  <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() => handleRevoke(dev)}
                                    className="p-1.5 text-slate-500 hover:text-red-600 rounded-md hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                                    title={t.devices.revokeTip}
                                  >
                                    <ShieldOff className="w-4 h-4" />
                                  </button>
                                </>
                              )}
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => handleDelete(dev)}
                                className="p-1.5 text-slate-500 hover:text-red-600 rounded-md hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                                title={t.devices.deleteTip}
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </div>
                          )}
                        </td>
                      </tr>

                      {isEditing && (
                        <tr className="bg-slate-50/70 dark:bg-slate-950/60">
                          <td colSpan={6} className="px-4 py-3">
                            <ColorPicker
                              color={editColor}
                              takenColors={takenByOthers}
                              onChangeColor={setEditColor}
                              label={t.devices.colorFor(editName || dev.name)}
                              lang={lang}
                            />
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
