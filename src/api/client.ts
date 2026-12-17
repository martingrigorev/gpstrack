import type {
  ApkInfo,
  AuditEntry,
  AuthStatusResponse,
  BufferStatus,
  Device,
  HistoryResponse,
  LoginResponse,
  ManagedUser,
  MapConfig,
  RegistrationLinkRecord,
  RegistrationLinkResult,
  TrackerSettings,
  UserRole,
} from '../types/tracker';

// Session auth relies primarily on HttpOnly persistent cookies + optional in-memory Bearer token
let inMemoryToken: string | null = null;
let onUnauthorizedCallback: (() => void) | null = null;

export function setAuthToken(token: string | null): void {
  inMemoryToken = token;
}

export function getAuthToken(): string | null {
  return inMemoryToken;
}

export function setOnUnauthorized(cb: (() => void) | null): void {
  onUnauthorizedCallback = cb;
}

async function apiRequest<T>(path: string, options: RequestInit = {}): Promise<T> {
  const headers = new Headers(options.headers || {});
  headers.set('X-Requested-With', 'XMLHttpRequest');
  if (options.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  if (inMemoryToken) {
    headers.set('Authorization', `Bearer ${inMemoryToken}`);
  }

  const res = await fetch(path, {
    ...options,
    credentials: 'same-origin',
    headers,
  });

  if (res.status === 401 && !path.startsWith('/api/auth/')) {
    inMemoryToken = null;
    onUnauthorizedCallback?.();
  }

  if (!res.ok) {
    let message = `Ошибка запроса (${res.status})`;
    try {
      const data = (await res.json()) as { error?: string };
      if (data?.error) message = data.error;
    } catch {
      // ignore non-json error body
    }
    throw new Error(message);
  }

  return (await res.json()) as T;
}

export const api = {
  getAuthStatus: () => apiRequest<AuthStatusResponse>('/api/auth/status'),
  getMapConfig: () => apiRequest<MapConfig>('/api/map-config'),
  getApkInfo: () => apiRequest<ApkInfo>('/api/apk-info'),

  setupAdmin: (username: string, display_name: string, password: string) =>
    apiRequest<LoginResponse>('/api/auth/setup', {
      method: 'POST',
      body: JSON.stringify({ username, display_name, password }),
    }),

  login: (username: string, password: string) =>
    apiRequest<LoginResponse>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ username, password }),
    }),

  logout: () => apiRequest<{ ok: boolean }>('/api/auth/logout', { method: 'POST' }),

  getDevices: () => apiRequest<{ devices: Device[] }>('/api/devices'),

  getDeviceHistory: (deviceId: string, fromMs: number, toMs: number, includeFiltered: boolean) =>
    apiRequest<HistoryResponse>(
      `/api/devices/${encodeURIComponent(deviceId)}/history?from=${fromMs}&to=${toMs}&include_filtered=${includeFiltered ? '1' : '0'}`,
    ),

  snapDeviceRoute: (deviceId: string, fromMs: number, toMs: number) =>
    apiRequest<{ coordinates: Array<[number, number]>; matched_points: number }>(
      `/api/devices/${encodeURIComponent(deviceId)}/snap-route`,
      {
        method: 'POST',
        body: JSON.stringify({ from: fromMs, to: toMs }),
      },
    ),

  updateDevice: (
    deviceId: string,
    payload: { name?: string; status?: 'active' | 'paused'; interval_sec?: number; color?: string },
  ) =>
    apiRequest<{ device: Device }>(`/api/devices/${encodeURIComponent(deviceId)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  revokeDevice: (deviceId: string) =>
    apiRequest<{ ok: boolean }>(`/api/devices/${encodeURIComponent(deviceId)}/revoke`, { method: 'POST' }),

  deleteDevice: (deviceId: string) =>
    apiRequest<{ ok: boolean }>(`/api/devices/${encodeURIComponent(deviceId)}`, { method: 'DELETE' }),

  createRegistrationLink: (payload: {
    device_label: string;
    ttl_minutes: number;
    interval_sec: number;
    server_url?: string;
  }) =>
    apiRequest<RegistrationLinkResult>('/api/admin/registration-link', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  getRegistrationLinks: () => apiRequest<{ links: RegistrationLinkRecord[] }>('/api/admin/registration-links'),

  deleteRegistrationLink: (id: string) =>
    apiRequest<{ ok: boolean }>(`/api/admin/registration-links/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  getUsers: () => apiRequest<{ users: ManagedUser[] }>('/api/admin/users'),

  createUser: (payload: {
    username: string;
    display_name: string;
    password: string;
    role: UserRole;
    device_ids: string[];
    color?: string;
  }) =>
    apiRequest<{ user: ManagedUser }>('/api/admin/users', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateUser: (
    userId: string,
    payload: {
      display_name?: string;
      role?: UserRole;
      is_active?: boolean;
      password?: string;
      color?: string;
    },
  ) =>
    apiRequest<{ user: ManagedUser }>(`/api/admin/users/${encodeURIComponent(userId)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  assignUserDevices: (userId: string, deviceIds: string[]) =>
    apiRequest<{ user_id: string; device_ids: string[] }>(
      `/api/admin/users/${encodeURIComponent(userId)}/devices`,
      {
        method: 'PUT',
        body: JSON.stringify({ device_ids: deviceIds }),
      },
    ),

  deleteUser: (userId: string) =>
    apiRequest<{ ok: boolean }>(`/api/admin/users/${encodeURIComponent(userId)}`, { method: 'DELETE' }),

  getSettings: () => apiRequest<{ settings: TrackerSettings; buffer_status?: BufferStatus }>('/api/admin/settings'),

  updateSettings: (settings: Partial<TrackerSettings>) =>
    apiRequest<{ settings: TrackerSettings; buffer_status?: BufferStatus }>('/api/admin/settings', {
      method: 'PUT',
      body: JSON.stringify(settings),
    }),

  flushBuffer: () =>
    apiRequest<{ flushed_locations: number; flushed_devices: number; buffer_status: BufferStatus }>(
      '/api/admin/flush',
      { method: 'POST' },
    ),

  runCleanup: () =>
    apiRequest<{ deleted_locations: number; deleted_tokens: number }>('/api/admin/cleanup', { method: 'POST' }),

  recalculateFilters: (deviceId?: string) =>
    apiRequest<{ updated_points: number; filtered_points: number }>('/api/admin/recalculate', {
      method: 'POST',
      body: JSON.stringify(deviceId ? { device_id: deviceId } : {}),
    }),

  getAuditLog: () => apiRequest<{ entries: AuditEntry[] }>('/api/admin/audit-log'),

  downloadBlob: async (path: string, filename: string) => {
    const headers = new Headers();
    headers.set('X-Requested-With', 'XMLHttpRequest');
    if (inMemoryToken) {
      headers.set('Authorization', `Bearer ${inMemoryToken}`);
    }
    const res = await fetch(path, { credentials: 'same-origin', headers });
    if (!res.ok) throw new Error('Не удалось скачать файл');
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  },
};
