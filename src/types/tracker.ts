export type UserRole = 'admin' | 'user';

export interface AuthUser {
  id: string;
  username: string;
  display_name: string;
  role: UserRole;
  avatar?: string;
  color?: string;
}

export interface AuthStatusResponse {
  configured: boolean;
  authenticated: boolean;
  user: AuthUser | null;
  env_admin_override: boolean;
}

export interface LoginResponse {
  token: string;
  expires_at: number;
  user: AuthUser;
}

export interface MapConfig {
  provider: 'osm';
  tile_url: string;
  attribution: string;
}

export interface ApkInfo {
  available: boolean;
  filename: string;
  url: string;
  size_bytes: number;
  updated_at: number | null;
}

export interface Device {
  id: string;
  name: string;
  device_model: string;
  os_version: string;
  app_version: string;
  status: 'active' | 'paused' | 'revoked';
  interval_sec: number;
  avatar: string;
  color: string;
  last_seen_at: number | null;
  last_lat: number | null;
  last_lng: number | null;
  last_accuracy: number | null;
  last_speed: number | null;
  last_bearing?: number | null;
  last_battery: number | null;
  last_charging: boolean | null;
  last_address?: string | null;
  created_at: number;
  online: boolean;
}

export type MapLayerId = 'osm' | 'topo' | 'satellite';

export interface LocationPoint {
  id: number;
  device_id: string;
  lat: number;
  lng: number;
  accuracy: number | null;
  altitude: number | null;
  speed: number | null;
  bearing: number | null;
  battery: number | null;
  charging: number | null;
  recorded_at: number;
  received_at: number;
  is_filtered: number;
  filter_reason: string;
}

export interface StayPoint {
  lat: number;
  lng: number;
  started_at: number;
  ended_at: number;
  duration_sec: number;
  points_count: number;
  address?: string | null;
}

export interface TripSegment {
  started_at: number;
  ended_at: number;
  duration_sec: number;
  distance_meters: number;
  avg_speed_kmh: number;
  max_speed_kmh: number;
  points_count: number;
  start_lat: number;
  start_lng: number;
  end_lat: number;
  end_lng: number;
  start_address?: string | null;
  end_address?: string | null;
}

export interface HistoryResponse {
  device: Device;
  points: LocationPoint[];
  stays: StayPoint[];
  trips?: TripSegment[];
  stats: {
    total_points: number;
    valid_points: number;
    filtered_points: number;
    distance_meters: number;
    stays_count: number;
    trips_count?: number;
  };
}

export interface RegistrationLinkResult {
  id: string;
  device_label: string;
  default_interval_sec: number;
  token: string;
  server_url: string;
  registration_uri: string;
  web_url: string;
  created_at: number;
  expires_at: number;
}

export interface RegistrationLinkRecord {
  id: string;
  device_label: string;
  default_interval_sec: number;
  created_at: number;
  expires_at: number;
  used_at: number | null;
  used_by_device_id: string | null;
}

export interface ManagedUser {
  id: string;
  username: string;
  display_name: string;
  role: UserRole;
  avatar: string;
  color: string;
  is_active: boolean;
  created_at: number;
  last_login_at: number | null;
  device_ids: string[];
}

export interface TrackerSettings {
  retention_days: number;
  max_accuracy_m: number;
  max_speed_mps: number;
  min_stay_duration_sec: number;
  stay_radius_m: number;
  offline_threshold_sec: number;
  default_interval_sec: number;
  buffer_flush_interval_min: number;
}

export interface BufferStatus {
  pending_locations: number;
  dirty_devices: number;
  flush_interval_min: number;
  max_buffer_points: number;
  last_flush_at: number | null;
  last_flush_reason: string;
  last_flushed_count: number;
  total_flushed_points: number;
}

export interface AuditEntry {
  id: number;
  actor: string;
  action: string;
  target: string;
  details: string;
  ip: string;
  created_at: number;
}

export type AppTab = 'map' | 'history' | 'devices' | 'users' | 'settings';
