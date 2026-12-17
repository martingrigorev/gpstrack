export type AppLang = 'en' | 'ru' | 'es';

export interface LangMeta {
  id: AppLang;
  shortLabel: 'ENG' | 'RUS' | 'ESP';
  nativeLabel: string;
  locale: string;
}

export const APP_LANGS: LangMeta[] = [
  { id: 'en', shortLabel: 'ENG', nativeLabel: 'English', locale: 'en-US' },
  { id: 'ru', shortLabel: 'RUS', nativeLabel: 'Русский', locale: 'ru-RU' },
  { id: 'es', shortLabel: 'ESP', nativeLabel: 'Español', locale: 'es-ES' },
];

const LANG_STORAGE_KEY = 'gpstrack_lang';

export function isValidLang(value: unknown): value is AppLang {
  return value === 'en' || value === 'ru' || value === 'es';
}

export function getLangMeta(lang: AppLang): LangMeta {
  return APP_LANGS.find((l) => l.id === lang) || APP_LANGS[0];
}

export function getNextLang(current: AppLang): AppLang {
  const idx = APP_LANGS.findIndex((l) => l.id === current);
  return APP_LANGS[(idx + 1) % APP_LANGS.length].id;
}

export function loadInitialLang(): AppLang {
  if (typeof window === 'undefined') return 'en';
  try {
    const nativeRaw = window.AndroidTracker?.getStatusJson?.();
    if (nativeRaw) {
      const parsed = JSON.parse(nativeRaw) as { language?: string };
      if (isValidLang(parsed?.language)) return parsed.language;
    }
  } catch {
    // ignore native bridge probe
  }
  try {
    const saved = window.localStorage.getItem(LANG_STORAGE_KEY);
    if (isValidLang(saved)) return saved;
  } catch {
    // ignore storage probe
  }
  const nav = (window.navigator?.language || '').toLowerCase();
  if (nav.startsWith('ru')) return 'ru';
  if (nav.startsWith('es')) return 'es';
  return 'en';
}

export function applyDocumentLang(lang: AppLang): void {
  if (typeof document === 'undefined') return;
  const meta = getLangMeta(lang);
  document.documentElement.lang = meta.id;
  try {
    window.localStorage.setItem(LANG_STORAGE_KEY, meta.id);
  } catch {
    // ignore storage write
  }
  try {
    window.AndroidTracker?.setLanguage?.(meta.id);
  } catch {
    // ignore native bridge error
  }
}

export interface Translations {
  brandName: string;
  loadingApp: string;
  roleAdmin: string;
  roleUser: string;
  adminFullAccess: string;
  userLimitedAccess: string;
  navMap: string;
  navHistory: string;
  navDevices: string;
  navUsers: string;
  navSettings: string;
  openMenu: string;
  closeMenu: string;
  mobileNav: string;
  mainNav: string;
  addDevice: string;
  logout: string;
  themeLabel: string;
  languageLabel: string;
  themePrefix: string;
  themeNames: {
    light: string;
    dark: string;
    monokai: string;
    nord: string;
    dracula: string;
    midnight: string;
  };
  auth: {
    loginSubtitle: string;
    setupSubtitle: string;
    username: string;
    displayName: string;
    defaultAdminDisplay: string;
    password: string;
    passwordMinHint: string;
    passwordPlaceholder: string;
    confirmPassword: string;
    confirmPlaceholder: string;
    errMinPassword: string;
    errMismatch: string;
    errFailed: string;
    checking: string;
    signIn: string;
    createAdminAndEnter: string;
    footerNote: string;
  };
  map: {
    devicesCount: (n: number) => string;
    collapseList: string;
    searchPlaceholder: string;
    filterAll: (n: number) => string;
    filterOnline: (n: number) => string;
    noDevicesAdmin: string;
    noDevicesUser: string;
    noMatches: string;
    noDevicesAdminHint: string;
    noDevicesUserHint: string;
    noMatchesHint: string;
    online: string;
    offline: string;
    paused: string;
    revoked: string;
    charge: string;
    centerMap: string;
    historyBtn: string;
    hideCard: string;
    accuracy: string;
    speed: string;
    battery: string;
    secShort: string;
    layerOsm: string;
    layerTopo: string;
    layerSatellite: string;
    followOn: string;
    followOff: string;
    myLocation: string;
    myLocationError: string;
    distanceFromYou: (dist: string) => string;
    navigateBtn: string;
    bearingLabel: string;
  };
  history: {
    noDevices: string;
    noDevicesHint: string;
    routeParams: string;
    closePanel: string;
    device: string;
    period: string;
    range6h: string;
    range24h: string;
    range7d: string;
    rangeCustom: string;
    showNoise: string;
    csv: string;
    distance: string;
    points: string;
    noiseSuffix: (n: number) => string;
    stays: (n: number) => string;
    noStays: string;
    stayItem: (idx: number) => string;
    loadingPoints: string;
    routeFilterBtn: string;
    startLabel: string;
    finishLabel: string;
    filteredLabel: string;
    gpsNoise: string;
    stayPopup: (dur: string, dt: string) => string;
    loadError: string;
    csvError: string;
    tabTrips: (n: number) => string;
    tabStops: (n: number) => string;
    noTrips: string;
    tripItem: (idx: number) => string;
    tripMeta: (dist: string, dur: string, avg: string) => string;
    speedColor: string;
    snapRoad: string;
    snapping: string;
    snapError: string;
    gpx: string;
    kml: string;
    playbackPlay: string;
    playbackPause: string;
    playbackSpeed: string;
    playbackAlt: string;
    playbackBattery: string;
    collapseStays: string;
    emptyRangeHint: string;
    try7d: string;
    onlyFilteredHint: string;
  };
  devices: {
    title: string;
    subtitle: string;
    emptyTitle: string;
    emptyHint: string;
    createQr: string;
    colDevice: string;
    colStatus: string;
    colInterval: string;
    colCoords: string;
    colActivity: string;
    colActions: string;
    statusRevoked: string;
    statusPaused: string;
    statusOnline: string;
    statusOffline: string;
    secUnit: string;
    save: string;
    cancel: string;
    editTip: string;
    resumeTip: string;
    pauseTip: string;
    revokeTip: string;
    deleteTip: string;
    colorFor: (name: string) => string;
    saveError: string;
    statusError: string;
    revokeError: string;
    deleteError: string;
  };
  users: {
    title: string;
    subtitle: string;
    createTitle: string;
    usernameLatin: string;
    nameLabel: string;
    namePlaceholder: string;
    passwordMin: string;
    roleLabel: string;
    roleUserOpt: string;
    roleAdminOpt: string;
    userColor: string;
    assignedDevices: string;
    noDevicesYet: string;
    creating: string;
    createBtn: string;
    loadingList: string;
    emptyList: string;
    adminSeesAll: string;
    active: string;
    blocked: string;
    lastLogin: string;
    profileBtn: string;
    passwordBtn: string;
    blockBtn: string;
    unblockBtn: string;
    deleteUserTip: string;
    displayName: string;
    newPasswordPlaceholder: string;
    savePasswordBtn: string;
    visibleDevicesFor: (u: string, sel: number, total: number) => string;
    saveAccess: string;
    saving: string;
    connectDeviceFirst: string;
    saveBtn: string;
    cancelBtn: string;
    noticeCreated: string;
    noticeProfileUpdated: string;
    noticeAccessUpdated: string;
    noticePasswordUpdated: string;
    noticeDeleted: (u: string) => string;
    loadError: string;
  };
  addModal: {
    title: string;
    previewWarningTitle: string;
    previewWarningBody: string;
    deviceName: string;
    devicePlaceholder: string;
    intervalSec: string;
    ttlMin: string;
    quickInterval: string;
    serverUrlLabel: string;
    generating: string;
    generateBtn: string;
    oneTimeUntil: (dt: string) => string;
    regUriLabel: string;
    copyUri: string;
    manualTokenLabel: string;
    copyToken: string;
    recentLinks: string;
    usedAt: (dt: string) => string;
    expired: string;
    activeUntil: (dt: string) => string;
    deleteTip: string;
    defaultLabel: string;
    errorGen: string;
  };
  settings: {
    title: string;
    subtitleAndroid: string;
    subtitleAdmin: string;
    subtitleUser: string;
    androidTitle: string;
    androidUnconfigured: string;
    androidTracking: string;
    androidStopped: string;
    stopTracker: string;
    startTracker: string;
    bgPermissionWarn: string;
    grantPermissions: string;
    statusLabel: string;
    statusRunningBg: string;
    statusPaused: string;
    queueLabel: string;
    pointsSuffix: (n: number) => string;
    lastSyncLabel: string;
    batteryLabel: string;
    batteryUnrestricted: string;
    batteryRestricted: string;
    intervalLabel: string;
    sendNow: string;
    disableBatteryOpt: string;
    rebindQr: string;
    transferState: (msg: string) => string;
    scanQrBtn: string;
    serverPlaceholder: string;
    tokenPlaceholder: string;
    nameOptPlaceholder: string;
    connectBtn: string;
    fbStopped: string;
    fbStarting: string;
    fbInterval: (s: number) => string;
    fbNeedFields: string;
    fbRegistering: string;
    fbSyncing: string;
    appearanceTitle: string;
    appearanceDesc: string;
    themeSectionTitle: string;
    themeSectionDesc: string;
    languageSectionTitle: string;
    languageSectionDesc: string;
    fontFamilyTitle: string;
    fontFamilyDesc: string;
    fontSizeTitle: string;
    fontSizeDesc: string;
    fontSizes: {
      small: string;
      medium: string;
      large: string;
      xlarge: string;
    };
    serverLoading: string;
    serverParamsTitle: string;
    retentionDays: string;
    maxAccuracy: string;
    maxSpeed: string;
    minStaySec: string;
    stayRadius: string;
    defaultInterval: string;
    downloadBackup: string;
    cleaning: string;
    cleanOld: string;
    saving: string;
    saveSettings: string;
    savedMsg: string;
    cleanedMsg: (locs: number, toks: number) => string;
    recalculateBtn: string;
    recalculating: string;
    recalculatedMsg: (updated: number, filtered: number) => string;
    bufferFlushMin: string;
    bufferImmediate: string;
    minShort: string;
    flushNowBtn: string;
    flushing: string;
    flushedMsg: (locs: number, devs: number) => string;
    bufferStatusLine: (pending: number, max: number) => string;
    oemChecklistTitle: string;
    oemChecklistDesc: (vendor: string) => string;
    oemOpenSettings: string;
    auditTitle: string;
    auditTime: string;
    auditActor: string;
    auditAction: string;
    auditTarget: string;
    auditDetails: string;
  };
  colorPicker: {
    defaultLabel: string;
    uniqueHint: string;
    taken: string;
  };
  pwa: {
    installTitle: string;
    installBtn: string;
    addHomeTitle: string;
    addHomeBtn: string;
    iosTitle: string;
    iosStep1Prefix: string;
    iosStep1Bold: string;
    iosStep1Suffix: string;
    iosStep2Prefix: string;
    iosStep2Bold: string;
    iosClose: string;
  };
}

const EN: Translations = {
  brandName: 'GpsTrack',
  loadingApp: 'Loading GpsTrack...',
  roleAdmin: 'Admin',
  roleUser: 'User',
  adminFullAccess: 'Admin',
  userLimitedAccess: 'User',
  navMap: 'Map',
  navHistory: 'History',
  navDevices: 'Devices',
  navUsers: 'Users',
  navSettings: 'Settings',
  openMenu: 'Open menu',
  closeMenu: 'Close menu',
  mobileNav: 'Mobile navigation',
  mainNav: 'Main navigation',
  addDevice: 'Add device',
  logout: 'Sign out',
  themeLabel: 'Theme',
  languageLabel: 'Language',
  themePrefix: 'Theme',
  themeNames: {
    light: 'Light',
    dark: 'Dark',
    monokai: 'Monokai',
    nord: 'Nord',
    dracula: 'Dracula',
    midnight: 'Midnight',
  },
  auth: {
    loginSubtitle: 'Sign in',
    setupSubtitle: 'Admin setup',
    username: 'Username',
    displayName: 'Display name',
    defaultAdminDisplay: 'Administrator',
    password: 'Password',
    passwordMinHint: '(8+ chars)',
    passwordPlaceholder: 'Password',
    confirmPassword: 'Confirm password',
    confirmPlaceholder: 'Repeat password',
    errMinPassword: 'Password must be at least 8 characters',
    errMismatch: 'Passwords do not match',
    errFailed: 'Authentication failed',
    checking: 'Checking...',
    signIn: 'Sign in',
    createAdminAndEnter: 'Create admin',
    footerNote: 'GpsTrack',
  },
  map: {
    devicesCount: (n) => `Devices (${n})`,
    collapseList: 'Collapse',
    searchPlaceholder: 'Search...',
    filterAll: (n) => `All (${n})`,
    filterOnline: (n) => `Online (${n})`,
    noDevicesAdmin: 'No devices',
    noDevicesUser: 'No assigned devices',
    noMatches: 'No matches',
    noDevicesAdminHint: 'Click "Add device" to scan QR.',
    noDevicesUserHint: 'Ask admin for device access.',
    noMatchesHint: 'Adjust search or filter.',
    online: 'Online',
    offline: 'Offline',
    paused: 'Paused',
    revoked: 'Revoked',
    charge: 'Battery',
    centerMap: 'Center on map',
    historyBtn: 'History',
    hideCard: 'Hide card',
    accuracy: 'Accuracy',
    speed: 'Speed',
    battery: 'Battery',
    secShort: 's',
    layerOsm: 'OSM',
    layerTopo: 'Topo',
    layerSatellite: 'Satellite',
    followOn: 'Following',
    followOff: 'Follow',
    myLocation: 'My location',
    myLocationError: 'Location unavailable',
    distanceFromYou: (dist) => `${dist} from you`,
    navigateBtn: 'Navigate',
    bearingLabel: 'Heading',
  },
  history: {
    noDevices: 'No devices',
    noDevicesHint: 'No route data yet.',
    routeParams: 'Route',
    closePanel: 'Close',
    device: 'Device',
    period: 'Range',
    range6h: '6 h',
    range24h: '24 h',
    range7d: '7 d',
    rangeCustom: 'Custom',
    showNoise: 'Noise',
    csv: 'CSV',
    distance: 'Distance',
    points: 'Points',
    noiseSuffix: (n) => ` (+${n} noise)`,
    stays: (n) => `Stops (${n})`,
    noStays: 'No stops',
    stayItem: (idx) => `Stop #${idx + 1}`,
    loadingPoints: 'Loading...',
    routeFilterBtn: 'Route',
    startLabel: 'Start',
    finishLabel: 'Finish',
    filteredLabel: 'Filtered',
    gpsNoise: 'Noise',
    stayPopup: (dur, dt) => `Stop ${dur} (${dt})`,
    loadError: 'Failed to load history',
    csvError: 'Failed to export CSV',
    tabTrips: (n) => `Trips (${n})`,
    tabStops: (n) => `Stops (${n})`,
    noTrips: 'No trips recorded',
    tripItem: (idx) => `Trip #${idx + 1}`,
    tripMeta: (dist, dur, avg) => `${dist} · ${dur} · avg ${avg}`,
    speedColor: 'Speed',
    snapRoad: 'Snap to roads',
    snapping: 'Snapping...',
    snapError: 'Road snapping failed',
    gpx: 'GPX',
    kml: 'KML',
    playbackPlay: 'Play',
    playbackPause: 'Pause',
    playbackSpeed: 'Speed',
    playbackAlt: 'Alt',
    playbackBattery: 'Bat',
    collapseStays: 'Collapse',
    emptyRangeHint: 'No points recorded in this time range.',
    try7d: 'Show 7 days',
    onlyFilteredHint: 'All points in this range were filtered as GPS noise.',
  },
  devices: {
    title: 'Devices',
    subtitle: '',
    emptyTitle: 'No devices',
    emptyHint: 'Click "Add device" and scan QR.',
    createQr: 'Create QR',
    colDevice: 'Device',
    colStatus: 'Status',
    colInterval: 'Interval',
    colCoords: 'Coordinates',
    colActivity: 'Activity',
    colActions: 'Actions',
    statusRevoked: 'Revoked',
    statusPaused: 'Paused',
    statusOnline: 'Online',
    statusOffline: 'Offline',
    secUnit: 'sec',
    save: 'Save',
    cancel: 'Cancel',
    editTip: 'Edit',
    resumeTip: 'Resume',
    pauseTip: 'Pause',
    revokeTip: 'Revoke token',
    deleteTip: 'Delete',
    colorFor: (name) => `Color: ${name}`,
    saveError: 'Save failed',
    statusError: 'Status update failed',
    revokeError: 'Revoke failed',
    deleteError: 'Delete failed',
  },
  users: {
    title: 'Users',
    subtitle: '',
    createTitle: 'Create user',
    usernameLatin: 'Username',
    nameLabel: 'Display name',
    namePlaceholder: 'Alex Rivera',
    passwordMin: 'Password (8+)',
    roleLabel: 'Role',
    roleUserOpt: 'User',
    roleAdminOpt: 'Administrator',
    userColor: 'Color',
    assignedDevices: 'Devices',
    noDevicesYet: 'No devices yet',
    creating: 'Creating...',
    createBtn: 'Create user',
    loadingList: 'Loading...',
    emptyList: 'No users',
    adminSeesAll: 'Admin',
    active: 'Active',
    blocked: 'Blocked',
    lastLogin: 'Last login',
    profileBtn: 'Profile',
    passwordBtn: 'Password',
    blockBtn: 'Block',
    unblockBtn: 'Unblock',
    deleteUserTip: 'Delete',
    displayName: 'Display name',
    newPasswordPlaceholder: 'New password (8+)',
    savePasswordBtn: 'Save',
    visibleDevicesFor: (u, sel, total) => `@${u} (${sel}/${total})`,
    saveAccess: 'Save',
    saving: 'Saving...',
    connectDeviceFirst: 'No devices paired',
    saveBtn: 'Save',
    cancelBtn: 'Cancel',
    noticeCreated: 'User created',
    noticeProfileUpdated: 'Profile updated',
    noticeAccessUpdated: 'Access updated',
    noticePasswordUpdated: 'Password updated',
    noticeDeleted: (u) => `Deleted: ${u}`,
    loadError: 'Load failed',
  },
  addModal: {
    title: 'Add Device',
    previewWarningTitle: 'Note:',
    previewWarningBody: 'ais-dev-* URLs require Google auth. Use your Synology NAS or public URL.',
    deviceName: 'Name',
    devicePlaceholder: 'Courier #1',
    intervalSec: 'Interval (s)',
    ttlMin: 'TTL (min)',
    quickInterval: 'Quick:',
    serverUrlLabel: 'Server URL',
    generating: 'Generating...',
    generateBtn: 'Create QR',
    oneTimeUntil: (dt) => `Expires ${dt}`,
    regUriLabel: 'URI (QR)',
    copyUri: 'Copy URI',
    manualTokenLabel: 'Token',
    copyToken: 'Copy token',
    recentLinks: 'Recent links',
    usedAt: (dt) => `Used (${dt})`,
    expired: 'Expired',
    activeUntil: (dt) => `Until ${dt}`,
    deleteTip: 'Delete',
    defaultLabel: 'Android',
    errorGen: 'Failed to generate QR',
  },
  settings: {
    title: 'Settings',
    subtitleAndroid: '',
    subtitleAdmin: '',
    subtitleUser: '',
    androidTitle: 'Tracker',
    androidUnconfigured: 'Not paired',
    androidTracking: 'Active',
    androidStopped: 'Stopped',
    stopTracker: 'Stop',
    startTracker: 'Start',
    bgPermissionWarn: 'Allow background location ("All the time").',
    grantPermissions: 'Grant',
    statusLabel: 'Status',
    statusRunningBg: 'Background',
    statusPaused: 'Paused',
    queueLabel: 'Queue',
    pointsSuffix: (n) => `${n}`,
    lastSyncLabel: 'Last upload',
    batteryLabel: 'Battery',
    batteryUnrestricted: 'Unrestricted',
    batteryRestricted: 'Restricted',
    intervalLabel: 'Interval',
    sendNow: 'Send now',
    disableBatteryOpt: 'Battery unrestricted',
    rebindQr: 'Scan QR',
    transferState: (msg) => msg,
    scanQrBtn: 'Scan QR',
    serverPlaceholder: 'Server URL (https://...)',
    tokenPlaceholder: 'Token',
    nameOptPlaceholder: 'Name',
    connectBtn: 'Connect',
    fbStopped: 'Stopped',
    fbStarting: 'Starting...',
    fbInterval: (s) => `Interval: ${s}s`,
    fbNeedFields: 'Enter server URL and token',
    fbRegistering: 'Registering...',
    fbSyncing: 'Sending...',
    appearanceTitle: 'Appearance',
    appearanceDesc: '',
    themeSectionTitle: 'Theme',
    themeSectionDesc: '',
    languageSectionTitle: 'Language',
    languageSectionDesc: '',
    fontFamilyTitle: 'Font',
    fontFamilyDesc: '',
    fontSizeTitle: 'Font Size',
    fontSizeDesc: '',
    fontSizes: {
      small: 'Compact',
      medium: 'Medium',
      large: 'Large',
      xlarge: 'XL',
    },
    serverLoading: 'Loading...',
    serverParamsTitle: 'Server GPS',
    retentionDays: 'Retention (days)',
    maxAccuracy: 'Max accuracy (m)',
    maxSpeed: 'Max speed (m/s)',
    minStaySec: 'Min stop (s)',
    stayRadius: 'Stop radius (m)',
    defaultInterval: 'Interval (s)',
    downloadBackup: 'Backup (.db)',
    cleaning: 'Cleaning...',
    cleanOld: 'Purge old',
    saving: 'Saving...',
    saveSettings: 'Save',
    savedMsg: 'Saved',
    cleanedMsg: (locs, toks) => `Removed: ${locs} pts, ${toks} tokens`,
    recalculateBtn: 'Recalculate noise filter',
    recalculating: 'Recalculating...',
    recalculatedMsg: (updated, filtered) => `Updated: ${updated} pts (${filtered} filtered)`,
    bufferFlushMin: 'RAM buffer flush (min)',
    bufferImmediate: '0m',
    minShort: 'm',
    flushNowBtn: 'Flush RAM to disk',
    flushing: 'Flushing...',
    flushedMsg: (locs, devs) => `Flushed to disk: ${locs} pts, ${devs} devices`,
    bufferStatusLine: (pending, max) => `In RAM buffer: ${pending} / ${max} pts`,
    oemChecklistTitle: 'Background autostart',
    oemChecklistDesc: (vendor) =>
      `${vendor || 'Android'} devices may stop background GPS under battery saver. Enable Autostart and set Battery to "No restrictions".`,
    oemOpenSettings: 'Open app power settings',
    auditTitle: 'Audit Log',
    auditTime: 'Time',
    auditActor: 'Actor',
    auditAction: 'Action',
    auditTarget: 'Target',
    auditDetails: 'Details',
  },
  colorPicker: {
    defaultLabel: 'Color',
    uniqueHint: 'Unique marker color',
    taken: 'taken',
  },
  pwa: {
    installTitle: 'Install web app',
    installBtn: 'Install',
    addHomeTitle: 'Add to Home Screen',
    addHomeBtn: 'Install',
    iosTitle: 'Install on iPhone / iPad',
    iosStep1Prefix: '1. Tap ',
    iosStep1Bold: 'Share',
    iosStep1Suffix: ' in Safari toolbar.',
    iosStep2Prefix: '2. Choose ',
    iosStep2Bold: 'Add to Home Screen',
    iosClose: 'Close',
  },
};

const RU: Translations = {
  brandName: 'GpsTrack',
  loadingApp: 'Загрузка GpsTrack...',
  roleAdmin: 'Админ',
  roleUser: 'Пользователь',
  adminFullAccess: 'Администратор',
  userLimitedAccess: 'Пользователь',
  navMap: 'Карта',
  navHistory: 'История',
  navDevices: 'Устройства',
  navUsers: 'Пользователи',
  navSettings: 'Настройки',
  openMenu: 'Открыть меню',
  closeMenu: 'Закрыть меню',
  mobileNav: 'Навигация',
  mainNav: 'Навигация',
  addDevice: 'Добавить',
  logout: 'Выйти',
  themeLabel: 'Тема',
  languageLabel: 'Язык',
  themePrefix: 'Тема',
  themeNames: {
    light: 'Светлая',
    dark: 'Тёмная',
    monokai: 'Monokai',
    nord: 'Nord',
    dracula: 'Dracula',
    midnight: 'Midnight',
  },
  auth: {
    loginSubtitle: 'Вход',
    setupSubtitle: 'Настройка администратора',
    username: 'Логин',
    displayName: 'Имя',
    defaultAdminDisplay: 'Администратор',
    password: 'Пароль',
    passwordMinHint: '(8+)',
    passwordPlaceholder: 'Пароль',
    confirmPassword: 'Повтор пароля',
    confirmPlaceholder: 'Повторите пароль',
    errMinPassword: 'Минимум 8 символов',
    errMismatch: 'Пароли не совпадают',
    errFailed: 'Ошибка входа',
    checking: 'Проверка...',
    signIn: 'Войти',
    createAdminAndEnter: 'Создать',
    footerNote: 'GpsTrack',
  },
  map: {
    devicesCount: (n) => `Устройства (${n})`,
    collapseList: 'Свернуть',
    searchPlaceholder: 'Поиск...',
    filterAll: (n) => `Все (${n})`,
    filterOnline: (n) => `Онлайн (${n})`,
    noDevicesAdmin: 'Нет устройств',
    noDevicesUser: 'Нет устройств',
    noMatches: 'Не найдено',
    noDevicesAdminHint: 'Нажмите «Добавить» для QR.',
    noDevicesUserHint: 'Доступ выдаёт администратор.',
    noMatchesHint: 'Измените фильтр.',
    online: 'В сети',
    offline: 'Офлайн',
    paused: 'Пауза',
    revoked: 'Отозван',
    charge: 'Заряд',
    centerMap: 'Центрировать',
    historyBtn: 'История',
    hideCard: 'Скрыть',
    accuracy: 'Точность',
    speed: 'Скорость',
    battery: 'Батарея',
    secShort: 'с',
    layerOsm: 'Карта',
    layerTopo: 'Рельеф',
    layerSatellite: 'Спутник',
    followOn: 'Слежение',
    followOff: 'Следить',
    myLocation: 'Где я',
    myLocationError: 'Геолокация недоступна',
    distanceFromYou: (dist) => `${dist} от вас`,
    navigateBtn: 'Маршрут',
    bearingLabel: 'Курс',
  },
  history: {
    noDevices: 'Нет устройств',
    noDevicesHint: 'Нет данных маршрута.',
    routeParams: 'Маршрут',
    closePanel: 'Закрыть',
    device: 'Устройство',
    period: 'Период',
    range6h: '6 ч',
    range24h: '24 ч',
    range7d: '7 дн',
    rangeCustom: 'Свой',
    showNoise: 'Шум',
    csv: 'CSV',
    distance: 'Дистанция',
    points: 'Точек',
    noiseSuffix: (n) => ` (+${n} шум)`,
    stays: (n) => `Стоянки (${n})`,
    noStays: 'Нет стоянок',
    stayItem: (idx) => `Стоянка #${idx + 1}`,
    loadingPoints: 'Загрузка...',
    routeFilterBtn: 'Маршрут',
    startLabel: 'Старт',
    finishLabel: 'Финиш',
    filteredLabel: 'Фильтр',
    gpsNoise: 'Шум',
    stayPopup: (dur, dt) => `Стоянка ${dur} (${dt})`,
    loadError: 'Ошибка загрузки',
    csvError: 'Ошибка экспорта',
    tabTrips: (n) => `Поездки (${n})`,
    tabStops: (n) => `Стоянки (${n})`,
    noTrips: 'Нет поездок',
    tripItem: (idx) => `Поездка #${idx + 1}`,
    tripMeta: (dist, dur, avg) => `${dist} · ${dur} · ср. ${avg}`,
    speedColor: 'Скорость',
    snapRoad: 'Привязка к дорогам',
    snapping: 'Привязка...',
    snapError: 'Ошибка привязки к дорогам',
    gpx: 'GPX',
    kml: 'KML',
    playbackPlay: 'Старт',
    playbackPause: 'Пауза',
    playbackSpeed: 'Скорость',
    playbackAlt: 'Высота',
    playbackBattery: 'Заряд',
    collapseStays: 'Без розочки',
    emptyRangeHint: 'За выбранный период точек не найдено.',
    try7d: 'Показать за 7 дней',
    onlyFilteredHint: 'Все точки за период отфильтрованы как шум GPS.',
  },
  devices: {
    title: 'Устройства',
    subtitle: '',
    emptyTitle: 'Нет устройств',
    emptyHint: 'Нажмите «Добавить» и сканируйте QR.',
    createQr: 'Создать QR',
    colDevice: 'Устройство',
    colStatus: 'Статус',
    colInterval: 'Интервал',
    colCoords: 'Координаты',
    colActivity: 'Активность',
    colActions: 'Действия',
    statusRevoked: 'Отозван',
    statusPaused: 'Пауза',
    statusOnline: 'В сети',
    statusOffline: 'Офлайн',
    secUnit: 'сек',
    save: 'Сохранить',
    cancel: 'Отмена',
    editTip: 'Изменить',
    resumeTip: 'Возобновить',
    pauseTip: 'Пауза',
    revokeTip: 'Отозвать токен',
    deleteTip: 'Удалить',
    colorFor: (name) => `Цвет: ${name}`,
    saveError: 'Ошибка сохранения',
    statusError: 'Ошибка статуса',
    revokeError: 'Ошибка отзыва',
    deleteError: 'Ошибка удаления',
  },
  users: {
    title: 'Пользователи',
    subtitle: '',
    createTitle: 'Создать пользователя',
    usernameLatin: 'Логин',
    nameLabel: 'Имя',
    namePlaceholder: 'Иван Петров',
    passwordMin: 'Пароль (8+)',
    roleLabel: 'Роль',
    roleUserOpt: 'Пользователь',
    roleAdminOpt: 'Администратор',
    userColor: 'Цвет',
    assignedDevices: 'Устройства',
    noDevicesYet: 'Нет устройств',
    creating: 'Создание...',
    createBtn: 'Создать',
    loadingList: 'Загрузка...',
    emptyList: 'Нет пользователей',
    adminSeesAll: 'Админ',
    active: 'Активен',
    blocked: 'Заблокирован',
    lastLogin: 'Вход',
    profileBtn: 'Профиль',
    passwordBtn: 'Пароль',
    blockBtn: 'Блок',
    unblockBtn: 'Разблок',
    deleteUserTip: 'Удалить',
    displayName: 'Имя',
    newPasswordPlaceholder: 'Новый пароль (8+)',
    savePasswordBtn: 'Сохранить',
    visibleDevicesFor: (u, sel, total) => `@${u} (${sel}/${total})`,
    saveAccess: 'Сохранить',
    saving: 'Сохранение...',
    connectDeviceFirst: 'Нет устройств',
    saveBtn: 'Сохранить',
    cancelBtn: 'Отмена',
    noticeCreated: 'Создан',
    noticeProfileUpdated: 'Профиль обновлён',
    noticeAccessUpdated: 'Доступ обновлён',
    noticePasswordUpdated: 'Пароль обновлён',
    noticeDeleted: (u) => `Удалён: ${u}`,
    loadError: 'Ошибка загрузки',
  },
  addModal: {
    title: 'Добавить устройство',
    previewWarningTitle: 'Важно:',
    previewWarningBody: 'ais-dev-* требует вход Google. Используйте адрес Synology NAS или публичный URL.',
    deviceName: 'Название',
    devicePlaceholder: 'Курьер #1',
    intervalSec: 'Интервал (с)',
    ttlMin: 'TTL (мин)',
    quickInterval: 'Быстро:',
    serverUrlLabel: 'URL сервера',
    generating: 'Создание...',
    generateBtn: 'Создать QR',
    oneTimeUntil: (dt) => `До ${dt}`,
    regUriLabel: 'URI (QR)',
    copyUri: 'Копировать URI',
    manualTokenLabel: 'Токен',
    copyToken: 'Копировать токен',
    recentLinks: 'Ссылки',
    usedAt: (dt) => `Использован (${dt})`,
    expired: 'Истёк',
    activeUntil: (dt) => `До ${dt}`,
    deleteTip: 'Удалить',
    defaultLabel: 'Android',
    errorGen: 'Ошибка создания QR',
  },
  settings: {
    title: 'Настройки',
    subtitleAndroid: '',
    subtitleAdmin: '',
    subtitleUser: '',
    androidTitle: 'Трекер',
    androidUnconfigured: 'Не привязано',
    androidTracking: 'Активен',
    androidStopped: 'Остановлен',
    stopTracker: 'Стоп',
    startTracker: 'Старт',
    bgPermissionWarn: 'Разрешите геолокацию «Всегда».',
    grantPermissions: 'Права',
    statusLabel: 'Статус',
    statusRunningBg: 'В фоне',
    statusPaused: 'Пауза',
    queueLabel: 'Очередь',
    pointsSuffix: (n) => `${n}`,
    lastSyncLabel: 'Отправка',
    batteryLabel: 'Батарея',
    batteryUnrestricted: 'Без ограничений',
    batteryRestricted: 'Ограничено',
    intervalLabel: 'Интервал',
    sendNow: 'Отправить',
    disableBatteryOpt: 'Без экономии',
    rebindQr: 'QR-код',
    transferState: (msg) => msg,
    scanQrBtn: 'Сканировать QR',
    serverPlaceholder: 'URL сервера (https://...)',
    tokenPlaceholder: 'Токен',
    nameOptPlaceholder: 'Имя',
    connectBtn: 'Подключить',
    fbStopped: 'Остановлен',
    fbStarting: 'Запуск...',
    fbInterval: (s) => `Интервал: ${s}с`,
    fbNeedFields: 'Укажите URL и токен',
    fbRegistering: 'Регистрация...',
    fbSyncing: 'Отправка...',
    appearanceTitle: 'Интерфейс',
    appearanceDesc: '',
    themeSectionTitle: 'Тема',
    themeSectionDesc: '',
    languageSectionTitle: 'Язык',
    languageSectionDesc: '',
    fontFamilyTitle: 'Шрифт',
    fontFamilyDesc: '',
    fontSizeTitle: 'Размер',
    fontSizeDesc: '',
    fontSizes: {
      small: 'Компактный',
      medium: 'Средний',
      large: 'Крупный',
      xlarge: 'Макс',
    },
    serverLoading: 'Загрузка...',
    serverParamsTitle: 'Сервер и GPS',
    retentionDays: 'Хранение (дн)',
    maxAccuracy: 'Погрешность (м)',
    maxSpeed: 'Макс. скорость (м/с)',
    minStaySec: 'Стоянка (с)',
    stayRadius: 'Радиус (м)',
    defaultInterval: 'Интервал (с)',
    downloadBackup: 'Бэкап (.db)',
    cleaning: 'Очистка...',
    cleanOld: 'Очистить',
    saving: 'Сохранение...',
    saveSettings: 'Сохранить',
    savedMsg: 'Сохранено',
    cleanedMsg: (locs, toks) => `Удалено: ${locs} точ., ${toks} ток.`,
    recalculateBtn: 'Пересчитать фильтр шума',
    recalculating: 'Пересчёт...',
    recalculatedMsg: (updated, filtered) => `Обновлено: ${updated} точ. (шум: ${filtered})`,
    bufferFlushMin: 'Сброс буфера RAM (мин)',
    bufferImmediate: '0м',
    minShort: 'м',
    flushNowBtn: 'Сбросить RAM на диск',
    flushing: 'Сброс...',
    flushedMsg: (locs, devs) => `Сброшено на диск: ${locs} точ., ${devs} устр.`,
    bufferStatusLine: (pending, max) => `В буфере RAM: ${pending} / ${max} точ.`,
    oemChecklistTitle: 'Автозапуск в фоне',
    oemChecklistDesc: (vendor) =>
      `Устройства ${vendor || 'Android'} могут закрывать трекер для экономии заряда. Включите автозапуск и выберите «Без ограничений» для батареи.`,
    oemOpenSettings: 'Настройки питания / автозапуска',
    auditTitle: 'Журнал аудита',
    auditTime: 'Время',
    auditActor: 'Кто',
    auditAction: 'Действие',
    auditTarget: 'Объект',
    auditDetails: 'Детали',
  },
  colorPicker: {
    defaultLabel: 'Цвет',
    uniqueHint: 'Уникальный цвет метки',
    taken: 'занят',
  },
  pwa: {
    installTitle: 'Установить веб-приложение',
    installBtn: 'Установить',
    addHomeTitle: 'Установить на экран Home',
    addHomeBtn: 'На экран',
    iosTitle: 'Установка на iPhone / iPad',
    iosStep1Prefix: '1. Нажмите кнопку ',
    iosStep1Bold: 'Поделиться',
    iosStep1Suffix: ' на панели Safari.',
    iosStep2Prefix: '2. Выберите пункт ',
    iosStep2Bold: 'На экран «Домой»',
    iosClose: 'Закрыть',
  },
};

const ES: Translations = {
  brandName: 'GpsTrack',
  loadingApp: 'Cargando GpsTrack...',
  roleAdmin: 'Admin',
  roleUser: 'Usuario',
  adminFullAccess: 'Administrador',
  userLimitedAccess: 'Usuario',
  navMap: 'Mapa',
  navHistory: 'Historial',
  navDevices: 'Dispositivos',
  navUsers: 'Usuarios',
  navSettings: 'Ajustes',
  openMenu: 'Abrir menú',
  closeMenu: 'Cerrar menú',
  mobileNav: 'Navegación',
  mainNav: 'Navegación',
  addDevice: 'Añadir',
  logout: 'Salir',
  themeLabel: 'Tema',
  languageLabel: 'Idioma',
  themePrefix: 'Tema',
  themeNames: {
    light: 'Claro',
    dark: 'Oscuro',
    monokai: 'Monokai',
    nord: 'Nord',
    dracula: 'Dracula',
    midnight: 'Midnight',
  },
  auth: {
    loginSubtitle: 'Acceder',
    setupSubtitle: 'Configuración admin',
    username: 'Usuario',
    displayName: 'Nombre',
    defaultAdminDisplay: 'Administrador',
    password: 'Contraseña',
    passwordMinHint: '(8+)',
    passwordPlaceholder: 'Contraseña',
    confirmPassword: 'Confirmar',
    confirmPlaceholder: 'Repite contraseña',
    errMinPassword: 'Mínimo 8 caracteres',
    errMismatch: 'No coinciden',
    errFailed: 'Error de acceso',
    checking: 'Verificando...',
    signIn: 'Entrar',
    createAdminAndEnter: 'Crear',
    footerNote: 'GpsTrack',
  },
  map: {
    devicesCount: (n) => `Dispositivos (${n})`,
    collapseList: 'Ocultar',
    searchPlaceholder: 'Buscar...',
    filterAll: (n) => `Todos (${n})`,
    filterOnline: (n) => `En línea (${n})`,
    noDevicesAdmin: 'Sin dispositivos',
    noDevicesUser: 'Sin dispositivos',
    noMatches: 'Sin resultados',
    noDevicesAdminHint: 'Pulsa "Añadir" para QR.',
    noDevicesUserHint: 'Solicita acceso al admin.',
    noMatchesHint: 'Cambia el filtro.',
    online: 'En línea',
    offline: 'Sin conexión',
    paused: 'Pausado',
    revoked: 'Revocado',
    charge: 'Batería',
    centerMap: 'Centrar',
    historyBtn: 'Historial',
    hideCard: 'Ocultar',
    accuracy: 'Precisión',
    speed: 'Velocidad',
    battery: 'Batería',
    secShort: 's',
    layerOsm: 'OSM',
    layerTopo: 'Topo',
    layerSatellite: 'Satélite',
    followOn: 'Siguiendo',
    followOff: 'Seguir',
    myLocation: 'Mi ubicación',
    myLocationError: 'Ubicación no disponible',
    distanceFromYou: (dist) => `A ${dist} de ti`,
    navigateBtn: 'Navegar',
    bearingLabel: 'Rumbo',
  },
  history: {
    noDevices: 'Sin dispositivos',
    noDevicesHint: 'Sin datos de ruta.',
    routeParams: 'Ruta',
    closePanel: 'Cerrar',
    device: 'Dispositivo',
    period: 'Período',
    range6h: '6 h',
    range24h: '24 h',
    range7d: '7 d',
    rangeCustom: 'Otro',
    showNoise: 'Ruido',
    csv: 'CSV',
    distance: 'Distancia',
    points: 'Puntos',
    noiseSuffix: (n) => ` (+${n} ruido)`,
    stays: (n) => `Paradas (${n})`,
    noStays: 'Sin paradas',
    stayItem: (idx) => `Parada #${idx + 1}`,
    loadingPoints: 'Cargando...',
    routeFilterBtn: 'Ruta',
    startLabel: 'Inicio',
    finishLabel: 'Fin',
    filteredLabel: 'Filtrado',
    gpsNoise: 'Ruido',
    stayPopup: (dur, dt) => `Parada ${dur} (${dt})`,
    loadError: 'Error al cargar',
    csvError: 'Error al exportar',
    tabTrips: (n) => `Viajes (${n})`,
    tabStops: (n) => `Paradas (${n})`,
    noTrips: 'Sin viajes',
    tripItem: (idx) => `Viaje #${idx + 1}`,
    tripMeta: (dist, dur, avg) => `${dist} · ${dur} · med ${avg}`,
    speedColor: 'Velocidad',
    snapRoad: 'Ajustar a carreteras',
    snapping: 'Ajustando...',
    snapError: 'Error al ajustar ruta',
    gpx: 'GPX',
    kml: 'KML',
    playbackPlay: 'Reproducir',
    playbackPause: 'Pausa',
    playbackSpeed: 'Velocidad',
    playbackAlt: 'Alt',
    playbackBattery: 'Bat',
    collapseStays: 'Agrupar',
    emptyRangeHint: 'Sin puntos en este período.',
    try7d: 'Ver 7 días',
    onlyFilteredHint: 'Todos los puntos fueron filtrados como ruido GPS.',
  },
  devices: {
    title: 'Dispositivos',
    subtitle: '',
    emptyTitle: 'Sin dispositivos',
    emptyHint: 'Pulsa "Añadir" y escanea QR.',
    createQr: 'Crear QR',
    colDevice: 'Dispositivo',
    colStatus: 'Estado',
    colInterval: 'Intervalo',
    colCoords: 'Coordenadas',
    colActivity: 'Actividad',
    colActions: 'Acciones',
    statusRevoked: 'Revocado',
    statusPaused: 'Pausado',
    statusOnline: 'En línea',
    statusOffline: 'Sin conexión',
    secUnit: 'seg',
    save: 'Guardar',
    cancel: 'Cancelar',
    editTip: 'Editar',
    resumeTip: 'Reanudar',
    pauseTip: 'Pausar',
    revokeTip: 'Revocar',
    deleteTip: 'Eliminar',
    colorFor: (name) => `Color: ${name}`,
    saveError: 'Error al guardar',
    statusError: 'Error de estado',
    revokeError: 'Error al revocar',
    deleteError: 'Error al eliminar',
  },
  users: {
    title: 'Usuarios',
    subtitle: '',
    createTitle: 'Crear usuario',
    usernameLatin: 'Usuario',
    nameLabel: 'Nombre',
    namePlaceholder: 'Carlos Méndez',
    passwordMin: 'Clave (8+)',
    roleLabel: 'Rol',
    roleUserOpt: 'Usuario',
    roleAdminOpt: 'Administrador',
    userColor: 'Color',
    assignedDevices: 'Dispositivos',
    noDevicesYet: 'Sin dispositivos',
    creating: 'Creando...',
    createBtn: 'Crear',
    loadingList: 'Cargando...',
    emptyList: 'Sin usuarios',
    adminSeesAll: 'Admin',
    active: 'Activo',
    blocked: 'Bloqueado',
    lastLogin: 'Acceso',
    profileBtn: 'Perfil',
    passwordBtn: 'Clave',
    blockBtn: 'Bloquear',
    unblockBtn: 'Activar',
    deleteUserTip: 'Eliminar',
    displayName: 'Nombre',
    newPasswordPlaceholder: 'Nueva clave (8+)',
    savePasswordBtn: 'Guardar',
    visibleDevicesFor: (u, sel, total) => `@${u} (${sel}/${total})`,
    saveAccess: 'Guardar',
    saving: 'Guardando...',
    connectDeviceFirst: 'Sin dispositivos',
    saveBtn: 'Guardar',
    cancelBtn: 'Cancelar',
    noticeCreated: 'Usuario creado',
    noticeProfileUpdated: 'Perfil actualizado',
    noticeAccessUpdated: 'Acceso actualizado',
    noticePasswordUpdated: 'Clave actualizada',
    noticeDeleted: (u) => `Eliminado: ${u}`,
    loadError: 'Error al cargar',
  },
  addModal: {
    title: 'Añadir dispositivo',
    previewWarningTitle: 'Nota:',
    previewWarningBody: 'ais-dev-* requiere cuenta Google. Usa tu Synology NAS o URL pública.',
    deviceName: 'Nombre',
    devicePlaceholder: 'Mensajero #1',
    intervalSec: 'Intervalo (s)',
    ttlMin: 'TTL (min)',
    quickInterval: 'Rápido:',
    serverUrlLabel: 'URL del servidor',
    generating: 'Generando...',
    generateBtn: 'Crear QR',
    oneTimeUntil: (dt) => `Válido hasta ${dt}`,
    regUriLabel: 'URI (QR)',
    copyUri: 'Copiar URI',
    manualTokenLabel: 'Token',
    copyToken: 'Copiar token',
    recentLinks: 'Recientes',
    usedAt: (dt) => `Usado (${dt})`,
    expired: 'Expirado',
    activeUntil: (dt) => `Hasta ${dt}`,
    deleteTip: 'Eliminar',
    defaultLabel: 'Android',
    errorGen: 'Error al generar QR',
  },
  settings: {
    title: 'Ajustes',
    subtitleAndroid: '',
    subtitleAdmin: '',
    subtitleUser: '',
    androidTitle: 'Rastreador',
    androidUnconfigured: 'Sin vincular',
    androidTracking: 'Activo',
    androidStopped: 'Detenido',
    stopTracker: 'Detener',
    startTracker: 'Iniciar',
    bgPermissionWarn: 'Permite ubicación "Siempre" en segundo plano.',
    grantPermissions: 'Permisos',
    statusLabel: 'Estado',
    statusRunningBg: '2º plano',
    statusPaused: 'Pausado',
    queueLabel: 'Cola',
    pointsSuffix: (n) => `${n}`,
    lastSyncLabel: 'Último envío',
    batteryLabel: 'Batería',
    batteryUnrestricted: 'Sin límite',
    batteryRestricted: 'Restringido',
    intervalLabel: 'Intervalo',
    sendNow: 'Enviar',
    disableBatteryOpt: 'Sin ahorro',
    rebindQr: 'QR',
    transferState: (msg) => msg,
    scanQrBtn: 'Escanear QR',
    serverPlaceholder: 'URL servidor (https://...)',
    tokenPlaceholder: 'Token',
    nameOptPlaceholder: 'Nombre',
    connectBtn: 'Conectar',
    fbStopped: 'Detenido',
    fbStarting: 'Iniciando...',
    fbInterval: (s) => `Intervalo: ${s}s`,
    fbNeedFields: 'Indica URL y token',
    fbRegistering: 'Registrando...',
    fbSyncing: 'Enviando...',
    appearanceTitle: 'Apariencia',
    appearanceDesc: '',
    themeSectionTitle: 'Tema',
    themeSectionDesc: '',
    languageSectionTitle: 'Idioma',
    languageSectionDesc: '',
    fontFamilyTitle: 'Fuente',
    fontFamilyDesc: '',
    fontSizeTitle: 'Tamaño',
    fontSizeDesc: '',
    fontSizes: {
      small: 'Compacto',
      medium: 'Medio',
      large: 'Grande',
      xlarge: 'XL',
    },
    serverLoading: 'Cargando...',
    serverParamsTitle: 'Servidor GPS',
    retentionDays: 'Retención (días)',
    maxAccuracy: 'Precisión (m)',
    maxSpeed: 'Velocidad (m/s)',
    minStaySec: 'Parada mín. (s)',
    stayRadius: 'Radio (m)',
    defaultInterval: 'Intervalo (s)',
    downloadBackup: 'Copia (.db)',
    cleaning: 'Limpiando...',
    cleanOld: 'Limpiar',
    saving: 'Guardando...',
    saveSettings: 'Guardar',
    savedMsg: 'Guardado',
    cleanedMsg: (locs, toks) => `Eliminados: ${locs} pts, ${toks} tokens`,
    recalculateBtn: 'Recalcular filtro de ruido',
    recalculating: 'Recalculando...',
    recalculatedMsg: (updated, filtered) => `Actualizados: ${updated} pts (ruido: ${filtered})`,
    bufferFlushMin: 'Volcado RAM a disco (min)',
    bufferImmediate: '0m',
    minShort: 'm',
    flushNowBtn: 'Volcar RAM a disco',
    flushing: 'Volcando...',
    flushedMsg: (locs, devs) => `Guardado en disco: ${locs} pts, ${devs} disp.`,
    bufferStatusLine: (pending, max) => `En búfer RAM: ${pending} / ${max} pts`,
    oemChecklistTitle: 'Inicio automático',
    oemChecklistDesc: (vendor) =>
      `Los dispositivos ${vendor || 'Android'} pueden detener el rastreador. Activa el inicio automático y pon la batería en "Sin restricciones".`,
    oemOpenSettings: 'Ajustes de energía y auto-inicio',
    auditTitle: 'Auditoría',
    auditTime: 'Fecha',
    auditActor: 'Actor',
    auditAction: 'Acción',
    auditTarget: 'Objetivo',
    auditDetails: 'Detalles',
  },
  colorPicker: {
    defaultLabel: 'Color',
    uniqueHint: 'Color único',
    taken: 'ocupado',
  },
  pwa: {
    installTitle: 'Instalar aplicación web',
    installBtn: 'Instalar',
    addHomeTitle: 'Añadir a pantalla de inicio',
    addHomeBtn: 'Instalar',
    iosTitle: 'Instalar en iPhone / iPad',
    iosStep1Prefix: '1. Toca el botón ',
    iosStep1Bold: 'Compartir',
    iosStep1Suffix: ' en Safari.',
    iosStep2Prefix: '2. Elige ',
    iosStep2Bold: 'Añadir a pantalla de inicio',
    iosClose: 'Cerrar',
  },
};

const DICTIONARIES: Record<AppLang, Translations> = {
  en: EN,
  ru: RU,
  es: ES,
};

export function getTranslations(lang: AppLang): Translations {
  return DICTIONARIES[lang] || EN;
}
