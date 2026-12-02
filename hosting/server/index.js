'use strict';
/**
 * Копейкино — маркетплейс.
 * HTTP-сервер без внешних зависимостей: статика + JSON API + realtime через SSE.
 */
const http = require('http');
const https = require('https');
const fs = require('fs');
const path = require('path');
const url = require('url');
const crypto = require('crypto');

// Автоматическая подгрузка локального .env (без внешних зависимостей)
(function loadDotEnv() {
  const baseRoot = global.__COFFEEIT_SINGLE_ROOT__ || path.join(__dirname, '..');
  const envFile = path.join(baseRoot, '.env');
  if (!fs.existsSync(envFile)) return;
  try {
    const lines = fs.readFileSync(envFile, 'utf8').split(/\r?\n/);
    for (const raw of lines) {
      const line = raw.trim();
      if (!line || line.startsWith('#')) continue;
      const eq = line.indexOf('=');
      if (eq < 1) continue;
      const key = line.slice(0, eq).trim();
      let val = line.slice(eq + 1).trim();
      if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
        val = val.slice(1, -1);
      }
      if (process.env[key] === undefined) process.env[key] = val;
    }
  } catch (e) {}
})();

const { load, db, save, UPLOAD_DIR } = require('./db');

const tgSessions = new Map();
const tgChatToToken = new Map();
const oidcSessions = new Map();

function getPublicBaseUrl(req) {
  if (process.env.PUBLIC_URL) return String(process.env.PUBLIC_URL).replace(/\/+$/, '');
  const proto = String(req.headers['x-forwarded-proto'] || 'http').split(',')[0].trim();
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || 'localhost:8000').split(',')[0].trim();
  return `${proto}://${host}`;
}

function httpsJsonRequest(targetUrl, opts = {}, bodyStr = '') {
  return new Promise((resolve, reject) => {
    const parsed = new URL(targetUrl);
    const reqOpts = {
      protocol: parsed.protocol,
      hostname: parsed.hostname,
      port: parsed.port || 443,
      path: parsed.pathname + parsed.search,
      method: opts.method || 'GET',
      headers: Object.assign({}, opts.headers || {}),
      timeout: 12000,
    };
    if (bodyStr) reqOpts.headers['Content-Length'] = Buffer.byteLength(bodyStr);
    const r = https.request(reqOpts, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8');
        let data = null;
        try { data = JSON.parse(text); } catch (e) {}
        resolve({ status: res.statusCode || 0, data, text });
      });
    });
    r.on('timeout', () => { r.destroy(new Error('Таймаут запроса к серверу авторизации')); });
    r.on('error', reject);
    if (bodyStr) r.write(bodyStr);
    r.end();
  });
}

function verifyTelegramLoginPayload(data, botToken) {
  if (!data || !botToken || !data.hash || !data.id || !data.auth_date) return false;
  const authDate = Number(data.auth_date);
  if (!Number.isFinite(authDate) || Math.abs(Date.now() / 1000 - authDate) > 86400) return false;
  const checkStr = Object.keys(data)
    .filter((k) => k !== 'hash' && data[k] !== undefined && data[k] !== null && data[k] !== '')
    .sort()
    .map((k) => `${k}=${data[k]}`)
    .join('\n');
  const secretKey = crypto.createHash('sha256').update(botToken).digest();
  const expected = crypto.createHmac('sha256', secretKey).update(checkStr).digest('hex');
  const a = Buffer.from(expected, 'hex');
  const b = Buffer.from(String(data.hash), 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function verifyTelegramWebAppInitData(initDataStr, botToken) {
  if (!initDataStr || !botToken) return null;
  const sp = new URLSearchParams(String(initDataStr));
  const hash = sp.get('hash') || '';
  if (!hash) return null;
  const pairs = [];
  for (const [k, v] of sp.entries()) {
    if (k !== 'hash') pairs.push(`${k}=${v}`);
  }
  pairs.sort();
  const checkStr = pairs.join('\n');
  const secretKey = crypto.createHmac('sha256', 'WebAppData').update(botToken).digest();
  const expected = crypto.createHmac('sha256', secretKey).update(checkStr).digest('hex');
  const a = Buffer.from(expected, 'hex');
  const b = Buffer.from(hash, 'hex');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    return JSON.parse(sp.get('user') || 'null');
  } catch (e) {
    return null;
  }
}

async function tgApi(botToken, method, payload) {
  try {
    const res = await fetch(`https://api.telegram.org/bot${botToken}/${method}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    return await res.json();
  } catch (e) {
    return null;
  }
}
const { seed } = require('./seed');
const S = require('./store');

const RAW_PORT = process.env.PORT || '8000';
const PORT = /^\d+$/.test(String(RAW_PORT)) ? Number(RAW_PORT) : RAW_PORT;
const HOST = process.env.HOST || '0.0.0.0';
const PUBLIC_DIR = path.join(__dirname, '..', 'public');

load();
seed(process.argv.includes('--force-seed'));

(function ensureAdminAndSeedFlags() {
  const d = db();
  d.meta = d.meta || {};
  const seedPhones = new Set(['+79990000000', '+79990000001', '+79990000002', '+79990000003', '+79990000004']);
  let changed = false;
  for (const u of d.users) {
    if (seedPhones.has(u.phone) && !u.isSeed) {
      u.isSeed = true;
      u.isRealRegistration = false;
      changed = true;
    }
    if (u.phone === '+79990000000' && !u.isAdmin) {
      u.isAdmin = true;
      changed = true;
    }
  }
  if (!d.users.some((u) => u.isAdmin)) {
    d.users.unshift({
      id: require('./db').id('u_'),
      name: 'Администратор',
      phone: '+79990000000',
      city: 'Москва',
      password: S.hashPassword(process.env.ADMIN_PASSWORD || 'admin1234'),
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
      isPro: false,
      sellerType: 'private',
      inn: '',
      innVerified: false,
      shopName: '',
      shopHours: '',
    });
    changed = true;
  }
  if (changed) save();
})();

(function ensurePushInfrastructure() {
  const d = db();
  let changed = false;
  d.meta = d.meta || {};
  if (!Array.isArray(d.notifications)) { d.notifications = []; changed = true; }
  if (!Array.isArray(d.searchSubscriptions)) { d.searchSubscriptions = []; changed = true; }
  if (!Array.isArray(d.sellerSubscriptions)) { d.sellerSubscriptions = []; changed = true; }
  if (!Array.isArray(d.pushSubscriptions)) { d.pushSubscriptions = []; changed = true; }
  if (!d.meta.vapid || !d.meta.vapid.publicKey) {
    const { publicKey, privateKey } = crypto.generateKeyPairSync('ec', {
      namedCurve: 'prime256v1',
      publicKeyEncoding: { type: 'spki', format: 'der' },
      privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
    });
    const rawPub = publicKey.subarray(publicKey.length - 65).toString('base64url');
    d.meta.vapid = { publicKey: rawPub, privateKeyPem: privateKey };
    changed = true;
  }
  if (changed) save();
})();

function getEffectiveOAuthConfig() {
  const d = db();
  const saved = (d.meta && d.meta.oauthConfig) || {};
  const yandexClientId = String(saved.yandexClientId || process.env.YANDEX_CLIENT_ID || '').trim();
  const yandexClientSecret = String(saved.yandexClientSecret || process.env.YANDEX_CLIENT_SECRET || '').trim();
  const tgBotToken = String(saved.tgBotToken || process.env.TG_BOT_TOKEN || '').trim();
  const tgBotUsername = String(saved.telegramBotUsername || process.env.TG_BOT_USERNAME || '').replace(/^@/, '').trim();
  const rawBotId = tgBotToken.includes(':')
    ? tgBotToken.split(':')[0]
    : String(saved.telegramBotId || process.env.TG_BOT_ID || '');
  const tgBotId = rawBotId.replace(/\D/g, '');
  const hasAnyKeys = Boolean(yandexClientId || tgBotId);
  const liveMode = saved.liveMode !== undefined ? Boolean(saved.liveMode) : hasAnyKeys;
  return { yandexClientId, yandexClientSecret, tgBotToken, tgBotUsername, tgBotId, liveMode };
}

/* ---------------- helpers ---------------- */

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
};

function json(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Content-Length': Buffer.byteLength(body),
  });
  res.end(body);
}

function readBody(req, limit = 12 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) { req.removeAllListeners('data'); reject(Object.assign(new Error('Слишком большой запрос'), { status: 413 })); return; }
      chunks.push(c);
    });
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8');
      if (!raw) return resolve({});
      try { resolve(JSON.parse(raw)); } catch (e) { reject(Object.assign(new Error('Некорректный JSON'), { status: 400 })); }
    });
    req.on('error', reject);
  });
}

function cookies(req) {
  const out = {};
  (req.headers.cookie || '').split(';').forEach((part) => {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  });
  return out;
}

function currentUser(req) {
  const token = cookies(req).sid;
  return token ? S.userByToken(token) : null;
}

/* ---------------- realtime (SSE) ---------------- */

const streams = new Map(); // userId -> Set(res)

function publish(userIds, event, payload) {
  const data = `event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`;
  userIds.filter(Boolean).forEach((uid) => {
    const set = streams.get(uid);
    if (!set) return;
    set.forEach((res) => {
      try { res.write(data); } catch (e) { set.delete(res); }
    });
  });
}

function unreadNotificationsCount(userId) {
  const list = db().notifications || [];
  let cnt = 0;
  for (const n of list) {
    if (n.userId === userId && !n.read) cnt += 1;
  }
  return cnt;
}

function pushNotify(userIds, opts) {
  const uniqueIds = [...new Set((userIds || []).filter(Boolean))];
  const created = [];
  for (const uid of uniqueIds) {
    const item = S.createNotification(uid, opts);
    if (item) created.push(item);
  }
  if (created.length) {
    save();
    for (const item of created) {
      publish([item.userId], 'notification', {
        notification: item,
        unreadCount: unreadNotificationsCount(item.userId),
      });
    }
  }
  return created;
}

function notifyAdminsUserActivity(u, kind) {
  if (!u || u.isAdmin) return;
  const d = db();
  const adminIds = (d.users || []).filter(x => x.isAdmin).map(x => x.id);
  if (adminIds.length) {
    publish(adminIds, 'admin_update', { userId: u.id, kind: kind || 'update', at: Date.now() });
    if (kind === 'register') {
      const provLabel = u.authProvider === 'yandex' ? 'Яндекс ID' : (u.authProvider === 'telegram' ? 'Telegram' : 'по номеру');
      pushNotify(adminIds, {
        category: 'reviews',
        type: 'admin_user_registered',
        title: `Новая регистрация: ${u.name}`,
        body: `${u.phone} · г. ${u.city || '—'} (вход ${provLabel})`,
        url: '/me?tab=admin',
        tag: `adm-reg-${u.id}`,
      });
    } else if (kind === 'cabinet') {
      pushNotify(adminIds, {
        category: 'reviews',
        type: 'admin_cabinet_saved',
        title: `Обновлён личный кабинет: ${u.name}`,
        body: `${u.phone} · г. ${u.city || '—'}${u.shopName ? ' · магазин «' + u.shopName + '»' : ''}${u.inn ? ' · ИНН ' + u.inn : ''}`,
        url: '/me?tab=admin',
        tag: `adm-cab-${u.id}`,
      });
    }
  }
  save(true);
}

function dispatchAdPublishedNotifications(ad, authorUser) {
  if (!ad || ad.status !== 'active') return;
  const d = db();
  const notifiedIds = new Set([ad.ownerId]);

  // 1. Подписки на сохранённый поиск
  const searchSubs = Array.isArray(d.searchSubscriptions) ? d.searchSubscriptions : [];
  for (const sub of searchSubs) {
    if (!sub || !sub.userId || notifiedIds.has(sub.userId)) continue;
    if (S.matchesSavedSearch(ad, sub.filters)) {
      notifiedIds.add(sub.userId);
      pushNotify([sub.userId], {
        category: 'savedSearches',
        type: 'saved_search_ad',
        title: 'Новое объявление по вашей подписке',
        body: `${ad.title} — ${S.fmtRub(ad.price)} (${ad.city}) · «${sub.title}»`,
        url: `/ad/${ad.id}`,
        tag: `ad-new-${ad.id}`,
      });
    }
  }

  // 2. Подписки на продавца
  const sellerSubs = Array.isArray(d.sellerSubscriptions) ? d.sellerSubscriptions : [];
  const sellerLabel = (authorUser && (authorUser.shopName || authorUser.name)) || 'Продавец';
  for (const s of sellerSubs) {
    if (!s || s.sellerId !== ad.ownerId || !s.userId || notifiedIds.has(s.userId)) continue;
    notifiedIds.add(s.userId);
    pushNotify([s.userId], {
      category: 'sellerAds',
      type: 'seller_ad',
      title: `Новое у продавца ${sellerLabel}`,
      body: `${ad.title} — ${S.fmtRub(ad.price)} (${ad.city})`,
      url: `/ad/${ad.id}`,
      tag: `ad-new-${ad.id}`,
    });
  }
}

function openStream(req, res, user) {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  });
  res.write(`event: hello\ndata: ${JSON.stringify({ userId: user.id, at: Date.now() })}\n\n`);
  if (!streams.has(user.id)) streams.set(user.id, new Set());
  streams.get(user.id).add(res);
  const ping = setInterval(() => { try { res.write(': ping\n\n'); } catch (e) {} }, 25000);
  req.on('close', () => {
    clearInterval(ping);
    const set = streams.get(user.id);
    if (set) { set.delete(res); if (!set.size) streams.delete(user.id); }
  });
}

/* ---------------- статика ---------------- */

function serveFile(res, filePath, cacheSeconds = 0) {
  fs.stat(filePath, (err, st) => {
    if (err || !st.isFile()) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); return res.end('Не найдено'); }
    const ext = path.extname(filePath).toLowerCase();
    const headers = {
      'Content-Type': MIME[ext] || 'application/octet-stream',
      'Content-Length': st.size,
      'Cache-Control': cacheSeconds ? `public, max-age=${cacheSeconds}` : 'no-cache',
    };
    res.writeHead(200, headers);
    fs.createReadStream(filePath).pipe(res);
  });
}

/* ---------------- API ---------------- */

async function api(req, res, pathname, query) {
  const method = req.method;
  const user = currentUser(req);
  const needUser = () => { if (!user) throw Object.assign(new Error('Нужно войти в аккаунт'), { status: 401 }); };
  const parts = pathname.split('/').filter(Boolean); // ['api', ...]
  const [, resource, a1, a2, a3] = parts;

  /* --- мета --- */
  if (resource === 'meta' && method === 'GET') {
    const d = db();
    return json(res, 200, {
      categories: S.CATEGORIES,
      categoryTree: S.CATEGORY_TREE,
      cities: [...new Set(d.users.map(u => u.city).concat(d.ads.map(x => x.city)))].filter(Boolean).sort(),
      dealTypes: Object.entries(S.DEAL_TYPES).map(([value, label]) => ({ value, label })),
      dealStatuses: S.DEAL_STATUS,
      demo: { phone: '+79990000001', password: 'demo1234' },
      stats: {
        ads: d.ads.filter(x => x.status === 'active').length,
        users: d.users.length,
        chats: d.chats.length,
      },
    });
  }

  /* --- панель администратора (реальные регистрации клиентов и боевые настройки OAuth) --- */
  if (resource === 'admin') {
    if (!user || !user.isAdmin) {
      return json(res, 403, { error: 'Доступ разрешён только администратору' });
    }
    const baseUrl = getPublicBaseUrl(req);
    const d = db();
    const eff = getEffectiveOAuthConfig();

    if (a1 === 'overview' && method === 'GET') {
      const trackedUsers = d.users
        .filter((u) => !u.isAdmin && (!u.isSeed || u.hasSavedCabinet))
        .sort((a, b) => {
          const ta = Math.max(a.cabinetSavedAt || 0, a.updatedAt || 0, a.lastLoginAt || 0, a.createdAt || 0);
          const tb = Math.max(b.cabinetSavedAt || 0, b.updatedAt || 0, b.lastLoginAt || 0, b.createdAt || 0);
          return tb - ta;
        })
        .map((u) => ({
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
          adsCount: d.ads.filter((ad) => ad.ownerId === u.id).length,
          favoritesCount: (d.favorites || []).filter((f) => f.userId === u.id).length,
          dealsCount: (d.deals || []).filter((dl) => dl.fromId === u.id || dl.toId === u.id).length,
          subsCount: (d.searchSubscriptions || []).filter((s) => s.userId === u.id).length
            + (d.sellerSubscriptions || []).filter((s) => s.userId === u.id).length,
        }));
      const onlyReal = trackedUsers.filter((u) => u.isRealRegistration);
      const byProvider = {
        phone: onlyReal.filter((u) => u.authProvider === 'phone').length,
        yandex: onlyReal.filter((u) => u.authProvider === 'yandex').length,
        telegram: onlyReal.filter((u) => u.authProvider === 'telegram').length,
      };
      return json(res, 200, {
        stats: {
          realRegistrations: onlyReal.length,
          savedCabinets: trackedUsers.filter((u) => u.hasSavedCabinet).length,
          trackedUsers: trackedUsers.length,
          totalUsers: d.users.filter((u) => !u.isAdmin).length,
          activeAds: d.ads.filter((x) => x.status === 'active').length,
          totalDeals: d.deals.length,
          byProvider,
        },
        registrations: trackedUsers,
        oauth: {
          liveMode: eff.liveMode,
          yandexClientId: eff.yandexClientId,
          hasYandexSecret: Boolean(eff.yandexClientSecret),
          yandexRedirectUri: `${baseUrl}/api/auth/yandex/callback`,
          telegramBotId: eff.tgBotId,
          telegramBotUsername: eff.tgBotUsername,
          hasTgToken: Boolean(eff.tgBotToken),
          telegramRedirectUri: `${baseUrl}/auth`,
          domain: new URL(baseUrl).hostname,
        },
      });
    }

    if (a1 === 'oauth-config' && method === 'POST') {
      const b = await readBody(req);
      d.meta = d.meta || {};
      const prev = d.meta.oauthConfig || {};
      const next = {
        liveMode: Boolean(b.liveMode),
        yandexClientId: b.yandexClientId !== undefined ? String(b.yandexClientId || '').trim() : (prev.yandexClientId || ''),
        yandexClientSecret: b.yandexClientSecret ? String(b.yandexClientSecret).trim() : (prev.yandexClientSecret || ''),
        tgBotToken: b.tgBotToken ? String(b.tgBotToken).trim() : (prev.tgBotToken || ''),
        telegramBotId: b.telegramBotId !== undefined ? String(b.telegramBotId || '').replace(/\D/g, '') : (prev.telegramBotId || ''),
        telegramBotUsername: b.telegramBotUsername !== undefined ? String(b.telegramBotUsername || '').replace(/^@/, '').trim() : (prev.telegramBotUsername || ''),
      };
      d.meta.oauthConfig = next;
      save();
      return json(res, 200, { ok: true });
    }

    return json(res, 404, { error: 'Маршрут админ-панели не найден' });
  }

  /* --- авторизация (реальный OAuth 2.0 для боевого режима + чистая клиентская демо-регистрация + вход по паролю) --- */
  if (resource === 'auth') {
    const baseUrl = getPublicBaseUrl(req);
    const eff = getEffectiveOAuthConfig();
    const yandexClientId = eff.yandexClientId;
    const yandexClientSecret = eff.yandexClientSecret;
    const yandexRedirectUri = `${baseUrl}/api/auth/yandex/callback`;

    const tgBotToken = eff.tgBotToken;
    const tgBotUsername = eff.tgBotUsername;
    const tgBotId = eff.tgBotId;
    const tgRedirectUri = `${baseUrl}/auth`;

    const signInTelegramProfile = (tgProfile) => {
      const telegramId = String(tgProfile.id || '').trim();
      if (!telegramId) throw new Error('Telegram не вернул идентификатор пользователя');
      const fullName = [tgProfile.first_name, tgProfile.last_name].filter(Boolean).join(' ').trim()
        || tgProfile.username
        || 'Пользователь Telegram';
      const username = String(tgProfile.username || '').replace(/^@/, '').trim();
      const photoUrl = String(tgProfile.photo_url || '').trim() || null;

      const d = db();
      let u = d.users.find((x) => x.telegramId === telegramId);
      const isNew = !u;
      if (!u) {
        const ts = Date.now();
        u = {
          id: require('./db').id('u_'),
          name: fullName,
          phone: '+7000' + String(telegramId).padStart(7, '0').slice(-7),
          password: S.hashPassword(crypto.randomBytes(24).toString('hex')),
          city: 'Москва',
          about: '',
          avatar: photoUrl,
          ratingSum: 0,
          ratingCount: 0,
          createdAt: ts,
          updatedAt: ts,
          lastLoginAt: ts,
          verified: true,
          isSeed: false,
          isRealRegistration: true,
          telegramId,
          telegramUsername: username,
          authProvider: 'telegram',
        };
        d.users.push(u);
      } else {
        u.telegramId = telegramId;
        if (username) u.telegramUsername = username;
        if (photoUrl && !u.avatar) u.avatar = photoUrl;
        u.verified = true;
        u.lastLoginAt = Date.now();
        u.updatedAt = Date.now();
        if (!u.authProvider || u.authProvider === 'phone') u.authProvider = 'telegram';
      }
      const sid = S.login(u);
      save();
      notifyAdminsUserActivity(u, isNew ? 'register' : 'login');
      res.setHeader('Set-Cookie', `sid=${sid}; Path=/; HttpOnly; SameSite=Lax; Max-Age=2592000`);
      return u;
    };

    if (a1 === 'providers' && method === 'GET') {
      return json(res, 200, {
        serverMode: true,
        liveMode: eff.liveMode,
        yandex: {
          configured: Boolean(yandexClientId && yandexClientSecret),
          clientId: yandexClientId || null,
          authorizeEndpoint: 'https://oauth.yandex.ru/authorize',
          redirectUri: yandexRedirectUri,
        },
        telegram: {
          configured: Boolean(tgBotToken && tgBotId),
          botId: tgBotId || null,
          botUsername: tgBotUsername || null,
          authorizeEndpoint: 'https://oauth.telegram.org/auth',
          redirectUri: tgRedirectUri,
        },
      });
    }

    /* Клиентский вход / демо-регистрация через Яндекс ID или Telegram (сохраняется в реальных регистрациях админа) */
    if (a1 === 'demo-oauth' && method === 'POST') {
      const b = await readBody(req);
      const provider = b.provider === 'telegram' ? 'telegram' : 'yandex';
      const name = String(b.name || '').trim();
      const phone = S.normalizePhone(b.phone);
      const city = String(b.city || '').trim() || 'Москва';
      const gender = ['auto', 'female', 'male', 'other'].includes(b.gender) ? b.gender : 'auto';
      const telegramUsername = String(b.telegramUsername || '').replace(/^@/, '').trim();
      if (name.length < 2) return json(res, 400, { error: 'Укажите ваше имя' });
      if (!phone) return json(res, 400, { error: 'Укажите номер телефона в формате +7 (999) 000-00-00' });
      const d = db();
      let u = d.users.find((x) => x.phone === phone && !x.isAdmin);
      const isNew = !u;
      if (!u) {
        if (d.users.some((x) => x.phone === phone && x.isAdmin)) {
          return json(res, 409, { error: 'Для аккаунта администратора используйте вход по паролю' });
        }
        const ts = Date.now();
        u = {
          id: require('./db').id('u_'),
          name,
          phone,
          password: S.hashPassword(crypto.randomBytes(20).toString('hex')),
          city,
          gender,
          about: '',
          avatar: null,
          ratingSum: 0,
          ratingCount: 0,
          createdAt: ts,
          updatedAt: ts,
          lastLoginAt: ts,
          verified: true,
          isSeed: false,
          isRealRegistration: true,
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
          u.cabinetSavedAt = Date.now();
          if (name) u.name = name;
          if (city) u.city = city;
        }
        if (b.gender && ['auto', 'female', 'male', 'other'].includes(b.gender)) u.gender = b.gender;
        if (provider === 'telegram' && telegramUsername) u.telegramUsername = telegramUsername;
        u.verified = true;
        u.lastLoginAt = Date.now();
        u.updatedAt = Date.now();
      }
      const sid = S.login(u);
      save();
      notifyAdminsUserActivity(u, isNew ? 'register' : 'cabinet');
      res.setHeader('Set-Cookie', `sid=${sid}; Path=/; HttpOnly; SameSite=Lax; Max-Age=2592000`);
      return json(res, 200, { user: S.publicUser(u) });
    }

    /* 1. Старт реальной авторизации через Telegram (oauth.telegram.org/auth) */
    if (a1 === 'telegram' && a2 === 'start' && method === 'GET') {
      if (!tgBotId) {
        res.writeHead(302, { Location: '/auth?oauth_setup=telegram' });
        return res.end();
      }
      const params = new URLSearchParams({
        bot_id: tgBotId,
        origin: baseUrl,
        embed: '0',
        request_access: 'write',
        return_to: tgRedirectUri,
      });
      res.writeHead(302, { Location: `https://oauth.telegram.org/auth?${params.toString()}` });
      return res.end();
    }

    /* 2. Callback от Telegram Login Widget (GET /api/auth/telegram/callback?id=...&hash=...) */
    if (a1 === 'telegram' && a2 === 'callback' && method === 'GET') {
      if (!tgBotToken) {
        res.writeHead(302, { Location: '/auth?oauth_setup=telegram' });
        return res.end();
      }
      const payload = Object.fromEntries(query.entries());
      if (!verifyTelegramLoginPayload(payload, tgBotToken)) {
        res.writeHead(302, { Location: `/auth?auth_error=${encodeURIComponent('Подпись данных Telegram не прошла криптографическую проверку HMAC-SHA-256')}` });
        return res.end();
      }
      try {
        signInTelegramProfile(payload);
        res.writeHead(302, { Location: '/?auth_ok=telegram' });
        return res.end();
      } catch (err) {
        res.writeHead(302, { Location: `/auth?auth_error=${encodeURIComponent(err.message || 'Ошибка входа через Telegram')}` });
        return res.end();
      }
    }

    /* 3. Проверка криптографической подписи Telegram (#tgAuthResult от oauth.telegram.org или Telegram Mini App initData) */
    if (a1 === 'telegram' && a2 === 'verify' && method === 'POST') {
      const b = await readBody(req);
      if (!tgBotToken) {
        return json(res, 400, { error: 'На сервере не задан TG_BOT_TOKEN в .env для проверки подписи Telegram' });
      }
      let tgProfile = null;
      if (b.initData) {
        tgProfile = verifyTelegramWebAppInitData(b.initData, tgBotToken);
        if (!tgProfile) return json(res, 401, { error: 'Подпись Telegram Mini App недействительна' });
      } else if (b.authData && typeof b.authData === 'object') {
        if (!verifyTelegramLoginPayload(b.authData, tgBotToken)) {
          return json(res, 401, { error: 'Подпись Telegram Login не прошла проверку HMAC-SHA-256' });
        }
        tgProfile = b.authData;
      } else {
        return json(res, 400, { error: 'Не переданы данные авторизации Telegram' });
      }
      const u = signInTelegramProfile(tgProfile);
      return json(res, 200, { user: S.publicUser(u) });
    }

    /* 4. Старт реальной OAuth 2.0 + PKCE авторизации Яндекс ID */
    if (a1 === 'yandex' && a2 === 'start' && method === 'GET') {
      if (!yandexClientId || !yandexClientSecret) {
        res.writeHead(302, { Location: '/auth?oauth_setup=yandex' });
        return res.end();
      }
      const state = crypto.randomBytes(24).toString('hex');
      const codeVerifier = crypto.randomBytes(32).toString('base64url');
      const codeChallenge = crypto.createHash('sha256').update(codeVerifier).digest('base64url');
      oidcSessions.set(state, {
        provider: 'yandex',
        codeVerifier,
        returnTo: query.get('return_to') || '/',
        createdAt: Date.now(),
      });
      const params = new URLSearchParams({
        response_type: 'code',
        client_id: yandexClientId,
        redirect_uri: yandexRedirectUri,
        state,
        code_challenge: codeChallenge,
        code_challenge_method: 'S256',
      });
      if (query.get('login_hint')) params.set('login_hint', query.get('login_hint'));
      res.writeHead(302, { Location: `https://oauth.yandex.ru/authorize?${params.toString()}` });
      return res.end();
    }

    /* 5. Callback от Яндекс ID: обмен code -> access_token -> login.yandex.ru/info -> вход */
    if (a1 === 'yandex' && a2 === 'callback' && method === 'GET') {
      const errCode = query.get('error');
      if (errCode) {
        const desc = query.get('error_description') || errCode;
        res.writeHead(302, { Location: `/auth?auth_error=${encodeURIComponent('Яндекс ID: ' + desc)}` });
        return res.end();
      }
      const code = query.get('code') || '';
      const state = query.get('state') || '';
      const sess = oidcSessions.get(state);
      oidcSessions.delete(state);
      if (!code || !sess || sess.provider !== 'yandex' || Date.now() - sess.createdAt > 10 * 60 * 1000) {
        res.writeHead(302, { Location: `/auth?auth_error=${encodeURIComponent('Сессия авторизации Яндекс ID истекла, попробуйте снова')}` });
        return res.end();
      }
      try {
        const formBody = new URLSearchParams({
          grant_type: 'authorization_code',
          code,
          client_id: yandexClientId,
          client_secret: yandexClientSecret,
          code_verifier: sess.codeVerifier,
        }).toString();
        const tokRes = await httpsJsonRequest(
          'https://oauth.yandex.ru/token',
          {
            method: 'POST',
            headers: {
              Accept: 'application/json',
              'Content-Type': 'application/x-www-form-urlencoded',
            },
          },
          formBody
        );
        if (tokRes.status < 200 || tokRes.status >= 300 || !tokRes.data || !tokRes.data.access_token) {
          throw new Error((tokRes.data && (tokRes.data.error_description || tokRes.data.error)) || 'Ошибка получения токена Яндекс ID');
        }
        const infoRes = await httpsJsonRequest('https://login.yandex.ru/info?format=json', {
          method: 'GET',
          headers: {
            Accept: 'application/json',
            Authorization: `OAuth ${tokRes.data.access_token}`,
          },
        });
        if (!infoRes.data || !infoRes.data.id) {
          throw new Error('Не удалось получить профиль пользователя из Яндекс ID');
        }
        const info = infoRes.data;
        const yandexId = String(info.id);
        const normPhone = S.normalizePhone(info.default_phone && info.default_phone.number);
        const fullName = [info.first_name, info.last_name].filter(Boolean).join(' ').trim()
          || info.real_name || info.display_name || info.login || 'Пользователь Яндекс ID';

        const d = db();
        let u = d.users.find(x => x.yandexId === yandexId || (normPhone && x.phone === normPhone));
        const isNew = !u;
        if (!u) {
          const ts = Date.now();
          u = {
            id: require('./db').id('u_'),
            name: fullName,
            phone: normPhone || ('+7000' + String(ts).slice(-7)),
            password: S.hashPassword(crypto.randomBytes(24).toString('hex')),
            city: 'Москва',
            about: '',
            avatar: info.default_avatar_id && !info.is_avatar_empty
              ? `https://avatars.yandex.net/get-yapic/${info.default_avatar_id}/islands-200`
              : null,
            ratingSum: 0,
            ratingCount: 0,
            createdAt: ts,
            updatedAt: ts,
            lastLoginAt: ts,
            verified: Boolean(normPhone),
            isSeed: false,
            isRealRegistration: true,
            yandexId,
            authProvider: 'yandex',
          };
          d.users.push(u);
        } else {
          u.yandexId = yandexId;
          if (normPhone) u.verified = true;
          u.lastLoginAt = Date.now();
          u.updatedAt = Date.now();
          if (!u.authProvider || u.authProvider === 'phone') u.authProvider = 'yandex';
        }
        const sid = S.login(u);
        save();
        notifyAdminsUserActivity(u, isNew ? 'register' : 'login');
        res.setHeader('Set-Cookie', `sid=${sid}; Path=/; HttpOnly; SameSite=Lax; Max-Age=2592000`);
        res.writeHead(302, { Location: '/?auth_ok=yandex' });
        return res.end();
      } catch (err) {
        res.writeHead(302, { Location: `/auth?auth_error=${encodeURIComponent(err.message || 'Ошибка входа через Яндекс ID')}` });
        return res.end();
      }
    }

    /* 6. Проверка реального OAuth-токена Яндекс ID (когда токен получен через браузерный редирект) */
    if (a1 === 'yandex' && a2 === 'token' && method === 'POST') {
      const b = await readBody(req);
      const accessToken = String(b.accessToken || '').trim();
      if (!accessToken) return json(res, 400, { error: 'Не передан токен Яндекс ID' });
      const infoRes = await httpsJsonRequest('https://login.yandex.ru/info?format=json', {
        method: 'GET',
        headers: { Accept: 'application/json', Authorization: `OAuth ${accessToken}` },
      });
      if (infoRes.status !== 200 || !infoRes.data || !infoRes.data.id) {
        return json(res, 401, { error: 'Токен Яндекс ID недействителен или устарел' });
      }
      const info = infoRes.data;
      const yandexId = String(info.id);
      const normPhone = S.normalizePhone(info.default_phone && info.default_phone.number);
      const fullName = [info.first_name, info.last_name].filter(Boolean).join(' ').trim()
        || info.real_name || info.display_name || info.login || 'Пользователь Яндекс ID';
      const d = db();
      let u = d.users.find(x => x.yandexId === yandexId || (normPhone && x.phone === normPhone));
      const isNew = !u;
      if (!u) {
        const ts = Date.now();
        u = {
          id: require('./db').id('u_'),
          name: fullName,
          phone: normPhone || ('+7000' + String(ts).slice(-7)),
          password: S.hashPassword(crypto.randomBytes(24).toString('hex')),
          city: 'Москва',
          about: '',
          avatar: info.default_avatar_id && !info.is_avatar_empty
            ? `https://avatars.yandex.net/get-yapic/${info.default_avatar_id}/islands-200`
            : null,
          ratingSum: 0,
          ratingCount: 0,
          createdAt: ts,
          updatedAt: ts,
          lastLoginAt: ts,
          verified: Boolean(normPhone),
          isSeed: false,
          isRealRegistration: true,
          yandexId,
          authProvider: 'yandex',
        };
        d.users.push(u);
      } else {
        u.yandexId = yandexId;
        if (normPhone) u.verified = true;
        u.lastLoginAt = Date.now();
        u.updatedAt = Date.now();
      }
      const sid = S.login(u);
      save();
      notifyAdminsUserActivity(u, isNew ? 'register' : 'login');
      res.setHeader('Set-Cookie', `sid=${sid}; Path=/; HttpOnly; SameSite=Lax; Max-Age=2592000`);
      return json(res, 200, { user: S.publicUser(u) });
    }

    if (a1 === 'register' && method === 'POST') {
      const b = await readBody(req);
      const name = String(b.name || '').trim();
      const phone = S.normalizePhone(b.phone);
      const password = String(b.password || '');
      if (name.length < 2) return json(res, 400, { error: 'Укажите имя' });
      if (!phone) return json(res, 400, { error: 'Телефон в формате +7 999 000-00-00' });
      if (password.length < 6) return json(res, 400, { error: 'Пароль не короче 6 символов' });
      const d = db();
      if (d.users.some(u => u.phone === phone)) return json(res, 409, { error: 'Такой номер уже зарегистрирован' });
      const ts = Date.now();
      const gender = ['auto', 'female', 'male', 'other'].includes(b.gender) ? b.gender : 'auto';
      const u = {
        id: require('./db').id('u_'), name, phone,
        password: S.hashPassword(password),
        city: String(b.city || '').trim() || 'Москва', gender, about: '', avatar: null,
        ratingSum: 0, ratingCount: 0, createdAt: ts, updatedAt: ts, lastLoginAt: ts,
        verified: false,
        isSeed: false,
        isRealRegistration: true,
        authProvider: 'phone',
      };
      d.users.push(u);
      const token = S.login(u);
      save();
      notifyAdminsUserActivity(u, 'register');
      res.setHeader('Set-Cookie', `sid=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=2592000`);
      return json(res, 201, { user: S.publicUser(u) });
    }
    if (a1 === 'login' && method === 'POST') {
      const b = await readBody(req);
      const phone = S.normalizePhone(b.phone);
      const d = db();
      const u = d.users.find(x => x.phone === phone);
      if (!u || !S.checkPassword(b.password, u.password)) return json(res, 401, { error: 'Неверный телефон или пароль' });
      u.lastLoginAt = Date.now();
      const token = S.login(u);
      save();
      if (!u.isAdmin && (!u.isSeed || u.hasSavedCabinet)) notifyAdminsUserActivity(u, 'login');
      res.setHeader('Set-Cookie', `sid=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=2592000`);
      return json(res, 200, { user: S.publicUser(u) });
    }
    if (a1 === 'logout' && method === 'POST') {
      const token = cookies(req).sid;
      if (token) delete db().sessions[token];
      save();
      res.setHeader('Set-Cookie', 'sid=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0');
      return json(res, 200, { ok: true });
    }

    /* --- бесплатное подтверждение номера через Telegram-бота (request_contact) --- */
    if (a1 === 'tg-start' && method === 'POST') {
      const botToken = process.env.TG_BOT_TOKEN || '';
      const botUser = (process.env.TG_BOT_USERNAME || '').replace(/^@/, '');
      const token = crypto.randomBytes(16).toString('hex');
      tgSessions.set(token, { status: 'pending', createdAt: Date.now() });
      const configured = Boolean(botToken && botUser);
      return json(res, 200, {
        token,
        configured,
        botUrl: configured ? `https://t.me/${botUser}?start=auth_${token}` : null,
      });
    }
    if (a1 === 'tg-status' && method === 'GET') {
      const token = url.searchParams.get('token') || '';
      const s = tgSessions.get(token);
      if (!s || Date.now() - s.createdAt > 10 * 60 * 1000) {
        tgSessions.delete(token);
        return json(res, 200, { status: 'expired' });
      }
      return json(res, 200, { status: s.status, phone: s.phone || null, name: s.name || null });
    }
    if (a1 === 'tg-webhook' && method === 'POST') {
      const botToken = process.env.TG_BOT_TOKEN || '';
      if (!botToken) return json(res, 200, { ok: true });
      const update = await readBody(req).catch(() => ({}));
      const msg = update && update.message;
      if (msg && msg.chat && msg.chat.id) {
        const chatId = msg.chat.id;
        const text = String(msg.text || '').trim();
        if (text.startsWith('/start auth_')) {
          const token = text.slice('/start auth_'.length).trim();
          const s = tgSessions.get(token);
          if (s && s.status === 'pending') {
            tgChatToToken.set(chatId, token);
            await tgApi(botToken, 'sendMessage', {
              chat_id: chatId,
              text: 'Нажмите кнопку ниже, чтобы подтвердить ваш номер телефона для входа в CoffeeIT (бесплатно):',
              reply_markup: {
                keyboard: [[{ text: '📱 Поделиться номером', request_contact: true }]],
                resize_keyboard: true,
                one_time_keyboard: true,
              },
            });
          } else {
            await tgApi(botToken, 'sendMessage', {
              chat_id: chatId,
              text: 'Ссылка для входа устарела. Начните вход заново на сайте CoffeeIT.',
            });
          }
        } else if (msg.contact && msg.from && msg.contact.user_id === msg.from.id) {
          const token = tgChatToToken.get(chatId);
          const s = token && tgSessions.get(token);
          if (s && s.status === 'pending') {
            const phone = S.normalizePhone(msg.contact.phone_number);
            const name = [msg.contact.first_name, msg.contact.last_name].filter(Boolean).join(' ').trim() || 'Пользователь Telegram';
            if (phone) {
              s.status = 'verified';
              s.phone = phone;
              s.name = name;
              tgChatToToken.delete(chatId);
              await tgApi(botToken, 'sendMessage', {
                chat_id: chatId,
                text: '✅ Номер подтверждён! Вернитесь на сайт CoffeeIT, чтобы завершить вход.',
                reply_markup: { remove_keyboard: true },
              });
            }
          }
        }
      }
      return json(res, 200, { ok: true });
    }
    if (a1 === 'tg-complete' && method === 'POST') {
      const b = await readBody(req);
      const token = String(b.token || '');
      const s = tgSessions.get(token);
      if (!s || s.status !== 'verified' || !s.phone) {
        return json(res, 400, { error: 'Номер ещё не подтверждён в Telegram' });
      }
      tgSessions.delete(token);
      const d = db();
      let u = d.users.find(x => x.phone === s.phone);
      if (!u) {
        u = {
          id: require('./db').id('u_'),
          name: String(b.name || s.name || 'Пользователь').trim().slice(0, 60),
          phone: s.phone,
          city: String(b.city || 'Москва').trim().slice(0, 60),
          password: S.hashPassword(crypto.randomBytes(16).toString('hex')),
          avatar: null,
          about: '',
          ratingSum: 0,
          ratingCount: 0,
          createdAt: Date.now(),
          verified: true,
        };
        d.users.push(u);
      } else {
        u.verified = true;
      }
      const sid = S.login(u);
      save();
      res.setHeader('Set-Cookie', `sid=${sid}; Path=/; HttpOnly; SameSite=Lax; Max-Age=2592000`);
      return json(res, 200, { user: S.publicUser(u) });
    }
  }

  /* --- платное продвижение в ТОП (100 ₽ — реальная оплата через ЮKassa: СБП / карта) --- */
  if (resource === 'promo') {
    const shopId = process.env.YOOKASSA_SHOP_ID || '';
    const secretKey = process.env.YOOKASSA_SECRET_KEY || '';
    const ykAuth = shopId && secretKey ? 'Basic ' + Buffer.from(`${shopId}:${secretKey}`).toString('base64') : '';

    if (a1 === 'create' && method === 'POST') {
      needUser();
      const b = await readBody(req);
      const adId = b.adId ? String(b.adId) : null;
      const adTitle = String(b.adTitle || 'Объявление').trim().slice(0, 120);
      const payMethod = b.method === 'card' ? 'bank_card' : 'sbp';
      const tier = ['start', 'turbo', 'vip', 'pro'].includes(b.tier) ? b.tier : 'turbo';
      const tierPrices = { start: 100, turbo: 249, vip: 490, pro: 1490 };
      const tierDays = { start: 3, turbo: 7, vip: 14, pro: 30 };
      const rub = tierPrices[tier] || 249;
      if (!ykAuth) {
        return json(res, 503, {
          error: 'Платёжный шлюз СБП (ЮKassa) не настроен на сервере. Задайте YOOKASSA_SHOP_ID и YOOKASSA_SECRET_KEY.',
          configured: false,
        });
      }
      const proto = req.headers['x-forwarded-proto'] || 'https';
      const host = req.headers['x-forwarded-host'] || req.headers.host;
      const idempotenceKey = crypto.randomUUID ? crypto.randomUUID() : crypto.randomBytes(16).toString('hex');
      const ykRes = await fetch('https://api.yookassa.ru/v3/payments', {
        method: 'POST',
        headers: {
          'Authorization': ykAuth,
          'Idempotence-Key': idempotenceKey,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          amount: { value: `${rub}.00`, currency: 'RUB' },
          capture: true,
          payment_method_data: { type: payMethod },
          confirmation: {
            type: 'redirect',
            return_url: `${proto}://${host}/me?promo_check=${encodeURIComponent(idempotenceKey)}`,
          },
          description: tier === 'pro'
            ? `Подписка PRO-Магазин CoffeeIT (30 дней)`
            : `Продвижение CoffeeIT (${tier.toUpperCase()}, ${tierDays[tier]} дн.): ${adTitle}`,
          metadata: { userId: user.id, adId: adId || '', adTitle, tier, orderKey: idempotenceKey },
        }),
      });
      const ykData = await ykRes.json().catch(() => ({}));
      if (!ykRes.ok || !ykData.id) {
        return json(res, 502, { error: ykData.description || 'Ошибка создания платежа в ЮKassa' });
      }
      const d = db();
      if (!Array.isArray(d.promos)) d.promos = [];
      d.promos.unshift({
        id: ykData.id,
        orderKey: idempotenceKey,
        userId: user.id,
        adId,
        adTitle,
        tier,
        method: payMethod === 'bank_card' ? 'card' : 'sbp',
        amount: rub,
        status: 'pending',
        createdAt: Date.now(),
      });
      save();
      return json(res, 200, {
        configured: true,
        paymentId: ykData.id,
        confirmationUrl: ykData.confirmation && ykData.confirmation.confirmation_url,
      });
    }

    if (a1 === 'webhook' && method === 'POST') {
      const event = await readBody(req).catch(() => ({}));
      const obj = event && event.object;
      if (ykAuth && obj && obj.id) {
        // Проверяем статус платежа напрямую в ЮKassa (защита от поддельных вебхуков)
        const checkRes = await fetch(`https://api.yookassa.ru/v3/payments/${encodeURIComponent(obj.id)}`, {
          headers: { 'Authorization': ykAuth },
        });
        const payment = await checkRes.json().catch(() => ({}));
        if (payment && payment.status === 'succeeded') {
          const d = db();
          if (!Array.isArray(d.promos)) d.promos = [];
          const order = d.promos.find(p => p.id === payment.id);
          if (order) {
            order.status = 'paid';
            order.paidAt = Date.now();
            order.promotedUntil = Date.now() + 7 * 24 * 60 * 60 * 1000;
          }
          if (order && order.adId) {
            const ad = d.ads.find(a => a.id === order.adId);
            if (ad) ad.promotedUntil = order.promotedUntil;
          }
          save();
          if (order && order.userId) {
            pushNotify([order.userId], {
              category: 'reviews',
              type: 'promo_paid',
              title: 'Продвижение активировано',
              body: order.tier === 'pro' ? 'Подписка PRO Бизнес успешно подключена' : `Объявление «${order.adTitle}» поднято в выдаче`,
              url: order.adId ? `/ad/${order.adId}` : '/me?tab=promos',
              tag: `promo-${order.id}`,
            });
          }
        }
      }
      return json(res, 200, { ok: true });
    }

    if (a1 === 'my' && method === 'GET') {
      needUser();
      const d = db();
      const list = Array.isArray(d.promos) ? d.promos.filter(p => p.userId === user.id) : [];
      return json(res, 200, { items: list });
    }
  }

  /* --- профиль --- */
  if (resource === 'me') {
    if (method === 'GET') {
      if (!user) return json(res, 200, { user: null });
      const d = db();
      const searchSubs = (d.searchSubscriptions || []).filter(s => s.userId === user.id);
      const sellerSubs = (d.sellerSubscriptions || []).filter(s => s.userId === user.id);
      return json(res, 200, {
        user: S.publicUser(user),
        followedSellerIds: sellerSubs.map(s => s.sellerId),
        searchSubSignatures: searchSubs.map(s => s.signature),
        counts: {
          ads: d.ads.filter(x => x.ownerId === user.id && x.status === 'active').length,
          chats: d.chats.filter(c => c.buyerId === user.id || c.sellerId === user.id).length,
          favorites: d.favorites.filter(f => f.userId === user.id).length,
          deals: d.deals.filter(x => (x.fromId === user.id || x.toId === user.id) && !['done', 'canceled', 'declined'].includes(x.status)).length,
          promos: Array.isArray(d.promos) ? d.promos.filter(p => p.userId === user.id && p.status === 'paid').length : 0,
          notifications: unreadNotificationsCount(user.id),
          subscriptions: searchSubs.length + sellerSubs.length,
        },
      });
    }
    if (method === 'PATCH') {
      needUser();
      const b = await readBody(req);
      if (b.name != null) {
        const name = String(b.name).trim();
        if (name.length < 2) return json(res, 400, { error: 'Слишком короткое имя' });
        user.name = name;
      }
      if (b.city != null) user.city = String(b.city).slice(0, 80);
      if (b.about != null) user.about = String(b.about).slice(0, 500);
      if (b.gender != null && ['auto', 'female', 'male', 'other'].includes(b.gender)) {
        user.gender = b.gender;
      }
      if (b.sellerType != null && ['private', 'self_employed', 'company'].includes(b.sellerType)) {
        user.sellerType = b.sellerType;
      }
      if (b.inn != null) user.inn = String(b.inn).replace(/\D/g, '').slice(0, 12);
      if (b.innVerified != null) {
        user.innVerified = !!b.innVerified;
        if (user.innVerified) user.verified = true;
      }
      if (b.isPro != null) user.isPro = !!b.isPro;
      if (b.shopName != null) user.shopName = String(b.shopName).trim().slice(0, 80);
      if (b.shopHours != null) user.shopHours = String(b.shopHours).trim().slice(0, 80);
      if (b.pushPrefs && typeof b.pushPrefs === 'object') {
        user.pushPrefs = Object.assign({}, S.DEFAULT_PUSH_PREFS, user.pushPrefs || {});
        for (const k of Object.keys(S.DEFAULT_PUSH_PREFS)) {
          if (b.pushPrefs[k] !== undefined) user.pushPrefs[k] = Boolean(b.pushPrefs[k]);
        }
      }
      if (b.phone != null) {
        const phone = S.normalizePhone(b.phone);
        if (!phone) return json(res, 400, { error: 'Некорректный телефон' });
        if (db().users.some(u => u.phone === phone && u.id !== user.id)) return json(res, 409, { error: 'Телефон занят' });
        user.phone = phone;
      }
      const ts = Date.now();
      user.updatedAt = ts;
      user.cabinetSavedAt = ts;
      if (!user.isAdmin) user.hasSavedCabinet = true;
      save();
      if (!user.isAdmin) notifyAdminsUserActivity(user, 'cabinet');
      return json(res, 200, { user: S.publicUser(user) });
    }
  }

  /* --- уведомления и Web Push --- */
  if (resource === 'notifications') {
    needUser();
    const d = db();
    if (!a1 && method === 'GET') {
      const items = (d.notifications || []).filter(n => n.userId === user.id);
      const searchSubs = (d.searchSubscriptions || []).filter(s => s.userId === user.id);
      const sellerSubs = (d.sellerSubscriptions || [])
        .filter(s => s.userId === user.id)
        .map((s) => {
          const seller = d.users.find(u => u.id === s.sellerId);
          return seller ? { id: s.id, sellerId: s.sellerId, createdAt: s.createdAt, seller: S.publicUser(seller) } : null;
        })
        .filter(Boolean);
      return json(res, 200, {
        items,
        unreadCount: items.filter(n => !n.read).length,
        vapidPublicKey: (d.meta && d.meta.vapid && d.meta.vapid.publicKey) || '',
        searchSubscriptions: searchSubs,
        sellerSubscriptions: sellerSubs,
        pushPrefs: Object.assign({}, S.DEFAULT_PUSH_PREFS, user.pushPrefs || {}),
      });
    }
    if (a1 === 'read' && method === 'POST') {
      const b = await readBody(req);
      let changed = false;
      for (const n of (d.notifications || [])) {
        if (n.userId !== user.id) continue;
        if (b.all || (b.id && n.id === b.id)) {
          if (!n.read) { n.read = true; changed = true; }
        }
      }
      if (changed) save();
      return json(res, 200, { unreadCount: unreadNotificationsCount(user.id) });
    }
    if (!a1 && method === 'DELETE') {
      d.notifications = (d.notifications || []).filter(n => n.userId !== user.id);
      save();
      return json(res, 200, { ok: true, unreadCount: 0 });
    }
    if ((a1 === 'prefs' || a1 === 'preferences') && method === 'POST') {
      const b = await readBody(req);
      const src = (b && typeof b.pushPrefs === 'object' && b.pushPrefs) ? b.pushPrefs : (b || {});
      user.pushPrefs = Object.assign({}, S.DEFAULT_PUSH_PREFS, user.pushPrefs || {});
      for (const k of Object.keys(S.DEFAULT_PUSH_PREFS)) {
        if (src[k] !== undefined) user.pushPrefs[k] = Boolean(src[k]);
      }
      save();
      return json(res, 200, { pushPrefs: user.pushPrefs });
    }
    if (a1 === 'push-subscribe' && method === 'POST') {
      const b = await readBody(req);
      const sub = b && b.subscription;
      if (!sub || !sub.endpoint) return json(res, 400, { error: 'Некорректная Push-подписка браузера' });
      d.pushSubscriptions = (d.pushSubscriptions || []).filter(s => !(s.userId === user.id && s.endpoint === sub.endpoint));
      d.pushSubscriptions.push({
        id: require('./db').id('ps_'),
        userId: user.id,
        endpoint: String(sub.endpoint),
        keys: sub.keys || {},
        userAgent: String(req.headers['user-agent'] || '').slice(0, 160),
        createdAt: Date.now(),
      });
      save();
      return json(res, 200, { ok: true });
    }
    if (a1 === 'test' && method === 'POST') {
      const [item] = pushNotify([user.id], {
        category: 'messages',
        type: 'test_push',
        title: 'Push-уведомления CoffeeIT активны',
        body: 'Вы будете мгновенно получать сообщения, новые объявления по подпискам и снижение цен в избранном.',
        url: '/',
        tag: 'coffeeit-test-push',
        force: true,
      });
      return json(res, 200, { ok: true, notification: item, unreadCount: unreadNotificationsCount(user.id) });
    }
  }

  /* --- подписки на сохранённый поиск --- */
  if (resource === 'search-subscriptions') {
    needUser();
    const d = db();
    if (!Array.isArray(d.searchSubscriptions)) d.searchSubscriptions = [];
    if (!a1 && method === 'GET') {
      const items = d.searchSubscriptions.filter(s => s.userId === user.id);
      return json(res, 200, { items });
    }
    if (!a1 && method === 'POST') {
      const b = await readBody(req);
      const filters = S.normalizeSearchFilters(b.filters || b);
      const sig = S.searchFiltersSignature(filters);
      const existingIdx = d.searchSubscriptions.findIndex(s => s.userId === user.id && s.signature === sig);
      if (existingIdx >= 0) {
        d.searchSubscriptions.splice(existingIdx, 1);
        save();
        return json(res, 200, {
          subscribed: false,
          signature: sig,
          items: d.searchSubscriptions.filter(s => s.userId === user.id),
        });
      }
      const queryParams = new URLSearchParams();
      Object.entries(filters).forEach(([k, v]) => { if (v) queryParams.set(k, String(v)); });
      const urlStr = '/' + (queryParams.toString() ? '?' + queryParams.toString() : '');
      const subItem = {
        id: require('./db').id('ss_'),
        userId: user.id,
        title: S.buildSearchSubTitle(filters),
        filters,
        signature: sig,
        url: urlStr,
        createdAt: Date.now(),
      };
      d.searchSubscriptions.unshift(subItem);
      save();
      return json(res, 201, {
        subscribed: true,
        subscription: subItem,
        signature: sig,
        items: d.searchSubscriptions.filter(s => s.userId === user.id),
      });
    }
    if (a1 && method === 'DELETE') {
      d.searchSubscriptions = d.searchSubscriptions.filter(s => !(s.id === a1 && s.userId === user.id));
      save();
      return json(res, 200, { ok: true, items: d.searchSubscriptions.filter(s => s.userId === user.id) });
    }
  }

  /* --- пользователи и подписка на продавца --- */
  if (resource === 'users' && a1) {
    const d = db();
    const u = d.users.find(x => x.id === a1);
    if (!u) return json(res, 404, { error: 'Пользователь не найден' });
    if (!Array.isArray(d.sellerSubscriptions)) d.sellerSubscriptions = [];

    if (!a2 && method === 'GET') {
      const ads = d.ads.filter(x => x.ownerId === u.id && x.status === 'active');
      const subscribersCount = d.sellerSubscriptions.filter(s => s.sellerId === u.id).length;
      const subscribed = !!(user && d.sellerSubscriptions.some(s => s.userId === user.id && s.sellerId === u.id));
      return json(res, 200, {
        user: Object.assign(S.publicUser(u), { subscribersCount, subscribed }),
        subscribed,
        subscribersCount,
        ads: ads.map(x => S.adView(x, user && user.id)),
        reviewsList: d.reviews.filter(r => r.toId === u.id).slice(-20).reverse().map(r => ({
          ...r, author: S.publicUser(d.users.find(x => x.id === r.fromId)),
        })),
      });
    }

    if (a2 === 'subscribe' && method === 'POST') {
      needUser();
      if (u.id === user.id) return json(res, 400, { error: 'Нельзя подписаться на собственный профиль' });
      const idx = d.sellerSubscriptions.findIndex(s => s.userId === user.id && s.sellerId === u.id);
      const subscribed = idx < 0;
      if (idx >= 0) d.sellerSubscriptions.splice(idx, 1);
      else d.sellerSubscriptions.unshift({ id: require('./db').id('sub_'), userId: user.id, sellerId: u.id, createdAt: Date.now() });
      save();
      const subscribersCount = d.sellerSubscriptions.filter(s => s.sellerId === u.id).length;
      return json(res, 200, { subscribed, subscribersCount });
    }
  }

  /* --- объявления --- */
  if (resource === 'ads') {
    if (!a1 && method === 'GET') return json(res, 200, S.searchAds(query, user && user.id));

    if (!a1 && method === 'POST') {
      needUser();
      const b = await readBody(req);
      const title = String(b.title || '').trim();
      const price = Math.round(Number(b.price));
      if (title.length < 5) return json(res, 400, { error: 'Заголовок не короче 5 символов' });
      if (!Number.isFinite(price) || price < 0) return json(res, 400, { error: 'Укажите цену числом' });
      if (!S.CATEGORIES.includes(b.category)) return json(res, 400, { error: 'Выберите категорию' });
      const photos = [];
      for (const raw of (Array.isArray(b.photos) ? b.photos.slice(0, 8) : [])) {
        const paths = S.existingPhotoPaths(raw);
        if (paths) { photos.push(...paths); continue; }
        const saved = S.saveDataUrl(raw);
        if (saved.error) return json(res, 400, { error: saved.error });
        photos.push(saved.url);
      }
      const ad = {
        id: require('./db').id('a_'),
        ownerId: user.id,
        title: title.slice(0, 120),
        description: String(b.description || '').slice(0, 5000),
        price, category: b.category,
        subcategory: String(b.subcategory || '').trim().slice(0, 80),
        condition: String(b.condition || 'Хорошее').slice(0, 40),
        city: String(b.city || user.city || 'Москва').slice(0, 80),
        metro: String(b.metro || '').slice(0, 80),
        photos,
        deals: {
          meeting: b.deals ? !!b.deals.meeting : true,
          delivery: b.deals ? !!b.deals.delivery : false,
          transfer: b.deals ? !!b.deals.transfer : false,
        },
        safeDeal: b.safeDeal != null ? !!b.safeDeal : !!(b.deals && b.deals.delivery),
        allowOffer: b.allowOffer !== false,
        deliveryServices: Array.isArray(b.deliveryServices) ? b.deliveryServices.slice(0, 6).map(String) : [],
        promoTier: ['start', 'turbo', 'vip'].includes(b.promoTier) ? b.promoTier : '',
        status: 'active', views: 0, createdAt: Date.now(), updatedAt: Date.now(),
      };
      db().ads.push(ad);
      save();
      dispatchAdPublishedNotifications(ad, user);
      return json(res, 201, { ad: S.adView(ad, user.id) });
    }

    if (a1 && !a2 && method === 'GET') {
      const ad = db().ads.find(x => x.id === a1);
      // своё снятое объявление автор должен видеть — иначе его нельзя вернуть в публикацию
      const mine = ad && user && ad.ownerId === user.id;
      // автор видит своё объявление в любом статусе, остальным снятое/проданное не отдаём
      if (!ad || (ad.status !== 'active' && !mine)) {
        return json(res, 404, { error: 'Объявление не найдено' });
      }
      ad.views = (ad.views || 0) + 1;
      if (!user || user.id !== ad.ownerId) save();
      const d = db();
      const similar = d.ads
        .filter(x => x.id !== ad.id && x.status === 'active' && x.category === ad.category)
        .sort((x, y) => Math.abs(x.price - ad.price) - Math.abs(y.price - ad.price))
        .slice(0, 4)
        .map(x => S.adView(x, user && user.id));
      return json(res, 200, { ad: S.adView(ad, user && user.id), similar });
    }

    if (a1 && !a2 && method === 'PATCH') {
      needUser();
      const d = db();
      const ad = d.ads.find(x => x.id === a1);
      if (!ad) return json(res, 404, { error: 'Объявление не найдено' });
      if (ad.ownerId !== user.id) return json(res, 403, { error: 'Это не ваше объявление' });
      const oldPrice = ad.price;
      const oldStatus = ad.status;
      const b = await readBody(req);
      if (b.title != null) ad.title = String(b.title).slice(0, 120);
      if (b.description != null) ad.description = String(b.description).slice(0, 5000);
      if (b.price != null) {
        const nextPrice = Math.round(Number(b.price));
        if (Number.isFinite(nextPrice) && nextPrice >= 0) {
          if (nextPrice < oldPrice) ad.prevPrice = oldPrice;
          else if (nextPrice > oldPrice) ad.prevPrice = null;
          ad.price = nextPrice;
        }
      }
      if (b.category != null && S.CATEGORIES.includes(b.category)) ad.category = b.category;
      if (b.subcategory != null) ad.subcategory = String(b.subcategory).trim().slice(0, 80);
      if (b.city != null) ad.city = String(b.city).slice(0, 80);
      if (b.metro != null) ad.metro = String(b.metro).slice(0, 80);
      if (b.condition != null) ad.condition = String(b.condition).slice(0, 40);
      if (b.status === 'archived' || b.status === 'active') {
        if (ad.status === 'sold' && b.status === 'active') {
          return json(res, 409, { error: 'Объявление уже продано — создайте новое' });
        }
        ad.status = b.status;
      }
      if (Array.isArray(b.photos)) {
        ad.photos = b.photos.slice(0, 8).flatMap((raw) => {
          const paths = S.existingPhotoPaths(raw);
          if (paths) return paths;
          const saved = S.saveDataUrl(raw);
          return saved.url ? [saved.url] : [];
        });
      }
      if (b.deals) ad.deals = { meeting: !!b.deals.meeting, delivery: !!b.deals.delivery, transfer: !!b.deals.transfer };
      if (b.safeDeal != null) ad.safeDeal = !!b.safeDeal;
      if (b.allowOffer != null) ad.allowOffer = !!b.allowOffer;
      if (Array.isArray(b.deliveryServices)) ad.deliveryServices = b.deliveryServices.slice(0, 6).map(String);
      if (b.promoTier != null && ['', 'start', 'turbo', 'vip'].includes(b.promoTier)) ad.promoTier = b.promoTier;
      ad.updatedAt = Date.now();
      save();

      // Push по сохранённым (избранным) объявлениям: снижение цены или смена статуса
      const favUserIds = d.favorites.filter(f => f.adId === ad.id && f.userId !== user.id).map(f => f.userId);
      if (favUserIds.length && ad.price !== oldPrice && ad.status === 'active') {
        if (ad.price < oldPrice) {
          pushNotify(favUserIds, {
            category: 'favoriteUpdates',
            type: 'favorite_price_drop',
            title: 'Снижена цена в избранном!',
            body: `${ad.title}: ${S.fmtRub(oldPrice)} → ${S.fmtRub(ad.price)} (−${S.fmtRub(oldPrice - ad.price)})`,
            url: `/ad/${ad.id}`,
            tag: `fav-price-${ad.id}`,
          });
        } else {
          pushNotify(favUserIds, {
            category: 'favoriteUpdates',
            type: 'favorite_price_change',
            title: 'Изменилась цена в избранном',
            body: `${ad.title}: новая цена ${S.fmtRub(ad.price)}`,
            url: `/ad/${ad.id}`,
            tag: `fav-price-${ad.id}`,
          });
        }
      }
      if (favUserIds.length && ad.status !== oldStatus) {
        pushNotify(favUserIds, {
          category: 'favoriteUpdates',
          type: 'favorite_status',
          title: ad.status === 'active' ? 'Товар из избранного снова в продаже' : 'Товар из избранного снят с продажи',
          body: `${ad.title} — ${S.fmtRub(ad.price)}`,
          url: `/ad/${ad.id}`,
          tag: `fav-status-${ad.id}`,
        });
      }
      if (oldStatus !== 'active' && ad.status === 'active') {
        dispatchAdPublishedNotifications(ad, user);
      }

      return json(res, 200, { ad: S.adView(ad, user.id) });
    }

    if (a1 && !a2 && method === 'DELETE') {
      needUser();
      const d = db();
      const ad = d.ads.find(x => x.id === a1);
      if (!ad) return json(res, 404, { error: 'Объявление не найдено' });
      if (ad.ownerId !== user.id) return json(res, 403, { error: 'Это не ваше объявление' });
      const wasActive = ad.status === 'active';
      ad.status = 'archived';
      ad.updatedAt = Date.now();
      save();
      if (wasActive) {
        const favUserIds = d.favorites.filter(f => f.adId === ad.id && f.userId !== user.id).map(f => f.userId);
        if (favUserIds.length) {
          pushNotify(favUserIds, {
            category: 'favoriteUpdates',
            type: 'favorite_status',
            title: 'Товар из избранного снят с продажи',
            body: `${ad.title} — ${S.fmtRub(ad.price)}`,
            url: `/ad/${ad.id}`,
            tag: `fav-status-${ad.id}`,
          });
        }
      }
      return json(res, 200, { ok: true, status: 'archived' });
    }

    if (a1 && a2 === 'favorite' && method === 'POST') {
      needUser();
      const d = db();
      const ad = d.ads.find(x => x.id === a1);
      if (!ad) return json(res, 404, { error: 'Объявление не найдено' });
      const idx = d.favorites.findIndex(f => f.userId === user.id && f.adId === a1);
      const added = idx < 0;
      if (idx >= 0) d.favorites.splice(idx, 1);
      else d.favorites.push({ userId: user.id, adId: a1, createdAt: Date.now() });
      save();
      if (added && ad.ownerId !== user.id) {
        pushNotify([ad.ownerId], {
          category: 'reviews',
          type: 'ad_favorited',
          title: 'Объявление добавили в избранное',
          body: `${user.name} сохранил(а) «${ad.title}» (${S.fmtRub(ad.price)})`,
          url: `/ad/${ad.id}`,
          tag: `ad-fav-${ad.id}-${user.id}`,
        });
      }
      return json(res, 200, { favorite: added });
    }
  }

  /* --- избранное --- */
  if (resource === 'favorites' && method === 'GET') {
    needUser();
    const d = db();
    const items = d.favorites
      .filter(f => f.userId === user.id)
      .sort((a, b) => b.createdAt - a.createdAt)
      .map(f => d.ads.find(a => a.id === f.adId))
      .filter(a => a && a.status !== 'deleted')
      .map(a => S.adView(a, user.id));
    return json(res, 200, { items });
  }

  /* --- чаты и сообщения --- */
  if (resource === 'chats') {
    if (!a1 && method === 'GET') {
      needUser();
      const d = db();
      const items = d.chats
        .filter(c => c.buyerId === user.id || c.sellerId === user.id)
        .map(c => S.chatView(c, user.id))
        .sort((a, b) => b.updatedAt - a.updatedAt);
      return json(res, 200, { items, unreadTotal: items.reduce((s, c) => s + c.unread, 0) });
    }

    if (!a1 && method === 'POST') {
      needUser();
      const b = await readBody(req);
      const ad = db().ads.find(x => x.id === b.adId);
      if (!ad) return json(res, 404, { error: 'Объявление не найдено' });
      if (ad.ownerId === user.id) return json(res, 400, { error: 'Это ваше объявление — вам напишут покупатели' });
      const chat = S.findOrCreateChat(ad, user.id);
      if (b.text) {
        const cleanText = String(b.text).slice(0, 4000);
        db().messages.push({
          id: require('./db').id('m_'), chatId: chat.id, fromId: user.id,
          text: cleanText, kind: 'text', createdAt: Date.now(), readBy: [user.id],
        });
        save();
        publish([ad.ownerId], 'message', { chatId: chat.id });
        pushNotify([ad.ownerId], {
          category: 'messages',
          type: 'message',
          title: `Сообщение от ${user.name}`,
          body: `${ad.title}: ${cleanText.slice(0, 110)}`,
          url: `/chats/${chat.id}`,
          tag: `chat-${chat.id}`,
        });
      }
      return json(res, 201, { chat: S.chatView(chat, user.id) });
    }

    if (a1 && a2 === 'messages' && method === 'GET') {
      needUser();
      const chat = db().chats.find(c => c.id === a1);
      if (!chat || !(chat.buyerId === user.id || chat.sellerId === user.id)) return json(res, 404, { error: 'Чат не найден' });
      const d = db();
      if (a2 === 'messages' && !a3) {
        const msgs = d.messages.filter(m => m.chatId === chat.id);
        msgs.forEach((m) => {
          m.readBy = m.readBy || [];
          if (!m.readBy.includes(user.id)) m.readBy.push(user.id);
          void m;
        });
        save();
        const peerId = chat.buyerId === user.id ? chat.sellerId : chat.buyerId;
        const deals = d.deals.filter(x => x.chatId === chat.id).map(x => S.dealView(x, user.id));
        return json(res, 200, {
          chat: S.chatView(chat, user.id),
          messages: msgs.map(m => ({
            id: m.id, fromId: m.fromId, text: m.text, kind: m.kind,
            dealId: m.dealId || null, createdAt: m.createdAt, mine: m.fromId === user.id,
          })),
          deals,
          peer: S.publicUser(d.users.find(u => u.id === peerId)),
        });
      }
    }

    if (a1 && a2 === 'messages' && method === 'POST') {
      needUser();
      const d = db();
      const chat = d.chats.find(c => c.id === a1);
      if (!chat || !(chat.buyerId === user.id || chat.sellerId === user.id)) return json(res, 404, { error: 'Чат не найден' });
      const b = await readBody(req);
      const text = String(b.text || '').trim();
      if (!text) return json(res, 400, { error: 'Пустое сообщение' });
      const msg = {
        id: require('./db').id('m_'), chatId: chat.id, fromId: user.id,
        text: text.slice(0, 4000), kind: 'text', createdAt: Date.now(), readBy: [user.id],
      };
      d.messages.push(msg);
      chat.updatedAt = msg.createdAt;
      save();
      const peerId = chat.buyerId === user.id ? chat.sellerId : chat.buyerId;
      const ad = d.ads.find(x => x.id === chat.adId);
      publish([peerId], 'message', { chatId: chat.id, messageId: msg.id });
      pushNotify([peerId], {
        category: 'messages',
        type: 'message',
        title: `Сообщение от ${user.name}`,
        body: `${ad ? ad.title + ': ' : ''}${msg.text.slice(0, 110)}`,
        url: `/chats/${chat.id}`,
        tag: `chat-${chat.id}`,
      });
      return json(res, 201, { message: { id: msg.id, fromId: msg.fromId, text: msg.text, kind: msg.kind, createdAt: msg.createdAt, mine: true } });
    }

    if (a1 && a2 === 'deals' && method === 'POST') {
      needUser();
      const chat = db().chats.find(c => c.id === a1);
      if (!chat || !(chat.buyerId === user.id || chat.sellerId === user.id)) return json(res, 404, { error: 'Чат не найден' });
      const b = await readBody(req);
      if (!S.DEAL_TYPES[b.type]) return json(res, 400, { error: 'Выберите способ сделки' });
      const ad = db().ads.find(x => x.id === chat.adId);
      const price = b.price != null && b.price !== '' ? Math.round(Number(b.price)) : (ad ? ad.price : null);
      const when = b.when ? Number(b.when) : null;
      const deal = {
        id: require('./db').id('d_'),
        adId: chat.adId, chatId: chat.id,
        fromId: user.id,
        toId: chat.buyerId === user.id ? chat.sellerId : chat.buyerId,
        type: b.type,
        place: String(b.place || '').slice(0, 200),
        when: Number.isFinite(when) ? when : null,
        price: Number.isFinite(price) ? price : null,
        comment: String(b.comment || '').slice(0, 1000),
        status: 'proposed', createdAt: Date.now(), updatedAt: Date.now(),
      };
      db().deals.push(deal);
      const label = S.DEAL_TYPES[deal.type];
      const text = `${label}: ${deal.place || 'место уточним в чате'}${deal.when ? ', ' + new Date(deal.when).toLocaleString('ru-RU', { day: '2-digit', month: 'long', hour: '2-digit', minute: '2-digit' }) : ''}`;
      const msg = {
        id: require('./db').id('m_'), chatId: chat.id, fromId: user.id,
        text, kind: 'deal', dealId: deal.id, createdAt: Date.now(), readBy: [user.id],
      };
      db().messages.push(msg);
      chat.updatedAt = msg.createdAt;
      save();
      publish([chat.buyerId, chat.sellerId], 'deal', { chatId: chat.id, dealId: deal.id });
      publish([chat.buyerId, chat.sellerId], 'message', { chatId: chat.id });
      pushNotify([deal.toId], {
        category: 'deals',
        type: 'deal_proposed',
        title: `Предложена сделка (${label})`,
        body: `${user.name}: ${ad ? ad.title : 'объявление'}${deal.price != null ? ' · ' + S.fmtRub(deal.price) : ''}`,
        url: '/deals',
        tag: `deal-${deal.id}`,
      });
      return json(res, 201, { deal: S.dealView(deal, user.id) });
    }
  }

  /* --- сделки --- */
  if (resource === 'deals') {
    if (!a1 && method === 'GET') {
      needUser();
      const items = db().deals
        .filter(x => x.fromId === user.id || x.toId === user.id)
        .sort((a, b) => b.updatedAt - a.updatedAt)
        .map(x => S.dealView(x, user.id));
      return json(res, 200, { items });
    }
    if (a1 && a2 === 'status' && method === 'POST') {
      needUser();
      const d = db();
      const deal = d.deals.find(x => x.id === a1);
      if (!deal) return json(res, 404, { error: 'Сделка не найдена' });
      if (deal.fromId !== user.id && deal.toId !== user.id) return json(res, 403, { error: 'Нет доступа' });
      const b = await readBody(req);
      const next = b.status;
      if (!['confirmed', 'declined', 'done', 'canceled'].includes(next)) return json(res, 400, { error: 'Недопустимый статус' });
      if (next === 'confirmed' && deal.toId !== user.id) return json(res, 403, { error: 'Подтвердить может только получатель предложения' });
      deal.status = next;
      deal.updatedAt = Date.now();
      const ad = d.ads.find(x => x.id === deal.adId);
      let becameSold = false;
      if (next === 'done') {
        if (ad && ad.status !== 'sold' && (ad.ownerId === deal.fromId || ad.ownerId === deal.toId)) {
          ad.status = 'sold';
          ad.updatedAt = Date.now();
          becameSold = true;
        }
      }
      const chat = d.chats.find(c => c.id === deal.chatId);
      if (chat) {
        const text = `Сделка ${S.DEAL_STATUS[next].toLowerCase()}`;
        d.messages.push({
          id: require('./db').id('m_'), chatId: chat.id, fromId: user.id,
          text, kind: 'deal', dealId: deal.id, createdAt: Date.now(), readBy: [user.id],
        });
        chat.updatedAt = Date.now();
      }
      save();
      publish([deal.fromId, deal.toId], 'deal', { dealId: deal.id, chatId: deal.chatId });
      publish([deal.fromId, deal.toId], 'message', { chatId: deal.chatId });

      const otherPartyId = deal.fromId === user.id ? deal.toId : deal.fromId;
      pushNotify([otherPartyId], {
        category: 'deals',
        type: 'deal_status',
        title: `Сделка ${S.DEAL_STATUS[next].toLowerCase()}`,
        body: `${ad ? ad.title : 'Объявление'} — статус обновил(а) ${user.name}`,
        url: '/deals',
        tag: `deal-${deal.id}`,
      });
      if (becameSold && ad) {
        const favOthers = d.favorites
          .filter(f => f.adId === ad.id && f.userId !== deal.fromId && f.userId !== deal.toId)
          .map(f => f.userId);
        if (favOthers.length) {
          pushNotify(favOthers, {
            category: 'favoriteUpdates',
            type: 'favorite_status',
            title: 'Товар из избранного продан',
            body: `${ad.title} — ${S.fmtRub(ad.price)}`,
            url: '/favorites',
            tag: `fav-sold-${ad.id}`,
          });
        }
      }
      return json(res, 200, { deal: S.dealView(deal, user.id) });
    }
  }

  /* --- отзывы --- */
  if (resource === 'reviews' && method === 'POST') {
    needUser();
    const b = await readBody(req);
    const target = db().users.find(u => u.id === b.toId);
    if (!target) return json(res, 404, { error: 'Пользователь не найден' });
    if (target.id === user.id) return json(res, 400, { error: 'Себя оценивать не нужно :)' });
    const rating = Math.max(1, Math.min(5, Number(b.rating) || 5));
    const review = {
      id: require('./db').id('r_'), fromId: user.id, toId: target.id,
      rating, text: String(b.text || '').slice(0, 800), createdAt: Date.now(),
    };
    db().reviews.push(review);
    target.ratingSum = (target.ratingSum || 0) + rating;
    target.ratingCount = (target.ratingCount || 0) + 1;
    save();
    pushNotify([target.id], {
      category: 'reviews',
      type: 'review_new',
      title: `Новый отзыв ★ ${rating} от ${user.name}`,
      body: review.text ? `«${review.text.slice(0, 110)}»` : `Покупатель оценил сделку на ${rating} из 5`,
      url: `/user/${target.id}`,
      tag: `rev-${review.id}`,
    });
    return json(res, 201, { review });
  }

  /* --- realtime --- */
  if (resource === 'events' && method === 'GET') {
    needUser();
    return openStream(req, res, user);
  }

  return json(res, 404, { error: 'Не найдено' });
}

/* ---------------- сервер ---------------- */

const server = http.createServer(async (req, res) => {
  const parsed = url.parse(req.url, true);
  const pathname = decodeURIComponent(parsed.pathname || '/');
  const searchParams = new URL(req.url, 'http://localhost').searchParams;
  const pathOnly = pathname.replace(/\/+$/, '') || '/';

  if (pathname.startsWith('/api/')) {
    try {
      return await api(req, res, pathOnly, searchParams);
    } catch (err) {
      const status = err.status || 500;
      if (status >= 500) console.error('[api]', pathname, err);
      if (!res.headersSent) json(res, status, { error: err.message || 'Внутренняя ошибка' });
      else res.end();
      return;
    }
  }

  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { 'Content-Type': 'text/plain; charset=utf-8' });
    return res.end('Метод не поддерживается');
  }

  // Загруженные пользователями фото
  if (pathname.startsWith('/uploads/')) {
    const name = path.basename(pathname);
    return serveFile(res, path.join(UPLOAD_DIR, name), 604800);
  }

  // Статика (в однофайловой сборке coffeeit-single.js отдаётся мгновенно из встроенной памяти)
  const rel = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
  if (global.__COFFEEIT_EMBEDDED_PUBLIC__) {
    const embMap = global.__COFFEEIT_EMBEDDED_PUBLIC__;
    let targetRel = embMap.has(rel) ? rel : (!path.extname(pathname) && embMap.has('index.html') ? 'index.html' : null);
    if (targetRel) {
      const buf = embMap.get(targetRel);
      const ext = path.extname(targetRel).toLowerCase();
      const maxAge = targetRel.startsWith('seed/') ? 86400 : 0;
      res.writeHead(200, {
        'Content-Type': MIME[ext] || 'application/octet-stream',
        'Cache-Control': maxAge ? `public, max-age=${maxAge}` : 'no-cache',
        'Content-Length': buf.length,
      });
      if (req.method === 'HEAD') return res.end();
      return res.end(buf);
    }
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    return res.end('Не найдено');
  }

  const filePath = path.join(PUBLIC_DIR, rel);
  if (!filePath.startsWith(PUBLIC_DIR)) {
    res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
    return res.end('Запрещено');
  }

  fs.stat(filePath, (err, st) => {
    if (!err && st.isFile()) return serveFile(res, filePath, pathname.startsWith('/seed/') ? 86400 : 0);
    // SPA: любой другой путь отдаём как index.html
    if (!path.extname(pathname)) return serveFile(res, path.join(PUBLIC_DIR, 'index.html'));
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Не найдено');
  });
});

if (typeof PORT === 'number') {
  server.listen(PORT, HOST, () => {
    console.log(`CoffeeIT запущен: http://${HOST}:${PORT}`);
    console.log(`Администратор: +7 999 000-00-00 / ${process.env.ADMIN_PASSWORD || 'admin1234'}`);
  });
} else {
  server.listen(PORT, () => {
    console.log(`CoffeeIT запущен на сокете: ${PORT}`);
  });
}

module.exports = server;
