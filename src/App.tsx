import { useCallback, useEffect, useState } from 'react';
import { api, setAuthToken, setOnUnauthorized } from './api/client';
import { AddDeviceModal } from './components/AddDeviceModal';
import { AuthScreen } from './components/AuthScreen';
import { DevicesView } from './components/DevicesView';
import { HistoryView } from './components/HistoryView';
import { MapView } from './components/MapView';
import { SettingsView } from './components/SettingsView';
import { TopBar } from './components/TopBar';
import { UsersView } from './components/UsersView';
import type { ApkInfo, AppTab, AuthUser, Device, LoginResponse, MapConfig } from './types/tracker';
import { isAndroidApp } from './utils/androidBridge';
import { applyDocumentLang, getTranslations, loadInitialLang, type AppLang } from './utils/i18n';
import { applyDocumentTheme, getNextTheme, loadInitialTheme, type AppTheme } from './utils/themes';
import {
  applyDocumentTypography,
  loadInitialFontFamily,
  loadInitialFontSize,
  type AppFontFamily,
  type AppFontSize,
} from './utils/typography';

const DEFAULT_MAP_CONFIG: MapConfig = {
  provider: 'osm',
  tile_url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
  attribution: '© OpenStreetMap contributors',
};

export default function App() {
  const [bootLoading, setBootLoading] = useState(true);
  const [configured, setConfigured] = useState(false);
  const [user, setUser] = useState<AuthUser | null>(null);

  const [activeTab, setActiveTab] = useState<AppTab>('map');
  const [devices, setDevices] = useState<Device[]>([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState<string | null>(null);
  const [historyDeviceId, setHistoryDeviceId] = useState<string | null>(null);
  const [mapConfig, setMapConfig] = useState<MapConfig>(DEFAULT_MAP_CONFIG);
  const [apkInfo, setApkInfo] = useState<ApkInfo | null>(null);
  const [addModalOpen, setAddModalOpen] = useState(false);

  const [theme, setTheme] = useState<AppTheme>(() => loadInitialTheme());
  const [lang, setLang] = useState<AppLang>(() => loadInitialLang());
  const [fontFamily, setFontFamily] = useState<AppFontFamily>(() => loadInitialFontFamily());
  const [fontSize, setFontSize] = useState<AppFontSize>(() => loadInitialFontSize());

  const t = getTranslations(lang);

  useEffect(() => {
    applyDocumentTheme(theme);
  }, [theme]);

  useEffect(() => {
    applyDocumentLang(lang);
  }, [lang]);

  useEffect(() => {
    applyDocumentTypography(fontFamily, fontSize);
  }, [fontFamily, fontSize]);

  const handleCycleTheme = useCallback(() => {
    setTheme((curr) => getNextTheme(curr));
  }, []);

  useEffect(() => {
    setOnUnauthorized(() => {
      setUser(null);
      setDevices([]);
      setAddModalOpen(false);
    });
    return () => setOnUnauthorized(null);
  }, []);

  const refreshApkInfo = useCallback(async () => {
    try {
      const info = await api.getApkInfo();
      setApkInfo(info);
    } catch {
      // ignore apk probe failure
    }
  }, []);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const [authRes, mapRes, apkRes] = await Promise.all([
          api.getAuthStatus(),
          api.getMapConfig(),
          api.getApkInfo(),
        ]);
        if (!active) return;
        setConfigured(authRes.configured);
        setUser(authRes.user);
        setMapConfig(mapRes);
        setApkInfo(apkRes);
      } catch {
        // fallback defaults
      } finally {
        if (active) setBootLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const fetchDevices = useCallback(async () => {
    if (!user) return;
    try {
      const res = await api.getDevices();
      setDevices(res.devices);
      setSelectedDeviceId((curr) =>
        curr && res.devices.some((d) => d.id === curr) ? curr : res.devices[0]?.id || null,
      );
    } catch {
      // ignore transient poll errors
    }
  }, [user]);

  useEffect(() => {
    if (!user) return;
    fetchDevices();
    const interval = setInterval(fetchDevices, 30000);

    let es: EventSource | null = null;
    let debounceTimer: ReturnType<typeof setTimeout> | null = null;

    if (typeof EventSource !== 'undefined') {
      try {
        es = new EventSource('/api/events');
        es.addEventListener('device_update', () => {
          if (debounceTimer) clearTimeout(debounceTimer);
          debounceTimer = setTimeout(() => {
            fetchDevices();
          }, 350);
        });
      } catch {
        // fallback polling continues on error
      }
    }

    return () => {
      clearInterval(interval);
      if (debounceTimer) clearTimeout(debounceTimer);
      es?.close();
    };
  }, [user, fetchDevices]);

  useEffect(() => {
    if (addModalOpen || activeTab === 'devices') {
      refreshApkInfo();
    }
  }, [addModalOpen, activeTab, refreshApkInfo]);

  const handleAuthenticated = (res: LoginResponse) => {
    setAuthToken(res.token);
    setConfigured(true);
    setUser(res.user);
    setActiveTab('map');
  };

  const handleLogout = async () => {
    try {
      await api.logout();
    } catch {
      // ignore
    }
    setAuthToken(null);
    setUser(null);
    setDevices([]);
    setActiveTab('map');
  };

  const handleSelectTab = (tab: AppTab) => {
    if (user?.role !== 'admin' && tab !== 'map' && tab !== 'history' && tab !== 'settings') {
      return;
    }
    setActiveTab(tab);
  };

  if (bootLoading) {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex items-center justify-center text-sm text-slate-500 dark:text-slate-400">
        {t.loadingApp}
      </div>
    );
  }

  if (!user) {
    return (
      <AuthScreen
        configured={configured}
        onAuthenticated={handleAuthenticated}
        theme={theme}
        onCycleTheme={handleCycleTheme}
        lang={lang}
        onSelectLang={setLang}
      />
    );
  }

  const isAdmin = user.role === 'admin';
  const insideAndroid = isAndroidApp();

  return (
    <div className="h-screen flex flex-col bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 overflow-hidden">
      <TopBar
        user={user}
        activeTab={activeTab}
        onSelectTab={handleSelectTab}
        onOpenAddDevice={() => setAddModalOpen(true)}
        theme={theme}
        onCycleTheme={handleCycleTheme}
        lang={lang}
        onLogout={handleLogout}
        hideLogout={insideAndroid}
      />

      {activeTab === 'map' && (
        <MapView
          user={user}
          devices={devices}
          mapConfig={mapConfig}
          selectedDeviceId={selectedDeviceId}
          onSelectDevice={setSelectedDeviceId}
          onOpenAddDevice={() => setAddModalOpen(true)}
          onOpenHistory={(id) => {
            setHistoryDeviceId(id);
            setActiveTab('history');
          }}
          lang={lang}
        />
      )}

      {activeTab === 'history' && (
        <HistoryView
          devices={devices}
          mapConfig={mapConfig}
          initialDeviceId={historyDeviceId || selectedDeviceId}
          onSelectDevice={(id) => {
            setHistoryDeviceId(id);
            setSelectedDeviceId(id);
          }}
          lang={lang}
        />
      )}

      {activeTab === 'devices' && isAdmin && (
        <DevicesView
          devices={devices}
          apkInfo={apkInfo}
          onRefresh={fetchDevices}
          onOpenAddDevice={() => setAddModalOpen(true)}
          lang={lang}
        />
      )}

      {activeTab === 'users' && isAdmin && (
        <UsersView
          currentUser={user}
          devices={devices}
          lang={lang}
          onSelfProfileChange={(updated) => {
            setUser((curr) =>
              curr
                ? {
                    ...curr,
                    display_name: updated.display_name,
                    avatar: updated.avatar,
                    color: updated.color,
                  }
                : curr,
            );
          }}
        />
      )}

      {activeTab === 'settings' && (
        <SettingsView
          user={user}
          theme={theme}
          onSelectTheme={setTheme}
          lang={lang}
          onSelectLang={setLang}
          fontFamily={fontFamily}
          onSelectFontFamily={setFontFamily}
          fontSize={fontSize}
          onSelectFontSize={setFontSize}
        />
      )}

      {isAdmin && (
        <AddDeviceModal
          open={addModalOpen}
          apkInfo={apkInfo}
          lang={lang}
          onClose={() => {
            setAddModalOpen(false);
            fetchDevices();
          }}
        />
      )}
    </div>
  );
}
