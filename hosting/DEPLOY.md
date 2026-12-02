# Папка `hosting/` — готовая сборка CoffeeIT для размещения на хостинге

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
