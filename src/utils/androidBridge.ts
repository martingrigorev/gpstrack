export interface AndroidTrackerStatus {
  isAndroidApp: boolean;
  isConfigured: boolean;
  isTracking: boolean;
  serverUrl: string;
  deviceId: string;
  deviceName: string;
  intervalSec: number;
  pendingCount: number;
  lastSendAt: number;
  lastStatusMessage: string;
  batteryOptimized: boolean;
  hasLocationPermission: boolean;
  hasBackgroundPermission: boolean;
  themeId?: string;
  language?: string;
  fontFamily?: string;
  fontSize?: string;
  deviceManufacturer?: string;
}

export interface AndroidTrackerNativeBridge {
  getStatusJson(): string;
  startTracking(): boolean;
  stopTracking(): boolean;
  setIntervalSec(sec: number): boolean;
  syncNow(): boolean;
  openQrScanner(): void;
  registerDevice(serverUrl: string, token: string, deviceName: string): void;
  updateServerUrl(serverUrl: string): boolean;
  resetDeviceBinding(): void;
  requestBatteryOptimization(): void;
  requestPermissions(): void;
  openAutostartSettings?(): void;
  setTheme(themeId: string, isDark: boolean, bgColorHex: string): void;
  setLanguage?(langId: string): void;
  setTypography?(fontFamily: string, fontSize: string): void;
}

declare global {
  interface Window {
    AndroidTracker?: AndroidTrackerNativeBridge;
    __onAndroidTrackerUpdate?: (status: AndroidTrackerStatus) => void;
    __onAndroidTrackerQr?: (payload: { serverUrl?: string; token?: string; label?: string; raw?: string }) => void;
    __onAndroidTrackerMessage?: (payload: { ok: boolean; message: string }) => void;
  }
}

export function isAndroidApp(): boolean {
  if (typeof window === 'undefined') return false;
  return Boolean(window.AndroidTracker);
}

export function getAndroidStatus(): AndroidTrackerStatus | null {
  if (typeof window === 'undefined' || !window.AndroidTracker) return null;
  try {
    const raw = window.AndroidTracker.getStatusJson();
    if (!raw) return null;
    return JSON.parse(raw) as AndroidTrackerStatus;
  } catch {
    return null;
  }
}

export function androidBridge(): AndroidTrackerNativeBridge | null {
  if (typeof window === 'undefined') return null;
  return window.AndroidTracker ?? null;
}
