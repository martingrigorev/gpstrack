import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as L from 'leaflet';
import {
  Clock,
  Download,
  Minimize2,
  Route,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { api } from '../api/client';
import type { Device, HistoryResponse, MapConfig, TripSegment } from '../types/tracker';
import { formatDateTime, formatDistance, formatDuration, formatSpeedKmh } from '../utils/format';
import { getTranslations, type AppLang } from '../utils/i18n';
import { createOsmTileLayer } from '../utils/leafletOsm';

interface HistoryViewProps {
  devices: Device[];
  mapConfig: MapConfig;
  initialDeviceId: string | null;
  onSelectDevice?: (id: string) => void;
  lang: AppLang;
}

type PresetRange = '6h' | '24h' | '7d' | 'custom';

function createSafePopupElement(text: string): HTMLDivElement {
  const el = document.createElement('div');
  el.className = 'text-xs text-slate-800 dark:text-slate-100';
  el.textContent = text;
  return el;
}

export function HistoryView({
  devices,
  mapConfig,
  initialDeviceId,
  onSelectDevice,
  lang,
}: HistoryViewProps) {
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const baseTileLayerRef = useRef<L.TileLayer | null>(null);
  const routeLayerRef = useRef<L.LayerGroup | null>(null);
  const tripHighlightLayerRef = useRef<L.LayerGroup | null>(null);
  const staysLayerRef = useRef<L.LayerGroup | null>(null);
  const endpointsLayerRef = useRef<L.LayerGroup | null>(null);
  const prevInitialDeviceIdRef = useRef<string | null>(initialDeviceId);
  const lastFitKeyRef = useRef<string>('');
  const historyReqSeqRef = useRef(0);

  const [mapReady, setMapReady] = useState(false);
  const [deviceId, setDeviceId] = useState<string>(initialDeviceId || devices[0]?.id || '');
  const [preset, setPreset] = useState<PresetRange>('24h');
  const [customFrom, setCustomFrom] = useState(() =>
    new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString().slice(0, 16),
  );
  const [customTo, setCustomTo] = useState(() => new Date().toISOString().slice(0, 16));
  const [collapseStays, setCollapseStays] = useState(true);

  const [sidebarTab, setSidebarTab] = useState<'trips' | 'stops'>('trips');
  const [selectedTripIdx, setSelectedTripIdx] = useState<number | null>(null);

  const [panelOpen, setPanelOpen] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 1024 : true,
  );
  const [history, setHistory] = useState<HistoryResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const t = getTranslations(lang);
  const hasDevices = devices.length > 0;

  useEffect(() => {
    if (initialDeviceId !== prevInitialDeviceIdRef.current) {
      prevInitialDeviceIdRef.current = initialDeviceId;
      if (initialDeviceId && devices.some((d) => d.id === initialDeviceId)) {
        setDeviceId(initialDeviceId);
        return;
      }
    }
    if ((!deviceId || !devices.some((d) => d.id === deviceId)) && devices[0]) {
      setDeviceId(devices[0].id);
    }
  }, [devices, initialDeviceId, deviceId]);

  const computeRange = useCallback((): { fromMs: number; toMs: number } => {
    const now = Date.now();
    if (preset === '6h') return { fromMs: now - 6 * 3600 * 1000, toMs: now };
    if (preset === '24h') return { fromMs: now - 24 * 3600 * 1000, toMs: now };
    if (preset === '7d') return { fromMs: now - 7 * 24 * 3600 * 1000, toMs: now };
    const fromParsed = Date.parse(customFrom);
    const toParsed = Date.parse(customTo);
    return {
      fromMs: Number.isFinite(fromParsed) ? fromParsed : now - 24 * 3600 * 1000,
      toMs: Number.isFinite(toParsed) ? toParsed : now,
    };
  }, [preset, customFrom, customTo]);

  const loadHistory = useCallback(async () => {
    if (!deviceId) {
      setHistory(null);
      return;
    }
    const reqSeq = ++historyReqSeqRef.current;
    setLoading(true);
    setError('');
    setSelectedTripIdx(null);
    try {
      const { fromMs, toMs } = computeRange();
      const res = await api.getDeviceHistory(deviceId, fromMs, toMs, false);
      if (reqSeq !== historyReqSeqRef.current) return;
      setHistory(res);
    } catch (err) {
      if (reqSeq !== historyReqSeqRef.current) return;
      setError(err instanceof Error ? err.message : t.history.loadError);
    } finally {
      if (reqSeq === historyReqSeqRef.current) {
        setLoading(false);
      }
    }
  }, [deviceId, computeRange, t.history.loadError]);

  useEffect(() => {
    loadHistory();
  }, [loadHistory]);

  const validPoints = useMemo(
    () => (history ? history.points.filter((p) => p.is_filtered === 0) : []),
    [history],
  );

  const displayPoints = useMemo(() => {
    if (!collapseStays || !history?.stays?.length || validPoints.length === 0) {
      return validPoints;
    }
    const stays = history.stays;
    const collapsed: typeof validPoints = [];
    let activeStayIdx = -1;

    for (let i = 0; i < validPoints.length; i += 1) {
      const pt = validPoints[i];
      const stayIdx = stays.findIndex(
        (s) => pt.recorded_at >= s.started_at && pt.recorded_at <= s.ended_at,
      );
      if (stayIdx !== -1) {
        if (activeStayIdx !== stayIdx) {
          const st = stays[stayIdx];
          collapsed.push({
            ...pt,
            lat: st.lat,
            lng: st.lng,
            speed: 0,
          });
          activeStayIdx = stayIdx;
        }
      } else {
        activeStayIdx = -1;
        collapsed.push(pt);
      }
    }

    return collapsed;
  }, [validPoints, history, collapseStays]);

  // Initialize Leaflet map
  useEffect(() => {
    if (!hasDevices || !mapContainerRef.current || mapRef.current) return;
    const container = mapContainerRef.current;

    const map = L.map(container, {
      center: [55.7558, 37.6173],
      zoom: 5,
      zoomControl: true,
    });

    baseTileLayerRef.current = createOsmTileLayer(mapConfig).addTo(map);

    routeLayerRef.current = L.layerGroup().addTo(map);
    tripHighlightLayerRef.current = L.layerGroup().addTo(map);
    staysLayerRef.current = L.layerGroup().addTo(map);
    endpointsLayerRef.current = L.layerGroup().addTo(map);

    const resizeObserver = new ResizeObserver(() => {
      map.invalidateSize({ animate: false });
    });
    resizeObserver.observe(container);

    mapRef.current = map;
    setMapReady(true);

    return () => {
      setMapReady(false);
      resizeObserver.disconnect();
      routeLayerRef.current = null;
      tripHighlightLayerRef.current = null;
      staysLayerRef.current = null;
      endpointsLayerRef.current = null;
      baseTileLayerRef.current = null;
      map.remove();
      mapRef.current = null;
    };
  }, [mapConfig, hasDevices]);

  // Draw route, selected trip highlight, stays, and endpoints
  useEffect(() => {
    const map = mapRef.current;
    const routeLayer = routeLayerRef.current;
    const tripLayer = tripHighlightLayerRef.current;
    const staysLayer = staysLayerRef.current;
    const endpointsLayer = endpointsLayerRef.current;
    if (!map || !mapReady || !routeLayer || !tripLayer || !staysLayer || !endpointsLayer) {
      return;
    }

    routeLayer.clearLayers();
    tripLayer.clearLayers();
    staysLayer.clearLayers();
    endpointsLayer.clearLayers();

    if (!history) return;

    const routeColor = history.device.color || '#059669';
    const routePoints = displayPoints;
    const routeLatLngs: L.LatLngTuple[] = routePoints.map((p) => [p.lat, p.lng]);

    if (routeLatLngs.length >= 2) {
      L.polyline(routeLatLngs, {
        color: routeColor,
        weight: 4,
        opacity: 0.92,
      }).addTo(routeLayer);
    }

    const selectedTrip: TripSegment | null =
      selectedTripIdx !== null && history.trips?.[selectedTripIdx] ? history.trips[selectedTripIdx] : null;
    if (selectedTrip) {
      const tripLatLngs: L.LatLngTuple[] = validPoints
        .filter((p) => p.recorded_at >= selectedTrip.started_at && p.recorded_at <= selectedTrip.ended_at)
        .map((p) => [p.lat, p.lng]);
      if (tripLatLngs.length >= 2) {
        L.polyline(tripLatLngs, {
          color: '#f59e0b',
          weight: 6,
          opacity: 0.95,
        }).addTo(tripLayer);
      }
    }

    for (const stay of history.stays) {
      const label =
        t.history.stayPopup(
          formatDuration(stay.duration_sec, lang),
          formatDateTime(stay.started_at, lang),
        ) + (stay.address ? ` — ${stay.address}` : '');
      L.circleMarker([stay.lat, stay.lng], {
        radius: 8,
        color: '#b45309',
        weight: 2,
        fillColor: '#f59e0b',
        fillOpacity: 0.88,
      })
        .bindPopup(createSafePopupElement(label), { maxWidth: 280 })
        .addTo(staysLayer);
    }

    if (routePoints.length > 0) {
      const startPt = routePoints[0];
      const endPt = routePoints[routePoints.length - 1];
      const startLabel = `${t.history.startLabel}: ${formatDateTime(validPoints[0]?.recorded_at ?? startPt.recorded_at, lang)}`;
      const finishLabel = `${t.history.finishLabel}: ${formatDateTime(validPoints[validPoints.length - 1]?.recorded_at ?? endPt.recorded_at, lang)} (${formatSpeedKmh(validPoints[validPoints.length - 1]?.speed ?? endPt.speed, lang)})`;

      L.circleMarker([startPt.lat, startPt.lng], {
        radius: 6,
        color: '#ffffff',
        weight: 2,
        fillColor: '#0284c7',
        fillOpacity: 1,
      })
        .bindPopup(createSafePopupElement(startLabel), { maxWidth: 280 })
        .addTo(endpointsLayer);

      L.circleMarker([endPt.lat, endPt.lng], {
        radius: 7,
        color: '#ffffff',
        weight: 2,
        fillColor: routeColor,
        fillOpacity: 1,
      })
        .bindPopup(createSafePopupElement(finishLabel), { maxWidth: 280 })
        .addTo(endpointsLayer);
    }

    const fitLatLngs: L.LatLngTuple[] =
      routeLatLngs.length > 0
        ? routeLatLngs
        : history.device.last_lat !== null && history.device.last_lng !== null
          ? [[history.device.last_lat, history.device.last_lng]]
          : [];

    const fitKey = `${history.device.id}:${preset}:${preset === 'custom' ? `${customFrom}-${customTo}` : ''}:${history.points[0]?.id ?? 0}:${history.points[history.points.length - 1]?.id ?? 0}:${fitLatLngs.length}`;
    if (fitLatLngs.length > 0 && lastFitKeyRef.current !== fitKey) {
      lastFitKeyRef.current = fitKey;
      if (fitLatLngs.length === 1) {
        map.setView(fitLatLngs[0], 14, { animate: false });
      } else {
        map.fitBounds(L.latLngBounds(fitLatLngs), {
          padding: [44, 44],
          maxZoom: 16,
          animate: false,
        });
      }
    }
  }, [
    history,
    validPoints,
    displayPoints,
    selectedTripIdx,
    preset,
    customFrom,
    customTo,
    lang,
    t,
    mapReady,
  ]);


  const handleExport = async (format: 'csv' | 'gpx' | 'kml') => {
    if (!deviceId) return;
    const { fromMs, toMs } = computeRange();
    try {
      await api.downloadBlob(
        `/api/devices/${encodeURIComponent(deviceId)}/export.${format}?from=${fromMs}&to=${toMs}`,
        `gpstrack-${deviceId}.${format}`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : t.history.csvError);
    }
  };

  const handleFocusTrip = (trip: TripSegment, idx: number) => {
    setSelectedTripIdx((curr) => (curr === idx ? null : idx));
    const map = mapRef.current;
    if (!map) return;
    const tripLatLngs: L.LatLngTuple[] = validPoints
      .filter((p) => p.recorded_at >= trip.started_at && p.recorded_at <= trip.ended_at)
      .map((p) => [p.lat, p.lng]);
    if (tripLatLngs.length >= 2) {
      map.fitBounds(L.latLngBounds(tripLatLngs), {
        padding: [52, 52],
        maxZoom: 16,
        animate: true,
      });
    } else {
      map.flyTo([trip.start_lat, trip.start_lng], 15, { duration: 0.45 });
    }
    if (typeof window !== 'undefined' && window.innerWidth < 1024) {
      setPanelOpen(false);
    }
  };

  if (devices.length === 0) {
    return (
      <div className="flex-1 flex items-center justify-center p-8 text-center">
        <div className="max-w-sm space-y-2">
          <Route className="w-10 h-10 text-slate-300 dark:text-slate-700 mx-auto" />
          <div className="text-base font-semibold text-slate-800 dark:text-slate-200">
            {t.history.noDevices}
          </div>
          <p className="text-sm text-slate-500 dark:text-slate-400">{t.history.noDevicesHint}</p>
        </div>
      </div>
    );
  }

  const tripsList = history?.trips || [];

  return (
    <div className="relative flex-1 flex flex-col lg:flex-row overflow-hidden">
      {panelOpen && (
        <div
          className="fixed inset-0 z-[650] bg-slate-950/45 lg:hidden"
          onClick={() => setPanelOpen(false)}
        />
      )}

      <aside
        className={`fixed lg:static inset-y-0 left-0 z-[700] lg:z-10 w-80 max-w-[85vw] lg:w-96 bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800 flex flex-col overflow-y-auto shrink-0 transition-transform duration-200 ease-out ${
          panelOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'
        }`}
      >
        <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between lg:hidden">
          <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            {t.history.routeParams}
          </span>
          <button
            type="button"
            onClick={() => setPanelOpen(false)}
            aria-label={t.history.closePanel}
            className="min-h-[36px] min-w-[36px] flex items-center justify-center text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 rounded-lg cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 border-b border-slate-200 dark:border-slate-800 space-y-3">
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
              {t.history.device}
            </label>
            <select
              value={deviceId}
              onChange={(e) => {
                const nextId = e.target.value;
                setDeviceId(nextId);
                onSelectDevice?.(nextId);
              }}
              className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600"
            >
              {devices.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <div className="text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
              {t.history.period}
            </div>
            <div className="grid grid-cols-4 gap-1 p-1 bg-slate-100 dark:bg-slate-950 rounded-lg">
              {(
                [
                  { id: '6h', label: t.history.range6h },
                  { id: '24h', label: t.history.range24h },
                  { id: '7d', label: t.history.range7d },
                  { id: 'custom', label: t.history.rangeCustom },
                ] as const
              ).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setPreset(item.id)}
                  className={`py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                    preset === item.id
                      ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-sm'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>

          {preset === 'custom' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 gap-2">
              <input
                type="datetime-local"
                value={customFrom}
                onChange={(e) => setCustomFrom(e.target.value)}
                className="px-3 py-1.5 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
              />
              <input
                type="datetime-local"
                value={customTo}
                onChange={(e) => setCustomTo(e.target.value)}
                className="px-3 py-1.5 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
              />
            </div>
          )}

          <div className="pt-1">
            <label className="inline-flex items-center gap-1.5 text-xs text-slate-700 dark:text-slate-300 cursor-pointer whitespace-nowrap">
              <input
                type="checkbox"
                checked={collapseStays}
                onChange={(e) => setCollapseStays(e.target.checked)}
                className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-600"
              />
              <Minimize2 className="w-3.5 h-3.5 text-slate-400" />
              <span>{t.history.collapseStays}</span>
            </label>
          </div>
        </div>

        {error && (
          <div className="m-4 p-3 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300">
            {error}
          </div>
        )}

        {history && (
          <div className="p-4 space-y-4">
            <div className="grid grid-cols-2 gap-3 text-xs">
              <div className="p-3 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg">
                <div className="text-slate-500 dark:text-slate-400">{t.history.distance}</div>
                <div className="text-base font-semibold font-mono text-slate-900 dark:text-slate-100 tabular-nums mt-0.5">
                  {formatDistance(history.stats.distance_meters, lang)}
                </div>
              </div>
              <div className="p-3 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg">
                <div className="text-slate-500 dark:text-slate-400">{t.history.points}</div>
                <div className="text-base font-semibold font-mono text-slate-900 dark:text-slate-100 tabular-nums mt-0.5">
                  {history.stats.valid_points}
                  {history.stats.filtered_points > 0
                    ? t.history.noiseSuffix(history.stats.filtered_points)
                    : ''}
                </div>
              </div>
            </div>

            {!loading && history.points.length === 0 && (
              <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs text-slate-600 dark:text-slate-400 space-y-2">
                <div>{t.history.emptyRangeHint}</div>
                {preset !== '7d' && (
                  <button
                    type="button"
                    onClick={() => setPreset('7d')}
                    className="px-2.5 py-1 text-xs font-medium text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 rounded-md hover:bg-emerald-100 dark:hover:bg-emerald-950/70 cursor-pointer"
                  >
                    {t.history.try7d}
                  </button>
                )}
              </div>
            )}

            {!loading && validPoints.length === 0 && history.stats.filtered_points > 0 && (
              <div className="p-3 rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900 text-xs text-amber-800 dark:text-amber-300">
                {t.history.onlyFilteredHint}
              </div>
            )}

            <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-950 rounded-lg">
              <button
                type="button"
                onClick={() => setSidebarTab('trips')}
                className={`flex-1 py-1.5 px-2 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                  sidebarTab === 'trips'
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-sm'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                {t.history.tabTrips(tripsList.length)}
              </button>
              <button
                type="button"
                onClick={() => setSidebarTab('stops')}
                className={`flex-1 py-1.5 px-2 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                  sidebarTab === 'stops'
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-sm'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                {t.history.tabStops(history.stays.length)}
              </button>
            </div>

            {sidebarTab === 'trips' ? (
              tripsList.length === 0 ? (
                <p className="text-xs text-slate-500 dark:text-slate-400">{t.history.noTrips}</p>
              ) : (
                <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
                  {tripsList.map((trip, idx) => {
                    const active = selectedTripIdx === idx;
                    return (
                      <button
                        key={`${trip.started_at}-${idx}`}
                        type="button"
                        onClick={() => handleFocusTrip(trip, idx)}
                        className={`w-full text-left p-3 transition-colors cursor-pointer ${
                          active
                            ? 'bg-amber-50 dark:bg-amber-950/30'
                            : 'hover:bg-slate-50 dark:hover:bg-slate-800/50'
                        }`}
                      >
                        <div className="flex items-center justify-between text-xs font-medium text-slate-900 dark:text-slate-100">
                          <span className="inline-flex items-center gap-1.5">
                            <Route className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                            <span>{t.history.tripItem(idx)}</span>
                          </span>
                          <span className="font-mono text-emerald-700 dark:text-emerald-400 tabular-nums">
                            {formatDistance(trip.distance_meters, lang)}
                          </span>
                        </div>
                        <div className="text-xs text-slate-600 dark:text-slate-300 mt-1 tabular-nums">
                          {t.history.tripMeta(
                            formatDistance(trip.distance_meters, lang),
                            formatDuration(trip.duration_sec, lang),
                            `${Math.round(trip.avg_speed_kmh)} ${lang === 'ru' ? 'км/ч' : 'km/h'}`,
                          )}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                          {formatDateTime(trip.started_at, lang)} — {formatDateTime(trip.ended_at, lang)}
                        </div>
                        {(trip.start_address || trip.end_address) && (
                          <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 truncate">
                            {trip.start_address || '…'} → {trip.end_address || '…'}
                          </div>
                        )}
                      </button>
                    );
                  })}
                </div>
              )
            ) : (
              <div>
                {history.stays.length === 0 ? (
                  <p className="text-xs text-slate-500 dark:text-slate-400">{t.history.noStays}</p>
                ) : (
                  <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
                    {history.stays.map((stay, idx) => (
                      <button
                        key={`${stay.started_at}-${idx}`}
                        type="button"
                        onClick={() => {
                          mapRef.current?.flyTo([stay.lat, stay.lng], 16, { duration: 0.45 });
                          if (typeof window !== 'undefined' && window.innerWidth < 1024) {
                            setPanelOpen(false);
                          }
                        }}
                        className="w-full text-left p-3 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors cursor-pointer"
                      >
                        <div className="flex items-center justify-between text-xs font-medium text-slate-900 dark:text-slate-100">
                          <span className="inline-flex items-center gap-1.5">
                            <Clock className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                            <span>{t.history.stayItem(idx)}</span>
                          </span>
                          <span className="font-mono text-amber-700 dark:text-amber-400 tabular-nums">
                            {formatDuration(stay.duration_sec, lang)}
                          </span>
                        </div>
                        <div className="text-xs text-slate-500 dark:text-slate-400 mt-1 tabular-nums">
                          {formatDateTime(stay.started_at, lang)} — {formatDateTime(stay.ended_at, lang)}
                        </div>
                        {stay.address && (
                          <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 truncate">
                            {stay.address}
                          </div>
                        )}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {loading && (
          <div className="p-4 text-xs text-slate-500 dark:text-slate-400">{t.history.loadingPoints}</div>
        )}

        <div className="mt-auto px-4 py-2.5 border-t border-slate-200 dark:border-slate-800 flex items-center justify-end gap-1.5">
          {(['csv', 'gpx', 'kml'] as const).map((fmt) => (
            <button
              key={fmt}
              type="button"
              onClick={() => handleExport(fmt)}
              className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 bg-slate-100/70 dark:bg-slate-800/70 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-md transition-colors cursor-pointer whitespace-nowrap"
            >
              <Download className="w-3 h-3" />
              <span>{t.history[fmt]}</span>
            </button>
          ))}
        </div>
      </aside>

      <div className="relative flex-1 h-full">
        {/* Mobile Filter Button */}
        <div className="absolute top-3 right-3 z-[450] lg:hidden">
          <button
            type="button"
            onClick={() => setPanelOpen(true)}
            className="inline-flex items-center gap-1.5 min-h-[38px] px-3 py-1.5 text-xs font-medium bg-white/95 dark:bg-slate-900/95 backdrop-blur-sm text-slate-800 dark:text-slate-100 border border-slate-200 dark:border-slate-700 rounded-lg shadow-sm hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
          >
            <SlidersHorizontal className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
            <span>{t.history.routeFilterBtn}</span>
          </button>
        </div>

        <div ref={mapContainerRef} className="w-full h-full z-0" />
      </div>
    </div>
  );
}
