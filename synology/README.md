# gpstrack для Synology NAS (Container Manager)

Сервис подготовлен для запуска в **Менеджере контейнеров Synology** на порту **`3029`** за обратным прокси (Keenetic / Netcraze / DSM Reverse Proxy). Приложение автоматически определяет внешний адрес из заголовков обратного прокси (`X-Forwarded-Proto`, `X-Forwarded-Host`) и текущего адреса в браузере.

В репозитории [`martingrigorev/gpstrack`](https://github.com/martingrigorev/gpstrack) доступны два варианта контейнера (оба слушают порт `3029`, хранят SQLite WAL в `./data` и используют OpenStreetMap):
1. **Корневой `docker-compose.yml`** (Node.js 22 + React 19 + SQLite WAL).
2. **Каталог `synology/`** (Python 3.12 + FastAPI + SQLite WAL, ~45–80 МБ ОЗУ).

Оба образа поддерживают архитектуры **AMD64** и **ARM64**.

## Запуск в Synology Container Manager (DSM 7.2+)

1. Склонируйте или скопируйте проект (либо содержимое каталога `synology/`) на NAS, например в `/volume1/docker/gpstrack/`.
2. Откройте **Менеджер контейнеров** → **Проект** → **Создать**.
3. Укажите путь `/volume1/docker/gpstrack/` и выберите `docker-compose.yml`.
4. Запустите проект — контейнер поднимется локально на порту **`3029`**.
5. Направьте домен/обратный прокси на роутере (Keenetic / Netcraze) или в DSM на локальный IP NAS и порт **`3029`**.

## Первый вход и подключение телефонов

1. Откройте сайт по вашему внешнему HTTPS-адресу и создайте учётную запись администратора (`admin`).
2. Скачайте единый **`gpstrack.apk`** из [GitHub Releases](https://github.com/martingrigorev/gpstrack/releases/latest) или с вкладки **«Настройки»** / модального окна **«+ Добавить устройство»** (если положили `gpstrack.apk` в `synology/downloads/`).
3. Сгенерируйте QR-код и отсканируйте его в приложении `gpstrack` на телефоне.
4. На вкладке **«Пользователи»** выберите, какие устройства видит каждый пользователь.
