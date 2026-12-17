import { useEffect, useMemo, useRef, useState } from 'react';
import * as L from 'leaflet';
import {
  ChevronLeft,
  ChevronRight,
  Compass,
  Crosshair,
  ExternalLink,
  List,
  LocateFixed,
  MapPin,
  Navigation,
  Plus,
  Search,
  X,
} from 'lucide-react';
import { api } from '../api/client';
import type { AuthUser, Device, MapConfig } from '../types/tracker';
import { formatCoords, formatDistance, formatRelativeTime, formatSpeedKmh } from '../utils/format';
import { getTranslations, type AppLang } from '../utils/i18n';
import { createOsmTileLayer } from '../utils/leafletOsm';
import { ColorDot } from './ColorDot';

interface MapViewProps {
  user: AuthUser;
  devices: Device[];
  mapConfig: MapConfig;
  selectedDeviceId: string | null;
  onSelectDevice: (id: string) => void;
  onOpenAddDevice: () => void;
  onOpenHistory: (deviceId: string) => void;
  lang: AppLang;
}

interface MarkerAnimState {
  fromLat: number;
  fromLng: number;
  toLat: number;
  toLng: number;
  currentLat: number;
  currentLng: number;
  fromBearing: number;
  toBearing: number;
  currentBearing: number;
  hasBearing: boolean;
  startTime: number;
  durationMs: number;
  animating: boolean;
}

interface MarkerEntry {
  marker: L.Marker;
  accuracyCircle: L.Circle | null;
  arrowEl: HTMLDivElement;
  headingEl: HTMLDivElement;
  dotEl: HTMLDivElement;
  captionEl: HTMLDivElement;
  popupEl: HTMLDivElement;
  anim: MarkerAnimState;
}

function haversineMeters(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371000;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function computeBearingDeg(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const phi1 = toRad(lat1);
  const phi2 = toRad(lat2);
  const dLambda = toRad(lng2 - lng1);
  const y = Math.sin(dLambda) * Math.cos(phi2);
  const x =
    Math.cos(phi1) * Math.sin(phi2) -
    Math.sin(phi1) * Math.cos(phi2) * Math.cos(dLambda);
  const theta = Math.atan2(y, x);
  return ((theta * 180) / Math.PI + 360) % 360;
}

function shortestAngleDelta(fromDeg: number, toDeg: number): number {
  return ((((toDeg - fromDeg) % 360) + 540) % 360) - 180;
}

export function MapView({
  user,
  devices,
  mapConfig,
  selectedDeviceId,
  onSelectDevice,
  onOpenAddDevice,
  onOpenHistory,
  lang,
}: MapViewProps) {
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const baseTileLayerRef = useRef<L.TileLayer | null>(null);
  const accuracyLayerRef = useRef<L.LayerGroup | null>(null);
  const liveTrailLayerRef = useRef<L.LayerGroup | null>(null);
  const markersRef = useRef<Map<string, MarkerEntry>>(new Map());
  const animRafRef = useRef<number | null>(null);
  const initialFitDoneRef = useRef(false);
  const followingRef = useRef(false);
  const observerMarkerRef = useRef<L.CircleMarker | null>(null);

  const [mapReady, setMapReady] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 768 : true,
  );
  const [cardDismissed, setCardDismissed] = useState(false);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'online'>('all');
  const [followingSelected, setFollowingSelected] = useState(false);
  const [observerPos, setObserverPos] = useState<{ lat: number; lng: number } | null>(null);
  const [locatingMe, setLocatingMe] = useState(false);
  const [geoError, setGeoError] = useState('');

  const t = getTranslations(lang);
  const isAdmin = user.role === 'admin';

  useEffect(() => {
    followingRef.current = followingSelected;
  }, [followingSelected]);

  const filteredDevices = useMemo(() => {
    const q = search.trim().toLowerCase();
    return devices.filter((d) => {
      if (statusFilter === 'online' && !d.online) return false;
      if (!q) return true;
      return (
        d.name.toLowerCase().includes(q) ||
        d.device_model.toLowerCase().includes(q) ||
        d.id.toLowerCase().includes(q) ||
        (d.last_address || '').toLowerCase().includes(q)
      );
    });
  }, [devices, search, statusFilter]);

  const selectedDevice = useMemo(
    () => devices.find((d) => d.id === selectedDeviceId) || null,
    [devices, selectedDeviceId],
  );

  // Initialize Leaflet map
  useEffect(() => {
    if (!mapContainerRef.current || mapRef.current) return;

    const container = mapContainerRef.current;
    const map = L.map(container, {
      center: [55.7558, 37.6173],
      zoom: 4,
      zoomControl: true,
    });

    const tileLayer = createOsmTileLayer(mapConfig).addTo(map);
    baseTileLayerRef.current = tileLayer;

    accuracyLayerRef.current = L.layerGroup().addTo(map);
    liveTrailLayerRef.current = L.layerGroup().addTo(map);

    map.on('dragstart', () => {
      if (followingRef.current) {
        setFollowingSelected(false);
      }
    });

    const resizeObserver = new ResizeObserver(() => {
      map.invalidateSize({ animate: false });
    });
    resizeObserver.observe(container);

    mapRef.current = map;
    setMapReady(true);
    const markersMap = markersRef.current;

    return () => {
      setMapReady(false);
      if (animRafRef.current !== null) {
        cancelAnimationFrame(animRafRef.current);
        animRafRef.current = null;
      }
      resizeObserver.disconnect();
      observerMarkerRef.current?.remove();
      observerMarkerRef.current = null;
      markersMap.forEach((entry) => {
        entry.accuracyCircle?.remove();
        entry.marker.remove();
      });
      markersMap.clear();
      accuracyLayerRef.current = null;
      liveTrailLayerRef.current = null;
      baseTileLayerRef.current = null;
      map.remove();
      mapRef.current = null;
    };
  }, [mapConfig]);

  // Resize Leaflet canvas when sidebar toggles
  useEffect(() => {
    const timer = setTimeout(() => {
      mapRef.current?.invalidateSize({ animate: false });
    }, 220);
    return () => clearTimeout(timer);
  }, [sidebarOpen]);

  // Fetch and render last 20 minutes of movement trail for the selected device
  const selectedLastSeen = selectedDevice?.last_seen_at ?? 0;
  const selectedColor = selectedDevice?.color || '#059669';
  useEffect(() => {
    const trailLayer = liveTrailLayerRef.current;
    if (!trailLayer || !mapReady) return;

    let cancelled = false;
    if (!selectedDeviceId) {
      trailLayer.clearLayers();
      return;
    }

    const loadTrail = async () => {
      try {
        const now = Date.now();
        const res = await api.getDeviceHistory(selectedDeviceId, now - 20 * 60 * 1000, now, false);
        if (cancelled) return;
        trailLayer.clearLayers();
        const latLngs: L.LatLngTuple[] = res.points
          .filter((p) => p.is_filtered === 0)
          .map((p) => [p.lat, p.lng]);
        if (latLngs.length >= 2) {
          L.polyline(latLngs, {
            color: selectedColor,
            weight: 3.5,
            opacity: 0.78,
            dashArray: '6 5',
          }).addTo(trailLayer);
        }
      } catch {
        if (!cancelled) trailLayer.clearLayers();
      }
    };

    loadTrail();
    return () => {
      cancelled = true;
    };
  }, [selectedDeviceId, selectedLastSeen, selectedColor, mapReady]);

  // Auto-follow selected device when enabled
  useEffect(() => {
    if (
      !followingSelected ||
      !selectedDevice ||
      selectedDevice.last_lat === null ||
      selectedDevice.last_lng === null
    ) {
      return;
    }
    const map = mapRef.current;
    if (!map || !mapReady) return;
    map.panTo([selectedDevice.last_lat, selectedDevice.last_lng], {
      animate: true,
      duration: 0.9,
      easeLinearity: 0.35,
    });
  }, [followingSelected, selectedDevice?.id, selectedDevice?.last_lat, selectedDevice?.last_lng, mapReady]);

  // Sync colored dot markers + smooth rAF interpolation + heading arrows + accuracy circles
  useEffect(() => {
    const map = mapRef.current;
    const accuracyLayer = accuracyLayerRef.current;
    if (!map || !accuracyLayer || !mapReady) return;

    const boundsLatLngs: L.LatLngTuple[] = [];
    const visibleIds = new Set<string>();
    const nowPerf = performance.now();
    let needsAnimLoop = false;

    for (const dev of filteredDevices) {
      if (dev.last_lat === null || dev.last_lng === null) continue;
      visibleIds.add(dev.id);
      const latLng: L.LatLngTuple = [dev.last_lat, dev.last_lng];
      boundsLatLngs.push(latLng);

      const isSelected = dev.id === selectedDeviceId;
      const devColor = dev.color || '#059669';
      const hasValidAcc = Boolean(dev.last_accuracy && dev.last_accuracy > 0 && dev.last_accuracy < 3000);

      const existing = markersRef.current.get(dev.id);
      let entry: MarkerEntry;

      if (existing) {
        entry = existing;
        const dist = haversineMeters(
          entry.anim.currentLat,
          entry.anim.currentLng,
          latLng[0],
          latLng[1],
        );

        let targetBearing = entry.anim.toBearing;
        let showHeading = false;

        if (
          dev.last_bearing !== null &&
          dev.last_bearing !== undefined &&
          Number.isFinite(dev.last_bearing) &&
          (dev.last_speed === null || dev.last_speed >= 0.5)
        ) {
          targetBearing = ((dev.last_bearing % 360) + 360) % 360;
          showHeading = true;
        } else if (dist >= 5 && (dev.last_speed === null || dev.last_speed >= 0.5)) {
          targetBearing = computeBearingDeg(
            entry.anim.currentLat,
            entry.anim.currentLng,
            latLng[0],
            latLng[1],
          );
          showHeading = true;
        }

        const posChanged = Math.abs(entry.anim.toLat - latLng[0]) > 1e-7 || Math.abs(entry.anim.toLng - latLng[1]) > 1e-7;
        const bearingChanged =
          showHeading && (!entry.anim.hasBearing || Math.abs(shortestAngleDelta(entry.anim.currentBearing, targetBearing)) >= 1.5);

        if (dist > 5000) {
          // Snap immediately on huge cold-start GPS jumps
          entry.anim.fromLat = latLng[0];
          entry.anim.fromLng = latLng[1];
          entry.anim.toLat = latLng[0];
          entry.anim.toLng = latLng[1];
          entry.anim.currentLat = latLng[0];
          entry.anim.currentLng = latLng[1];
          entry.anim.fromBearing = targetBearing;
          entry.anim.toBearing = targetBearing;
          entry.anim.currentBearing = targetBearing;
          entry.anim.hasBearing = showHeading;
          entry.anim.animating = false;
          entry.marker.setLatLng(latLng);
          entry.accuracyCircle?.setLatLng(latLng);
        } else if ((posChanged && dist >= 0.25) || bearingChanged) {
          entry.anim.fromLat = entry.anim.currentLat;
          entry.anim.fromLng = entry.anim.currentLng;
          entry.anim.toLat = latLng[0];
          entry.anim.toLng = latLng[1];
          entry.anim.fromBearing = entry.anim.hasBearing ? entry.anim.currentBearing : targetBearing;
          entry.anim.toBearing = targetBearing;
          if (!entry.anim.hasBearing) {
            entry.anim.currentBearing = targetBearing;
          }
          entry.anim.hasBearing = showHeading;
          entry.anim.startTime = nowPerf;
          entry.anim.durationMs =
            posChanged && dist >= 0.25
              ? Math.min(2800, Math.max(850, (dev.interval_sec || 30) * 60))
              : 450;
          entry.anim.animating = true;
          needsAnimLoop = true;
        } else {
          entry.anim.hasBearing = showHeading;
          if (entry.anim.animating) {
            needsAnimLoop = true;
          }
        }
      } else {
        const wrapEl = document.createElement('div');
        wrapEl.className = 'gps-marker-wrap';

        const arrowEl = document.createElement('div');
        arrowEl.className = 'gps-marker-arrow';

        const headingEl = document.createElement('div');
        headingEl.className = 'gps-marker-heading';
        const svgNs = 'http://www.w3.org/2000/svg';
        const arrowSvg = document.createElementNS(svgNs, 'svg');
        arrowSvg.setAttribute('viewBox', '0 0 24 20');
        arrowSvg.setAttribute('width', '18');
        arrowSvg.setAttribute('height', '15');
        arrowSvg.setAttribute('aria-hidden', 'true');
        const arrowPath = document.createElementNS(svgNs, 'path');
        arrowPath.setAttribute('d', 'M12 1.5 L22 18 L12 13.5 L2 18 Z');
        arrowPath.setAttribute('fill', 'currentColor');
        arrowPath.setAttribute('stroke', '#ffffff');
        arrowPath.setAttribute('stroke-width', '2.4');
        arrowPath.setAttribute('stroke-linejoin', 'round');
        arrowSvg.appendChild(arrowPath);
        headingEl.appendChild(arrowSvg);

        const dotEl = document.createElement('div');
        const captionEl = document.createElement('div');
        captionEl.className = 'gps-marker-caption';

        arrowEl.appendChild(headingEl);
        arrowEl.appendChild(dotEl);
        wrapEl.appendChild(arrowEl);
        wrapEl.appendChild(captionEl);

        const popupEl = document.createElement('div');
        popupEl.className = 'text-xs space-y-1 min-w-[190px]';

        const icon = L.divIcon({
          className: 'gps-div-icon',
          html: wrapEl,
          iconSize: [120, 56],
          iconAnchor: [60, 17],
          popupAnchor: [0, -19],
        });

        const marker = L.marker(latLng, { icon }).bindPopup(popupEl, {
          maxWidth: 280,
        });
        marker.on('click', () => {
          setCardDismissed(false);
          onSelectDevice(dev.id);
        });
        marker.addTo(map);

        const initialBearing =
          dev.last_bearing !== null &&
          dev.last_bearing !== undefined &&
          Number.isFinite(dev.last_bearing) &&
          (dev.last_speed === null || dev.last_speed >= 0.5)
            ? ((dev.last_bearing % 360) + 360) % 360
            : 0;
        const hasInitialBearing =
          dev.last_bearing !== null &&
          dev.last_bearing !== undefined &&
          Number.isFinite(dev.last_bearing) &&
          (dev.last_speed === null || dev.last_speed >= 0.5);

        entry = {
          marker,
          accuracyCircle: null,
          arrowEl,
          headingEl,
          dotEl,
          captionEl,
          popupEl,
          anim: {
            fromLat: latLng[0],
            fromLng: latLng[1],
            toLat: latLng[0],
            toLng: latLng[1],
            currentLat: latLng[0],
            currentLng: latLng[1],
            fromBearing: initialBearing,
            toBearing: initialBearing,
            currentBearing: initialBearing,
            hasBearing: hasInitialBearing,
            startTime: nowPerf,
            durationMs: 0,
            animating: false,
          },
        };
        markersRef.current.set(dev.id, entry);
      }

      if (hasValidAcc) {
        if (!entry.accuracyCircle) {
          entry.accuracyCircle = L.circle([entry.anim.currentLat, entry.anim.currentLng], {
            radius: dev.last_accuracy!,
            color: devColor,
            weight: 1.25,
            opacity: 0.55,
            fillColor: devColor,
            fillOpacity: 0.12,
          }).addTo(accuracyLayer);
        } else {
          entry.accuracyCircle.setRadius(dev.last_accuracy!);
          entry.accuracyCircle.setStyle({ color: devColor, fillColor: devColor });
        }
      } else if (entry.accuracyCircle) {
        entry.accuracyCircle.remove();
        entry.accuracyCircle = null;
      }

      entry.dotEl.className = `gps-marker-point${isSelected ? ' is-selected' : ''}${
        dev.online && dev.status === 'active' ? ' is-online' : ''
      }`;
      entry.dotEl.style.backgroundColor = devColor;

      if (entry.anim.hasBearing) {
        entry.headingEl.style.display = 'block';
        entry.headingEl.style.color = devColor;
        entry.arrowEl.style.transform = `rotate(${entry.anim.currentBearing.toFixed(1)}deg)`;
      } else {
        entry.headingEl.style.display = 'none';
        entry.arrowEl.style.transform = '';
      }

      entry.captionEl.textContent = dev.name;
      entry.marker.setZIndexOffset(isSelected ? 500 : 0);

      entry.popupEl.replaceChildren();
      const title = document.createElement('div');
      title.className = 'font-semibold text-slate-900 dark:text-slate-100 text-sm';
      title.textContent = dev.name;

      const stateLine = document.createElement('div');
      stateLine.className = 'text-slate-600 dark:text-slate-300';
      stateLine.textContent = `${dev.online ? t.map.online : t.map.offline} · ${formatRelativeTime(dev.last_seen_at, lang)}`;

      const coordLine = document.createElement('div');
      coordLine.className = 'font-mono text-slate-700 dark:text-slate-200';
      coordLine.textContent = formatCoords(dev.last_lat, dev.last_lng, lang);

      const metaLine = document.createElement('div');
      metaLine.className = 'text-slate-600 dark:text-slate-300';
      const bat =
        dev.last_battery !== null ? `${t.map.charge} ${dev.last_battery}%` : `${t.map.charge} —`;
      const spd = formatSpeedKmh(dev.last_speed, lang);
      metaLine.textContent = `${spd} · ${bat}`;

      entry.popupEl.append(title, stateLine, coordLine, metaLine);
      if (dev.last_address) {
        const addrLine = document.createElement('div');
        addrLine.className =
          'text-slate-500 dark:text-slate-400 pt-0.5 border-t border-slate-100 dark:border-slate-800';
        addrLine.textContent = dev.last_address;
        entry.popupEl.append(addrLine);
      }
    }

    for (const [id, entry] of markersRef.current.entries()) {
      if (!visibleIds.has(id)) {
        entry.accuracyCircle?.remove();
        entry.marker.remove();
        markersRef.current.delete(id);
      }
    }

    if (needsAnimLoop && animRafRef.current === null) {
      const step = (ts: number) => {
        let anyActive = false;
        for (const entry of markersRef.current.values()) {
          if (!entry.anim.animating) continue;
          const elapsed = ts - entry.anim.startTime;
          const rawT = entry.anim.durationMs > 0 ? Math.min(1, elapsed / entry.anim.durationMs) : 1;
          const easedT = 1 - Math.pow(1 - rawT, 2.2);

          const lat = entry.anim.fromLat + (entry.anim.toLat - entry.anim.fromLat) * easedT;
          const lng = entry.anim.fromLng + (entry.anim.toLng - entry.anim.fromLng) * easedT;
          entry.anim.currentLat = lat;
          entry.anim.currentLng = lng;
          entry.marker.setLatLng([lat, lng]);
          entry.accuracyCircle?.setLatLng([lat, lng]);

          if (entry.anim.hasBearing) {
            const delta = shortestAngleDelta(entry.anim.fromBearing, entry.anim.toBearing);
            const bearing = (entry.anim.fromBearing + delta * easedT + 360) % 360;
            entry.anim.currentBearing = bearing;
            entry.arrowEl.style.transform = `rotate(${bearing.toFixed(1)}deg)`;
          }

          if (rawT >= 1) {
            entry.anim.animating = false;
          } else {
            anyActive = true;
          }
        }

        if (anyActive) {
          animRafRef.current = requestAnimationFrame(step);
        } else {
          animRafRef.current = null;
        }
      };

      animRafRef.current = requestAnimationFrame(step);
    }

    if (!initialFitDoneRef.current && boundsLatLngs.length > 0) {
      initialFitDoneRef.current = true;
      if (boundsLatLngs.length === 1) {
        map.setView(boundsLatLngs[0], 14, { animate: false });
      } else {
        map.fitBounds(L.latLngBounds(boundsLatLngs), {
          padding: [48, 48],
          maxZoom: 15,
          animate: false,
        });
      }
    }
  }, [filteredDevices, selectedDeviceId, onSelectDevice, lang, t, mapReady]);

  // Sync observer blue dot marker when observerPos updates
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady || !observerPos) return;
    if (!observerMarkerRef.current) {
      observerMarkerRef.current = L.circleMarker([observerPos.lat, observerPos.lng], {
        radius: 8,
        color: '#ffffff',
        weight: 2.5,
        fillColor: '#0ea5e9',
        fillOpacity: 1,
      }).addTo(map);
    } else {
      observerMarkerRef.current.setLatLng([observerPos.lat, observerPos.lng]);
    }
  }, [observerPos, mapReady]);

  const handleLocateMe = () => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setGeoError(t.map.myLocationError);
      return;
    }
    setLocatingMe(true);
    setGeoError('');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocatingMe(false);
        const next = { lat: pos.coords.latitude, lng: pos.coords.longitude };
        setObserverPos(next);
        setFollowingSelected(false);
        const map = mapRef.current;
        if (map) {
          map.flyTo([next.lat, next.lng], Math.max(map.getZoom(), 14), { duration: 0.45 });
        }
      },
      () => {
        setLocatingMe(false);
        setGeoError(t.map.myLocationError);
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 30000 },
    );
  };

  const focusDevice = (dev: Device) => {
    setCardDismissed(false);
    onSelectDevice(dev.id);
    if (typeof window !== 'undefined' && window.innerWidth < 768) {
      setSidebarOpen(false);
    }
    if (dev.last_lat !== null && dev.last_lng !== null && mapRef.current) {
      mapRef.current.flyTo([dev.last_lat, dev.last_lng], Math.max(mapRef.current.getZoom(), 15), {
        duration: 0.45,
      });
    }
  };

  const observerDistanceMeters =
    observerPos && selectedDevice && selectedDevice.last_lat !== null && selectedDevice.last_lng !== null
      ? haversineMeters(observerPos.lat, observerPos.lng, selectedDevice.last_lat, selectedDevice.last_lng)
      : null;

  const navigatorHref =
    selectedDevice && selectedDevice.last_lat !== null && selectedDevice.last_lng !== null
      ? observerPos
        ? `https://www.openstreetmap.org/directions?from=${observerPos.lat.toFixed(5)}%2C${observerPos.lng.toFixed(5)}&to=${selectedDevice.last_lat.toFixed(5)}%2C${selectedDevice.last_lng.toFixed(5)}`
        : `https://www.openstreetmap.org/directions?to=${selectedDevice.last_lat.toFixed(5)}%2C${selectedDevice.last_lng.toFixed(5)}`
      : null;

  return (
    <div className="relative flex-1 flex overflow-hidden">
      {sidebarOpen && (
        <div
          className="fixed inset-0 z-[650] bg-slate-950/45 md:hidden"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      <aside
        className={`fixed md:static inset-y-0 left-0 z-[700] md:z-10 w-80 max-w-[85vw] bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800 flex flex-col shrink-0 transition-transform duration-200 ease-out ${
          sidebarOpen ? 'translate-x-0' : '-translate-x-full md:hidden'
        }`}
      >
        <div className="p-3.5 sm:p-4 border-b border-slate-200 dark:border-slate-800 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              {t.map.devicesCount(devices.length)}
            </h2>
            <button
              type="button"
              onClick={() => setSidebarOpen(false)}
              className="min-h-[36px] min-w-[36px] flex items-center justify-center text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 rounded-md hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              title={t.map.collapseList}
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
          </div>

          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t.map.searchPlaceholder}
              className="w-full pl-9 pr-3 py-2 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600"
            />
          </div>

          <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-950 rounded-lg">
            <button
              type="button"
              onClick={() => setStatusFilter('all')}
              className={`flex-1 py-1.5 px-2 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                statusFilter === 'all'
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              {t.map.filterAll(devices.length)}
            </button>
            <button
              type="button"
              onClick={() => setStatusFilter('online')}
              className={`flex-1 py-1.5 px-2 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                statusFilter === 'online'
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              {t.map.filterOnline(devices.filter((d) => d.online).length)}
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
          {filteredDevices.length === 0 ? (
            <div className="p-6 text-center space-y-3">
              <MapPin className="w-8 h-8 text-slate-300 dark:text-slate-700 mx-auto" />
              <div className="text-sm font-medium text-slate-700 dark:text-slate-300">
                {devices.length === 0
                  ? isAdmin
                    ? t.map.noDevicesAdmin
                    : t.map.noDevicesUser
                  : t.map.noMatches}
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {devices.length === 0
                  ? isAdmin
                    ? t.map.noDevicesAdminHint
                    : t.map.noDevicesUserHint
                  : t.map.noMatchesHint}
              </p>
              {devices.length === 0 && isAdmin && (
                <button
                  type="button"
                  onClick={onOpenAddDevice}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>{t.addDevice}</span>
                </button>
              )}
            </div>
          ) : (
            filteredDevices.map((dev) => {
              const selected = dev.id === selectedDeviceId;
              return (
                <button
                  key={dev.id}
                  type="button"
                  onClick={() => focusDevice(dev)}
                  className={`w-full text-left p-4 transition-colors cursor-pointer ${
                    selected
                      ? 'bg-emerald-50/70 dark:bg-emerald-950/30'
                      : 'hover:bg-slate-50 dark:hover:bg-slate-800/50'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <span className="flex items-center gap-2.5 min-w-0">
                      <ColorDot color={dev.color} size="sm" />
                      <span className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                        {dev.name}
                      </span>
                    </span>
                    <span
                      className={`text-xs font-medium shrink-0 ${
                        dev.status === 'revoked'
                          ? 'text-red-600 dark:text-red-400'
                          : dev.status === 'paused'
                            ? 'text-amber-600 dark:text-amber-400'
                            : dev.online
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      {dev.status === 'revoked'
                        ? t.map.revoked
                        : dev.status === 'paused'
                          ? t.map.paused
                          : dev.online
                            ? t.map.online
                            : t.map.offline}
                    </span>
                  </div>

                  <div className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-1.5 flex-wrap">
                    <span>{formatRelativeTime(dev.last_seen_at, lang)}</span>
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums">
                      {dev.last_battery !== null ? `${dev.last_battery}%` : '—'}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums">{formatSpeedKmh(dev.last_speed, lang)}</span>
                  </div>

                  <div className="mt-1 font-mono text-xs text-slate-600 dark:text-slate-400 tabular-nums">
                    {formatCoords(dev.last_lat, dev.last_lng, lang)}
                  </div>
                  {dev.last_address && (
                    <div className="mt-1 text-xs text-slate-500 dark:text-slate-400 truncate">
                      {dev.last_address}
                    </div>
                  )}
                </button>
              );
            })
          )}
        </div>
      </aside>

      {/* OSM + Leaflet Canvas */}
      <div className="relative flex-1 h-full">
        {!sidebarOpen && (
          <button
            type="button"
            onClick={() => setSidebarOpen(true)}
            className="absolute top-3 left-14 z-[450] inline-flex items-center gap-1.5 min-h-[38px] px-3 py-1.5 text-xs font-medium bg-white/95 dark:bg-slate-900/95 backdrop-blur-sm text-slate-800 dark:text-slate-100 border border-slate-200 dark:border-slate-700 rounded-lg shadow-sm hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
          >
            <List className="w-4 h-4 md:hidden" />
            <ChevronRight className="w-4 h-4 hidden md:inline" />
            <span>{t.map.devicesCount(devices.length)}</span>
          </button>
        )}

        {/* Top-right Map Toolbar: Auto-follow, My Location */}
        <div className="absolute top-3 right-3 z-[450] flex flex-wrap items-center justify-end gap-2">

          <button
            type="button"
            onClick={handleLocateMe}
            disabled={locatingMe}
            title={t.map.myLocation}
            className={`inline-flex items-center gap-1.5 px-2.5 py-2 text-xs font-medium border rounded-lg shadow-sm backdrop-blur-sm cursor-pointer whitespace-nowrap ${
              observerPos
                ? 'bg-sky-600 text-white border-sky-600'
                : 'bg-white/95 dark:bg-slate-900/95 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800'
            }`}
          >
            <LocateFixed className={`w-3.5 h-3.5 ${locatingMe ? 'animate-pulse' : ''}`} />
            <span className="hidden sm:inline">{t.map.myLocation}</span>
          </button>

          {selectedDevice && (
            <button
              type="button"
              onClick={() => {
                setCardDismissed(false);
                setFollowingSelected((curr) => !curr);
              }}
              className={`inline-flex items-center gap-1.5 px-2.5 py-2 text-xs font-medium border rounded-lg shadow-sm backdrop-blur-sm cursor-pointer whitespace-nowrap ${
                followingSelected
                  ? 'bg-emerald-600 text-white border-emerald-600'
                  : 'bg-white/95 dark:bg-slate-900/95 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800'
              }`}
            >
              <Navigation className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">
                {followingSelected ? t.map.followOn : t.map.followOff}
              </span>
            </button>
          )}
        </div>

        {geoError && (
          <div className="absolute top-14 right-3 z-[450] px-3 py-1.5 rounded-lg bg-red-600 text-white text-xs shadow-sm">
            {geoError}
          </div>
        )}

        <div ref={mapContainerRef} className="w-full h-full z-0" />

        {selectedDevice && !cardDismissed && (
          <div className="absolute bottom-2.5 left-2.5 right-2.5 sm:bottom-4 sm:left-4 sm:right-auto sm:w-[26rem] z-[450] bg-white/95 dark:bg-slate-900/95 backdrop-blur-sm border border-slate-200 dark:border-slate-800 rounded-xl p-3 sm:p-4 shadow-sm">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <ColorDot color={selectedDevice.color} size="md" />
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                    {selectedDevice.name}
                  </div>
                  <div className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                    {selectedDevice.device_model || 'Android'} · {selectedDevice.interval_sec}
                    {t.map.secShort}
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-1 shrink-0">
                {selectedDevice.last_lat !== null && selectedDevice.last_lng !== null && (
                  <button
                    type="button"
                    onClick={() => focusDevice(selectedDevice)}
                    className="p-2 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg cursor-pointer"
                    title={t.map.centerMap}
                  >
                    <Crosshair className="w-4 h-4" />
                  </button>
                )}
                {navigatorHref && (
                  <a
                    href={navigatorHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="p-2 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg"
                    title={t.map.navigateBtn}
                  >
                    <ExternalLink className="w-4 h-4" />
                  </a>
                )}
                <button
                  type="button"
                  onClick={() => onOpenHistory(selectedDevice.id)}
                  className="px-2.5 sm:px-3 py-1.5 text-xs font-medium text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {t.map.historyBtn}
                </button>
                <button
                  type="button"
                  onClick={() => setCardDismissed(true)}
                  aria-label={t.map.hideCard}
                  title={t.map.hideCard}
                  className="sm:hidden p-1.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 rounded-lg cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {selectedDevice.last_address && (
              <div className="mt-2 text-xs text-slate-600 dark:text-slate-300 truncate">
                {selectedDevice.last_address}
              </div>
            )}

            <div className="mt-2.5 pt-2.5 border-t border-slate-100 dark:border-slate-800 grid grid-cols-3 gap-2 text-xs">
              <div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">{t.map.accuracy}</div>
                <div className="font-mono font-medium text-slate-900 dark:text-slate-100 tabular-nums mt-0.5">
                  {selectedDevice.last_accuracy !== null
                    ? `±${Math.round(selectedDevice.last_accuracy)} ${lang === 'ru' ? 'м' : 'm'}`
                    : '—'}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">{t.map.speed}</div>
                <div className="font-mono font-medium text-slate-900 dark:text-slate-100 tabular-nums mt-0.5 flex items-center gap-1">
                  <span>{formatSpeedKmh(selectedDevice.last_speed, lang)}</span>
                  {selectedDevice.last_bearing !== null &&
                    selectedDevice.last_bearing !== undefined &&
                    selectedDevice.last_speed !== null &&
                    selectedDevice.last_speed >= 1 && (
                      <span className="inline-flex items-center text-[11px] text-slate-500 dark:text-slate-400">
                        <Compass className="w-3 h-3 mr-0.5" />
                        {Math.round(selectedDevice.last_bearing)}°
                      </span>
                    )}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">{t.map.battery}</div>
                <div className="font-mono font-medium text-slate-900 dark:text-slate-100 tabular-nums mt-0.5">
                  {selectedDevice.last_battery !== null
                    ? `${selectedDevice.last_battery}%${selectedDevice.last_charging ? ' ⚡' : ''}`
                    : '—'}
                </div>
              </div>
            </div>

            {observerDistanceMeters !== null && (
              <div className="mt-2 pt-2 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-xs text-sky-700 dark:text-sky-400">
                <span>{t.map.distanceFromYou(formatDistance(observerDistanceMeters, lang))}</span>
                {navigatorHref && (
                  <a
                    href={navigatorHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 font-medium hover:underline"
                  >
                    <span>{t.map.navigateBtn}</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
