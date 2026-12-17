(() => {
  let token = null;
  let currentUser = null;
  let isConfigured = false;
  let devices = [];
  let usersCache = [];
  let liveMap = null;
  let liveLayer = null;
  let liveInitialFitDone = false;
  let histMap = null;
  let histLayer = null;
  let histLastFitKey = '';
  let histSelectSignature = '';
  let histReqSeq = 0;
  let editingDeviceId = null;
  let editingUserId = null;
  let androidNotice = '';

  const LANGS = [
    { id: 'en', shortLabel: 'ENG', nativeLabel: 'English' },
    { id: 'ru', shortLabel: 'RUS', nativeLabel: 'Русский' },
    { id: 'es', shortLabel: 'ESP', nativeLabel: 'Español' },
  ];

  const FONTS = [
    { id: 'open-sans', label: 'Open Sans', css: '"Open Sans", system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif' },
    { id: 'verdana', label: 'Verdana', css: 'Verdana, Geneva, Tahoma, sans-serif' },
    { id: 'pt-sans', label: 'PT Sans', css: '"PT Sans", "Open Sans", system-ui, sans-serif' },
    { id: 'roboto', label: 'Roboto', css: '"Roboto", "Open Sans", system-ui, sans-serif' },
    { id: 'montserrat', label: 'Montserrat', css: '"Montserrat", "Open Sans", system-ui, sans-serif' },
    { id: 'plus-jakarta', label: 'Plus Jakarta Sans', css: '"Plus Jakarta Sans", "Open Sans", system-ui, sans-serif' },
    { id: 'tahoma', label: 'Tahoma', css: 'Tahoma, Verdana, Geneva, sans-serif' },
    { id: 'system', label: 'System UI', css: 'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif' },
  ];

  const FONT_SIZES = [
    { id: 'small', px: 15, labels: { en: 'Compact', ru: 'Компактный', es: 'Compacto' } },
    { id: 'medium', px: 17, labels: { en: 'Medium', ru: 'Средний', es: 'Medio' } },
    { id: 'large', px: 18.5, labels: { en: 'Large', ru: 'Крупный', es: 'Grande' } },
    { id: 'xlarge', px: 20, labels: { en: 'Extra Large', ru: 'Очень крупный', es: 'Muy grande' } },
  ];

  const THEMES = [
    { id: 'light', labels: { en: 'Light', ru: 'Светлая', es: 'Claro' }, dark: false, color: '#f8fafc' },
    { id: 'dark', labels: { en: 'Dark', ru: 'Тёмная', es: 'Oscuro' }, dark: true, color: '#0f172a' },
    { id: 'monokai', labels: { en: 'Monokai', ru: 'Monokai', es: 'Monokai' }, dark: true, color: '#272822' },
    { id: 'nord', labels: { en: 'Nord', ru: 'Nord', es: 'Nord' }, dark: true, color: '#2e3440' },
    { id: 'dracula', labels: { en: 'Dracula', ru: 'Dracula', es: 'Dracula' }, dark: true, color: '#282a36' },
    { id: 'midnight', labels: { en: 'Midnight', ru: 'Midnight', es: 'Midnight' }, dark: true, color: '#070b18' },
  ];

  const I18N = {
    en: {
      'auth.username': 'Username',
      'auth.displayName': 'Display name',
      'auth.password': 'Password',
      'auth.confirmPassword': 'Confirm password',
      'auth.loginSub': 'Sign in',
      'auth.setupSub': 'Admin setup',
      'auth.signIn': 'Sign in',
      'auth.createAdmin': 'Create administrator',
      'nav.map': 'Map',
      'nav.history': 'History',
      'nav.devices': 'Devices',
      'nav.users': 'Users',
      'nav.settings': 'Settings',
      'actions.addDevice': '+ Add device',
      'actions.logout': 'Sign out',
      'roles.admin': 'Administrator',
      'roles.user': 'User',
      'status.online': 'Online',
      'status.offline': 'Offline',
      'status.paused': 'Paused',
      'status.noCoords': 'No coordinates',
      'search.device': 'Search device...',
      'history.route': 'Route',
      'history.device': 'Device',
      'history.period': 'Range',
      'history.h6': '6 hours',
      'history.h24': '24 hours',
      'history.d7': '7 days',
      'history.showNoise': 'Show GPS noise',
      'history.exportCsv': 'Download CSV',
      'history.summary': (km, pts) => `Distance: ${km} km · Points: ${pts}`,
      'history.stay': (idx, min) => `Stop #${idx}: ${min} min`,
      'devices.colDevice': 'Device',
      'devices.colStatus': 'Status',
      'devices.colInterval': 'Interval',
      'devices.colActions': 'Actions',
      'devices.collapse': 'Collapse',
      'devices.edit': 'Edit',
      'devices.delete': 'Delete',
      'devices.nameLabel': 'Name',
      'devices.intLabel': 'Interval (sec)',
      'devices.saveBtn': 'Save device',
      'devices.sec': 'sec',
      'users.heading': 'Users',
      'users.createHeading': 'Create user',
      'users.role': 'Role',
      'users.createBtn': 'Create',
      'users.profile': 'Profile',
      'users.saveProfile': 'Save profile',
      'users.saveAccess': 'Save visible devices',
      'android.title': 'GPS Tracker',
      'android.sendNow': 'Send now',
      'android.scanQr': 'Scan QR',
      'android.batteryIgnore': 'Disable battery optimization',
      'android.intervalLabel': 'Interval',
      'android.running': 'Running',
      'android.stopped': 'Stopped',
      'android.start': 'Start tracker',
      'android.stop': 'Stop tracker',
      'android.sending': 'Sending...',
      'settings.appearanceTitle': 'Appearance',
      'settings.themeLabel': 'Theme',
      'settings.languageLabel': 'Language',
      'settings.fontLabel': 'Font',
      'settings.sizeLabel': 'Font Size',
      'settings.serverTitle': 'Server GPS',
      'settings.retention': 'Retention (days)',
      'settings.accuracy': 'Max accuracy (m)',
      'settings.speed': 'Max speed (m/s)',
      'settings.staySec': 'Min stop (sec)',
      'settings.stayRad': 'Stop radius (m)',
      'settings.interval': 'Default interval (sec)',
      'settings.save': 'Save',
      'settings.cleanup': 'Clean old points',
      'settings.backup': 'Download SQLite (.db)',
      'qr.title': 'Pair Android Device',
      'qr.close': 'Close',
      'qr.apkHint': 'Android APK (7.0+)',
      'qr.downloadApk': 'Download gpstrack.apk',
      'qr.name': 'Name',
      'qr.interval': 'Interval (sec)',
      'qr.quick': 'Quick:',
      'qr.serverUrl': 'Server URL for phone',
      'qr.generate': 'Generate QR code',
      'color.label': 'Marker color',
      'color.taken': 'taken',
      'theme.prefix': 'Theme',
    },
    ru: {
      'auth.username': 'Логин',
      'auth.displayName': 'Имя',
      'auth.password': 'Пароль',
      'auth.confirmPassword': 'Повтор пароля',
      'auth.loginSub': 'Вход',
      'auth.setupSub': 'Настройка администратора',
      'auth.signIn': 'Войти',
      'auth.createAdmin': 'Создать администратора',
      'nav.map': 'Карта',
      'nav.history': 'История',
      'nav.devices': 'Устройства',
      'nav.users': 'Пользователи',
      'nav.settings': 'Настройки',
      'actions.addDevice': '+ Добавить устройство',
      'actions.logout': 'Выйти',
      'roles.admin': 'Администратор',
      'roles.user': 'Пользователь',
      'status.online': 'В сети',
      'status.offline': 'Офлайн',
      'status.paused': 'Пауза',
      'status.noCoords': 'Нет координат',
      'search.device': 'Поиск устройства...',
      'history.route': 'Маршрут',
      'history.device': 'Устройство',
      'history.period': 'Период',
      'history.h6': '6 часов',
      'history.h24': '24 часа',
      'history.d7': '7 дней',
      'history.showNoise': 'Шум GPS',
      'history.exportCsv': 'Скачать CSV',
      'history.summary': (km, pts) => `Дистанция: ${km} км · Точек: ${pts}`,
      'history.stay': (idx, min) => `Стоянка #${idx}: ${min} мин`,
      'devices.colDevice': 'Устройство',
      'devices.colStatus': 'Статус',
      'devices.colInterval': 'Интервал',
      'devices.colActions': 'Действия',
      'devices.collapse': 'Свернуть',
      'devices.edit': 'Изменить',
      'devices.delete': 'Удалить',
      'devices.nameLabel': 'Название',
      'devices.intLabel': 'Интервал (сек)',
      'devices.saveBtn': 'Сохранить устройство',
      'devices.sec': 'сек',
      'users.heading': 'Пользователи',
      'users.createHeading': 'Создать пользователя',
      'users.role': 'Роль',
      'users.createBtn': 'Создать',
      'users.profile': 'Профиль',
      'users.saveProfile': 'Сохранить профиль',
      'users.saveAccess': 'Сохранить видимые устройства',
      'android.title': 'GPS-трекер',
      'android.sendNow': 'Отправить сейчас',
      'android.scanQr': 'Сканировать QR',
      'android.batteryIgnore': 'Без экономии батареи',
      'android.intervalLabel': 'Интервал',
      'android.running': 'Активен',
      'android.stopped': 'Остановлен',
      'android.start': 'Запустить трекер',
      'android.stop': 'Остановить трекер',
      'android.sending': 'Отправка...',
      'settings.appearanceTitle': 'Интерфейс',
      'settings.themeLabel': 'Тема',
      'settings.languageLabel': 'Язык',
      'settings.fontLabel': 'Шрифт',
      'settings.sizeLabel': 'Размер шрифта',
      'settings.serverTitle': 'Сервер и GPS',
      'settings.retention': 'Хранение (дней)',
      'settings.accuracy': 'Макс. погрешность (м)',
      'settings.speed': 'Макс. скорость (м/с)',
      'settings.staySec': 'Мин. стоянка (сек)',
      'settings.stayRad': 'Радиус стоянки (м)',
      'settings.interval': 'Интервал (сек)',
      'settings.save': 'Сохранить',
      'settings.cleanup': 'Очистить старые точки',
      'settings.backup': 'Скачать базу SQLite (.db)',
      'qr.title': 'Подключить устройство',
      'qr.close': 'Закрыть',
      'qr.apkHint': 'Android APK (7.0+)',
      'qr.downloadApk': 'Скачать gpstrack.apk',
      'qr.name': 'Название',
      'qr.interval': 'Интервал (сек)',
      'qr.quick': 'Быстро:',
      'qr.serverUrl': 'Адрес сервера для телефона',
      'qr.generate': 'Сгенерировать QR-код',
      'color.label': 'Цвет метки',
      'color.taken': 'занят',
      'theme.prefix': 'Тема',
    },
    es: {
      'auth.username': 'Usuario',
      'auth.displayName': 'Nombre',
      'auth.password': 'Contraseña',
      'auth.confirmPassword': 'Confirmar contraseña',
      'auth.loginSub': 'Iniciar sesión',
      'auth.setupSub': 'Configuración inicial',
      'auth.signIn': 'Entrar',
      'auth.createAdmin': 'Crear administrador',
      'nav.map': 'Mapa',
      'nav.history': 'Historial',
      'nav.devices': 'Dispositivos',
      'nav.users': 'Usuarios',
      'nav.settings': 'Ajustes',
      'actions.addDevice': '+ Añadir dispositivo',
      'actions.logout': 'Salir',
      'roles.admin': 'Administrador',
      'roles.user': 'Usuario',
      'status.online': 'En línea',
      'status.offline': 'Sin conexión',
      'status.paused': 'Pausado',
      'status.noCoords': 'Sin coordenadas',
      'search.device': 'Buscar dispositivo...',
      'history.route': 'Ruta',
      'history.device': 'Dispositivo',
      'history.period': 'Período',
      'history.h6': '6 horas',
      'history.h24': '24 horas',
      'history.d7': '7 días',
      'history.showNoise': 'Mostrar ruido GPS',
      'history.exportCsv': 'Descargar CSV',
      'history.summary': (km, pts) => `Distancia: ${km} km · Puntos: ${pts}`,
      'history.stay': (idx, min) => `Parada #${idx}: ${min} min`,
      'devices.colDevice': 'Dispositivo',
      'devices.colStatus': 'Estado',
      'devices.colInterval': 'Intervalo',
      'devices.colActions': 'Acciones',
      'devices.collapse': 'Ocultar',
      'devices.edit': 'Editar',
      'devices.delete': 'Eliminar',
      'devices.nameLabel': 'Nombre',
      'devices.intLabel': 'Intervalo (seg)',
      'devices.saveBtn': 'Guardar dispositivo',
      'devices.sec': 'seg',
      'users.heading': 'Usuarios',
      'users.createHeading': 'Crear usuario',
      'users.role': 'Rol',
      'users.createBtn': 'Crear',
      'users.profile': 'Perfil',
      'users.saveProfile': 'Guardar perfil',
      'users.saveAccess': 'Guardar dispositivos visibles',
      'android.title': 'Rastreador GPS',
      'android.sendNow': 'Enviar ahora',
      'android.scanQr': 'Escanear QR',
      'android.batteryIgnore': 'Sin ahorro de batería',
      'android.intervalLabel': 'Intervalo',
      'android.running': 'Activo',
      'android.stopped': 'Detenido',
      'android.start': 'Iniciar rastreador',
      'android.stop': 'Detener rastreador',
      'android.sending': 'Enviando...',
      'settings.appearanceTitle': 'Apariencia',
      'settings.themeLabel': 'Tema',
      'settings.languageLabel': 'Idioma',
      'settings.fontLabel': 'Fuente',
      'settings.sizeLabel': 'Tamaño de fuente',
      'settings.serverTitle': 'Servidor GPS',
      'settings.retention': 'Retención (días)',
      'settings.accuracy': 'Precisión máx. (m)',
      'settings.speed': 'Velocidad máx. (m/s)',
      'settings.staySec': 'Parada mín. (seg)',
      'settings.stayRad': 'Radio parada (m)',
      'settings.interval': 'Intervalo (seg)',
      'settings.save': 'Guardar',
      'settings.cleanup': 'Limpiar puntos antiguos',
      'settings.backup': 'Descargar SQLite (.db)',
      'qr.title': 'Vincular Dispositivo Android',
      'qr.close': 'Cerrar',
      'qr.apkHint': 'Android APK (7.0+)',
      'qr.downloadApk': 'Descargar gpstrack.apk',
      'qr.name': 'Nombre',
      'qr.interval': 'Intervalo (seg)',
      'qr.quick': 'Rápido:',
      'qr.serverUrl': 'URL del servidor',
      'qr.generate': 'Generar código QR',
      'color.label': 'Color del marcador',
      'color.taken': 'ocupado',
      'theme.prefix': 'Tema',
    },
  };

  const COLORS = [
    { hex: '#059669', label: 'Emerald' },
    { hex: '#2563eb', label: 'Blue' },
    { hex: '#dc2626', label: 'Red' },
    { hex: '#d97706', label: 'Amber' },
    { hex: '#7c3aed', label: 'Violet' },
    { hex: '#0891b2', label: 'Cyan' },
    { hex: '#db2777', label: 'Pink' },
    { hex: '#4f46e5', label: 'Indigo' },
    { hex: '#65a30d', label: 'Lime' },
    { hex: '#ea580c', label: 'Orange' },
    { hex: '#0d9488', label: 'Teal' },
    { hex: '#be123c', label: 'Crimson' },
    { hex: '#0284c7', label: 'Sky' },
    { hex: '#9333ea', label: 'Purple' },
    { hex: '#b45309', label: 'Bronze' },
    { hex: '#15803d', label: 'Pine' },
    { hex: '#4338ca', label: 'Cobalt' },
    { hex: '#c026d3', label: 'Fuchsia' },
  ];

  const $ = (id) => document.getElementById(id);
  const newUserColorState = { color: '#2563eb' };

  function getAndroidBridge() {
    return typeof window !== 'undefined' && window.AndroidTracker ? window.AndroidTracker : null;
  }

  function isAndroidApp() {
    return Boolean(getAndroidBridge());
  }

  function getAndroidStatus() {
    const bridge = getAndroidBridge();
    if (!bridge || typeof bridge.getStatusJson !== 'function') return null;
    try {
      return JSON.parse(bridge.getStatusJson());
    } catch {
      return null;
    }
  }

  let activeTheme = (() => {
    const native = getAndroidStatus();
    if (native && THEMES.some((t) => t.id === native.themeId)) return native.themeId;
    try {
      const saved = localStorage.getItem('gps_tracker_theme');
      if (THEMES.some((t) => t.id === saved)) return saved;
    } catch {}
    return 'light';
  })();

  let activeLang = (() => {
    const native = getAndroidStatus();
    if (native && LANGS.some((l) => l.id === native.language)) return native.language;
    try {
      const saved = localStorage.getItem('gpstrack_lang');
      if (LANGS.some((l) => l.id === saved)) return saved;
    } catch {}
    const nav = (navigator.language || '').toLowerCase();
    if (nav.startsWith('ru')) return 'ru';
    if (nav.startsWith('es')) return 'es';
    return 'en';
  })();

  let activeFont = (() => {
    const native = getAndroidStatus();
    if (native && FONTS.some((f) => f.id === native.fontFamily)) return native.fontFamily;
    try {
      const saved = localStorage.getItem('gpstrack_font_family');
      if (FONTS.some((f) => f.id === saved)) return saved;
    } catch {}
    return 'open-sans';
  })();

  let activeSize = (() => {
    const native = getAndroidStatus();
    if (native && FONT_SIZES.some((s) => s.id === native.fontSize)) return native.fontSize;
    try {
      const saved = localStorage.getItem('gpstrack_font_size');
      if (FONT_SIZES.some((s) => s.id === saved)) return saved;
    } catch {}
    return 'small';
  })();

  function tr(key) {
    const dict = I18N[activeLang] || I18N.en;
    return dict[key] !== undefined ? dict[key] : I18N.en[key] || key;
  }

  function applyStaticI18n() {
    document.querySelectorAll('[data-i18n]').forEach((el) => {
      const key = el.dataset.i18n;
      const val = tr(key);
      if (typeof val === 'string') el.textContent = val;
    });
    if ($('map-search')) $('map-search').placeholder = tr('search.device');
    const langMeta = LANGS.find((l) => l.id === activeLang) || LANGS[0];
    document.documentElement.lang = langMeta.id;
    document.querySelectorAll('.lang-btn').forEach((b) => {
      b.classList.toggle('active', b.dataset.lang === activeLang);
    });
    if ($('btn-lang-mobile')) $('btn-lang-mobile').textContent = langMeta.shortLabel;
  }

  function renderSettingsThemeGrid() {
    const grid = $('settings-theme-grid');
    if (!grid) return;
    grid.innerHTML = '';
    THEMES.forEach((t) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `theme-btn${activeTheme === t.id ? ' active' : ''}`;
      const left = document.createElement('span');
      left.className = 'row-actions';
      const chip = document.createElement('span');
      chip.className = 'theme-chip';
      chip.style.backgroundColor = t.color;
      const lbl = document.createElement('span');
      lbl.textContent = t.labels[activeLang] || t.labels.en;
      left.append(chip, lbl);
      btn.appendChild(left);
      if (activeTheme === t.id) {
        const chk = document.createElement('span');
        chk.textContent = '✓';
        btn.appendChild(chk);
      }
      btn.onclick = () => applyTheme(t.id);
      grid.appendChild(btn);
    });
  }

  function renderSettingsLangGrid() {
    const grid = $('settings-lang-grid');
    if (!grid) return;
    grid.innerHTML = '';
    LANGS.forEach((l) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `theme-btn${activeLang === l.id ? ' active' : ''}`;
      const lbl = document.createElement('span');
      lbl.textContent = `${l.shortLabel} · ${l.nativeLabel}`;
      btn.appendChild(lbl);
      if (activeLang === l.id) {
        const chk = document.createElement('span');
        chk.textContent = '✓';
        btn.appendChild(chk);
      }
      btn.onclick = () => applyLang(l.id);
      grid.appendChild(btn);
    });
  }

  function renderSettingsFontGrid() {
    const grid = $('settings-font-grid');
    if (!grid) return;
    grid.innerHTML = '';
    FONTS.forEach((f) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `theme-btn${activeFont === f.id ? ' active' : ''}`;
      btn.style.fontFamily = f.css;
      const lbl = document.createElement('span');
      lbl.textContent = f.label;
      btn.appendChild(lbl);
      if (activeFont === f.id) {
        const chk = document.createElement('span');
        chk.textContent = '✓';
        btn.appendChild(chk);
      }
      btn.onclick = () => applyTypography(f.id, activeSize);
      grid.appendChild(btn);
    });
  }

  function renderSettingsSizeGrid() {
    const grid = $('settings-size-grid');
    if (!grid) return;
    grid.innerHTML = '';
    FONT_SIZES.forEach((s) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `theme-btn${activeSize === s.id ? ' active' : ''}`;
      const lbl = document.createElement('span');
      lbl.textContent = s.labels[activeLang] || s.labels.en;
      const px = document.createElement('span');
      px.className = 'muted small';
      px.textContent = `${s.px}px`;
      btn.append(lbl, px);
      btn.onclick = () => applyTypography(activeFont, s.id);
      grid.appendChild(btn);
    });
  }

  function applyTheme(themeId) {
    const meta = THEMES.find((t) => t.id === themeId) || THEMES[0];
    activeTheme = meta.id;
    document.documentElement.dataset.theme = meta.id;
    document.documentElement.classList.toggle('dark', meta.dark);
    const mc = document.querySelector('meta[name="theme-color"]');
    if (mc) mc.setAttribute('content', meta.color);
    const label = meta.labels[activeLang] || meta.labels.en;
    if ($('btn-theme')) $('btn-theme').textContent = label;
    if ($('auth-btn-theme')) $('auth-btn-theme').textContent = label;
    if ($('drawer-theme')) $('drawer-theme').textContent = `${tr('theme.prefix')}: ${label}`;
    try {
      localStorage.setItem('gps_tracker_theme', meta.id);
    } catch {}
    const bridge = getAndroidBridge();
    if (bridge && typeof bridge.setTheme === 'function') {
      try {
        bridge.setTheme(meta.id, meta.dark, meta.color);
      } catch {}
    }
    renderSettingsThemeGrid();
  }

  function applyLang(langId) {
    const meta = LANGS.find((l) => l.id === langId) || LANGS[0];
    activeLang = meta.id;
    try {
      localStorage.setItem('gpstrack_lang', meta.id);
    } catch {}
    const bridge = getAndroidBridge();
    if (bridge && typeof bridge.setLanguage === 'function') {
      try {
        bridge.setLanguage(meta.id);
      } catch {}
    }
    applyStaticI18n();
    applyTheme(activeTheme);
    renderSettingsLangGrid();
    renderSettingsSizeGrid();
    renderShellTextOnly();
  }

  function applyTypography(fontId, sizeId) {
    const fMeta = FONTS.find((f) => f.id === fontId) || FONTS[0];
    const sMeta = FONT_SIZES.find((s) => s.id === sizeId) || FONT_SIZES[0];
    activeFont = fMeta.id;
    activeSize = sMeta.id;
    document.documentElement.style.setProperty('--app-font-family', fMeta.css);
    document.documentElement.style.setProperty('--app-font-size', `${sMeta.px}px`);
    try {
      localStorage.setItem('gpstrack_font_family', fMeta.id);
      localStorage.setItem('gpstrack_font_size', sMeta.id);
    } catch {}
    const bridge = getAndroidBridge();
    if (bridge && typeof bridge.setTypography === 'function') {
      try {
        bridge.setTypography(fMeta.id, sMeta.id);
      } catch {}
    }
    renderSettingsFontGrid();
    renderSettingsSizeGrid();
  }

  function createColorDot(color, sizePx = 14) {
    const dot = document.createElement('span');
    dot.className = 'color-dot';
    dot.style.width = `${sizePx}px`;
    dot.style.height = `${sizePx}px`;
    dot.style.backgroundColor = color || '#059669';
    return dot;
  }

  function pickNextFreeColor(usedSet) {
    const found = COLORS.find((c) => !usedSet.has(c.hex.toLowerCase()));
    return found ? found.hex : COLORS[usedSet.size % COLORS.length].hex;
  }

  function renderColorPicker(container, state, takenColorSet) {
    container.innerHTML = '';
    const box = document.createElement('div');
    box.className = 'color-picker-panel';

    const header = document.createElement('div');
    header.className = 'row-between';
    const left = document.createElement('div');
    left.className = 'row-actions';
    left.appendChild(createColorDot(state.color || '#059669', 16));
    const title = document.createElement('span');
    title.className = 'small muted';
    title.textContent = tr('color.label');
    left.appendChild(title);
    const hexLabel = document.createElement('span');
    hexLabel.className = 'small muted';
    hexLabel.textContent = (state.color || '#059669').toUpperCase();
    header.append(left, hexLabel);
    box.appendChild(header);

    const colorGrid = document.createElement('div');
    colorGrid.className = 'color-grid';
    COLORS.forEach((c) => {
      const hexLower = c.hex.toLowerCase();
      const taken = takenColorSet.has(hexLower) && hexLower !== (state.color || '').toLowerCase();
      const selected = hexLower === (state.color || '').toLowerCase();
      const sw = document.createElement('button');
      sw.type = 'button';
      sw.className = `color-swatch${selected ? ' selected' : ''}`;
      sw.style.backgroundColor = c.hex;
      sw.disabled = taken;
      sw.title = taken ? `${c.label} (${tr('color.taken')})` : c.label;
      if (selected) sw.textContent = '✓';
      sw.onclick = () => {
        if (taken) return;
        state.color = c.hex;
        renderColorPicker(container, state, takenColorSet);
      };
      colorGrid.appendChild(sw);
    });
    box.appendChild(colorGrid);
    container.appendChild(box);
  }

  async function api(path, options = {}) {
    const headers = new Headers(options.headers || {});
    headers.set('X-Requested-With', 'XMLHttpRequest');
    if (options.body && !headers.has('Content-Type')) {
      headers.set('Content-Type', 'application/json');
    }
    if (token) headers.set('Authorization', `Bearer ${token}`);
    const res = await fetch(path, { ...options, headers, credentials: 'same-origin' });
    if (res.status === 401 && !path.startsWith('/api/auth/')) {
      token = null;
      currentUser = null;
      renderShell();
    }
    if (!res.ok) {
      let msg = `HTTP ${res.status}`;
      try {
        const j = await res.json();
        msg = j.detail || j.error || msg;
      } catch {}
      throw new Error(msg);
    }
    return res.json();
  }

  function initMaps() {
    if (!liveMap) {
      liveMap = L.map('osm-map').setView([55.7558, 37.6173], 4);
      L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
        attribution: '© OpenStreetMap contributors',
        maxZoom: 19,
        className: 'osm-tile-layer',
      }).addTo(liveMap);
      liveLayer = L.layerGroup().addTo(liveMap);
    }
    if (!histMap) {
      histMap = L.map('hist-map').setView([55.7558, 37.6173], 4);
      L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
        attribution: '© OpenStreetMap contributors',
        maxZoom: 19,
        className: 'osm-tile-layer',
      }).addTo(histMap);
      histLayer = L.layerGroup().addTo(histMap);
    }
  }

  function renderUserBadges() {
    if (!currentUser) return;
    const isAdmin = currentUser.role === 'admin';
    const cap = `${currentUser.display_name} · ${isAdmin ? tr('roles.admin') : tr('roles.user')}`;
    $('user-caption').textContent = cap;
    if ($('drawer-user-caption')) $('drawer-user-caption').textContent = cap;
    const col = currentUser.color || '#059669';
    if ($('user-badge')) {
      $('user-badge').innerHTML = '';
      $('user-badge').appendChild(createColorDot(col, 14));
    }
    if ($('drawer-user-badge')) {
      $('drawer-user-badge').innerHTML = '';
      $('drawer-user-badge').appendChild(createColorDot(col, 16));
    }
  }

  function renderAndroidTrackerCard() {
    const card = $('android-tracker-card');
    if (!card) return;
    const bridge = getAndroidBridge();
    if (!bridge) {
      card.classList.add('hidden');
      return;
    }
    card.classList.remove('hidden');
    const st = getAndroidStatus() || {};
    const running = Boolean(st.isTracking ?? st.tracking);
    const configured = Boolean(st.isConfigured ?? st.configured);
    const batteryIgnored = Boolean(st.batteryOptimized ?? st.batteryIgnored);
    const interval = Number(st.intervalSec || 30);

    const stateEl = $('and-state-text');
    if (stateEl) {
      stateEl.textContent = running ? tr('android.running') : tr('android.stopped');
      stateEl.style.color = running ? 'var(--accent)' : 'var(--muted)';
    }

    const metaEl = $('and-meta-text');
    if (metaEl) {
      const parts = [
        configured ? `${st.deviceName || st.deviceId || 'Android'}` : 'Not paired',
        `${interval}${activeLang === 'ru' ? 'с' : 's'}`,
        `Q:${Number(st.pendingCount || 0)}`,
      ];
      metaEl.textContent = parts.join(' · ');
    }

    const toggleBtn = $('and-btn-toggle');
    if (toggleBtn) {
      toggleBtn.textContent = running ? tr('android.stop') : tr('android.start');
      toggleBtn.className = running ? 'btn-danger' : 'btn-primary';
    }

    const batteryBtn = $('and-btn-battery');
    if (batteryBtn) {
      batteryBtn.classList.toggle('hidden', batteryIgnored);
    }

    document.querySelectorAll('.and-int-btn').forEach((b) => {
      b.classList.toggle('active', Number(b.dataset.sec) === interval);
    });

    const noticeEl = $('and-notice');
    if (noticeEl) {
      noticeEl.textContent = androidNotice;
      noticeEl.classList.toggle('hidden', !androidNotice);
    }
  }

  function renderShellTextOnly() {
    if (!currentUser) {
      $('auth-subtitle').textContent = isConfigured ? tr('auth.loginSub') : tr('auth.setupSub');
      $('auth-submit').textContent = isConfigured ? tr('auth.signIn') : tr('auth.createAdmin');
      return;
    }
    renderUserBadges();
    renderAndroidTrackerCard();
    renderMapDevices();
    if (currentUser?.role === 'admin') {
      if (!editingDeviceId) renderDevicesTable();
      if ($('view-users')?.classList.contains('active')) loadUsers();
    }
  }

  function renderShell() {
    const insideAndroid = isAndroidApp();
    if ($('btn-logout')) $('btn-logout').classList.toggle('hidden', insideAndroid);
    if ($('drawer-logout')) $('drawer-logout').classList.toggle('hidden', insideAndroid);

    if (!currentUser) {
      $('auth-screen').classList.remove('hidden');
      $('app-shell').classList.add('hidden');
      $('auth-subtitle').textContent = isConfigured ? tr('auth.loginSub') : tr('auth.setupSub');
      $('auth-display-wrap').classList.toggle('hidden', isConfigured);
      $('auth-confirm-wrap').classList.toggle('hidden', isConfigured);
      $('auth-submit').textContent = isConfigured ? tr('auth.signIn') : tr('auth.createAdmin');
      return;
    }

    $('auth-screen').classList.add('hidden');
    $('app-shell').classList.remove('hidden');
    const isAdmin = currentUser.role === 'admin';
    document.querySelectorAll('.admin-only').forEach((el) => {
      el.classList.toggle('hidden', !isAdmin);
    });
    renderUserBadges();
    renderSettingsThemeGrid();
    renderSettingsLangGrid();
    renderSettingsFontGrid();
    renderSettingsSizeGrid();
    renderAndroidTrackerCard();
    initMaps();
    loadDevices();
  }

  async function loadDevices() {
    if (!currentUser) return;
    try {
      const res = await api('/api/devices');
      devices = res.devices || [];
      renderMapDevices();
      renderHistorySelect();
      if (currentUser?.role === 'admin') {
        if (!editingDeviceId) renderDevicesTable();
        renderNewUserDeviceCheckboxes();
      }
    } catch {}
  }

  function buildDeviceMarkerIcon(d) {
    const wrap = document.createElement('div');
    wrap.className = 'gps-marker-wrap';

    const dot = document.createElement('div');
    dot.className = 'gps-marker-point';
    dot.style.backgroundColor = d.color || '#059669';
    if (!d.online && d.status !== 'paused') {
      dot.style.opacity = '0.72';
    }

    const caption = document.createElement('div');
    caption.className = 'gps-marker-caption';
    caption.textContent = d.name;

    wrap.append(dot, caption);
    return L.divIcon({
      className: 'gps-div-icon',
      html: wrap,
      iconSize: [120, 44],
      iconAnchor: [60, 8],
      popupAnchor: [0, -10],
    });
  }

  function renderMapDevices() {
    const searchEl = $('map-search');
    const list = $('map-device-list');
    if (!searchEl || !list) return;
    const q = (searchEl.value || '').trim().toLowerCase();
    list.innerHTML = '';
    if (liveLayer) liveLayer.clearLayers();
    const bounds = [];

    devices
      .filter((d) => !q || d.name.toLowerCase().includes(q))
      .forEach((d) => {
        const div = document.createElement('div');
        div.className = 'device-item row-actions';
        const dot = createColorDot(d.color || '#059669', 14);
        const info = document.createElement('div');
        info.style.minWidth = '0';
        const title = document.createElement('strong');
        title.textContent = d.name;
        const meta = document.createElement('div');
        meta.className = 'muted small';
        const stLabel = d.online ? tr('status.online') : tr('status.offline');
        const coordsLabel = d.last_lat !== null ? `${d.last_lat.toFixed(5)}, ${d.last_lng.toFixed(5)}` : tr('status.noCoords');
        meta.textContent = `${stLabel} · ${coordsLabel}`;
        info.append(title, meta);
        div.append(dot, info);
        div.onclick = () => {
          if (d.last_lat !== null && liveMap) liveMap.setView([d.last_lat, d.last_lng], 16);
          $('map-sidebar')?.classList.remove('open');
        };
        list.appendChild(div);

        if (d.last_lat !== null && d.last_lng !== null && liveLayer) {
          bounds.push([d.last_lat, d.last_lng]);
          const popupBox = document.createElement('div');
          const pName = document.createElement('strong');
          pName.textContent = d.name;
          const pMeta = document.createElement('div');
          pMeta.className = 'small';
          pMeta.textContent = stLabel;
          popupBox.append(pName, pMeta);

          L.marker([d.last_lat, d.last_lng], { icon: buildDeviceMarkerIcon(d) })
            .bindPopup(popupBox)
            .addTo(liveLayer);
        }
      });

    if (!liveInitialFitDone && bounds.length > 0 && liveMap) {
      liveMap.fitBounds(bounds, { padding: [42, 42], maxZoom: 15 });
      liveInitialFitDone = true;
    }
  }

  function renderHistorySelect() {
    const sel = $('hist-device');
    const sig = devices.map((d) => `${d.id}:${d.name}`).join('|');
    if (sig === histSelectSignature) return;

    const hadSelection = sel.value;
    histSelectSignature = sig;
    sel.innerHTML = '';
    devices.forEach((d) => {
      const opt = document.createElement('option');
      opt.value = d.id;
      opt.textContent = d.name;
      sel.appendChild(opt);
    });

    if (hadSelection && devices.some((d) => d.id === hadSelection)) {
      sel.value = hadSelection;
    } else if (devices.length > 0) {
      sel.value = devices[0].id;
      if ($('view-history').classList.contains('active')) {
        loadHistory();
      }
    }
  }

  async function loadHistory() {
    const devId = $('hist-device').value;
    if (!devId) return;
    const reqId = ++histReqSeq;
    const hours = Number($('hist-hours').value || 24);
    const to = Date.now();
    const from = to - hours * 3600 * 1000;
    const showNoise = $('hist-show-noise').checked ? '1' : '0';

    try {
      const res = await api(`/api/devices/${encodeURIComponent(devId)}/history?from=${from}&to=${to}&include_filtered=${showNoise}`);
      if (reqId !== histReqSeq) return;

      const routeColor = (res.device && res.device.color) || '#059669';
      $('hist-summary').textContent = tr('history.summary')((res.stats.distance_meters / 1000).toFixed(2), res.stats.valid_points);
      const staysEl = $('hist-stays');
      staysEl.innerHTML = '';
      res.stays.forEach((s, i) => {
        const div = document.createElement('div');
        div.className = 'device-item';
        div.textContent = tr('history.stay')(i + 1, Math.round(s.duration_sec / 60));
        div.onclick = () => histMap.setView([s.lat, s.lng], 16);
        staysEl.appendChild(div);
      });

      if (histLayer) histLayer.clearLayers();
      const valid = res.points.filter((p) => p.is_filtered === 0);
      const fitKey = `${devId}|${hours}|${showNoise}`;

      if (valid.length > 0 && histLayer) {
        const rawLatLngs = valid.map((p) => [p.lat, p.lng]);
        L.polyline(rawLatLngs, {
          color: routeColor,
          weight: 4,
          opacity: 0.92,
        }).addTo(histLayer);

        if (histLastFitKey !== fitKey && histMap) {
          histMap.fitBounds(rawLatLngs, { padding: [36, 36], maxZoom: 16 });
          histLastFitKey = fitKey;
        }
      }
    } catch {}
  }

  function renderDevicesTable() {
    const wrap = $('devices-table-wrap');
    if (!wrap) return;
    wrap.innerHTML = '';
    const table = document.createElement('table');
    const thead = document.createElement('thead');
    const htr = document.createElement('tr');
    [tr('devices.colDevice'), tr('devices.colStatus'), tr('devices.colInterval'), tr('devices.colActions')].forEach((txt) => {
      const th = document.createElement('th');
      th.textContent = txt;
      htr.appendChild(th);
    });
    thead.appendChild(htr);
    table.appendChild(thead);

    const tbody = document.createElement('tbody');
    devices.forEach((d) => {
      const trEl = document.createElement('tr');
      const tdName = document.createElement('td');
      const nameWrap = document.createElement('div');
      nameWrap.className = 'row-actions';
      nameWrap.appendChild(createColorDot(d.color || '#059669', 14));
      const nm = document.createElement('span');
      nm.textContent = d.name;
      nameWrap.appendChild(nm);
      tdName.appendChild(nameWrap);

      const tdStatus = document.createElement('td');
      tdStatus.textContent = d.status === 'paused' ? tr('status.paused') : d.online ? tr('status.online') : tr('status.offline');
      const tdInt = document.createElement('td');
      tdInt.textContent = `${d.interval_sec} ${tr('devices.sec')}`;

      const tdAct = document.createElement('td');
      const actRow = document.createElement('div');
      actRow.className = 'row-actions';

      const editBtn = document.createElement('button');
      editBtn.type = 'button';
      editBtn.className = 'btn-secondary';
      editBtn.textContent = editingDeviceId === d.id ? tr('devices.collapse') : tr('devices.edit');
      editBtn.onclick = () => {
        editingDeviceId = editingDeviceId === d.id ? null : d.id;
        renderDevicesTable();
      };

      const del = document.createElement('button');
      del.type = 'button';
      del.className = 'btn-danger';
      del.textContent = tr('devices.delete');
      del.onclick = async () => {
        await api(`/api/devices/${encodeURIComponent(d.id)}`, { method: 'DELETE' });
        if (editingDeviceId === d.id) editingDeviceId = null;
        loadDevices();
      };
      actRow.append(editBtn, del);
      tdAct.appendChild(actRow);
      trEl.append(tdName, tdStatus, tdInt, tdAct);
      tbody.appendChild(trEl);

      if (editingDeviceId === d.id) {
        const editTr = document.createElement('tr');
        const editTd = document.createElement('td');
        editTd.colSpan = 4;
        const form = document.createElement('div');
        form.className = 'card stack';
        const rowInputs = document.createElement('div');
        rowInputs.className = 'grid-2';

        const lblName = document.createElement('label');
        lblName.textContent = tr('devices.nameLabel');
        const inpName = document.createElement('input');
        inpName.type = 'text';
        inpName.value = d.name;
        lblName.appendChild(inpName);

        const lblInt = document.createElement('label');
        lblInt.textContent = tr('devices.intLabel');
        const inpInt = document.createElement('input');
        inpInt.type = 'number';
        inpInt.min = '5';
        inpInt.max = '3600';
        inpInt.value = String(d.interval_sec);
        lblInt.appendChild(inpInt);

        rowInputs.append(lblName, lblInt);

        const pickerWrap = document.createElement('div');
        const pickerState = { color: d.color || '#059669' };
        const taken = new Set(devices.filter((o) => o.id !== d.id && o.color).map((o) => o.color.toLowerCase()));
        renderColorPicker(pickerWrap, pickerState, taken);

        const errBox = document.createElement('div');
        errBox.className = 'error-box hidden';

        const btnRow = document.createElement('div');
        btnRow.className = 'row-actions';
        const saveBtn = document.createElement('button');
        saveBtn.type = 'button';
        saveBtn.className = 'btn-primary';
        saveBtn.textContent = tr('devices.saveBtn');
        saveBtn.onclick = async () => {
          errBox.classList.add('hidden');
          try {
            await api(`/api/devices/${encodeURIComponent(d.id)}`, {
              method: 'PATCH',
              body: JSON.stringify({
                name: inpName.value.trim(),
                interval_sec: Number(inpInt.value || 30),
                color: pickerState.color,
              }),
            });
            editingDeviceId = null;
            await loadDevices();
          } catch (err) {
            errBox.textContent = err.message;
            errBox.classList.remove('hidden');
          }
        };
        btnRow.appendChild(saveBtn);
        form.append(rowInputs, pickerWrap, errBox, btnRow);
        editTd.appendChild(form);
        editTr.appendChild(editTd);
        tbody.appendChild(editTr);
      }
    });
    table.appendChild(tbody);
    wrap.appendChild(table);
  }

  function renderNewUserDeviceCheckboxes() {
    const box = $('new-user-devices');
    box.innerHTML = '';
    devices.forEach((d) => {
      const lbl = document.createElement('label');
      lbl.className = 'checkbox-row';
      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.value = d.id;
      const dot = createColorDot(d.color || '#059669', 12);
      const span = document.createElement('span');
      span.textContent = d.name;
      lbl.append(cb, dot, span);
      box.appendChild(lbl);
    });
  }

  function renderNewUserColorPicker() {
    const el = $('new-user-avatar-picker');
    if (!el) return;
    const taken = new Set(usersCache.filter((u) => u.color).map((u) => u.color.toLowerCase()));
    if (!newUserColorState.color || taken.has(newUserColorState.color.toLowerCase())) {
      newUserColorState.color = pickNextFreeColor(taken);
    }
    renderColorPicker(el, newUserColorState, taken);
  }

  async function loadUsers() {
    const res = await api('/api/admin/users');
    usersCache = res.users || [];
    renderNewUserColorPicker();

    const wrap = $('users-list');
    wrap.innerHTML = '';
    usersCache.forEach((u) => {
      const card = document.createElement('div');
      card.className = 'card stack';
      const head = document.createElement('div');
      head.className = 'row-between';

      const idLeft = document.createElement('div');
      idLeft.className = 'row-actions';
      idLeft.appendChild(createColorDot(u.color || '#059669', 14));
      const title = document.createElement('strong');
      title.textContent = `${u.display_name} (@${u.username}) · ${u.role === 'admin' ? tr('roles.admin') : tr('roles.user')}`;
      idLeft.appendChild(title);
      head.appendChild(idLeft);

      const headBtns = document.createElement('div');
      headBtns.className = 'row-actions';
      const profBtn = document.createElement('button');
      profBtn.type = 'button';
      profBtn.className = 'btn-secondary';
      profBtn.textContent = editingUserId === u.id ? tr('devices.collapse') : tr('users.profile');
      profBtn.onclick = () => {
        editingUserId = editingUserId === u.id ? null : u.id;
        loadUsers();
      };
      headBtns.appendChild(profBtn);

      if (u.id !== currentUser.id) {
        const del = document.createElement('button');
        del.type = 'button';
        del.className = 'btn-danger';
        del.textContent = tr('devices.delete');
        del.onclick = async () => {
          await api(`/api/admin/users/${encodeURIComponent(u.id)}`, { method: 'DELETE' });
          if (editingUserId === u.id) editingUserId = null;
          loadUsers();
        };
        headBtns.appendChild(del);
      }
      head.appendChild(headBtns);
      card.appendChild(head);

      if (editingUserId === u.id) {
        const profBox = document.createElement('div');
        profBox.className = 'stack';
        const lblDisp = document.createElement('label');
        lblDisp.textContent = tr('auth.displayName');
        const inpDisp = document.createElement('input');
        inpDisp.type = 'text';
        inpDisp.value = u.display_name;
        lblDisp.appendChild(inpDisp);

        const pickerWrap = document.createElement('div');
        const pState = { color: u.color || '#059669' };
        const taken = new Set(usersCache.filter((o) => o.id !== u.id && o.color).map((o) => o.color.toLowerCase()));
        renderColorPicker(pickerWrap, pState, taken);

        const errBox = document.createElement('div');
        errBox.className = 'error-box hidden';

        const saveProfBtn = document.createElement('button');
        saveProfBtn.type = 'button';
        saveProfBtn.className = 'btn-primary';
        saveProfBtn.textContent = tr('users.saveProfile');
        saveProfBtn.onclick = async () => {
          errBox.classList.add('hidden');
          try {
            const updated = await api(`/api/admin/users/${encodeURIComponent(u.id)}`, {
              method: 'PATCH',
              body: JSON.stringify({
                display_name: inpDisp.value.trim(),
                color: pState.color,
              }),
            });
            if (u.id === currentUser.id && updated.user) {
              currentUser = { ...currentUser, ...updated.user };
              renderUserBadges();
            }
            editingUserId = null;
            loadUsers();
          } catch (err) {
            errBox.textContent = err.message;
            errBox.classList.remove('hidden');
          }
        };
        profBox.append(lblDisp, pickerWrap, errBox, saveProfBtn);
        card.appendChild(profBox);
      }

      if (u.role === 'user') {
        const list = document.createElement('div');
        list.className = 'checkbox-list';
        devices.forEach((d) => {
          const lbl = document.createElement('label');
          lbl.className = 'checkbox-row';
          const cb = document.createElement('input');
          cb.type = 'checkbox';
          cb.value = d.id;
          cb.checked = u.device_ids.includes(d.id);
          const dot = createColorDot(d.color || '#059669', 12);
          const span = document.createElement('span');
          span.textContent = d.name;
          lbl.append(cb, dot, span);
          list.appendChild(lbl);
        });
        const saveBtn = document.createElement('button');
        saveBtn.type = 'button';
        saveBtn.className = 'btn-primary';
        saveBtn.textContent = tr('users.saveAccess');
        saveBtn.onclick = async () => {
          const ids = Array.from(list.querySelectorAll('input:checked')).map((el) => el.value);
          await api(`/api/admin/users/${encodeURIComponent(u.id)}/devices`, {
            method: 'PUT',
            body: JSON.stringify({ device_ids: ids }),
          });
          loadUsers();
        };
        card.append(list, saveBtn);
      }
      wrap.appendChild(card);
    });
  }

  async function loadSettings() {
    renderAndroidTrackerCard();
    renderSettingsThemeGrid();
    renderSettingsLangGrid();
    renderSettingsFontGrid();
    renderSettingsSizeGrid();
    if (currentUser?.role !== 'admin') return;
    const res = await api('/api/admin/settings');
    $('set-retention').value = res.settings.retention_days;
    $('set-accuracy').value = res.settings.max_accuracy_m;
    $('set-speed').value = res.settings.max_speed_mps;
    $('set-stay-sec').value = res.settings.min_stay_duration_sec;
    $('set-stay-rad').value = res.settings.stay_radius_m;
    $('set-interval').value = res.settings.default_interval_sec;
  }

  $('auth-form').onsubmit = async (e) => {
    e.preventDefault();
    $('auth-error').classList.add('hidden');
    const username = $('auth-username').value.trim();
    const password = $('auth-password').value;
    try {
      const res = isConfigured
        ? await api('/api/auth/login', { method: 'POST', body: JSON.stringify({ username, password }) })
        : await api('/api/auth/setup', {
            method: 'POST',
            body: JSON.stringify({
              username,
              display_name: $('auth-display-name').value.trim(),
              password,
            }),
          });
      token = res.token;
      currentUser = res.user;
      isConfigured = true;
      liveInitialFitDone = false;
      renderShell();
    } catch (err) {
      $('auth-error').textContent = err.message;
      $('auth-error').classList.remove('hidden');
    }
  };

  function selectTab(tab) {
    document.querySelectorAll('.tab-btn, .drawer-tab-btn').forEach((b) => b.classList.toggle('active', b.dataset.tab === tab));
    document.querySelectorAll('.view').forEach((v) => v.classList.toggle('active', v.id === `view-${tab}`));
    $('mobile-drawer')?.classList.remove('open');
    if (tab === 'map' && liveMap) setTimeout(() => liveMap.invalidateSize(), 80);
    if (tab === 'history' && histMap) {
      setTimeout(() => histMap.invalidateSize(), 80);
      loadHistory();
    }
    if (tab === 'users' && currentUser?.role === 'admin') loadUsers();
    if (tab === 'settings') loadSettings();
  }

  document.querySelectorAll('.tab-btn, .drawer-tab-btn').forEach((btn) => {
    btn.onclick = () => selectTab(btn.dataset.tab);
  });

  document.querySelectorAll('.lang-btn').forEach((btn) => {
    btn.onclick = () => applyLang(btn.dataset.lang);
  });
  if ($('btn-lang-mobile')) {
    $('btn-lang-mobile').onclick = () => {
      const idx = LANGS.findIndex((l) => l.id === activeLang);
      applyLang(LANGS[(idx + 1) % LANGS.length].id);
    };
  }

  $('btn-mobile-menu').onclick = () => $('mobile-drawer')?.classList.add('open');
  $('btn-close-drawer').onclick = () => $('mobile-drawer')?.classList.remove('open');
  $('mobile-drawer-backdrop').onclick = () => $('mobile-drawer')?.classList.remove('open');
  $('btn-open-map-sidebar').onclick = () => $('map-sidebar')?.classList.add('open');
  $('btn-close-map-sidebar').onclick = () => $('map-sidebar')?.classList.remove('open');
  $('btn-open-hist-sidebar').onclick = () => $('hist-sidebar')?.classList.add('open');
  $('btn-close-hist-sidebar').onclick = () => $('hist-sidebar')?.classList.remove('open');

  $('map-search').oninput = renderMapDevices;
  $('hist-device').onchange = loadHistory;
  $('hist-hours').onchange = loadHistory;
  $('hist-show-noise').onchange = loadHistory;
  $('btn-export-csv').onclick = () => {
    const devId = $('hist-device').value;
    if (devId) window.location.href = `/api/devices/${encodeURIComponent(devId)}/export.csv`;
  };

  const cycleTheme = () => {
    const idx = THEMES.findIndex((t) => t.id === activeTheme);
    applyTheme(THEMES[(idx + 1) % THEMES.length].id);
  };
  $('btn-theme').onclick = cycleTheme;
  if ($('auth-btn-theme')) $('auth-btn-theme').onclick = cycleTheme;
  if ($('drawer-theme')) $('drawer-theme').onclick = cycleTheme;

  const doLogout = async () => {
    if (isAndroidApp()) return;
    try { await api('/api/auth/logout', { method: 'POST' }); } catch {}
    token = null;
    currentUser = null;
    liveInitialFitDone = false;
    $('mobile-drawer')?.classList.remove('open');
    renderShell();
  };
  $('btn-logout').onclick = doLogout;
  if ($('drawer-logout')) $('drawer-logout').onclick = doLogout;

  // Android native tracker controls inside Settings
  if ($('and-btn-toggle')) {
    $('and-btn-toggle').onclick = () => {
      const bridge = getAndroidBridge();
      const st = getAndroidStatus();
      if (!bridge) return;
      if (st && (st.isTracking ?? st.tracking)) bridge.stopTracking?.();
      else bridge.startTracking?.();
      setTimeout(renderAndroidTrackerCard, 150);
    };
  }
  if ($('and-btn-sync')) {
    $('and-btn-sync').onclick = () => {
      getAndroidBridge()?.syncNow?.();
      androidNotice = tr('android.sending');
      renderAndroidTrackerCard();
    };
  }
  if ($('and-btn-qr')) {
    $('and-btn-qr').onclick = () => getAndroidBridge()?.openQrScanner?.();
  }
  if ($('and-btn-battery')) {
    $('and-btn-battery').onclick = () => getAndroidBridge()?.requestBatteryOptimization?.();
  }
  document.querySelectorAll('.and-int-btn').forEach((btn) => {
    btn.onclick = () => {
      const sec = Number(btn.dataset.sec || 30);
      getAndroidBridge()?.setIntervalSec?.(sec);
      setTimeout(renderAndroidTrackerCard, 120);
    };
  });

  window.__onAndroidTrackerUpdate = () => renderAndroidTrackerCard();
  window.__onAndroidTrackerMessage = (msg) => {
    androidNotice = typeof msg === 'object' && msg && msg.message ? String(msg.message) : String(msg || '');
    renderAndroidTrackerCard();
  };

  const openQr = () => {
    const urlInput = $('qr-server-url');
    if (urlInput && !urlInput.value) urlInput.value = window.location.origin;
    $('mobile-drawer')?.classList.remove('open');
    $('qr-modal').classList.remove('hidden');
  };
  $('btn-open-qr').onclick = openQr;
  if ($('drawer-open-qr')) $('drawer-open-qr').onclick = openQr;
  $('btn-close-qr').onclick = () => $('qr-modal').classList.add('hidden');
  document.querySelectorAll('.qr-preset-btn').forEach((btn) => {
    btn.onclick = () => {
      const sec = btn.dataset.sec;
      if (sec) $('qr-interval').value = sec;
    };
  });
  $('qr-form').onsubmit = async (e) => {
    e.preventDefault();
    const srv = ($('qr-server-url')?.value || '').trim();
    const res = await api('/api/admin/registration-link', {
      method: 'POST',
      body: JSON.stringify({
        device_label: $('qr-label').value.trim() || 'Android Device',
        interval_sec: Number($('qr-interval').value || 30),
        ttl_minutes: 30,
        server_url: srv || undefined,
      }),
    });
    $('qr-output').classList.remove('hidden');
    $('qr-uri').value = res.registration_uri;
    $('qr-canvas-wrap').innerHTML = '';
    const canvas = document.createElement('canvas');
    $('qr-canvas-wrap').appendChild(canvas);
    window.QRCode?.toCanvas(canvas, res.registration_uri, { width: 200 });
  };

  $('user-create-form').onsubmit = async (e) => {
    e.preventDefault();
    const errBox = $('user-create-error');
    if (errBox) errBox.classList.add('hidden');
    const ids = Array.from($('new-user-devices').querySelectorAll('input:checked')).map((el) => el.value);
    try {
      await api('/api/admin/users', {
        method: 'POST',
        body: JSON.stringify({
          username: $('new-user-login').value.trim(),
          display_name: $('new-user-name').value.trim(),
          password: $('new-user-pass').value,
          role: $('new-user-role').value,
          color: newUserColorState.color,
          device_ids: ids,
        }),
      });
      e.target.reset();
      newUserColorState.color = '';
      loadUsers();
    } catch (err) {
      if (errBox) {
        errBox.textContent = err.message;
        errBox.classList.remove('hidden');
      }
    }
  };

  $('settings-form').onsubmit = async (e) => {
    e.preventDefault();
    await api('/api/admin/settings', {
      method: 'PUT',
      body: JSON.stringify({
        retention_days: Number($('set-retention').value),
        max_accuracy_m: Number($('set-accuracy').value),
        max_speed_mps: Number($('set-speed').value),
        min_stay_duration_sec: Number($('set-stay-sec').value),
        stay_radius_m: Number($('set-stay-rad').value),
        default_interval_sec: Number($('set-interval').value),
      }),
    });
  };
  $('btn-cleanup').onclick = () => api('/api/admin/cleanup', { method: 'POST' });
  $('btn-backup').onclick = async () => {
    const headers = { 'X-Requested-With': 'XMLHttpRequest' };
    if (token) headers.Authorization = `Bearer ${token}`;
    const res = await fetch('/api/admin/backup', { headers, credentials: 'same-origin' });
    const blob = await res.blob();
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'gpstrack-backup.db';
    a.click();
  };

  applyStaticI18n();
  applyTypography(activeFont, activeSize);
  applyTheme(activeTheme);

  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('/sw.js').catch(() => {});
    });
  }

  setInterval(() => {
    if (currentUser) loadDevices();
  }, 10000);

  (async () => {
    try {
      const st = await api('/api/auth/status');
      isConfigured = st.configured;
      currentUser = st.user;
    } catch {}
    renderShell();
  })();
})();
