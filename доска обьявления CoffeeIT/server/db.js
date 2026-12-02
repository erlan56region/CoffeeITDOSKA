'use strict';
/**
 * Хранилище: атомарный JSON-файл (data/db.json + резервная копия db.json.bak)
 * и папка загрузок (data/uploads/).
 * Поддерживает переменную окружения DATA_DIR (например, для постоянного диска на облачном хостинге).
 * Никаких нативных зависимостей — работает на любом Node.js >= 18.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const BASE_ROOT = global.__COFFEEIT_SINGLE_ROOT__ || path.join(__dirname, '..');
const DATA_DIR = path.resolve(process.env.DATA_DIR || path.join(BASE_ROOT, 'data'));
const DB_FILE = path.join(DATA_DIR, 'db.json');
const DB_BAK_FILE = path.join(DATA_DIR, 'db.json.bak');
const UPLOAD_DIR = path.join(DATA_DIR, 'uploads');

let state = null;
let saveTimer = null;
let dirty = false;

function id(prefix = '') {
  return prefix + crypto.randomBytes(9).toString('base64url');
}

function now() {
  return Date.now();
}

function emptyDb() {
  return {
    version: 1,
    users: [],
    sessions: {},
    ads: [],
    chats: [],
    messages: [],
    favorites: [],
    deals: [],
    reviews: [],
    notifications: [],
    searchSubscriptions: [],
    sellerSubscriptions: [],
    pushSubscriptions: [],
    meta: { seeded: false },
  };
}

function load() {
  fs.mkdirSync(UPLOAD_DIR, { recursive: true });
  try {
    const raw = fs.readFileSync(DB_FILE, 'utf8');
    state = Object.assign(emptyDb(), JSON.parse(raw));
  } catch (e) {
    try {
      const bak = fs.readFileSync(DB_BAK_FILE, 'utf8');
      state = Object.assign(emptyDb(), JSON.parse(bak));
      console.warn('db.json восстановлен из резервной копии db.json.bak');
    } catch (e2) {
      state = emptyDb();
    }
  }
  return state;
}

function db() {
  if (!state) load();
  return state;
}

function saveNow() {
  if (!state) return;
  if (saveTimer) {
    clearTimeout(saveTimer);
    saveTimer = null;
  }
  fs.mkdirSync(UPLOAD_DIR, { recursive: true });
  const serialized = JSON.stringify(state);
  const tmp = `${DB_FILE}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, serialized, 'utf8');
  if (fs.existsSync(DB_FILE)) {
    try { fs.copyFileSync(DB_FILE, DB_BAK_FILE); } catch (e) {}
  }
  fs.renameSync(tmp, DB_FILE);
  dirty = false;
}

/** Отложенная запись (60 мс) + гарантированный сброс на диск при остановке сервера. */
function save(immediate = false) {
  dirty = true;
  if (immediate) {
    try { saveNow(); } catch (e) { console.error('db immediate save failed', e.message); }
    return;
  }
  if (saveTimer) return;
  saveTimer = setTimeout(() => {
    saveTimer = null;
    try { saveNow(); } catch (e) { console.error('db save failed', e.message); }
  }, 60);
}

function flushOnShutdown() {
  if (dirty || saveTimer) {
    try { saveNow(); } catch (e) {}
  }
}

process.on('exit', flushOnShutdown);
process.on('SIGINT', () => { flushOnShutdown(); process.exit(0); });
process.on('SIGTERM', () => { flushOnShutdown(); process.exit(0); });

module.exports = { db, save, saveNow, load, id, now, DATA_DIR, DB_FILE, UPLOAD_DIR };
