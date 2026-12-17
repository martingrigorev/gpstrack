<div align="center">
  <img src="public/icon.svg" alt="GpsTrack logo" width="96" height="96" />
  <h1>GpsTrack</h1>
  <p>
    <strong>Self-hosted family &amp; team GPS tracking platform with Web/PWA dashboard, unified Android APK, and Synology NAS support</strong>
  </p>
  <p>
    <a href="https://github.com/martingrigorev/gpstrack/actions/workflows/build-apk.yml">
      <img src="https://github.com/martingrigorev/gpstrack/actions/workflows/build-apk.yml/badge.svg" alt="Build &amp; Release APK" />
    </a>
    <a href="https://github.com/martingrigorev/gpstrack/releases/latest">
      <img src="https://img.shields.io/github/v/release/martingrigorev/gpstrack?label=Android%20APK&color=10b981" alt="Latest Release" />
    </a>
    <img src="https://img.shields.io/badge/Docker-AMD64%20%7C%20ARM64-2496ED" alt="Docker AMD64 ARM64" />
    <img src="https://img.shields.io/badge/Database-SQLite%20WAL-003B57" alt="SQLite WAL" />
  </p>
  <p>
    <a href="#screenshots">🖼️ Screenshots</a> &nbsp;·&nbsp;
    <a href="#english">🇬🇧 English</a> &nbsp;·&nbsp;
    <a href="#русский">🇷🇺 Русский</a> &nbsp;·&nbsp;
    <a href="#español">🇪🇸 Español</a>
  </p>
</div>

---

<a id="screenshots"></a>

## Screenshots / Скриншоты / Capturas

<table>
  <tr>
    <td align="center" width="50%">
      <img src="docs/screenshots/desktop-light.png" alt="GpsTrack Desktop Light Theme" width="100%" />
      <br />
      <sub><strong>Light Theme (Desktop)</strong></sub>
    </td>
    <td align="center" width="50%">
      <img src="docs/screenshots/desktop-dark.png" alt="GpsTrack Desktop Dark Theme" width="100%" />
      <br />
      <sub><strong>Dark Theme (Desktop)</strong></sub>
    </td>
  </tr>
  <tr>
    <td align="center" width="50%">
      <img src="docs/screenshots/desktop-dracula.png" alt="GpsTrack Desktop Dracula Theme" width="100%" />
      <br />
      <sub><strong>Dracula Theme (Desktop)</strong></sub>
    </td>
    <td align="center" width="50%">
      <img src="docs/screenshots/mobile-dark.png" alt="GpsTrack Mobile Dark Theme" width="190" />
      <br />
      <sub><strong>Mobile / Android PWA (Dark)</strong></sub>
    </td>
  </tr>
</table>

---

<a id="english"></a>

## 🇬🇧 English

### Overview

**GpsTrack** is a lightweight, privacy-first self-hosted GPS tracking platform designed for home servers, VPS instances, and **Synology NAS** (AMD64 & ARM64). It pairs a responsive **Web / PWA** control panel with a unified **Android application** that combines the live map viewer and an autonomous background GPS tracker in a single interface.

### Key Features

- **Unified All-in-One Android App (`gpstrack.apk`)**: Opens directly to the live map showing permitted devices, with built-in tracker controls, QR-code onboarding, and a non-blocking background location service inside **Settings**.
- **Battery & Traffic Optimization (5m Stationary Filter)**: Skips redundant coordinate queuing and uploads whenever the device remains within a 5-meter radius of the last sent location.
- **Trilingual Interface (`ENG` · `RUS` · `ESP`)**: Instant language switching directly next to the theme selector across Web, Synology UI, and Android native overlays.
- **6 Synchronized Color Themes**: `Light`, `Dark`, `Monokai`, `Nord`, `Dracula`, and `Midnight` applied across maps, UI panels, PWA chrome, and Android system bars.
- **Custom Compact Typography**: Default `Open Sans` with a compact `15px` base size, plus font family (`Open Sans`, `Verdana`, `PT Sans`, `Roboto`, `Montserrat`, `Plus Jakarta Sans`, `Tahoma`, `System UI`) and size (`Compact`, `Medium`, `Large`, `Extra Large`) controls synced with Android WebView zoom.
- **OpenStreetMap Rendering**: Smooth WebGL `MapLibre GL JS` tiles in the Web/PWA edition and ultra-light `Leaflet` maps in the Synology edition, with color-coded dot markers and authentic GPS tracks without road-snapping distortion.
- **Smart GPS Noise Filtering & Stay Detection**: Filters accuracy spikes, teleport jumps, and stationary GPS drift while calculating route distance, travel durations, and stop locations.
- **Role-Based Access Control**: Administrators see all devices and assign per-device visibility to standard users via simple checkboxes.
- **Two Server Editions**:
  - **Node.js 22 + React 19 + SQLite WAL** (root directory)
  - **Python 3.12 + FastAPI + SQLite WAL** (`synology/` edition, ~45–80 MB RAM)

### Quick Start (Docker Compose)

```bash
git clone https://github.com/martingrigorev/gpstrack.git
cd gpstrack
docker compose up -d --build
```

Open `http://<your-server-ip>:3029` in your browser and create your administrator password on the first visit.

#### Lightweight Synology NAS Edition (Python + FastAPI)

If you prefer the minimal memory footprint build (~45–80 MB RAM) for Synology Container Manager:

```bash
cd gpstrack/synology
docker compose up -d --build
```

Both containers listen on port **`3029`**, persist SQLite WAL data in `./data/tracker.db`, and automatically detect reverse-proxy domains via `X-Forwarded-Proto` and `X-Forwarded-Host` (Keenetic, Netcraze, Synology DSM Reverse Proxy, Nginx, Caddy).

### Android APK & Automatic GitHub Releases

Every commit pushed to `main` (or `master`) automatically triggers `.github/workflows/build-apk.yml`:
1. Compiles the release Android APK (`gpstrack.apk`) using JDK 17, Android SDK 34, and Gradle 8.7.
2. Signs and verifies the APK with `apksigner`.
3. Publishes a new **GitHub Release** (`latest`) with `gpstrack.apk` attached:

👉 **Direct Latest APK Download**:  
`https://github.com/martingrigorev/gpstrack/releases/latest/download/gpstrack.apk`

Optional GitHub Actions secrets for a persistent signing key across updates:
- `ANDROID_KEYSTORE_BASE64`
- `ANDROID_KEYSTORE_PASSWORD`
- `ANDROID_KEY_ALIAS`
- `ANDROID_KEY_PASSWORD`

If you want your self-hosted container to serve the APK directly at `/downloads/gpstrack.apk`, place `gpstrack.apk` into `public/downloads/` (Node.js) or `synology/downloads/` (Python). Otherwise, the UI automatically links to the latest GitHub Release.

### Environment Variables

| Variable | Default | Description |
| :--- | :--- | :--- |
| `PORT` | `3029` | HTTP listening port inside container (`3000` in local dev) |
| `DB_PATH` | `/data/tracker.db` | SQLite database file path |
| `APP_URL` | *(auto)* | Optional public HTTPS URL override for QR onboarding links |
| `TRACKER_ADMIN_USERNAME` | `admin` | Default administrator username |
| `TRACKER_ADMIN_PASSWORD` | *(empty)* | Optional password override (min 8 chars); leave empty to set up in browser |

### Architecture & Security

- **User Auth**: `scrypt` / `PBKDF2` password hashing + `HttpOnly` `SameSite=Lax` persistent session cookies (no unexpected logouts on reload) + CSRF origin/header protection + login rate limiting.
- **Device Auth**: One-time QR registration tokens hashed in SQLite (`SHA-256`), issuing persistent per-device Bearer tokens stored in Android `EncryptedSharedPreferences`.
- **Offline Resilience**: Android `:tracker_service` process handles GPS on a dedicated background thread, buffers coordinates locally in SQLite, and flushes batches via WorkManager & AlarmManager Watchdog with exponential backoff when connectivity returns.

---

<a id="русский"></a>

## 🇷🇺 Русский

### Описание проекта

**GpsTrack** — это лёгкий и приватный self-hosted сервис GPS-мониторинга для домашнего сервера, VPS и **Synology NAS** (AMD64 и ARM64). Проект объединяет веб-панель (**Web / PWA**) и единое **Android-приложение**, в котором карта наблюдения и автономный фоновый GPS-трекер работают как одно целое.

### Основные возможности

- **Единое Android-приложение (`gpstrack.apk`)**: при запуске сразу открывается карта с доступными устройствами, а управление трекером, привязка по QR-коду и фоновый сервис встроены в раздел **«Настройки»**.
- **Оптимизация отправки (фильтр 5 метров)**: если устройство остаётся в радиусе 5 метров от последней отправленной точки, лишние координаты не ставятся в очередь и не отправляются на сервер.
- **Три языка интерфейса (`ENG` · `RUS` · `ESP`)**: переключатель языков расположен рядом с выбором темы в веб-приложении, Synology-версии и нативных окнах Android.
- **6 единых цветовых тем**: `Светлая`, `Тёмная`, `Monokai`, `Nord`, `Dracula` и `Midnight` синхронизированы для карты, интерфейса, PWA и системных панелей Android.
- **Компактная типографика и настройка шрифтов**: компактный шрифт по умолчанию **`Open Sans`** (`15px`), выбор популярных шрифтов (`Open Sans`, `Verdana`, `PT Sans`, `Roboto`, `Montserrat`, `Plus Jakarta Sans`, `Tahoma`, `System UI`) и размеров (`Компактный`, `Средний`, `Крупный`, `Очень крупный`) для веба и Android APK.
- **OpenStreetMap-карты**: плавный WebGL-движок `MapLibre GL JS` в основной Web/PWA-версии и сверхлёгкий `Leaflet` в сборке для Synology NAS, аккуратные цветные точки и честные маршруты без искажающей привязки к дорогам.
- **Умная фильтрация GPS-шума и стоянок**: отсекает скачки координат и дрейф на месте, считает пробег, длительность маршрутов и остановки.
- **Разграничение прав доступа**: администратор видит все устройства и галочками выбирает, какие маячки доступны каждому пользователю.
- **Два варианта сервера**:
  - **Node.js 22 + React 19 + SQLite WAL** (корень репозитория)
  - **Python 3.12 + FastAPI + SQLite WAL** (каталог `synology/`, ~45–80 МБ ОЗУ)

### Быстрый запуск (Docker Compose)

```bash
git clone https://github.com/martingrigorev/gpstrack.git
cd gpstrack
docker compose up -d --build
```

Откройте `http://<IP-вашего-сервера>:3029` в браузере и задайте пароль администратора при первом запуске.

#### Ультралёгкая сборка для Synology NAS (Python + FastAPI)

Для максимальной экономии памяти в **Synology Container Manager**:

```bash
cd gpstrack/synology
docker compose up -d --build
```

Оба контейнера работают на порту **`3029`**, сохраняют базу SQLite WAL в `./data/tracker.db` и автоматически определяют домен за обратным прокси (`X-Forwarded-Proto`, `X-Forwarded-Host` — Keenetic, Netcraze, DSM Reverse Proxy, Nginx).

### Сборка Android APK и авто-релизы в GitHub

Каждый коммит в ветку `main` (или `master`) автоматически запускает workflow `.github/workflows/build-apk.yml`:
1. Собирает релизный Android-пакет `gpstrack.apk` (JDK 17, Android SDK 34, Gradle 8.7).
2. Подписывает и проверяет подпись через `apksigner`.
3. Сразу публикует новый **GitHub Release** (`latest`) с прикреплённым `gpstrack.apk`:

👉 **Прямая ссылка на актуальный APK**:  
`https://github.com/martingrigorev/gpstrack/releases/latest/download/gpstrack.apk`

При необходимости стабильной подписи при обновлениях можно добавить секреты репозитория:
`ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD`.

Чтобы раздавать APK локально прямо с вашего NAS/сервера по адресу `/downloads/gpstrack.apk`, поместите файл `gpstrack.apk` в `public/downloads/` (Node.js) или `synology/downloads/` (Python). Если локального файла нет, веб-интерфейс автоматически ведёт на последний GitHub Release.

### Переменные окружения

| Переменная | По умолчанию | Назначение |
| :--- | :--- | :--- |
| `PORT` | `3029` | Порт HTTP-сервера внутри контейнера |
| `DB_PATH` | `/data/tracker.db` | Путь к файлу базы данных SQLite |
| `APP_URL` | *(авто)* | Внешний HTTPS-адрес для QR-ссылок (если нужен явный) |
| `TRACKER_ADMIN_USERNAME` | `admin` | Логин администратора |
| `TRACKER_ADMIN_PASSWORD` | *(пусто)* | Пароль из окружения (от 8 символов); пусто — настройка в браузере |

### Безопасность и надёжность

- **Авторизация**: хэширование паролей `scrypt` / `PBKDF2`, постоянные `HttpOnly` cookie (`SameSite=Lax`), защита от CSRF и ограничение частоты попыток входа.
- **Устройства**: одноразовые QR-токены (`SHA-256` в БД) и постоянные Bearer-токены устройств в `EncryptedSharedPreferences` на Android.
- **Стабильная работа в фоне**: процесс `:tracker_service` обрабатывает GPS в отдельном потоке без блокировки интерфейса, буферизует точки в локальной SQLite и досылает историю пакетами с экспоненциальной задержкой повтора через WorkManager и Watchdog.

---

<a id="español"></a>

## 🇪🇸 Español

### Descripción general

**GpsTrack** es una plataforma ligera y privada de rastreo GPS autoalojada (self-hosted) diseñada para servidores domésticos, VPS y **Synology NAS** (AMD64 y ARM64). Combina un panel web (**Web / PWA**) con una **aplicación Android unificada** que integra el mapa en vivo y el servicio autónomo de rastreo en segundo plano en una sola interfaz.

### Características principales

- **App Android unificada todo en uno (`gpstrack.apk`)**: al abrirse muestra directamente el mapa con los dispositivos autorizados, integrando los controles del rastreador y la vinculación por código QR dentro de **Ajustes**.
- **Filtro de reposo de 5 metros**: evita guardar o enviar coordenadas redundantes cuando el dispositivo permanece dentro de un radio de 5 metros respecto al último punto enviado.
- **Interfaz trilingüe (`ENG` · `RUS` · `ESP`)**: selector de idioma junto al selector de tema en la web, la edición Synology y las pantallas nativas de Android.
- **6 temas sincronizados**: `Claro`, `Oscuro`, `Monokai`, `Nord`, `Dracula` y `Midnight` aplicados en todo el mapa, paneles, PWA y barras del sistema Android.
- **Tipografía compacta personalizable**: fuente predeterminada **`Open Sans`** en tamaño compacto (`15px`), selector de fuentes (`Open Sans`, `Verdana`, `PT Sans`, `Roboto`, `Montserrat`, `Plus Jakarta Sans`, `Tahoma`, `Sistema`) y tamaño de texto sincronizado con el WebView de Android.
- **Mapas OpenStreetMap**: renderizado WebGL fluido con `MapLibre GL JS` en la edición Web/PWA y `Leaflet` ultraligero en la edición Synology, con marcadores de puntos por color y rutas reales sin ajuste forzado a carreteras.
- **Filtrado inteligente de ruido GPS y paradas**: descarta picos de imprecisión y deriva estacionaria, calculando distancia, duración y tiempo de parada.
- **Control de acceso por usuario**: el administrador visualiza todos los dispositivos y asigna permisos por casillas de verificación.
- **Dos ediciones de servidor**:
  - **Node.js 22 + React 19 + SQLite WAL** (raíz del repositorio)
  - **Python 3.12 + FastAPI + SQLite WAL** (carpeta `synology/`, ~45–80 MB de RAM)

### Inicio rápido (Docker Compose)

```bash
git clone https://github.com/martingrigorev/gpstrack.git
cd gpstrack
docker compose up -d --build
```

Abre `http://<ip-de-tu-servidor>:3029` en el navegador y crea la contraseña de administrador en el primer acceso.

#### Edición ultraligera para Synology NAS (Python + FastAPI)

```bash
cd gpstrack/synology
docker compose up -d --build
```

Ambos contenedores escuchan en el puerto **`3029`**, guardan los datos SQLite WAL en `./data/tracker.db` y detectan automáticamente el dominio público detrás de un proxy inverso (`X-Forwarded-Proto`, `X-Forwarded-Host`).

### APK Android y lanzamientos automáticos en GitHub

Cada commit enviado a `main` (o `master`) ejecuta automáticamente `.github/workflows/build-apk.yml`:
1. Compila `gpstrack.apk` en modo release con JDK 17, Android SDK 34 y Gradle 8.7.
2. Firma y verifica el paquete con `apksigner`.
3. Publica automáticamente una nueva **GitHub Release** (`latest`) con `gpstrack.apk` adjunto:

👉 **Descarga directa del último APK**:  
`https://github.com/martingrigorev/gpstrack/releases/latest/download/gpstrack.apk`

Para servir el APK localmente desde tu servidor en `/downloads/gpstrack.apk`, copia el archivo en `public/downloads/` (Node.js) o `synology/downloads/` (Python). Si no existe un archivo local, la interfaz enlaza automáticamente con la última Release de GitHub.

### Variables de entorno

| Variable | Predeterminado | Descripción |
| :--- | :--- | :--- |
| `PORT` | `3029` | Puerto HTTP dentro del contenedor |
| `DB_PATH` | `/data/tracker.db` | Ruta del archivo SQLite |
| `APP_URL` | *(auto)* | URL HTTPS pública opcional para enlaces QR |
| `TRACKER_ADMIN_USERNAME` | `admin` | Usuario administrador |
| `TRACKER_ADMIN_PASSWORD` | *(vacío)* | Contraseña opcional (mín. 8 caracteres); vacío para configurar en el navegador |

### Seguridad y fiabilidad

- **Autenticación**: hashes de contraseña `scrypt` / `PBKDF2`, cookies `HttpOnly` `SameSite=Lax` persistentes, protección CSRF y límite de intentos de inicio de sesión.
- **Dispositivos**: tokens QR de un solo uso (`SHA-256`) y tokens Bearer almacenados en `EncryptedSharedPreferences`.
- **Resiliencia sin conexión**: el proceso `:tracker_service` procesa las ubicaciones en un hilo dedicado sin congelar la interfaz, almacena en SQLite local y reintenta por lotes mediante WorkManager y Watchdog al recuperar la red.

---

<p align="center">
  Maintained by <a href="https://github.com/martingrigorev">@martingrigorev</a> · <a href="https://github.com/martingrigorev/gpstrack">github.com/martingrigorev/gpstrack</a>
</p>
