#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Сборка СТАТИЧЕСКОЙ версии маркетплейса «Копейкино» для GitHub Pages.

GitHub Pages умеет отдавать только файлы, поэтому маркетплейс собирается в
один самодостаточный index.html:
  • CSS и JS встраиваются внутрь файла;
  • шаблоны страниц (public/js/views.js) переносятся как есть;
  • server/seed.js выполняется настоящим Node.js и превращается в стартовые данные,
    поэтому демо-объявления, диалоги, сделки и избранное совпадают с серверной версией;
  • добавляется слой хранения (localStorage) и подсказка о том, что данные локальные.

Запуск:  python3 build_pages.py
Результат: pages/index.html  (его и публикует workflow GitHub Pages)
"""
import base64
import json
import pathlib
import re
import subprocess
import sys

ROOT = pathlib.Path(__file__).resolve().parent
OUT_DIR = ROOT / 'pages'
OUT = OUT_DIR / 'index.html'

# Клиентский слой хранения: реализует те же ручки, что и серверный REST API.
STORE = r'''
// ---- клиентское хранилище (localStorage) ----
const DATA_KEY = 'kopeikino:data:v1';
const SESSION_KEY = 'kopeikino:session:v1';

function bytesToB64(bytes) { let s = ''; for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]); return btoa(s); }
function hashPass(password) {
  const mix = 'kopeikino|' + String(password);
  const bytes = new Uint8Array(32);
  for (let round = 0; round < 5000; round++) {
    let h = 0x811c9dc5;
    for (let i = 0; i < mix.length; i++) { h ^= mix.charCodeAt(i) + round; h = Math.imul(h, 16777619) >>> 0; }
    bytes[round % 32] = (bytes[round % 32] ^ (h & 0xff)) & 0xff;
  }
  return 'demo$' + bytesToB64(bytes);
}
const TIME_FIELDS = { users: ['createdAt'], ads: ['createdAt', 'updatedAt'], chats: ['createdAt', 'updatedAt'],
  messages: ['createdAt'], favorites: ['createdAt'], deals: ['createdAt', 'updatedAt', 'when'], reviews: ['createdAt'] };

// В сборке метки времени демо хранятся как смещения от «сейчас» — так сборка
// воспроизводима, а демо на сайте всегда выглядит свежим. Здесь переводим их в даты.
function hydrateDemo(seed) {
  const now = Date.now();
  Object.keys(TIME_FIELDS).forEach((table) => {
    (seed[table] || []).forEach((row) => {
      TIME_FIELDS[table].forEach((field) => {
        if (typeof row[field] === 'number') row[field] = now + row[field];
      });
    });
  });
  return seed;
}

function ensureAdminInStore(d) {
  if (!d || !Array.isArray(d.users)) return d;
  d.meta = d.meta || {};
  if (!Array.isArray(d.notifications)) d.notifications = [];
  if (!Array.isArray(d.searchSubscriptions)) d.searchSubscriptions = [];
  if (!Array.isArray(d.sellerSubscriptions)) d.sellerSubscriptions = [];
  const seedPhones = { '+79990000000': 1, '+79990000001': 1, '+79990000002': 1, '+79990000003': 1, '+79990000004': 1 };
  d.users.forEach((u) => {
    if (seedPhones[u.phone]) {
      u.isSeed = true;
      u.isRealRegistration = false;
    }
    if (u.phone === '+79990000000') {
      u.isAdmin = true;
      if (!u.password || u.password === hashPass('demo1234')) u.password = hashPass('admin1234');
    } else if (!u.password) {
      u.password = hashPass('demo1234');
    }
  });
  if (!d.users.some((u) => u.isAdmin)) {
    d.users.unshift({
      id: 'u_admin',
      name: 'Администратор',
      phone: '+79990000000',
      city: 'Москва',
      password: hashPass('admin1234'),
      avatar: null,
      about: 'Администратор площадки CoffeeIT',
      ratingSum: 0,
      ratingCount: 0,
      createdAt: Date.now() - 86400000 * 60,
      verified: true,
      isAdmin: true,
      isSeed: true,
      isRealRegistration: false,
      authProvider: 'phone',
    });
  }
  return d;
}

function seedData() {
  const seed = JSON.parse(JSON.stringify(window.__KOPEIKINO_DEMO__ || { version: 1, sessions: {}, users: [], ads: [], chats: [], messages: [], favorites: [], deals: [], reviews: [] }));
  if (window.__KOPEIKINO_DEMO_RELATIVE__) hydrateDemo(seed);
  seed.meta = { seeded: true };
  return ensureAdminInStore(seed);
}

// Данные жили в localStorage, но там всего ~5 МБ: несколько фото — и сохранение
// молча падало (объявление «исчезало» после перезагрузки). Переходим на IndexedDB:
// она вмещает сотни мегабайт и не блокирует интерфейс.
const IDB_NAME = 'kopeikino';
const IDB_STORE = 'state';
const IDB_KEY = 'data';
let memData = null;      // рабочая копия в памяти (синхронное чтение)
let idb = null;          // открытая база
let idbFailedAt = 0;     // когда IndexedDB отказала (чтобы не ждать её на каждой операции)
let persistChain = Promise.resolve();
let lastPersistError = null;

// Если хранилище недоступно, повторяем попытку не чаще раза в 30 секунд:
// иначе каждая операция снова ждала бы таймаут, и страница «висела» бы на скелетоне.
const IDB_RETRY_MS = 30000;

function openIdb() {
  if (idb) return Promise.resolve(idb);
  if (idbFailedAt && Date.now() - idbFailedAt < IDB_RETRY_MS) return Promise.resolve(null);
  return new Promise((resolve) => {
    let done = false;
    const finish = (db) => {
      if (done) return; done = true;
      if (!db) idbFailedAt = Date.now();
      resolve(db);
    };
    let req;
    try { req = indexedDB.open(IDB_NAME, 1); } catch (e) { return finish(null); }
    if (!req) return finish(null);
    // Страховка: в части браузеров (жёсткая приватность, встроенные браузеры мессенджеров,
    // webview) запрос может вообще не ответить — без таймаута страница осталась бы пустой.
    setTimeout(() => finish(null), 1500);
    req.onupgradeneeded = () => { try { req.result.createObjectStore(IDB_STORE); } catch (e) {} };
    req.onsuccess = () => { idb = req.result; idbFailedAt = 0; finish(idb); };
    req.onerror = () => finish(null);
    req.onblocked = () => finish(null);
  });
}

function idbGet() {
  return openIdb().then((db) => {
    if (!db) return null;
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(IDB_STORE, 'readonly').objectStore(IDB_STORE).get(IDB_KEY);
        tx.onsuccess = () => resolve(tx.result || null);
        tx.onerror = () => resolve(null);
      } catch (e) { resolve(null); }
    });
  });
}

function idbPut(value) {
  return openIdb().then((db) => {
    if (!db) throw new Error('no-idb');
    return new Promise((resolve, reject) => {
      try {
        const tx = db.transaction(IDB_STORE, 'readwrite');
        tx.objectStore(IDB_STORE).put(value, IDB_KEY);
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => reject(tx.error || new Error('save-failed'));
        tx.onabort = () => reject(tx.error || new Error('save-aborted'));
      } catch (e) { reject(e); }
    });
  });
}

const USERS_MIRROR_KEY = 'coffeeit:users_mirror:v1';

function saveUsersMirror(users) {
  if (!Array.isArray(users)) return;
  try {
    // Без тяжёлых data:-аватаров >64КБ, чтобы зеркало пользователей всегда мгновенно влезало в localStorage
    const slim = users.map((u) => {
      const copy = Object.assign({}, u);
      if (typeof copy.avatar === 'string' && copy.avatar.startsWith('data:') && copy.avatar.length > 65536) {
        copy.avatar = null;
      }
      return copy;
    });
    localStorage.setItem(USERS_MIRROR_KEY, JSON.stringify(slim));
  } catch (e) {}
}

function mergeUsersMirror(d) {
  if (!d || !Array.isArray(d.users)) return d;
  try {
    const raw = localStorage.getItem(USERS_MIRROR_KEY);
    if (!raw) return d;
    const mirrored = JSON.parse(raw);
    if (!Array.isArray(mirrored)) return d;
    for (const mu of mirrored) {
      if (!mu || !mu.id) continue;
      const existing = d.users.find((x) => x.id === mu.id || (mu.phone && x.phone === mu.phone));
      if (!existing) {
        d.users.push(mu);
      } else {
        const mStamp = Math.max(mu.cabinetSavedAt || 0, mu.updatedAt || 0, mu.lastLoginAt || 0, mu.createdAt || 0);
        const eStamp = Math.max(existing.cabinetSavedAt || 0, existing.updatedAt || 0, existing.lastLoginAt || 0, existing.createdAt || 0);
        if (mStamp > eStamp || (mu.hasSavedCabinet && !existing.hasSavedCabinet)) {
          const keepAvatar = existing.avatar || mu.avatar || null;
          Object.assign(existing, mu, { id: existing.id, avatar: mu.avatar || keepAvatar });
        }
      }
    }
  } catch (e) {}
  return d;
}

// Синхронное чтение всегда из памяти + подтягивание свежего зеркала пользователей из localStorage
function readData() {
  if (!memData) memData = seedData();
  mergeUsersMirror(memData);
  ensureAdminInStore(memData);
  return memData;
}

// Сколько примерно свободно в хранилище (если браузер умеет рассказать)
async function storageInfo() {
  try {
    if (navigator.storage && navigator.storage.estimate) {
      const e = await navigator.storage.estimate();
      return { usage: e.usage || 0, quota: e.quota || 0 };
    }
  } catch (e) {}
  return { usage: 0, quota: 0 };
}

// Сохранение: пишем в память и зеркало пользователей сразу, на диск (IndexedDB) — по цепочке.
let pendingSnapshot = null;   // что уже отправлено на запись

function writeData(d, force) {
  memData = d;
  saveUsersMirror(d && d.users);
  try {
    if (typeof pushBus !== 'undefined' && pushBus) {
      pushBus.postMessage({ __syncStore: true, at: Date.now() });
    }
  } catch (e) {}
  const snapshot = JSON.stringify(d);
  if (!force && snapshot === pendingSnapshot) return persistChain;
  pendingSnapshot = snapshot;
  const task = persistChain.then(() => idbPut(snapshot)).then(
    () => { return true; },
    (err) => {
      pendingSnapshot = null;
      if (err && err.message !== 'no-idb') console.error('Не удалось сохранить данные в IndexedDB:', err);
      return true;
    }
  );
  persistChain = task.catch(() => {});
  return task;
}

// Подтягивание свежих данных из IndexedDB + зеркала localStorage (между вкладками и для кабинета админа)
async function reloadLatestStore() {
  try {
    const stored = await idbGet();
    if (stored) {
      const parsed = JSON.parse(stored);
      if (parsed && Array.isArray(parsed.users)) {
        memData = parsed;
      }
    }
  } catch (e) {}
  if (!memData) memData = seedData();
  mergeUsersMirror(memData);
  ensureAdminInStore(memData);
  return memData;
}

// Ждём, пока все записи доедут до IndexedDB (нужно перед перезагрузкой)
function flushData() { return persistChain.catch(() => {}); }

async function initStore() {
  try { if (navigator.storage && navigator.storage.persist) await navigator.storage.persist(); } catch (e) {}
  const stored = await idbGet();
  if (stored) {
    try { memData = JSON.parse(stored); } catch (e) { memData = seedData(); }
  } else {
    // миграция со старой версии на localStorage (если там что-то есть)
    let legacy = null;
    try { legacy = localStorage.getItem('kopeikino:data:v1'); } catch (e) {}
    if (legacy) {
      try { memData = JSON.parse(legacy); } catch (e) { memData = seedData(); }
      try { localStorage.removeItem('kopeikino:data:v1'); } catch (e) {}
    } else {
      memData = seedData();
    }
  }
  mergeUsersMirror(memData);
  ensureAdminInStore(memData);
  writeData(memData, true);
  return memData;
}

let tabSessionPinned = undefined;
function getSession() {
  if (tabSessionPinned !== undefined) return tabSessionPinned;
  try {
    if (typeof sessionStorage !== 'undefined') {
      const ss = sessionStorage.getItem(SESSION_KEY);
      if (ss !== null) {
        tabSessionPinned = ss;
        return ss;
      }
    }
  } catch (e) {}
  try {
    const ls = localStorage.getItem(SESSION_KEY) || '';
    tabSessionPinned = ls;
    if (ls && typeof sessionStorage !== 'undefined') {
      try { sessionStorage.setItem(SESSION_KEY, ls); } catch (e2) {}
    }
    return ls;
  } catch (e) { return null; }
}
function setSession(id) {
  const val = id || '';
  tabSessionPinned = val;
  try { if (typeof sessionStorage !== 'undefined') sessionStorage.setItem(SESSION_KEY, val); } catch (e) {}
  try { localStorage.setItem(SESSION_KEY, val); } catch (e) {}
}

function normalizePhone(raw) {
  const digits = String(raw || '').replace(/\D/g, '');
  if (digits.length === 11 && digits[0] === '8') return '+7' + digits.slice(1);
  if (digits.length === 11 && digits[0] === '7') return '+' + digits;
  if (digits.length === 10) return '+7' + digits;
  return null;
}

const DEFAULT_PUSH_PREFS = { messages: true, savedSearches: true, favoriteUpdates: true, sellerAds: true, deals: true, reviews: true };
const pushBus = typeof BroadcastChannel === 'function' ? new BroadcastChannel('coffeeit_push_bus') : null;
function emitStaticEvent(userIds, eventName, payload) {
  const detail = { userIds: (userIds || []).filter(Boolean), event: eventName, payload: payload || {} };
  try { window.dispatchEvent(new CustomEvent('coffeeit:static-sse', { detail })); } catch (e) {}
  try { if (pushBus) pushBus.postMessage(detail); } catch (e) {}
}
if (pushBus) {
  pushBus.addEventListener('message', (ev) => {
    const msg = ev && ev.data;
    if (msg && msg.__syncStore) {
      reloadLatestStore().catch(() => {});
    }
  });
}
window.addEventListener('storage', (ev) => {
  if (ev && ev.key === USERS_MIRROR_KEY) {
    reloadLatestStore().then((d) => {
      const adminIds = (d.users || []).filter(x => x.isAdmin).map(x => x.id);
      if (adminIds.length) {
        const detail = { userIds: adminIds, event: 'admin_update', payload: { at: Date.now() } };
        try { window.dispatchEvent(new CustomEvent('coffeeit:static-sse', { detail })); } catch (e) {}
      }
    }).catch(() => {});
  }
});
function notifyAdminsStatic(d, u, kind) {
  if (!d || !u || u.isAdmin) return;
  const adminIds = (d.users || []).filter(x => x.isAdmin).map(x => x.id);
  if (!adminIds.length) return;
  emitStaticEvent(adminIds, 'admin_update', { userId: u.id, kind: kind || 'update', at: Date.now() });
  if (kind === 'register') {
    const provLabel = u.authProvider === 'yandex' ? 'Яндекс ID' : (u.authProvider === 'telegram' ? 'Telegram' : 'по номеру');
    pushNotifyStatic(d, adminIds, {
      category: 'reviews',
      type: 'admin_user_registered',
      title: 'Новая регистрация: ' + u.name,
      body: u.phone + ' · г. ' + (u.city || '—') + ' (вход ' + provLabel + ')',
      url: '/me?tab=admin',
      tag: 'adm-reg-' + u.id,
    });
  } else if (kind === 'cabinet') {
    pushNotifyStatic(d, adminIds, {
      category: 'reviews',
      type: 'admin_cabinet_saved',
      title: 'Обновлён личный кабинет: ' + u.name,
      body: u.phone + ' · г. ' + (u.city || '—') + (u.shopName ? ' · магазин «' + u.shopName + '»' : '') + (u.inn ? ' · ИНН ' + u.inn : ''),
      url: '/me?tab=admin',
      tag: 'adm-cab-' + u.id,
    });
  }
}
function fmtRub(n) {
  const v = Math.round(Number(n) || 0);
  return v === 0 ? 'Бесплатно' : v.toLocaleString('ru-RU') + ' ₽';
}
function normalizeSearchFilters(raw) {
  const f = raw || {};
  return {
    q: String(f.q || '').trim().slice(0, 100),
    category: CATEGORIES.includes(f.category) ? f.category : '',
    sub: String(f.sub || '').trim().slice(0, 80),
    city: String(f.city || '').trim().slice(0, 80),
    min: Number(f.min) > 0 ? Math.round(Number(f.min)) : '',
    max: Number(f.max) > 0 ? Math.round(Number(f.max)) : '',
    deal: ['meeting', 'delivery', 'transfer'].includes(f.deal) ? f.deal : '',
  };
}
function searchFiltersSignature(raw) {
  const f = normalizeSearchFilters(raw);
  return [f.q.toLowerCase(), f.category, f.sub, f.city.toLowerCase(), f.min || '', f.max || '', f.deal].join('|');
}
function buildSearchSubTitle(raw) {
  const f = normalizeSearchFilters(raw);
  const parts = [];
  if (f.q) parts.push('«' + f.q + '»');
  if (f.sub) parts.push(f.sub); else if (f.category) parts.push(f.category);
  if (f.city) parts.push(f.city);
  if (f.min && f.max) parts.push(fmtRub(f.min) + ' – ' + fmtRub(f.max));
  else if (f.min) parts.push('от ' + fmtRub(f.min));
  else if (f.max) parts.push('до ' + fmtRub(f.max));
  if (f.deal === 'delivery') parts.push('с доставкой');
  else if (f.deal === 'transfer') parts.push('с перевозкой');
  else if (f.deal === 'meeting') parts.push('встреча');
  return parts.length ? parts.join(' · ') : 'Все новые объявления';
}
function matchesSavedSearch(ad, rawFilters) {
  if (!ad || ad.status !== 'active') return false;
  const f = normalizeSearchFilters(rawFilters);
  if (f.category && ad.category !== f.category) return false;
  if (f.sub && (ad.subcategory || '') !== f.sub) return false;
  if (f.city && String(ad.city || '').toLowerCase() !== f.city.toLowerCase()) return false;
  if (f.min && Number(ad.price) < Number(f.min)) return false;
  if (f.max && Number(ad.price) > Number(f.max)) return false;
  if (f.deal === 'delivery' && !(ad.deals && ad.deals.delivery)) return false;
  if (f.deal === 'transfer' && !(ad.deals && ad.deals.transfer)) return false;
  if (f.deal === 'meeting' && !(ad.deals && ad.deals.meeting)) return false;
  if (f.q) {
    const hay = ((ad.title || '') + ' ' + (ad.description || '') + ' ' + (ad.city || '') + ' ' + (ad.category || '') + ' ' + (ad.subcategory || '')).toLowerCase();
    if (!hay.includes(f.q.toLowerCase())) return false;
  }
  return true;
}
function pushNotifyStatic(d, userIds, opts) {
  if (!Array.isArray(d.notifications)) d.notifications = [];
  const uniqueIds = [...new Set((userIds || []).filter(Boolean))];
  const created = [];
  for (const uid of uniqueIds) {
    const u = d.users.find(x => x.id === uid);
    if (!u) continue;
    const prefs = Object.assign({}, DEFAULT_PUSH_PREFS, u.pushPrefs || {});
    const cat = opts.category || 'messages';
    if (prefs[cat] === false && !opts.force) continue;
    const item = {
      id: repo.nextId('n_'), userId: uid, category: cat,
      type: String(opts.type || 'info'),
      title: String(opts.title || 'CoffeeIT').slice(0, 140),
      body: String(opts.body || '').slice(0, 260),
      url: String(opts.url || '/'),
      tag: String(opts.tag || ''),
      read: false, createdAt: Date.now(),
    };
    d.notifications.unshift(item);
    created.push(item);
  }
  for (const item of created) {
    const unreadCount = d.notifications.filter(n => n.userId === item.userId && !n.read).length;
    setTimeout(() => emitStaticEvent([item.userId], 'notification', { notification: item, unreadCount }), 20);
  }
  return created;
}
function dispatchAdPublishedStatic(d, ad, authorUser) {
  if (!ad || ad.status !== 'active') return;
  const notifiedIds = new Set([ad.ownerId]);
  for (const sub of (d.searchSubscriptions || [])) {
    if (!sub || !sub.userId || notifiedIds.has(sub.userId)) continue;
    if (matchesSavedSearch(ad, sub.filters)) {
      notifiedIds.add(sub.userId);
      pushNotifyStatic(d, [sub.userId], {
        category: 'savedSearches', type: 'saved_search_ad',
        title: 'Новое объявление по вашей подписке',
        body: ad.title + ' — ' + fmtRub(ad.price) + ' (' + ad.city + ') · «' + sub.title + '»',
        url: '/ad/' + ad.id, tag: 'ad-new-' + ad.id,
      });
    }
  }
  const sellerLabel = (authorUser && (authorUser.shopName || authorUser.name)) || 'Продавец';
  for (const s of (d.sellerSubscriptions || [])) {
    if (!s || s.sellerId !== ad.ownerId || !s.userId || notifiedIds.has(s.userId)) continue;
    notifiedIds.add(s.userId);
    pushNotifyStatic(d, [s.userId], {
      category: 'sellerAds', type: 'seller_ad',
      title: 'Новое у продавца ' + sellerLabel,
      body: ad.title + ' — ' + fmtRub(ad.price) + ' (' + ad.city + ')',
      url: '/ad/' + ad.id, tag: 'ad-new-' + ad.id,
    });
  }
}

/* ---------- формат ответов: 1:1 с сервером ---------- */
const repo = {
  nextId(prefix) { return prefix + Math.random().toString(36).slice(2, 10); },

  me(d) {
    const sid = getSession();
    const u = d.users.find(x => x.id === sid) || null;
    if (!u) return { user: null };
    const searchSubs = (d.searchSubscriptions || []).filter(s => s.userId === u.id);
    const sellerSubs = (d.sellerSubscriptions || []).filter(s => s.userId === u.id);
    const unreadNotifs = (d.notifications || []).filter(n => n.userId === u.id && !n.read).length;
    return {
      user: publicUser(u),
      followedSellerIds: sellerSubs.map(s => s.sellerId),
      searchSubSignatures: searchSubs.map(s => s.signature),
      counts: {
        ads: d.ads.filter(x => x.ownerId === u.id && x.status === 'active').length,
        chats: d.chats.filter(c => c.buyerId === u.id || c.sellerId === u.id).length,
        favorites: d.favorites.filter(f => f.userId === u.id).length,
        deals: d.deals.filter(x => (x.fromId === u.id || x.toId === u.id) && !['done', 'canceled', 'declined'].includes(x.status)).length,
        notifications: unreadNotifs,
        subscriptions: searchSubs.length + sellerSubs.length,
      },
    };
  },

  login(d, body) {
    const phone = normalizePhone(body.phone);
    const u = d.users.find(x => x.phone === phone);
    if (!u || u.password !== hashPass(body.password)) { const e = new Error('Неверный телефон или пароль'); e.status = 401; throw e; }
    u.lastLoginAt = Date.now();
    if (!u.isAdmin && (!u.isSeed || u.hasSavedCabinet)) notifyAdminsStatic(d, u, 'login');
    setSession(u.id);
    return { user: publicUser(u) };
  },

  register(d, body) {
    const name = String(body.name || '').trim();
    const phone = normalizePhone(body.phone);
    const password = String(body.password || '');
    if (name.length < 2) { const e = new Error('Укажите имя'); e.status = 400; throw e; }
    if (!phone) { const e = new Error('Телефон в формате +7 999 000-00-00'); e.status = 400; throw e; }
    if (password.length < 6) { const e = new Error('Пароль не короче 6 символов'); e.status = 400; throw e; }
    if (d.users.some(u => u.phone === phone)) { const e = new Error('Такой номер уже зарегистрирован'); e.status = 409; throw e; }
    const ts = Date.now();
    const gender = ['auto', 'female', 'male', 'other'].includes(body.gender) ? body.gender : 'auto';
    const u = { id: this.nextId('u_'), name, phone, password: hashPass(password),
      city: String(body.city || '').trim() || 'Москва', gender,
      about: '', avatar: null, ratingSum: 0, ratingCount: 0, createdAt: ts, updatedAt: ts, lastLoginAt: ts,
      verified: false, isSeed: false, isRealRegistration: true, authProvider: 'phone' };
    d.users.push(u);
    notifyAdminsStatic(d, u, 'register');
    setSession(u.id);
    return { user: publicUser(u) };
  },

  demoOAuth(d, body) {
    const provider = body && body.provider === 'telegram' ? 'telegram' : 'yandex';
    const name = String((body && body.name) || '').trim();
    const phone = normalizePhone(body && body.phone);
    const city = String((body && body.city) || '').trim() || 'Москва';
    const gender = body && ['auto', 'female', 'male', 'other'].includes(body.gender) ? body.gender : 'auto';
    const telegramUsername = String((body && body.telegramUsername) || '').replace(/^@/, '').trim();
    if (name.length < 2) { const e = new Error('Укажите ваше имя'); e.status = 400; throw e; }
    if (!phone) { const e = new Error('Укажите номер телефона в формате +7 (999) 000-00-00'); e.status = 400; throw e; }
    let u = d.users.find(x => x.phone === phone && !x.isAdmin);
    const isNew = !u;
    const ts = Date.now();
    if (!u) {
      if (d.users.some(x => x.phone === phone && x.isAdmin)) {
        const e = new Error('Для аккаунта администратора используйте вход по паролю');
        e.status = 409;
        throw e;
      }
      u = {
        id: this.nextId('u_'),
        name, phone,
        password: hashPass('oauth_' + phone + '_' + ts),
        city, gender, about: '', avatar: null,
        ratingSum: 0, ratingCount: 0, createdAt: ts, updatedAt: ts, lastLoginAt: ts,
        verified: true, isSeed: false, isRealRegistration: true,
        telegramUsername: provider === 'telegram' ? telegramUsername : '',
        authProvider: provider,
      };
      d.users.push(u);
    } else {
      if (!u.isSeed) {
        u.name = name || u.name;
        if (city) u.city = city;
      } else {
        u.hasSavedCabinet = true;
        u.cabinetSavedAt = ts;
        if (name) u.name = name;
        if (city) u.city = city;
      }
      if (body && body.gender && ['auto', 'female', 'male', 'other'].includes(body.gender)) u.gender = body.gender;
      if (provider === 'telegram' && telegramUsername) u.telegramUsername = telegramUsername;
      u.verified = true;
      u.lastLoginAt = ts;
      u.updatedAt = ts;
    }
    notifyAdminsStatic(d, u, isNew ? 'register' : 'cabinet');
    setSession(u.id);
    return { user: publicUser(u) };
  },

  adminOverview(d) {
    const sid = getSession();
    const me = d.users.find(x => x.id === sid);
    if (!me || !me.isAdmin) { const e = new Error('Доступ разрешён только администратору'); e.status = 403; throw e; }
    const saved = (d.meta && d.meta.oauthConfig) || {};
    const base = window.location.origin + (window.__BASE_PATH__ || '');
    const trackedUsers = d.users
      .filter(u => !u.isAdmin && (!u.isSeed || u.hasSavedCabinet))
      .sort((a, b) => {
        const ta = Math.max(a.cabinetSavedAt || 0, a.updatedAt || 0, a.lastLoginAt || 0, a.createdAt || 0);
        const tb = Math.max(b.cabinetSavedAt || 0, b.updatedAt || 0, b.lastLoginAt || 0, b.createdAt || 0);
        return tb - ta;
      })
      .map(u => ({
        id: u.id,
        name: u.name,
        phone: u.phone,
        city: u.city || '—',
        about: u.about || '',
        gender: u.gender || 'auto',
        authProvider: u.authProvider || 'phone',
        telegramUsername: u.telegramUsername || '',
        verified: !!u.verified,
        sellerType: u.sellerType || 'private',
        inn: u.inn || '',
        innVerified: !!u.innVerified,
        isPro: !!u.isPro,
        shopName: u.shopName || '',
        shopHours: u.shopHours || '',
        isRealRegistration: !u.isSeed,
        hasSavedCabinet: !!u.hasSavedCabinet,
        createdAt: u.createdAt,
        updatedAt: u.updatedAt || u.createdAt,
        cabinetSavedAt: u.cabinetSavedAt || null,
        lastLoginAt: u.lastLoginAt || u.createdAt || null,
        adsCount: d.ads.filter(ad => ad.ownerId === u.id).length,
        favoritesCount: (d.favorites || []).filter(f => f.userId === u.id).length,
        dealsCount: (d.deals || []).filter(dl => dl.fromId === u.id || dl.toId === u.id).length,
        subsCount: (d.searchSubscriptions || []).filter(s => s.userId === u.id).length
          + (d.sellerSubscriptions || []).filter(s => s.userId === u.id).length,
      }));
    const onlyReal = trackedUsers.filter(u => u.isRealRegistration);
    const byProvider = {
      phone: onlyReal.filter(u => u.authProvider === 'phone').length,
      yandex: onlyReal.filter(u => u.authProvider === 'yandex').length,
      telegram: onlyReal.filter(u => u.authProvider === 'telegram').length,
    };
    return {
      stats: {
        realRegistrations: onlyReal.length,
        savedCabinets: trackedUsers.filter(u => u.hasSavedCabinet).length,
        trackedUsers: trackedUsers.length,
        totalUsers: d.users.filter(u => !u.isAdmin).length,
        activeAds: d.ads.filter(x => x.status === 'active').length,
        totalDeals: d.deals.length,
        byProvider,
      },
      registrations: trackedUsers,
      oauth: {
        liveMode: Boolean(saved.liveMode),
        yandexClientId: saved.yandexClientId || '',
        hasYandexSecret: Boolean(saved.yandexClientSecret),
        yandexRedirectUri: base + '/auth',
        telegramBotId: saved.telegramBotId || '',
        telegramBotUsername: saved.telegramBotUsername || '',
        hasTgToken: Boolean(saved.tgBotToken),
        telegramRedirectUri: base + '/auth',
        domain: window.location.hostname || 'github.io',
      },
    };
  },

  adminOAuthConfig(d, body) {
    const sid = getSession();
    const me = d.users.find(x => x.id === sid);
    if (!me || !me.isAdmin) { const e = new Error('Доступ разрешён только администратору'); e.status = 403; throw e; }
    d.meta = d.meta || {};
    const prev = d.meta.oauthConfig || {};
    d.meta.oauthConfig = {
      liveMode: Boolean(body.liveMode),
      yandexClientId: body.yandexClientId !== undefined ? String(body.yandexClientId || '').trim() : (prev.yandexClientId || ''),
      yandexClientSecret: body.yandexClientSecret ? String(body.yandexClientSecret).trim() : (prev.yandexClientSecret || ''),
      tgBotToken: body.tgBotToken ? String(body.tgBotToken).trim() : (prev.tgBotToken || ''),
      telegramBotId: body.telegramBotId !== undefined ? String(body.telegramBotId || '').replace(/\D/g, '') : (prev.telegramBotId || ''),
      telegramBotUsername: body.telegramBotUsername !== undefined ? String(body.telegramBotUsername || '').replace(/^@/, '').trim() : (prev.telegramBotUsername || ''),
    };
    writeData(d);
    return { ok: true };
  },

  async yandexTokenLogin(body) {
    const accessToken = String((body && body.accessToken) || '').trim();
    if (!accessToken) { const e = new Error('Не передан токен Яндекс ID'); e.status = 400; throw e; }
    const res = await fetch('https://login.yandex.ru/info?format=json&oauth_token=' + encodeURIComponent(accessToken));
    if (!res.ok) { const e = new Error('Токен Яндекс ID недействителен или устарел'); e.status = 401; throw e; }
    const info = await res.json();
    if (!info || !info.id) { const e = new Error('Яндекс ID не вернул профиль'); e.status = 401; throw e; }
    const d = readData();
    const yandexId = String(info.id);
    const normPhone = normalizePhone(info.default_phone && info.default_phone.number);
    const fullName = [info.first_name, info.last_name].filter(Boolean).join(' ').trim()
      || info.real_name || info.display_name || info.login || 'Пользователь Яндекс ID';
    let u = d.users.find(x => x.yandexId === yandexId || (normPhone && x.phone === normPhone));
    const isNew = !u;
    const ts = Date.now();
    if (!u) {
      u = {
        id: this.nextId('u_'),
        name: fullName,
        phone: normPhone || ('+7000' + String(ts).slice(-7)),
        password: hashPass('yandex_oauth_' + yandexId),
        city: 'Москва',
        about: '',
        avatar: info.default_avatar_id && !info.is_avatar_empty
          ? 'https://avatars.yandex.net/get-yapic/' + info.default_avatar_id + '/islands-200'
          : null,
        ratingSum: 0, ratingCount: 0, createdAt: ts, updatedAt: ts, lastLoginAt: ts,
        verified: Boolean(normPhone), isSeed: false, isRealRegistration: true, yandexId, authProvider: 'yandex',
      };
      d.users.push(u);
    } else {
      u.yandexId = yandexId;
      if (normPhone) u.verified = true;
      u.lastLoginAt = ts;
      u.updatedAt = ts;
    }
    notifyAdminsStatic(d, u, isNew ? 'register' : 'login');
    await writeData(d, true);
    setSession(u.id);
    return { user: publicUser(u) };
  },

  async telegramVerifyLogin(body) {
    let tgProfile = null;
    if (body && body.authData && typeof body.authData === 'object') {
      const ad = body.authData;
      const authDate = Number(ad.auth_date || 0);
      if (!ad.id || !ad.hash || !/^[0-9a-f]{64}$/i.test(String(ad.hash)) || Math.abs(Date.now() / 1000 - authDate) > 86400) {
        const e = new Error('Данные авторизации Telegram устарели или некорректны');
        e.status = 401;
        throw e;
      }
      tgProfile = ad;
    } else if (body && body.webAppUser && typeof body.webAppUser === 'object' && body.webAppUser.id) {
      tgProfile = body.webAppUser;
    } else {
      const e = new Error('Не переданы данные авторизации Telegram');
      e.status = 400;
      throw e;
    }
    const d = readData();
    const telegramId = String(tgProfile.id);
    const fullName = [tgProfile.first_name, tgProfile.last_name].filter(Boolean).join(' ').trim()
      || tgProfile.username
      || 'Пользователь Telegram';
    const username = String(tgProfile.username || '').replace(/^@/, '').trim();
    const photoUrl = String(tgProfile.photo_url || '').trim() || null;
    let u = d.users.find(x => x.telegramId === telegramId);
    const isNew = !u;
    const ts = Date.now();
    if (!u) {
      u = {
        id: this.nextId('u_'),
        name: fullName,
        phone: '+7000' + String(telegramId).padStart(7, '0').slice(-7),
        password: hashPass('tg_oauth_' + telegramId),
        city: 'Москва',
        about: '',
        avatar: photoUrl,
        ratingSum: 0, ratingCount: 0, createdAt: ts, updatedAt: ts, lastLoginAt: ts,
        verified: true, isSeed: false, isRealRegistration: true, telegramId, telegramUsername: username, authProvider: 'telegram',
      };
      d.users.push(u);
    } else {
      u.telegramId = telegramId;
      if (username) u.telegramUsername = username;
      if (photoUrl && !u.avatar) u.avatar = photoUrl;
      u.verified = true;
      u.lastLoginAt = ts;
      u.updatedAt = ts;
    }
    notifyAdminsStatic(d, u, isNew ? 'register' : 'login');
    await writeData(d, true);
    setSession(u.id);
    return { user: publicUser(u) };
  },

  logout() { setSession(''); return { ok: true }; },

  patchMe(d, body) {
    const sid = getSession();
    const u = d.users.find(x => x.id === sid);
    if (!u) { const e = new Error('Нужно войти в аккаунт'); e.status = 401; throw e; }
    if (body.name != null) { if (String(body.name).trim().length < 2) { const e = new Error('Слишком короткое имя'); e.status = 400; throw e; } u.name = String(body.name).trim(); }
    if (body.city != null) u.city = String(body.city).slice(0, 80);
    if (body.about != null) u.about = String(body.about).slice(0, 500);
    if (body.gender != null && ['auto', 'female', 'male', 'other'].includes(body.gender)) u.gender = body.gender;
    if (body.sellerType != null && ['private', 'self_employed', 'company'].includes(body.sellerType)) u.sellerType = body.sellerType;
    if (body.inn != null) u.inn = String(body.inn).replace(/\D/g, '').slice(0, 12);
    if (body.innVerified != null) { u.innVerified = !!body.innVerified; if (u.innVerified) u.verified = true; }
    if (body.isPro != null) u.isPro = !!body.isPro;
    if (body.shopName != null) u.shopName = String(body.shopName).trim().slice(0, 80);
    if (body.shopHours != null) u.shopHours = String(body.shopHours).trim().slice(0, 80);
    if (body.pushPrefs && typeof body.pushPrefs === 'object') {
      u.pushPrefs = Object.assign({}, DEFAULT_PUSH_PREFS, u.pushPrefs || {});
      for (const k of Object.keys(DEFAULT_PUSH_PREFS)) {
        if (body.pushPrefs[k] !== undefined) u.pushPrefs[k] = Boolean(body.pushPrefs[k]);
      }
    }
    if (body.phone != null) {
      const phone = normalizePhone(body.phone);
      if (!phone) { const e = new Error('Некорректный телефон'); e.status = 400; throw e; }
      if (d.users.some(x => x.phone === phone && x.id !== u.id)) { const e = new Error('Телефон занят'); e.status = 409; throw e; }
      u.phone = phone;
    }
    const ts = Date.now();
    u.updatedAt = ts;
    u.cabinetSavedAt = ts;
    if (!u.isAdmin) {
      u.hasSavedCabinet = true;
      notifyAdminsStatic(d, u, 'cabinet');
    }
    return { user: publicUser(u) };
  },

  notifications(d) {
    const sid = getSession();
    const u = d.users.find(x => x.id === sid);
    if (!u) { const e = new Error('Нужно войти в аккаунт'); e.status = 401; throw e; }
    const items = (d.notifications || []).filter(n => n.userId === sid);
    const searchSubs = (d.searchSubscriptions || []).filter(s => s.userId === sid);
    const sellerSubs = (d.sellerSubscriptions || [])
      .filter(s => s.userId === sid)
      .map(s => {
        const seller = d.users.find(x => x.id === s.sellerId);
        return seller ? { id: s.id, sellerId: s.sellerId, createdAt: s.createdAt, seller: publicUser(seller) } : null;
      })
      .filter(Boolean);
    return {
      items,
      unreadCount: items.filter(n => !n.read).length,
      vapidPublicKey: '',
      searchSubscriptions: searchSubs,
      sellerSubscriptions: sellerSubs,
      pushPrefs: Object.assign({}, DEFAULT_PUSH_PREFS, u.pushPrefs || {}),
    };
  },

  readNotifications(d, body) {
    const sid = getSession();
    if (!sid) { const e = new Error('Нужно войти в аккаунт'); e.status = 401; throw e; }
    for (const n of (d.notifications || [])) {
      if (n.userId !== sid) continue;
      if (body.all || (body.id && n.id === body.id)) n.read = true;
    }
    const unreadCount = (d.notifications || []).filter(n => n.userId === sid && !n.read).length;
    return { unreadCount };
  },

  clearNotifications(d) {
    const sid = getSession();
    if (!sid) { const e = new Error('Нужно войти в аккаунт'); e.status = 401; throw e; }
    d.notifications = (d.notifications || []).filter(n => n.userId !== sid);
    return { ok: true, unreadCount: 0 };
  },

  savePushPrefs(d, body) {
    const sid = getSession();
    const u = d.users.find(x => x.id === sid);
    if (!u) { const e = new Error('Нужно войти в аккаунт'); e.status = 401; throw e; }
    const src = (body && typeof body.pushPrefs === 'object' && body.pushPrefs) ? body.pushPrefs : (body || {});
    u.pushPrefs = Object.assign({}, DEFAULT_PUSH_PREFS, u.pushPrefs || {});
    for (const k of Object.keys(DEFAULT_PUSH_PREFS)) {
      if (src[k] !== undefined) u.pushPrefs[k] = Boolean(src[k]);
    }
    return { pushPrefs: u.pushPrefs };
  },

  testPush(d) {
    const sid = getSession();
    if (!sid) { const e = new Error('Нужно войти в аккаунт'); e.status = 401; throw e; }
    const [item] = pushNotifyStatic(d, [sid], {
      category: 'messages',
      type: 'test_push',
      title: 'Push-уведомления CoffeeIT активны',
      body: 'Вы будете мгновенно получать сообщения, новые объявления по подпискам и снижение цен в избранном.',
      url: '/',
      tag: 'coffeeit-test-push',
      force: true,
    });
    const unreadCount = (d.notifications || []).filter(n => n.userId === sid && !n.read).length;
    return { ok: true, notification: item, unreadCount };
  },

  searchSubscriptions(d) {
    const sid = getSession();
    if (!sid) { const e = new Error('Нужно войти в аккаунт'); e.status = 401; throw e; }
    return { items: (d.searchSubscriptions || []).filter(s => s.userId === sid) };
  },

  toggleSearchSubscription(d, body) {
    const sid = getSession();
    if (!sid) { const e = new Error('Нужно войти в аккаунт'); e.status = 401; throw e; }
    if (!Array.isArray(d.searchSubscriptions)) d.searchSubscriptions = [];
    const filters = normalizeSearchFilters((body && body.filters) || body);
    const sig = searchFiltersSignature(filters);
    const idx = d.searchSubscriptions.findIndex(s => s.userId === sid && s.signature === sig);
    if (idx >= 0) {
      d.searchSubscriptions.splice(idx, 1);
      return { subscribed: false, signature: sig, items: d.searchSubscriptions.filter(s => s.userId === sid) };
    }
    const qp = new URLSearchParams();
    Object.entries(filters).forEach(([k, v]) => { if (v) qp.set(k, String(v)); });
    const subItem = {
      id: this.nextId('ss_'),
      userId: sid,
      title: buildSearchSubTitle(filters),
      filters,
      signature: sig,
      url: '/' + (qp.toString() ? '?' + qp.toString() : ''),
      createdAt: Date.now(),
    };
    d.searchSubscriptions.unshift(subItem);
    return { subscribed: true, subscription: subItem, signature: sig, items: d.searchSubscriptions.filter(s => s.userId === sid) };
  },

  deleteSearchSubscription(d, id) {
    const sid = getSession();
    if (!sid) { const e = new Error('Нужно войти в аккаунт'); e.status = 401; throw e; }
    d.searchSubscriptions = (d.searchSubscriptions || []).filter(s => !(s.id === id && s.userId === sid));
    return { ok: true, items: d.searchSubscriptions.filter(s => s.userId === sid) };
  },

  toggleSellerSubscribe(d, sellerId) {
    const sid = getSession();
    if (!sid) { const e = new Error('Нужно войти в аккаунт'); e.status = 401; throw e; }
    if (sellerId === sid) { const e = new Error('Нельзя подписаться на собственный профиль'); e.status = 400; throw e; }
    if (!Array.isArray(d.sellerSubscriptions)) d.sellerSubscriptions = [];
    const idx = d.sellerSubscriptions.findIndex(s => s.userId === sid && s.sellerId === sellerId);
    const subscribed = idx < 0;
    if (idx >= 0) d.sellerSubscriptions.splice(idx, 1);
    else d.sellerSubscriptions.unshift({ id: this.nextId('sub_'), userId: sid, sellerId, createdAt: Date.now() });
    const subscribersCount = d.sellerSubscriptions.filter(s => s.sellerId === sellerId).length;
    return { subscribed, subscribersCount };
  },

  searchAds(d, params) {
    const q = (params.q || '').trim().toLowerCase();
    const category = params.category || '';
    const sub = params.sub || '';
    const city = params.city || '';
    const min = Number(params.min || 0);
    const max = Number(params.max || 0);
    const sort = params.sort || 'new';
    const onlyMine = params.owner === 'me';
    const deal = params.deal || '';
    const limit = Math.min(Number(params.limit || 24), 60);
    const offset = Number(params.offset || 0);
    const sid = getSession();
    let list = d.ads.filter(a => a.status !== 'deleted');
    if (onlyMine) list = d.ads.filter(a => a.ownerId === sid); // автор видит и архив
    else list = list.filter(a => a.status === 'active');
    if (category) list = list.filter(a => a.category === category);
    if (sub) list = list.filter(a => (a.subcategory || '') === sub);
    if (city) list = list.filter(a => a.city.toLowerCase() === city.toLowerCase());
    if (min) list = list.filter(a => a.price >= min);
    if (max) list = list.filter(a => a.price <= max);
    if (deal === 'delivery') list = list.filter(a => a.deals && a.deals.delivery);
    if (deal === 'transfer') list = list.filter(a => a.deals && a.deals.transfer);
    if (deal === 'meeting') list = list.filter(a => a.deals && a.deals.meeting);
    if (q) list = list.filter(a => (a.title + ' ' + a.description + ' ' + a.city + ' ' + a.category + ' ' + (a.subcategory || '')).toLowerCase().includes(q));
    const tierRank = (t) => (t === 'vip' ? 3 : t === 'turbo' ? 2 : t === 'start' ? 1 : 0);
    const sorted = list.slice().sort((a, b) => {
      if (sort === 'price-asc') return a.price - b.price;
      if (sort === 'price-desc') return b.price - a.price;
      if (sort === 'views') return (b.views || 0) - (a.views || 0);
      const rDiff = tierRank(b.promoTier) - tierRank(a.promoTier);
      if (rDiff !== 0 && !onlyMine) return rDiff;
      return b.createdAt - a.createdAt;
    });
    return {
      total: sorted.length,
      items: sorted.slice(offset, offset + limit).map(a => adView(d, a)),
      categories: CATEGORIES,
      cities: [...new Set(d.ads.filter(a => a.status === 'active').map(a => a.city))].sort(),
    };
  },

  getAd(d, id) {
    const ad = d.ads.find(x => x.id === id);
    const sid = getSession();
    const mine = ad && ad.ownerId === sid;
    // своё объявление автор видит в любом статусе (иначе снятое нельзя вернуть),
    // а посторонним снятое и проданное объявление не показываем по прямой ссылке
    if (!ad || (ad.status !== 'active' && !mine)) {
      const e = new Error('Объявление не найдено'); e.status = 404; throw e;
    }
    ad.views = (ad.views || 0) + 1;
    const similar = d.ads.filter(x => x.id !== ad.id && x.status === 'active' && x.category === ad.category)
      .sort((x, y) => Math.abs(x.price - ad.price) - Math.abs(y.price - ad.price)).slice(0, 4)
      .map(x => adView(d, x));
    return { ad: adView(d, ad), similar };
  },

  createAd(d, body) {
    const sid = getSession();
    const u = d.users.find(x => x.id === sid);
    if (!u) { const e = new Error('Нужно войти в аккаунт'); e.status = 401; throw e; }
    const title = String(body.title || '').trim();
    if (title.length < 5) { const e = new Error('Заголовок не короче 5 символов'); e.status = 400; throw e; }
    const price = Math.round(Number(body.price));
    if (!Number.isFinite(price) || price < 0) { const e = new Error('Укажите цену числом'); e.status = 400; throw e; }
    if (!CATEGORIES.includes(body.category)) { const e = new Error('Выберите категорию'); e.status = 400; throw e; }
    const ad = {
      id: this.nextId('a_'), ownerId: u.id, title: title.slice(0, 120),
      description: String(body.description || '').slice(0, 5000), price, category: body.category,
      subcategory: String(body.subcategory || '').trim().slice(0, 80),
      condition: String(body.condition || 'Хорошее').slice(0, 40),
      city: String(body.city || u.city || 'Москва').slice(0, 80), metro: String(body.metro || '').slice(0, 80),
      photos: (body.photos || []).slice(0, 8), deals: {
        meeting: body.deals ? !!body.deals.meeting : true,
        delivery: body.deals ? !!body.deals.delivery : false,
        transfer: body.deals ? !!body.deals.transfer : false,
      },
      safeDeal: body.safeDeal != null ? !!body.safeDeal : !!(body.deals && body.deals.delivery),
      allowOffer: body.allowOffer !== false,
      deliveryServices: Array.isArray(body.deliveryServices) ? body.deliveryServices.slice(0, 6).map(String) : [],
      promoTier: ['start', 'turbo', 'vip'].includes(body.promoTier) ? body.promoTier : '',
      status: 'active', views: 0, createdAt: Date.now(), updatedAt: Date.now(),
    };
    d.ads.push(ad);
    dispatchAdPublishedStatic(d, ad, u);
    return { ad: adView(d, ad) };
  },

  patchAd(d, id, body) {
    const sid = getSession();
    const u = d.users.find(x => x.id === sid);
    const ad = d.ads.find(x => x.id === id);
    if (!ad) { const e = new Error('Объявление не найдено'); e.status = 404; throw e; }
    if (ad.ownerId !== sid) { const e = new Error('Это не ваше объявление'); e.status = 403; throw e; }
    const oldPrice = ad.price;
    const oldStatus = ad.status;
    if (body.title != null) ad.title = String(body.title).slice(0, 120);
    if (body.description != null) ad.description = String(body.description).slice(0, 5000);
    if (body.price != null) {
      const np = Math.round(Number(body.price));
      if (Number.isFinite(np) && np >= 0) {
        if (np < oldPrice) ad.prevPrice = oldPrice;
        else if (np > oldPrice) ad.prevPrice = null;
        ad.price = np;
      }
    }
    if (body.category != null && CATEGORIES.includes(body.category)) ad.category = body.category;
    if (body.subcategory != null) ad.subcategory = String(body.subcategory).trim().slice(0, 80);
    if (body.city != null) ad.city = String(body.city).slice(0, 80);
    if (body.metro != null) ad.metro = String(body.metro).slice(0, 80);
    if (body.condition != null) ad.condition = String(body.condition).slice(0, 40);
    if (body.status === 'archived' || body.status === 'active') {
      if (ad.status === 'sold' && body.status === 'active') { const e = new Error('Объявление уже продано — создайте новое'); e.status = 409; throw e; }
      ad.status = body.status;
    }
    if (Array.isArray(body.photos)) ad.photos = body.photos.slice(0, 8);
    if (body.deals) ad.deals = { meeting: !!body.deals.meeting, delivery: !!body.deals.delivery, transfer: !!body.deals.transfer };
    if (body.safeDeal != null) ad.safeDeal = !!body.safeDeal;
    if (body.allowOffer != null) ad.allowOffer = !!body.allowOffer;
    if (Array.isArray(body.deliveryServices)) ad.deliveryServices = body.deliveryServices.slice(0, 6).map(String);
    if (body.promoTier != null && ['', 'start', 'turbo', 'vip'].includes(body.promoTier)) ad.promoTier = body.promoTier;
    ad.updatedAt = Date.now();

    const favUserIds = d.favorites.filter(f => f.adId === ad.id && f.userId !== sid).map(f => f.userId);
    if (favUserIds.length && ad.price !== oldPrice && ad.status === 'active') {
      if (ad.price < oldPrice) {
        pushNotifyStatic(d, favUserIds, {
          category: 'favoriteUpdates', type: 'favorite_price_drop',
          title: 'Снижена цена в избранном!',
          body: ad.title + ': ' + fmtRub(oldPrice) + ' → ' + fmtRub(ad.price) + ' (−' + fmtRub(oldPrice - ad.price) + ')',
          url: '/ad/' + ad.id, tag: 'fav-price-' + ad.id,
        });
      } else {
        pushNotifyStatic(d, favUserIds, {
          category: 'favoriteUpdates', type: 'favorite_price_change',
          title: 'Изменилась цена в избранном',
          body: ad.title + ': новая цена ' + fmtRub(ad.price),
          url: '/ad/' + ad.id, tag: 'fav-price-' + ad.id,
        });
      }
    }
    if (favUserIds.length && ad.status !== oldStatus) {
      pushNotifyStatic(d, favUserIds, {
        category: 'favoriteUpdates', type: 'favorite_status',
        title: ad.status === 'active' ? 'Товар из избранного снова в продаже' : 'Товар из избранного снят с продажи',
        body: ad.title + ' — ' + fmtRub(ad.price),
        url: '/ad/' + ad.id, tag: 'fav-status-' + ad.id,
      });
    }
    if (oldStatus !== 'active' && ad.status === 'active') dispatchAdPublishedStatic(d, ad, u);
    return { ad: adView(d, ad) };
  },

  deleteAd(d, id) {
    const sid = getSession();
    const ad = d.ads.find(x => x.id === id);
    if (!ad) { const e = new Error('Объявление не найдено'); e.status = 404; throw e; }
    if (ad.ownerId !== sid) { const e = new Error('Это не ваше объявление'); e.status = 403; throw e; }
    const wasActive = ad.status === 'active';
    ad.status = 'archived'; ad.updatedAt = Date.now();
    if (wasActive) {
      const favUserIds = d.favorites.filter(f => f.adId === ad.id && f.userId !== sid).map(f => f.userId);
      if (favUserIds.length) {
        pushNotifyStatic(d, favUserIds, {
          category: 'favoriteUpdates', type: 'favorite_status',
          title: 'Товар из избранного снят с продажи',
          body: ad.title + ' — ' + fmtRub(ad.price),
          url: '/ad/' + ad.id, tag: 'fav-status-' + ad.id,
        });
      }
    }
    return { ok: true, status: 'archived' };
  },

  toggleFavorite(d, adId) {
    const sid = getSession();
    if (!sid) { const e = new Error('Нужно войти в аккаунт'); e.status = 401; throw e; }
    const u = d.users.find(x => x.id === sid);
    const ad = d.ads.find(x => x.id === adId);
    const i = d.favorites.findIndex(f => f.userId === sid && f.adId === adId);
    if (i >= 0) { d.favorites.splice(i, 1); return { favorite: false }; }
    d.favorites.push({ userId: sid, adId, createdAt: Date.now() });
    if (ad && ad.ownerId !== sid && u) {
      pushNotifyStatic(d, [ad.ownerId], {
        category: 'reviews', type: 'ad_favorited',
        title: 'Объявление добавили в избранное',
        body: u.name + ' сохранил(а) «' + ad.title + '» (' + fmtRub(ad.price) + ')',
        url: '/ad/' + ad.id, tag: 'ad-fav-' + ad.id + '-' + sid,
      });
    }
    return { favorite: true };
  },

  favorites(d) {
    const sid = getSession();
    if (!sid) { const e = new Error('Нужно войти в аккаунт'); e.status = 401; throw e; }
    const items = d.favorites.filter(f => f.userId === sid).sort((a, b) => b.createdAt - a.createdAt)
      .map(f => d.ads.find(a => a.id === f.adId)).filter(a => a && a.status !== 'deleted').map(a => adView(d, a));
    return { items };
  },

  chats(d) {
    const sid = getSession();
    if (!sid) { const e = new Error('Нужно войти в аккаунт'); e.status = 401; throw e; }
    const items = d.chats.filter(c => c.buyerId === sid || c.sellerId === sid)
      .map(c => chatView(d, c, sid)).sort((a, b) => b.updatedAt - a.updatedAt);
    return { items, unreadTotal: items.reduce((s, c) => s + c.unread, 0) };
  },

  createChat(d, body) {
    const sid = getSession();
    const u = d.users.find(x => x.id === sid);
    if (!sid || !u) { const e = new Error('Нужно войти в аккаунт'); e.status = 401; throw e; }
    const ad = d.ads.find(x => x.id === body.adId);
    if (!ad) { const e = new Error('Объявление не найдено'); e.status = 404; throw e; }
    if (ad.ownerId === sid) { const e = new Error('Это ваше объявление — вам напишут покупатели'); e.status = 400; throw e; }
    let chat = d.chats.find(c => c.adId === ad.id && c.buyerId === sid);
    if (!chat) { chat = { id: this.nextId('c_'), adId: ad.id, buyerId: sid, sellerId: ad.ownerId, createdAt: Date.now(), updatedAt: Date.now() }; d.chats.push(chat); }
    if (body.text) {
      const cleanText = String(body.text).slice(0, 4000);
      d.messages.push({ id: this.nextId('m_'), chatId: chat.id, fromId: sid, text: cleanText, kind: 'text', createdAt: Date.now(), readBy: [sid] });
      chat.updatedAt = Date.now();
      setTimeout(() => emitStaticEvent([ad.ownerId], 'message', { chatId: chat.id }), 20);
      pushNotifyStatic(d, [ad.ownerId], {
        category: 'messages', type: 'message',
        title: 'Сообщение от ' + u.name,
        body: ad.title + ': ' + cleanText.slice(0, 110),
        url: '/chats/' + chat.id, tag: 'chat-' + chat.id,
      });
    }
    return { chat: chatView(d, chat, sid) };
  },

  chatMessages(d, chatId) {
    const sid = getSession();
    const chat = d.chats.find(c => c.id === chatId);
    if (!chat || (chat.buyerId !== sid && chat.sellerId !== sid)) { const e = new Error('Чат не найден'); e.status = 404; throw e; }
    const msgs = d.messages.filter(m => m.chatId === chat.id);
    msgs.forEach(m => { m.readBy = m.readBy || []; if (!m.readBy.includes(sid)) m.readBy.push(sid); });
    const peerId = chat.buyerId === sid ? chat.sellerId : chat.buyerId;
    return {
      chat: chatView(d, chat, sid),
      messages: msgs.map(m => ({ id: m.id, fromId: m.fromId, text: m.text, kind: m.kind, dealId: m.dealId || null, createdAt: m.createdAt, mine: m.fromId === sid })),
      deals: d.deals.filter(x => x.chatId === chat.id).map(x => dealView(d, x, sid)),
      peer: publicUser(d.users.find(u => u.id === peerId)),
    };
  },

  sendMessage(d, chatId, body) {
    const sid = getSession();
    const u = d.users.find(x => x.id === sid);
    const chat = d.chats.find(c => c.id === chatId);
    if (!chat || (chat.buyerId !== sid && chat.sellerId !== sid)) { const e = new Error('Чат не найден'); e.status = 404; throw e; }
    const text = String(body.text || '').trim();
    if (!text) { const e = new Error('Пустое сообщение'); e.status = 400; throw e; }
    const m = { id: this.nextId('m_'), chatId: chat.id, fromId: sid, text: text.slice(0, 2000), kind: 'text', createdAt: Date.now(), readBy: [sid] };
    d.messages.push(m); chat.updatedAt = m.createdAt;
    const peerId = chat.buyerId === sid ? chat.sellerId : chat.buyerId;
    const ad = d.ads.find(x => x.id === chat.adId);
    setTimeout(() => emitStaticEvent([peerId], 'message', { chatId: chat.id, messageId: m.id }), 20);
    pushNotifyStatic(d, [peerId], {
      category: 'messages', type: 'message',
      title: 'Сообщение от ' + (u ? u.name : 'пользователя'),
      body: (ad ? ad.title + ': ' : '') + m.text.slice(0, 110),
      url: '/chats/' + chat.id, tag: 'chat-' + chat.id,
    });
    return { message: { id: m.id, fromId: m.fromId, text: m.text, kind: m.kind, createdAt: m.createdAt, mine: true } };
  },

  createDeal(d, chatId, body) {
    const sid = getSession();
    const u = d.users.find(x => x.id === sid);
    const chat = d.chats.find(c => c.id === chatId);
    if (!chat || (chat.buyerId !== sid && chat.sellerId !== sid)) { const e = new Error('Чат не найден'); e.status = 404; throw e; }
    if (!DEAL_TYPES[body.type]) { const e = new Error('Выберите способ сделки'); e.status = 400; throw e; }
    const ad = d.ads.find(x => x.id === chat.adId);
    const price = body.price != null && body.price !== '' ? Math.round(Number(body.price)) : (ad ? ad.price : null);
    const when = body.when ? Number(body.when) : null;
    const deal = { id: this.nextId('d_'), adId: chat.adId, chatId: chat.id, fromId: sid,
      toId: chat.buyerId === sid ? chat.sellerId : chat.buyerId, type: body.type,
      place: String(body.place || '').slice(0, 200), when: Number.isFinite(when) ? when : null,
      price: Number.isFinite(price) ? price : null, comment: String(body.comment || '').slice(0, 1000),
      status: 'proposed', createdAt: Date.now(), updatedAt: Date.now() };
    d.deals.push(deal);
    const label = DEAL_TYPES[deal.type];
    const text = label + ': ' + (deal.place || 'место уточним в чате') + (deal.when ? ', ' + new Date(deal.when).toLocaleString('ru-RU', { day: '2-digit', month: 'long', hour: '2-digit', minute: '2-digit' }) : '');
    d.messages.push({ id: this.nextId('m_'), chatId: chat.id, fromId: sid, text, kind: 'deal', dealId: deal.id, createdAt: Date.now(), readBy: [sid] });
    chat.updatedAt = Date.now();
    setTimeout(() => emitStaticEvent([chat.buyerId, chat.sellerId], 'deal', { chatId: chat.id, dealId: deal.id }), 20);
    pushNotifyStatic(d, [deal.toId], {
      category: 'deals', type: 'deal_proposed',
      title: 'Предложена сделка (' + label + ')',
      body: (u ? u.name : 'Покупатель') + ': ' + (ad ? ad.title : 'объявление') + (deal.price != null ? ' · ' + fmtRub(deal.price) : ''),
      url: '/deals', tag: 'deal-' + deal.id,
    });
    return { deal: dealView(d, deal, sid) };
  },

  deals(d) {
    const sid = getSession();
    if (!sid) { const e = new Error('Нужно войти в аккаунт'); e.status = 401; throw e; }
    return { items: d.deals.filter(x => x.fromId === sid || x.toId === sid).sort((a, b) => b.updatedAt - a.updatedAt).map(x => dealView(d, x, sid)) };
  },

  dealStatus(d, dealId, body) {
    const sid = getSession();
    const u = d.users.find(x => x.id === sid);
    const deal = d.deals.find(x => x.id === dealId);
    if (!deal) { const e = new Error('Сделка не найдена'); e.status = 404; throw e; }
    if (deal.fromId !== sid && deal.toId !== sid) { const e = new Error('Нет доступа'); e.status = 403; throw e; }
    const next = body.status;
    if (!['confirmed', 'declined', 'done', 'canceled'].includes(next)) { const e = new Error('Недопустимый статус'); e.status = 400; throw e; }
    if (next === 'confirmed' && deal.toId !== sid) { const e = new Error('Подтвердить может только получатель предложения'); e.status = 403; throw e; }
    deal.status = next; deal.updatedAt = Date.now();
    const ad = d.ads.find(x => x.id === deal.adId);
    let becameSold = false;
    if (next === 'done') {
      if (ad && ad.status !== 'sold' && (ad.ownerId === deal.fromId || ad.ownerId === deal.toId)) { ad.status = 'sold'; ad.updatedAt = Date.now(); becameSold = true; }
    }
    const chat = d.chats.find(c => c.id === deal.chatId);
    if (chat) {
      d.messages.push({ id: this.nextId('m_'), chatId: chat.id, fromId: sid, text: 'Сделка ' + DEAL_STATUS[next].toLowerCase(), kind: 'deal', dealId: deal.id, createdAt: Date.now(), readBy: [sid] });
      chat.updatedAt = Date.now();
    }
    setTimeout(() => emitStaticEvent([deal.fromId, deal.toId], 'deal', { dealId: deal.id, chatId: deal.chatId }), 20);
    const otherId = deal.fromId === sid ? deal.toId : deal.fromId;
    pushNotifyStatic(d, [otherId], {
      category: 'deals', type: 'deal_status',
      title: 'Сделка ' + DEAL_STATUS[next].toLowerCase(),
      body: (ad ? ad.title : 'Объявление') + ' — статус обновил(а) ' + (u ? u.name : 'пользователь'),
      url: '/deals', tag: 'deal-' + deal.id,
    });
    if (becameSold && ad) {
      const favOthers = d.favorites.filter(f => f.adId === ad.id && f.userId !== deal.fromId && f.userId !== deal.toId).map(f => f.userId);
      if (favOthers.length) {
        pushNotifyStatic(d, favOthers, {
          category: 'favoriteUpdates', type: 'favorite_status',
          title: 'Товар из избранного продан',
          body: ad.title + ' — ' + fmtRub(ad.price),
          url: '/favorites', tag: 'fav-sold-' + ad.id,
        });
      }
    }
    return { deal: dealView(d, deal, sid) };
  },

  user(d, id) {
    const u = d.users.find(x => x.id === id);
    if (!u) { const e = new Error('Пользователь не найден'); e.status = 404; throw e; }
    const sid = getSession();
    const subs = d.sellerSubscriptions || [];
    const subscribersCount = subs.filter(s => s.sellerId === u.id).length;
    const subscribed = !!(sid && subs.some(s => s.userId === sid && s.sellerId === u.id));
    return {
      user: Object.assign(publicUser(u), { subscribersCount, subscribed }),
      subscribed,
      subscribersCount,
      ads: d.ads.filter(x => x.ownerId === u.id && x.status === 'active').map(x => adView(d, x)),
      reviewsList: d.reviews.filter(r => r.toId === u.id).slice(-20).reverse().map(r => Object.assign({}, r, { author: publicUser(d.users.find(x => x.id === r.fromId)) })),
    };
  },

  review(d, body) {
    const sid = getSession();
    const author = d.users.find(x => x.id === sid);
    if (!sid || !author) { const e = new Error('Нужно войти в аккаунт'); e.status = 401; throw e; }
    const target = d.users.find(u => u.id === body.toId);
    if (!target) { const e = new Error('Пользователь не найден'); e.status = 404; throw e; }
    if (target.id === sid) { const e = new Error('Себя оценивать не нужно :)'); e.status = 400; throw e; }
    const rating = Math.max(1, Math.min(5, Number(body.rating) || 5));
    const review = { id: this.nextId('r_'), fromId: sid, toId: target.id, rating, text: String(body.text || '').slice(0, 800), createdAt: Date.now() };
    d.reviews.push(review);
    target.ratingSum = (target.ratingSum || 0) + rating;
    target.ratingCount = (target.ratingCount || 0) + 1;
    pushNotifyStatic(d, [target.id], {
      category: 'reviews', type: 'review_new',
      title: 'Новый отзыв ★ ' + rating + ' от ' + author.name,
      body: review.text ? '«' + review.text.slice(0, 110) + '»' : 'Покупатель оценил сделку на ' + rating + ' из 5',
      url: '/user/' + target.id, tag: 'rev-' + review.id,
    });
    return { review };
  },
};

// Фото должны быть абсолютными: адрес страницы меняется (pushState), а <img src="seed/...">
// после этого резолвится не туда. Подставляем базу публикации.
function photoUrl(p) {
  if (typeof p !== 'string' || !p) return p;
  if (/^(data:|https?:|\/\/|\/)/.test(p)) return p;
  return (window.__BASE_PATH__ || '') + '/' + p.replace(/^\.?\//, '');
}

function publicUser(u) {
  if (!u) return null;
  return { id: u.id, name: u.name, phone: u.phone, city: u.city, about: u.about, gender: u.gender || 'auto', avatar: u.avatar,
    createdAt: u.createdAt, verified: u.verified, isAdmin: !!u.isAdmin,
    authProvider: u.authProvider || 'phone', telegramUsername: u.telegramUsername || '',
    isPro: !!u.isPro, sellerType: u.sellerType || 'private', inn: u.inn || '', innVerified: !!u.innVerified,
    shopName: u.shopName || '', shopHours: u.shopHours || '',
    pushPrefs: Object.assign({}, DEFAULT_PUSH_PREFS, u.pushPrefs || {}),
    rating: u.ratingCount ? Math.round((u.ratingSum / u.ratingCount) * 10) / 10 : null, reviews: u.ratingCount };
}
function adView(d, ad) {
  const sid = getSession();
  const owner = d.users.find(u => u.id === ad.ownerId);
  return { id: ad.id, title: ad.title, description: ad.description, price: ad.price, prevPrice: ad.prevPrice || null, category: ad.category,
    subcategory: ad.subcategory || '',
    condition: ad.condition, city: ad.city, metro: ad.metro, photos: (ad.photos || []).map(photoUrl), deals: ad.deals,
    safeDeal: ad.safeDeal !== false && !!(ad.deals && ad.deals.delivery),
    allowOffer: ad.allowOffer !== false,
    deliveryServices: Array.isArray(ad.deliveryServices) ? ad.deliveryServices : (ad.deals && ad.deals.delivery ? ['cdek', 'yandex', 'pochta'] : []),
    promoTier: ad.promoTier || '',
    status: ad.status, views: ad.views || 0, createdAt: ad.createdAt, updatedAt: ad.updatedAt,
    ownerId: ad.ownerId, isMine: !!sid && sid === ad.ownerId,
    favorite: !!sid && d.favorites.some(f => f.userId === sid && f.adId === ad.id), owner: publicUser(owner) };
}
function chatView(d, chat, sid) {
  const ad = d.ads.find(a => a.id === chat.adId);
  const peerId = chat.buyerId === sid ? chat.sellerId : chat.buyerId;
  const peer = d.users.find(u => u.id === peerId);
  const msgs = d.messages.filter(m => m.chatId === chat.id);
  const last = msgs[msgs.length - 1] || null;
  const unread = msgs.filter(m => m.fromId !== sid && !(m.readBy || []).includes(sid)).length;
  return { id: chat.id, adId: chat.adId,
    ad: ad ? { id: ad.id, title: ad.title, price: ad.price, photos: (ad.photos || []).slice(0, 1).map(photoUrl), status: ad.status } : null,
    peer: publicUser(peer), role: chat.sellerId === sid ? 'seller' : 'buyer',
    lastMessage: last ? { text: last.text, kind: last.kind, createdAt: last.createdAt, mine: last.fromId === sid } : null,
    unread, updatedAt: last ? last.createdAt : chat.createdAt };
}
function dealView(d, deal, sid) {
  const ad = d.ads.find(a => a.id === deal.adId);
  const other = deal.fromId === sid ? deal.toId : deal.fromId;
  return { id: deal.id, adId: deal.adId,
    ad: ad ? { id: ad.id, title: ad.title, price: ad.price, photos: (ad.photos || []).slice(0, 1).map(photoUrl) } : null,
    chatId: deal.chatId, type: deal.type, typeLabel: DEAL_TYPES[deal.type] || deal.type,
    place: deal.place, when: deal.when, price: deal.price, comment: deal.comment,
    status: deal.status, statusLabel: DEAL_STATUS[deal.status] || deal.status,
    mine: deal.fromId === sid, peer: publicUser(d.users.find(u => u.id === other)),
    createdAt: deal.createdAt, updatedAt: deal.updatedAt };
}

/* ---------- подмена window.API: те же вызовы, но локально ---------- */
const META = {
  categories: CATEGORIES,
  categoryTree: CATEGORY_TREE,
  cities: ['Казань', 'Москва', 'Санкт-Петербург'],
  dealTypes: Object.entries(DEAL_TYPES).map(([value, label]) => ({ value, label })),
  dealStatuses: DEAL_STATUS,
  demo: { phone: '+79990000001', password: 'demo1234' },
  stats: {},
  static: true,
};

async function respondAsync(fn) {
  const d = readData();
  const backup = JSON.stringify(d);
  let result;
  try {
    result = fn(d);
  } catch (e) {
    try { Object.assign(d, JSON.parse(backup)); } catch (err) {}
    throw e;
  }
  // Сохраняем и ждём завершения записи: иначе объявление «создалось» и пропадёт после перезагрузки
  let saveError = null;
  try {
    await writeData(d);
  } catch (e) {
    saveError = e;
  }
  if (saveError) {
    try { Object.assign(d, JSON.parse(backup)); } catch (err) {}
    const hint = saveError && /quota/i.test(String(saveError.name || saveError.message))
      ? 'В браузере закончилось место — удалите лишние фотографии или объявления.'
      : 'Хранилище браузера недоступно (например, режим инкогнито). Данные не сохранены.';
    const err = new Error('Не удалось сохранить изменения. ' + hint);
    err.status = 507;
    throw err;
  }
  return result;
}

function respond(fn) { return respondAsync(fn); }

// Для GET: данные меняются (просмотры, прочитанность), но если запись не удалась —
// это не повод ломать чтение. Интерфейс должен работать даже в режиме инкогнито.
async function respondRead(fn) {
  const d = readData();
  const result = fn(d);
  // Если хранилище недоступно, писать некуда — отдаём данные сразу, без ожидания таймаутов.
  if (idbFailedAt && !idb) return result;
  try { await writeData(d); } catch (e) { console.warn('Данные показаны, но не сохранены:', e && e.message); }
  return result;
}

// До готовности IndexedDB API отвечает «загрузка» — интерфейс этого не увидит,
// потому что app.js ждёт window.__STORE_READY__ (см. app.js)
let storeReady = false;

window.API = {
  get(path, params) {
    try {
      if (path === '/api/meta') {
        return Promise.resolve(Object.assign({}, META, (() => {
          const d = readData();
          return { stats: { ads: d.ads.filter(a => a.status === 'active').length, users: d.users.length, chats: d.chats.length },
            cities: [...new Set(d.ads.filter(a => a.status === 'active').map(a => a.city))].sort() };
        })()));
      }
      if (path === '/api/auth/providers') {
        const d = readData();
        const saved = (d.meta && d.meta.oauthConfig) || {};
        const base = window.location.origin + (window.__BASE_PATH__ || '');
        return Promise.resolve({
          serverMode: false,
          liveMode: Boolean(saved.liveMode),
          yandex: {
            configured: Boolean(saved.yandexClientId),
            clientId: saved.yandexClientId || null,
            authorizeEndpoint: 'https://oauth.yandex.ru/authorize',
            redirectUri: base + '/auth',
          },
          telegram: {
            configured: Boolean(saved.telegramBotId),
            botId: saved.telegramBotId || null,
            botUsername: saved.telegramBotUsername || null,
            authorizeEndpoint: 'https://oauth.telegram.org/auth',
            redirectUri: base + '/auth',
          },
        });
      }
      if (path === '/api/admin/overview') return Promise.resolve(respondRead(d => repo.adminOverview(d)));
      if (path === '/api/me') return Promise.resolve(respondRead(d => repo.me(d)));
      if (path === '/api/notifications') return Promise.resolve(respondRead(d => repo.notifications(d)));
      if (path === '/api/search-subscriptions') return Promise.resolve(respondRead(d => repo.searchSubscriptions(d)));
      if (path === '/api/ads') return Promise.resolve(respondRead(d => repo.searchAds(d, params || {})));
      if (path.startsWith('/api/ads/')) return Promise.resolve(respondRead(d => repo.getAd(d, decodeURIComponent(path.slice('/api/ads/'.length)))));
      if (path === '/api/favorites') return Promise.resolve(respondRead(d => repo.favorites(d)));
      if (path === '/api/chats') return Promise.resolve(respondRead(d => repo.chats(d)));
      if (path.startsWith('/api/chats/')) return Promise.resolve(respondRead(d => repo.chatMessages(d, decodeURIComponent(path.split('/')[3]))));
      if (path === '/api/deals') return Promise.resolve(respondRead(d => repo.deals(d)));
      if (path.startsWith('/api/users/')) return Promise.resolve(respondRead(d => repo.user(d, decodeURIComponent(path.slice('/api/users/'.length)))));
      return Promise.reject(new Error('Неизвестный запрос: ' + path));
    } catch (e) { return Promise.reject(e); }
  },
  post(path, body) {
    try {
      const b = body || {};
      if (path === '/api/auth/login') return Promise.resolve(repo.login(readData(), b));
      if (path === '/api/auth/register') return Promise.resolve(repo.register(readData(), b));
      if (path === '/api/auth/demo-oauth') return Promise.resolve(repo.demoOAuth(readData(), b));
      if (path === '/api/admin/oauth-config') return Promise.resolve(repo.adminOAuthConfig(readData(), b));
      if (path === '/api/auth/yandex/token') return repo.yandexTokenLogin(b);
      if (path === '/api/auth/telegram/verify') return Promise.resolve(repo.telegramVerifyLogin(b));
      if (path === '/api/auth/logout') return Promise.resolve(repo.logout());
      if (path === '/api/notifications/read') return Promise.resolve(respond(d => repo.readNotifications(d, b)));
      if (path === '/api/notifications/prefs' || path === '/api/notifications/preferences') return Promise.resolve(respond(d => repo.savePushPrefs(d, b)));
      if (path === '/api/notifications/push-subscribe') return Promise.resolve({ ok: true });
      if (path === '/api/notifications/test') return Promise.resolve(respond(d => repo.testPush(d)));
      if (path === '/api/search-subscriptions') return Promise.resolve(respond(d => repo.toggleSearchSubscription(d, b)));
      const subSeller = /^\/api\/users\/([^/]+)\/subscribe$/.exec(path);
      if (subSeller) return Promise.resolve(respond(d => repo.toggleSellerSubscribe(d, decodeURIComponent(subSeller[1]))));
      if (path === '/api/ads') return Promise.resolve(respond(d => repo.createAd(d, b)));
      const fav = /^\/api\/ads\/([^/]+)\/favorite$/.exec(path);
      if (fav) return Promise.resolve(respond(d => repo.toggleFavorite(d, decodeURIComponent(fav[1]))));
      if (path === '/api/chats') return Promise.resolve(respond(d => repo.createChat(d, b)));
      const msg = /^\/api\/chats\/([^/]+)\/messages$/.exec(path);
      if (msg) return Promise.resolve(respond(d => repo.sendMessage(d, decodeURIComponent(msg[1]), b)));
      const dl = /^\/api\/chats\/([^/]+)\/deals$/.exec(path);
      if (dl) return Promise.resolve(respond(d => repo.createDeal(d, decodeURIComponent(dl[1]), b)));
      const st = /^\/api\/deals\/([^/]+)\/status$/.exec(path);
      if (st) return Promise.resolve(respond(d => repo.dealStatus(d, decodeURIComponent(st[1]), b)));
      if (path === '/api/reviews') return Promise.resolve(respond(d => repo.review(d, b)));
      return Promise.reject(new Error('Неизвестный запрос: ' + path));
    } catch (e) { return Promise.reject(e); }
  },
  patch(path, body) {
    try {
      const b = body || {};
      if (path === '/api/me') return Promise.resolve(respond(d => repo.patchMe(d, b)));
      const ad = /^\/api\/ads\/([^/]+)$/.exec(path);
      if (ad) return Promise.resolve(respond(d => repo.patchAd(d, decodeURIComponent(ad[1]), b)));
      return Promise.reject(new Error('Неизвестный запрос: ' + path));
    } catch (e) { return Promise.reject(e); }
  },
  del(path) {
    try {
      if (path === '/api/notifications') return Promise.resolve(respond(d => repo.clearNotifications(d)));
      const ss = /^\/api\/search-subscriptions\/([^/]+)$/.exec(path);
      if (ss) return Promise.resolve(respond(d => repo.deleteSearchSubscription(d, decodeURIComponent(ss[1]))));
      const ad = /^\/api\/ads\/([^/]+)$/.exec(path);
      if (ad) return Promise.resolve(respond(d => repo.deleteAd(d, decodeURIComponent(ad[1]))));
      return Promise.reject(new Error('Неизвестный запрос: ' + path));
    } catch (e) { return Promise.reject(e); }
  },
};

// Живая шина событий для статики (включая межоконные уведомления через BroadcastChannel)
if (typeof window.EventSource === 'function') {
  const Native = window.EventSource;
  window.EventSource = function (url) {
    if (String(url).indexOf('/api/events') === -1) return new Native(url);
    const listeners = {};
    const dispatch = (detail) => {
      if (!detail || !detail.event) return;
      const sid = getSession();
      if (!sid || (Array.isArray(detail.userIds) && !detail.userIds.includes(sid))) return;
      const fns = listeners[detail.event] || [];
      const evt = { data: JSON.stringify(detail.payload || {}) };
      fns.forEach((fn) => { try { fn(evt); } catch (e) {} });
    };
    const onWin = (e) => dispatch(e && e.detail);
    const onBus = (e) => dispatch(e && e.data);
    window.addEventListener('coffeeit:static-sse', onWin);
    if (pushBus) pushBus.addEventListener('message', onBus);
    return {
      addEventListener(t, f) { (listeners[t] = listeners[t] || []).push(f); },
      close() {
        window.removeEventListener('coffeeit:static-sse', onWin);
        if (pushBus) pushBus.removeEventListener('message', onBus);
      },
      onerror: null,
    };
  };
}
'''

PAGE_HEAD = '''<!DOCTYPE html>
<html lang="ru" data-theme="light">
<head>
<meta charset="utf-8"/>
<meta name="viewport" content="width=device-width, initial-scale=1"/>
<meta name="theme-color" content="#ffffff"/>
<title>Копейкино — доска объявлений: купить, продать, договориться</title>
<meta name="description" content="Копейкино — доска объявлений. Размещайте товары, переписывайтесь с покупателями, договаривайтесь о встрече, доставке или перевозке."/>
<link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 100'%3E%3Ccircle cx='50' cy='50' r='46' fill='%2316a34a'/%3E%3Ctext x='50' y='70' font-size='58' font-weight='bold' text-anchor='middle' fill='%23fff'%3E%D0%9A%3C/text%3E%3C/svg%3E"/>
<style>
'''

BASE_SCRIPT = '''<script>
(function () {
  // GitHub Pages публикует проект в подкаталог /<repo>/ или /<repo>/<folder>/: запоминаем базу путей.
  var path = location.pathname || '/';
  var seg = path.split('/').filter(Boolean);
  if (path.charAt(path.length - 1) !== '/' && /\\.[a-z0-9]+$/i.test(path)) seg.pop(); // отрезаем .html файл
  // Отрезаем известные SPA-маршруты с конца пути (/chats, /ad/a_1, /user/u_1, /edit/a_1 и т.п.)
  var singleRoutes = { chats: 1, deals: 1, favorites: 1, auth: 1, new: 1, my: 1, me: 1, ad: 1, user: 1, edit: 1, pro: 1 };
  var paramRoutes = { ad: 1, user: 1, edit: 1 };
  if (seg.length >= 2 && paramRoutes[seg[seg.length - 2]]) {
    seg = seg.slice(0, seg.length - 2);
  } else if (seg.length >= 1 && singleRoutes[seg[seg.length - 1]]) {
    seg = seg.slice(0, seg.length - 1);
  }
  var base = seg.length ? '/' + seg.join('/') : '';
  if (base === '/' || base === '/index.html') base = '';
  window.__BASE_PATH__ = base;
  document.addEventListener('DOMContentLoaded', function () {
    var b = window.__BASE_PATH__;
    if (!b) return;
    document.querySelectorAll('a[href^="/"]').forEach(function (a) {
      // префикс ставим всем ссылкам (важно для Ctrl+клика и «открыть в новой вкладке»),
      // а при обычном клике роутер снимает его сам — двойного префикса не будет
      var href = a.getAttribute('href');
      if (href.indexOf('//') === 0) return;
      if (href.indexOf(b + '/') === 0) return;
      a.setAttribute('href', b + href);
    });
  });
})();
</script>'''

BANNER = '''
<div id="static-notice" style="background:var(--primary-soft);border-bottom:1px solid var(--border);font-size:13.5px">
  <div class="container" style="display:flex;gap:10px;align-items:center;justify-content:space-between;padding:8px 20px;flex-wrap:wrap">
    <span>Демо на GitHub Pages: данные (объявления, чат, сделки) хранятся <b>в вашем браузере</b>. Версия с общим сервером — в репозитории, <code>npm start</code>.</span>
    <button class="btn btn-sm" id="reset-demo">Сбросить демо</button>
  </div>
</div>
'''


# Поля с метками времени: их переводим в смещения от момента первой загрузки,
# чтобы сборка была воспроизводимой (одинаковый index.html при каждом билде),
# а демо на сайте всё равно выглядело свежим.
TIME_FIELDS = {
    'users': ('createdAt',),
    'ads': ('createdAt', 'updatedAt'),
    'chats': ('createdAt', 'updatedAt'),
    'messages': ('createdAt',),
    'favorites': ('createdAt',),
    'deals': ('createdAt', 'updatedAt', 'when'),
    'reviews': ('createdAt',),
}
ID_PREFIXES = {'users': 'u_', 'ads': 'a_', 'chats': 'c_', 'messages': 'm_', 'deals': 'd_', 'reviews': 'r_'}
ID_FIELDS = ('id', 'ownerId', 'userId', 'adId', 'buyerId', 'sellerId', 'chatId', 'fromId', 'toId', 'dealId')


def canonical_demo(seed_db):
    """Убирает случайность из демо-данных: id по порядку, время — смещением от сборки."""
    # 1) стабильные идентификаторы: u_1, a_1, c_1, ... в порядке следования
    mapping = {}
    for table, prefix in ID_PREFIXES.items():
        for i, row in enumerate(seed_db.get(table) or [], start=1):
            if isinstance(row, dict) and row.get('id'):
                mapping[row['id']] = f'{prefix}{i}'
    for table in list(ID_PREFIXES) + ['favorites']:
        for row in seed_db.get(table) or []:
            if not isinstance(row, dict):
                continue
            for field in ID_FIELDS:
                if field in row and row[field] in mapping:
                    row[field] = mapping[row[field]]
    # 2) время: все метки — смещение относительно «сейчас» на момент первой загрузки
    stamps = []
    for table, fields in TIME_FIELDS.items():
        for row in seed_db.get(table) or []:
            for field in fields:
                # «when» — время будущей встречи: опорой для «сейчас» быть не должно
                if field == 'when':
                    continue
                if isinstance(row, dict) and isinstance(row.get(field), (int, float)):
                    stamps.append(row[field])
    base = max(stamps) if stamps else 0
    for table, fields in TIME_FIELDS.items():
        for row in seed_db.get(table) or []:
            if not isinstance(row, dict):
                continue
            for field in fields:
                if isinstance(row.get(field), (int, float)):
                    # округляем до минуты: разница в миллисекундах между сборками
                    # не должна менять файл
                    offset = int(round((row[field] - base) / 60000.0)) * 60000
                    row[field] = offset
    return seed_db


def build():
    css = (ROOT / 'public' / 'css' / 'app.css').read_text(encoding='utf-8')
    index_html = (ROOT / 'public' / 'index.html').read_text(encoding='utf-8')
    ui = (ROOT / 'public' / 'js' / 'ui.js').read_text(encoding='utf-8')
    views = (ROOT / 'public' / 'js' / 'views.js').read_text(encoding='utf-8')
    app = (ROOT / 'public' / 'js' / 'app.js').read_text(encoding='utf-8')

    # демо-данные: исполняем seed.js в Node и сохраняем результат как JS-литерал
    seed_js_path = ROOT / 'server' / 'seed.js'
    node_script = r'''
const path = require('path');
const fs = require('fs');
const Module = require('module');
const dbModulePath = path.join(process.argv[2], 'server', 'db.js');
const seedPath = path.join(process.argv[2], 'server', 'seed.js');
const { load } = require(dbModulePath);
load();
const { seed } = require(seedPath);
seed(true);
const dbPath = path.join(process.argv[2], 'data', 'db.json');
const before = fs.existsSync(dbPath) ? fs.readFileSync(dbPath, 'utf8') : null;
const raw = fs.readFileSync(dbPath, 'utf8');
process.stdout.write(raw);
// сборка не должна затирать рабочую базу разработчика демо-данными
if (before !== null) fs.writeFileSync(dbPath, before);
'''
    tmp = ROOT / '.build_seed.js'
    tmp.write_text(node_script, encoding='utf-8')
    try:
        raw = subprocess.run(['node', str(tmp), str(ROOT)], capture_output=True, check=True, text=True).stdout
    finally:
        tmp.unlink(missing_ok=True)
    seed_db = canonical_demo(json.loads(raw))
    # в статике фото лежат рядом со страницей: /seed/... -> seed/...
    for ad in seed_db.get('ads', []):
        ad['photos'] = [p[1:] if isinstance(p, str) and p.startswith('/seed/') else p for p in ad.get('photos', [])]
    for u in seed_db.get('users', []):
        u['password'] = None  # пароль демо-аккаунтов задаётся в браузере через hashPass('demo1234')
    demo = json.dumps({k: seed_db[k] for k in ('users', 'ads', 'chats', 'messages', 'favorites', 'deals', 'reviews')}, ensure_ascii=False)

    cat_tree_json = subprocess.run(
        ['node', '-e', "const S=require(process.argv[1]); process.stdout.write(JSON.stringify(S.CATEGORY_TREE));", str(ROOT / 'server' / 'store.js')],
        capture_output=True, check=True, text=True,
    ).stdout
    cat_tree = json.loads(cat_tree_json)

    # html без внешних <link>/<script>
    body = index_html
    body = re.sub(
        r'<link rel="stylesheet" href="/css/app\.css"/>\s*',
        lambda _: f'<style>\n{css}\n</style>\n{BASE_SCRIPT}',
        body,
    )
    body = re.sub(r'<script src="/js/[a-z]+\.js"></script>\s*', '', body)
    # без верхнего демо-баннера
    # меняем title (уже правильный) и убираем дубли meta, если появятся
    body = body.replace('</body>', f'''
<script>
window.__KOPEIKINO_DEMO__ = {demo};
window.__KOPEIKINO_DEMO_RELATIVE__ = true;  // метки времени в демо — смещения от момента загрузки
</script>
<script>
(function () {{
  const CATEGORY_TREE = {json.dumps(cat_tree, ensure_ascii=False)};
  const CATEGORIES = CATEGORY_TREE.map(c => c.name);
  const DEAL_TYPES = {{ meet: 'Личная встреча', delivery: 'Доставка', transfer: 'Перевозка' }};
  const DEAL_STATUS = {{ proposed: 'Предложена', confirmed: 'Подтверждена', declined: 'Отклонена', done: 'Завершена', canceled: 'Отменена' }};
  {STORE}
  window.__STORE_READY__ = initStore().catch((e) => {{ console.error('Хранилище', e); return null; }});
  const btn = document.getElementById('reset-demo');
  if (btn) btn.onclick = async () => {{
    if (!confirm('Вернуть демо-объявления, чат и сделки? Ваши локальные изменения пропадут.')) return;
    try {{ localStorage.removeItem('kopeikino:data:v1'); localStorage.removeItem('kopeikino:session:v1'); }} catch (e) {{}}
    try {{
      if (window.indexedDB) {{
        // открытую базу нужно закрыть, иначе удаление повиснет в состоянии blocked
        try {{ if (idb && idb.close) idb.close(); }} catch (e) {{}}
        idb = null; idbFailedAt = 0; memData = null; persistChain = Promise.resolve(); pendingSnapshot = null;
        const del = indexedDB.deleteDatabase('kopeikino');
        await new Promise((resolve) => {{ del.onsuccess = del.onerror = del.onblocked = resolve; setTimeout(resolve, 1500); }});
      }}
    }} catch (e) {{}}
    location.reload();
  }};
}})();
</script>
<script>
{ui}
</script>
<script>
{views}
</script>
<script>
{app}
</script>
</body>''')

    OUT_DIR.mkdir(exist_ok=True)
    # фото демо-объявлений рядом со страницей
    seed_dir = ROOT / 'seed'          # рядом с корневым index.html (Pages: main /)
    seed_dir.mkdir(exist_ok=True)
    seed_dir.mkdir(exist_ok=True)
    for img in (ROOT / 'public' / 'seed').glob('*.jpg'):
        (seed_dir / img.name).write_bytes(img.read_bytes())

    # копия для артефакта workflow (pages/)
    art_seed = OUT_DIR / 'seed'
    art_seed.mkdir(exist_ok=True)
    for img in (ROOT / 'public' / 'seed').glob('*.jpg'):
        (art_seed / img.name).write_bytes(img.read_bytes())

    OUT.write_text(body, encoding='utf-8')
    (OUT_DIR / '.nojekyll').write_text('', encoding='utf-8')

    # GitHub Pages настроен как «deploy from branch: main /», поэтому тот же файл
    # нужен и в папке приложения, и прямо в корне репозитория (https://<user>.github.io/<repo>/)
    repo_root = ROOT.parent
    targets = [ROOT]
    if (repo_root / '.git').exists():
        targets.append(repo_root)

    fallback = body.replace('</head>', '<script>window.__DEEP_LINK__ = true;</script></head>')

    for target in targets:
        (target / 'index.html').write_text(body, encoding='utf-8')
        (target / '.nojekyll').write_text('', encoding='utf-8')
        # Pages отдаёт 404.html на неизвестные пути — это спасает прямые ссылки /ad/<id>
        (target / '404.html').write_text(fallback, encoding='utf-8')
        for route in ('chats', 'deals', 'favorites', 'auth', 'new', 'my', 'me', 'ad', 'user', 'edit', 'pro'):
            (target / (route + '.html')).write_text(body, encoding='utf-8')
        for asset in ('manifest.webmanifest', 'icon-180.png', 'icon-512.png', 'sw.js'):
            src_asset = ROOT / 'public' / asset
            if src_asset.exists():
                (target / asset).write_bytes(src_asset.read_bytes())
        target_seed = target / 'seed'
        target_seed.mkdir(exist_ok=True)
        for img in (ROOT / 'public' / 'seed').glob('*.jpg'):
            (target_seed / img.name).write_bytes(img.read_bytes())

    for route in ('chats', 'deals', 'favorites', 'auth', 'new', 'my', 'me', 'ad', 'user', 'edit', 'pro'):
        (OUT_DIR / (route + '.html')).write_text(body, encoding='utf-8')

    (OUT_DIR / '404.html').write_text(fallback, encoding='utf-8')
    subprocess.run(['node', str(ROOT / 'verify_mobile.js')], check=True)
    print(f'Собрано: {OUT} ({OUT.stat().st_size / 1024:.0f} КБ) + photos in pages/seed/')


if __name__ == '__main__':
    build()
