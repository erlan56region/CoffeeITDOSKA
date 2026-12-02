#!/usr/bin/env python3
"""
Сборка ВСЕГО проекта CoffeeIT в ОДИН самодостаточный серверный файл: coffeeit-single.js
Внутри файла упакованы:
  - весь сервер (db.js, store.js, seed.js, index.js);
  - весь клиентский интерфейс (index.html, app.css, api.js, ui.js, views.js, app.js, sw.js, манифест, иконки);
  - все стартовые изображения каталога (seed/*.jpg), сжатые gzip.

Запуск на любом хостинге с Node.js >= 18 из пустой папки:
  node coffeeit-single.js
Рядом автоматически создастся папка data/ (единая база db.json + резервная копия db.json.bak + uploads/).
"""
import base64
import gzip
import json
import shutil
from pathlib import Path

SRC_ROOT = Path(__file__).resolve().parent
REPO_ROOT = SRC_ROOT.parent
OUT_FILE = REPO_ROOT / 'coffeeit-single.js'
HOSTING_DIR = REPO_ROOT / 'hosting'


def gz_b64(data: bytes) -> str:
    compressed = gzip.compress(data, compresslevel=9, mtime=0)
    return base64.b64encode(compressed).decode('ascii')


def build_single():
    public_dir = SRC_ROOT / 'public'
    server_dir = SRC_ROOT / 'server'

    # 1. Собираем и сжимаем все файлы public/
    assets = {}
    for file_path in sorted(public_dir.rglob('*')):
        if file_path.is_file():
            rel = file_path.relative_to(public_dir).as_posix()
            assets[rel] = gz_b64(file_path.read_bytes())

    # 2. Читаем серверные модули
    server_modules = {}
    for mod_name in ('db', 'store', 'seed', 'index'):
        code = (server_dir / f'{mod_name}.js').read_text(encoding='utf-8')
        server_modules[f'./{mod_name}'] = code
        server_modules[f'./{mod_name}.js'] = f"module.exports = require('./{mod_name}');"

    header = """#!/usr/bin/env node
'use strict';
/**
 * ============================================================================
 * CoffeeIT — ЕДИНЫЙ СЕРВЕРНЫЙ ФАЙЛ ДЛЯ ХОСТИНГА (coffeeit-single.js)
 * ============================================================================
 * Как запустить на любом хостинге с Node.js >= 18 или VPS/VDS:
 *   1. Загрузите ТОЛЬКО ЭТОТ ОДИН ФАЙЛ (coffeeit-single.js) в папку сайта.
 *   2. Укажите его файлом запуска в панели хостинга ИЛИ выполните:
 *        node coffeeit-single.js
 *   3. Рядом с файлом автоматически создастся папка ./data/ :
 *        - ./data/db.json      (единая база всех пользователей, кабинетов, объявлений, чатов, сделок)
 *        - ./data/db.json.bak  (автоматическая резервная копия)
 *        - ./data/uploads/     (загруженные пользователями фотографии)
 *
 * Настройки через переменные окружения (или необязательный файл .env рядом):
 *   PORT=8000
 *   ADMIN_PASSWORD=admin1234     (логин админа: +7 999 000-00-00)
 *   DATA_DIR=./data              (путь к постоянному диску, например /data в облаке)
 *   PUBLIC_URL=https://ваш-домен.ru
 *   YANDEX_CLIENT_ID=...
 *   YANDEX_CLIENT_SECRET=...
 *   TG_BOT_TOKEN=...
 *   TG_BOT_USERNAME=...
 * ============================================================================
 */
const zlib = require('zlib');
const path = require('path');

global.__COFFEEIT_SINGLE_ROOT__ = __dirname;

const RAW_PUBLIC_ASSETS = """ + json.dumps(assets, ensure_ascii=False, indent=2) + """;

const embeddedPublic = new Map();
for (const [relPath, b64] of Object.entries(RAW_PUBLIC_ASSETS)) {
  embeddedPublic.set(relPath, zlib.gunzipSync(Buffer.from(b64, 'base64')));
}
global.__COFFEEIT_EMBEDDED_PUBLIC__ = embeddedPublic;

const __moduleCache = Object.create(null);
const __moduleFactories = Object.create(null);

function __localRequire(name) {
  if (Object.prototype.hasOwnProperty.call(__moduleFactories, name)) {
    if (!__moduleCache[name]) {
      const m = { exports: {} };
      __moduleCache[name] = m;
      __moduleFactories[name](m, m.exports, __localRequire, __filename, __dirname);
    }
    return __moduleCache[name].exports;
  }
  return require(name);
}
"""

    mod_blocks = []
    for mod_name in ('db', 'store', 'seed', 'index'):
        code = (server_dir / f'{mod_name}.js').read_text(encoding='utf-8')
        mod_blocks.append(
            f"\n// ==================== МОДУЛЬ: server/{mod_name}.js ====================\n"
            f"__moduleFactories['./{mod_name}'] = function (module, exports, require, __filename, __dirname) {{\n"
            f"{code}\n"
            f"}};\n"
            f"__moduleFactories['./{mod_name}.js'] = __moduleFactories['./{mod_name}'];\n"
        )

    footer = """
module.exports = __localRequire('./index');
"""

    full_js = header + ''.join(mod_blocks) + footer
    OUT_FILE.write_text(full_js, encoding='utf-8')
    OUT_FILE.chmod(0o755)

    if HOSTING_DIR.exists():
        shutil.copy2(OUT_FILE, HOSTING_DIR / 'coffeeit-single.js')

    kb = round(OUT_FILE.stat().st_size / 1024)
    print(f'✅ Собран единый файл: {OUT_FILE} ({kb} КБ, встроено {len(assets)} клиентских файлов + 4 серверных модуля)')


if __name__ == '__main__':
    build_single()
