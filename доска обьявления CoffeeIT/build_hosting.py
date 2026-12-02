#!/usr/bin/env python3
"""
Сборка готовой папки для хостинга (/hosting) и архива coffeeit-hosting.zip
без пробелов и кириллицы в путях — подходит под любой Node.js-хостинг, VPS/VDS и облако.
"""
import json
import os
import shutil
import zipfile
from pathlib import Path

SRC_ROOT = Path(__file__).resolve().parent
REPO_ROOT = SRC_ROOT.parent
HOSTING_DIR = REPO_ROOT / 'hosting'
ZIP_PATH = REPO_ROOT / 'coffeeit-hosting.zip'


APP_JS = """'use strict';
/**
 * Универсальная точка входа для хостингов (PM2, Passenger, cPanel, ISPmanager, Beget, Timeweb, Docker).
 */
module.exports = require('./server/index.js');
"""

PACKAGE_JSON = {
    "name": "coffeeit-marketplace",
    "version": "0.9.0",
    "private": True,
    "description": "CoffeeIT — маркетплейс объявлений РФ (чаты, сделки, OAuth Яндекс ID/Telegram, Push-уведомления, админ-панель). Node.js >= 18 без внешних зависимостей.",
    "type": "commonjs",
    "main": "app.js",
    "scripts": {
        "start": "node app.js",
        "dev": "node app.js"
    },
    "engines": {
        "node": ">=18.0.0"
    }
}

ECOSYSTEM_CJS = """'use strict';
module.exports = {
  apps: [
    {
      name: 'coffeeit',
      script: './app.js',
      instances: 1,
      exec_mode: 'fork',
      autorestart: true,
      watch: false,
      max_memory_restart: '512M',
      env: {
        NODE_ENV: 'production',
        HOST: '0.0.0.0',
        PORT: 8000,
      },
    },
  ],
};
"""

DOCKERFILE = """FROM node:20-alpine
WORKDIR /app

COPY package.json app.js ./
COPY server ./server
COPY public ./public

RUN mkdir -p /data/uploads

ENV NODE_ENV=production
ENV HOST=0.0.0.0
ENV PORT=8000
ENV DATA_DIR=/data

VOLUME ["/data"]
EXPOSE 8000

CMD ["node", "app.js"]
"""

DOCKERIGNORE = """node_modules
data/db.json
data/db.json.bak
data/db.json*.tmp
data/uploads/*
.env
*.log
.DS_Store
"""

AMVERA_YML = """meta:
  environment: node
  toolchain:
    name: npm
    version: 20
build:
  skip: false
run:
  scriptName: app.js
  persistenceMount: /data
  containerPort: 8000
"""

NGINX_CONF = """# Конфигурация Nginx для CoffeeIT (положить в /etc/nginx/sites-available/coffeeit)
# Замените example.ru на ваш домен, затем подключите SSL: certbot --nginx -d example.ru

server {
    listen 80;
    server_name example.ru www.example.ru;

    client_max_body_size 15M;

    # Живой поток событий (чат, сделки, Push-уведомления, автообновление админки) — БЕЗ буферизации!
    location /api/events {
        proxy_pass http://127.0.0.1:8000;
        proxy_http_version 1.1;
        proxy_set_header Connection "";
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_buffering off;
        proxy_cache off;
        proxy_read_timeout 86400s;
    }

    location / {
        proxy_pass http://127.0.0.1:8000;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
"""

SYSTEMD_SERVICE = """[Unit]
Description=CoffeeIT Marketplace Node.js Server
After=network.target

[Service]
Type=simple
WorkingDirectory=/var/www/coffeeit
ExecStart=/usr/bin/node /var/www/coffeeit/app.js
Restart=always
RestartSec=3
Environment=NODE_ENV=production
Environment=PORT=8000
Environment=HOST=127.0.0.1

[Install]
WantedBy=multi-user.target
"""

DEPLOY_MD = """# Папка `hosting/` — готовая сборка CoffeeIT для размещения на хостинге

В этой папке собраны только чистые боевые файлы (без пробелов и кириллицы в путях и без временных файлов разработки). Проект не требует установки внешних npm-пакетов (`0 dependencies`) и запускается сразу на **Node.js >= 18**.

## Структура папки `hosting/`
- `coffeeit-single.js` — автономный вариант **«весь сайт и сервер в 1 файле»** (достаточно положить только его в любую папку и запустить `node coffeeit-single.js` — папку `data/` он создаст сам).
- `app.js` — универсальная точка входа для классической сборки по папкам (подходит для панелей ISPmanager, cPanel, Passenger, Beget, Timeweb, PM2 и Docker).
- `package.json` — запуск через `npm start`.
- `.env.example` — шаблон переменных окружения (скопируйте в `.env` на сервере).
- `server/` — сервер, REST API, SSE-шина реального времени, VAPID Web Push, OAuth Яндекс ID / Telegram и хранилище `db.js`.
- `public/` — клиентская часть SPA, Service Worker `sw.js`, стили и стартовые изображения.
- `data/` — папка постоянной базы (`data/db.json`, резервная копия `data/db.json.bak` и фото объявлений `data/uploads/`).
- `ecosystem.config.cjs` — готовый конфиг для **PM2**.
- `Dockerfile` и `amvera.yml` — для облачных платформ (Timeweb Cloud App Platform, Amvera, Selectel, Render, Dokploy).
- `deploy/nginx-coffeeit.conf` и `deploy/coffeeit.service` — готовые конфиги Nginx (с поддержкой SSE без буферизации) и `systemd` для классического Linux VPS.

---

## Быстрый запуск по типам хостинга

### Вариант 0. Самый быстрый — всё в 1 файле (`coffeeit-single.js`)
Загрузите только один файл `coffeeit-single.js` в пустую папку на хостинге и укажите его файлом запуска (`node coffeeit-single.js`). Сервер автоматически поднимет витрину v1.2 (плавная мобильная заставка C-спиннера 5–6 сек, персональные палитры профиля, чат, OAuth, Push-уведомления, автообновление админки) и сам создаст рядом папку `data/` (`db.json`, `db.json.bak`, `uploads/`).

### Вариант А. VPS / VDS (Timeweb, Beget VPS, Reg.ru VPS, Selectel — Ubuntu/Debian)
```bash
mkdir -p /var/www/coffeeit
# Загрузите содержимое папки hosting/ (или распакуйте coffeeit-hosting.zip) в /var/www/coffeeit
cd /var/www/coffeeit
cp .env.example .env
# При желании отредактируйте .env (ADMIN_PASSWORD, PUBLIC_URL, ключи OAuth)
pm2 start ecosystem.config.cjs
pm2 save
```
Для привязки домена и HTTPS используйте файл `deploy/nginx-coffeeit.conf` + `certbot --nginx`.

### Вариант Б. Панель хостинга с разделом «Node.js» (ISPmanager / cPanel / Beget Node.js)
1. Загрузите содержимое `hosting/` в папку приложения на хостинге.
2. В настройках Node.js-приложения укажите:
   - **Версия Node.js:** `18` или `20` (или `22`)
   - **Файл запуска (Application startup file):** `app.js`
3. Нажмите **Запустить (Start)** — `npm install` даже не обязателен, так как внешних зависимостей нет.

### Вариант В. Облачный хостинг контейнеров / Git-деплой (Timeweb Cloud Apps / Amvera)
- Укажите корневую директорию сборки `hosting` (там уже лежат `Dockerfile`, `package.json`, `app.js` и `amvera.yml`).
- Подключите постоянный диск (Persistent Volume) в `/data` и задайте переменную `DATA_DIR=/data` — тогда база `db.json` и фото `uploads/` сохраняются между любыми обновлениями контейнера.

---

## Доступ администратора после запуска
- **Телефон:** `+7 999 000-00-00`
- **Пароль по умолчанию:** `admin1234` *(рекомендуется задать свой через `ADMIN_PASSWORD` в `.env` перед первым запуском)*
- **Раздел в кабинете:** `/me?tab=admin` — сводка всех регистраций и сохранённых личных кабинетов клиентов в реальном времени + настройка боевых ключей Яндекс ID и Telegram.
"""


def build_hosting():
    if HOSTING_DIR.exists():
        shutil.rmtree(HOSTING_DIR)
    HOSTING_DIR.mkdir(parents=True, exist_ok=True)

    # 1. Точки входа и конфиги деплоя
    (HOSTING_DIR / 'app.js').write_text(APP_JS, encoding='utf-8')
    (HOSTING_DIR / 'package.json').write_text(
        json.dumps(PACKAGE_JSON, ensure_ascii=False, indent=2) + '\n',
        encoding='utf-8',
    )
    shutil.copy2(SRC_ROOT / '.env.example', HOSTING_DIR / '.env.example')
    (HOSTING_DIR / 'ecosystem.config.cjs').write_text(ECOSYSTEM_CJS, encoding='utf-8')
    (HOSTING_DIR / 'Dockerfile').write_text(DOCKERFILE, encoding='utf-8')
    (HOSTING_DIR / '.dockerignore').write_text(DOCKERIGNORE, encoding='utf-8')
    (HOSTING_DIR / 'amvera.yml').write_text(AMVERA_YML, encoding='utf-8')
    (HOSTING_DIR / 'DEPLOY.md').write_text(DEPLOY_MD, encoding='utf-8')

    deploy_dir = HOSTING_DIR / 'deploy'
    deploy_dir.mkdir(parents=True, exist_ok=True)
    (deploy_dir / 'nginx-coffeeit.conf').write_text(NGINX_CONF, encoding='utf-8')
    (deploy_dir / 'coffeeit.service').write_text(SYSTEMD_SERVICE, encoding='utf-8')

    # 2. Чистая папка data/ и data/uploads/ с видимым описанием (чтобы папки отображались во всех проводниках и GitHub)
    data_dir = HOSTING_DIR / 'data'
    uploads_dir = data_dir / 'uploads'
    uploads_dir.mkdir(parents=True, exist_ok=True)
    (data_dir / 'README.txt').write_text(
        'В этой папке при запуске сервера автоматически создаются база данных db.json и резервная копия db.json.bak.\n',
        encoding='utf-8',
    )
    (uploads_dir / 'README.txt').write_text(
        'Сюда автоматически сохраняются фотографии объявлений, загруженные пользователями.\n',
        encoding='utf-8',
    )

    # 3. Копируем server/ и public/
    shutil.copytree(SRC_ROOT / 'server', HOSTING_DIR / 'server')
    shutil.copytree(SRC_ROOT / 'public', HOSTING_DIR / 'public')

    # 4. Собираем готовый архив coffeeit-hosting.zip из чистой папки hosting/
    if ZIP_PATH.exists():
        ZIP_PATH.unlink()
    with zipfile.ZipFile(ZIP_PATH, 'w', compression=zipfile.ZIP_DEFLATED) as zf:
        for file_path in sorted(HOSTING_DIR.rglob('*')):
            if file_path.is_file():
                rel = file_path.relative_to(HOSTING_DIR)
                zf.write(file_path, rel.as_posix())

    total_files = sum(1 for p in HOSTING_DIR.rglob('*') if p.is_file())
    zip_kb = round(ZIP_PATH.stat().st_size / 1024)
    print(f'✅ Собрана папка для хостинга: {HOSTING_DIR} ({total_files} файлов)')
    print(f'✅ Обновлён архив для загрузки: {ZIP_PATH} ({zip_kb} КБ)')


if __name__ == '__main__':
    build_hosting()
