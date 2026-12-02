#!/usr/bin/env node
/**
 * Автоматическая проверка мобильной адаптации (320px–640px), z-index слоёв,
 * рендера всех экранов Views.* и плашки версии CoffeeIT.
 * Запускается при каждом изменении и при сборке build_pages.py.
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = __dirname;
const html = fs.readFileSync(path.join(ROOT, 'public', 'index.html'), 'utf8');
const css = fs.readFileSync(path.join(ROOT, 'public', 'css', 'app.css'), 'utf8');
const uiCode = fs.readFileSync(path.join(ROOT, 'public', 'js', 'ui.js'), 'utf8');
const viewsCode = fs.readFileSync(path.join(ROOT, 'public', 'js', 'views.js'), 'utf8');
const store = require(path.join(ROOT, 'server', 'store.js'));

const errors = [];
function check(cond, msg) {
  if (!cond) errors.push(msg);
}

// 1. Проверка viewport, safe-area и плашки версии в index.html
check(
  /name="viewport"\s+content="[^"]*width=device-width[^"]*initial-scale=1[^"]*viewport-fit=cover/.test(html),
  'Отсутствует корректный meta viewport (width=device-width, initial-scale=1, viewport-fit=cover)'
);
const verMatch = html.match(/class="site-version-badge"[^>]*>.*?Версия\s+([0-9.]+)\s*·\s*в разработке/);
check(!!verMatch, 'Не найдена плашка версии .site-version-badge внизу справа');

// 2. Проверка ключевых мобильных правил CSS
check(/html,body\{[^}]*overflow-x:hidden/.test(css), 'Нет защиты от горизонтального скролла (overflow-x:hidden)');
check(/input,select,textarea\{font-size:16px\s*!important\}/.test(css), 'Нет защиты от авто-зума iOS Safari (font-size:16px !important)');
check(/\.subcat-bar\{[\s\S]*?flex-wrap:nowrap;\s*overflow-x:auto/.test(css), 'Полоса подкатегорий .subcat-bar не переведена в горизонтальный свайп на телефоне');
check(/\.rf-map-stage\{min-width:620px/.test(css), 'Карта РФ .rf-map-stage не имеет горизонтальной прокрутки на узком экране');
check(/\.chat-wrap\.has-open-chat\s+\.chat-list/.test(css) && /\.chat-back-btn\{/.test(css), 'Чаты не адаптированы в однооконный режим с кнопкой назад на телефоне');
check(/\.footer\{\s*padding-bottom:calc\(142px/.test(css), 'У футера недостаточный отступ снизу под таб-бар и плашку версии на телефоне');
check(
  /\.auth-shell\{/.test(css) &&
  /\.auth-providers-stack\{/.test(css) &&
  /\.btn-auth-telegram\{/.test(css) &&
  /\.btn-auth-yandex\{/.test(css) &&
  /\.auth-mode-tabs\{/.test(css),
  'Не найдены мобильные стили для реального входа через Яндекс ID и Telegram'
);

// 3. Проверка иерархии z-index (таб-бар обязан быть НИЖЕ модальных окон!)
function lastZIndex(selectorRe) {
  let m;
  let last = null;
  const re = new RegExp(selectorRe.source + '\\{[^{}]*?z-index:(\\d+)', 'g');
  while ((m = re.exec(css)) !== null) last = Number(m[1]);
  return last;
}
const zTabbar = lastZIndex(/\.mobile-tabbar/);
const zModal = lastZIndex(/\.modal-backdrop/);
const zAi = lastZIndex(/\.ai-backdrop/);
const zToasts = lastZIndex(/\.toasts/);
check(
  zTabbar !== null && zModal !== null && zTabbar < zModal && zModal < zAi && zAi < zToasts,
  `Нарушен порядок z-index на телефоне: tabbar=${zTabbar}, modal=${zModal}, ai=${zAi}, toasts=${zToasts}`
);

// 4. Эмуляция рендера всех экранов в песочнице и проверка inline-ширин для iPhone SE (320px)
const sandbox = {
  __BASE_PATH__: '',
  matchMedia: () => ({ matches: false, addEventListener: () => {} }),
  addEventListener: () => {},
  document: {
    documentElement: {
      dataset: { theme: 'light' },
      style: {},
      setAttribute: () => {},
      getAttribute: () => 'light',
    },
    getElementById: () => null,
    querySelector: () => null,
    querySelectorAll: () => [],
    addEventListener: () => {},
    body: { classList: { add: () => {}, remove: () => {}, toggle: () => {} } },
  },
  localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
  navigator: { clipboard: {} },
  location: { pathname: '/', search: '', origin: 'https://example.ru', href: 'https://example.ru/' },
  setTimeout,
  clearTimeout,
  Date,
  Math,
  Intl,
  encodeURIComponent,
  decodeURIComponent,
  console,
};
sandbox.window = sandbox;
sandbox.globalThis = sandbox;

vm.createContext(sandbox);
vm.runInContext(uiCode, sandbox, { filename: 'ui.js' });
vm.runInContext(viewsCode, sandbox, { filename: 'views.js' });

const Views = sandbox.window.Views;
const meta = {
  categories: store.CATEGORIES || [],
  categoryTree: store.CATEGORY_TREE || [],
  cities: store.CITIES || ['Москва', 'Санкт-Петербург', 'Казань', 'Екатеринбург', 'Новосибирск'],
  stats: { ads: 24, users: 8, deals: 5 },
};
const sampleUser = {
  id: 'u1',
  name: 'Алексей Смирнов',
  phone: '+7 999 000-00-01',
  city: 'Москва',
  rating: 4.9,
  reviews: 12,
  verified: true,
  sellerType: 'self_employed',
  inn: '770123456789',
  innVerified: true,
  isPro: true,
  shopName: 'ТехноЛавка',
  shopHours: '10:00–21:00',
  createdAt: Date.now() - 86400000 * 90,
  about: 'Быстрая отправка по всей России',
};
const sampleAd = {
  id: 'ad1',
  title: 'Apple iPhone 13 Pro 256 ГБ Синий Ростест в идеальном состоянии',
  price: 64900,
  category: 'Электроника',
  subcategory: 'Телефоны и смарт-часы',
  condition: 'Отличное',
  city: 'Санкт-Петербург',
  metro: 'м. Невский проспект',
  description: 'Полный комплект, коробка, чек.',
  photos: ['/seed/iphone.jpg'],
  status: 'active',
  views: 142,
  createdAt: Date.now() - 3600000,
  safeDeal: true,
  allowOffer: true,
  deals: { meeting: true, delivery: true, transfer: true },
  deliveryServices: ['cdek', 'yandex', 'pochta'],
  owner: sampleUser,
  isMine: false,
};
const baseState = {
  me: sampleUser,
  canSeePro: true,
  meta,
  filters: { category: 'Услуги', sub: 'Ремонт и отделка', city: '', min: '', max: '', deal: '', sort: 'new', q: '' },
  ads: [sampleAd],
  total: 1,
  viewMode: 'map',
  filtersOpen: true,
  ad: sampleAd,
  similar: [sampleAd],
  editAd: null,
  photos: ['/seed/iphone.jpg'],
  chats: [{
    id: 'c1',
    adId: 'ad1',
    ad: sampleAd,
    peer: sampleUser,
    lastMessage: { text: 'Здравствуйте! Отправите СДЭК?' },
    unread: 2,
    updatedAt: Date.now(),
  }],
  chat: {
    chat: { id: 'c1', adId: 'ad1', ad: sampleAd },
    peer: sampleUser,
    messages: [{ id: 'm1', text: 'Добрый день!', mine: false, createdAt: Date.now() }],
  },
  deals: [{
    id: 'd1',
    adId: 'ad1',
    chatId: 'c1',
    ad: sampleAd,
    peer: sampleUser,
    status: 'proposed',
    statusLabel: 'Ожидает',
    typeLabel: 'Доставка по РФ',
    place: 'ПВЗ СДЭК',
    when: Date.now(),
    price: 64900,
    mine: false,
  }],
  favorites: [sampleAd],
  profile: sampleUser,
  userAds: [sampleAd],
  reviewsList: [{ rating: 5, text: 'Всё отлично!', author: { name: 'Мария' } }],
  myAds: [sampleAd],
  cabinetTab: 'pro',
};

const adminUser = Object.assign({}, sampleUser, {
  id: 'u_admin',
  name: 'Администратор',
  phone: '+7 999 000-00-00',
  isAdmin: true,
});
const sampleAdminOverview = {
  stats: { realRegistrations: 2, savedCabinets: 1, totalUsers: 7, activeAds: 14, totalDeals: 3, byProvider: { phone: 1, yandex: 1, telegram: 0 } },
  registrations: [
    { id: 'u_r1', name: 'Иван Петров', phone: '+79991234567', city: 'Казань', about: 'Отправляю СДЭК в день заказа', sellerType: 'self_employed', inn: '770123456789', innVerified: true, shopName: 'ТехноКазань', shopHours: '10:00–20:00', hasSavedCabinet: true, isRealRegistration: true, authProvider: 'yandex', telegramUsername: null, createdAt: Date.now() - 60000, cabinetSavedAt: Date.now(), lastLoginAt: Date.now(), adsCount: 1, favoritesCount: 2, subsCount: 1, dealsCount: 1 },
    { id: 'u_r2', name: 'Анна Соколова', phone: '+79997654321', city: 'Самара', authProvider: 'telegram', telegramUsername: 'anna_s', isRealRegistration: true, hasSavedCabinet: false, createdAt: Date.now(), adsCount: 0 },
  ],
  oauth: {
    liveMode: false,
    yandexClientId: '',
    hasYandexSecret: false,
    telegramBotId: '',
    telegramBotUsername: '',
    hasTgToken: false,
    yandexRedirectUri: 'https://example.ru/api/auth/yandex/callback',
    domain: 'example.ru',
  },
};

const sampleAdDiscounted = Object.assign({}, sampleAd, { prevPrice: 74900 });
const sampleNotifBundle = {
  items: [{ id: 'n1', type: 'favorite_price_drop', title: 'Цена снижена', body: 'iPhone подешевел', url: '/ad/ad1', read: false, createdAt: Date.now() }],
  unreadCount: 1,
  searchSubscriptions: [{ id: 'ss1', title: 'Электроника · СПб', url: '/?category=Электроника', signature: 's1' }],
  sellerSubscriptions: [{ id: 'us1', sellerId: 'u1', seller: sampleUser }],
  pushPrefs: store.DEFAULT_PUSH_PREFS,
};

const renderedScreens = {
  home_map_and_subcats: Views.home(Object.assign({}, baseState, { ads: [sampleAdDiscounted], isCurrentSearchSaved: true })),
  home_grid_discounted: Views.home(Object.assign({}, baseState, { viewMode: 'grid', ads: [sampleAdDiscounted], isCurrentSearchSaved: true })),
  home_loading_filtered: Views.home(Object.assign({}, baseState, { loading: true, ads: [], filters: { category: 'Электроника', city: 'Москва', q: 'iPhone' } })),
  adPage_buyer: Views.adPage(Object.assign({}, baseState, { ad: sampleAdDiscounted })),
  adPage_owner: Views.adPage(Object.assign({}, baseState, { ad: Object.assign({}, sampleAd, { isMine: true }) })),
  adForm_new: Views.adForm(baseState),
  chats_open: Views.chats(baseState),
  chats_list_only: Views.chats(Object.assign({}, baseState, { chat: null })),
  deals: Views.deals(baseState),
  favorites: Views.favorites(Object.assign({}, baseState, { searchSubs: sampleNotifBundle.searchSubscriptions, sellerSubs: sampleNotifBundle.sellerSubscriptions })),
  profile: Views.profile(Object.assign({}, baseState, { profile: Object.assign({}, sampleUser, { id: 'u2' }) })),
  settings_profile: Views.settings(Object.assign({}, baseState, { cabinetTab: 'profile' })),
  settings_notifications: Views.settings(Object.assign({}, baseState, { cabinetTab: 'notifications', notifBundle: sampleNotifBundle, browserPushPerm: 'default' })),
  settings_promos: Views.settings(Object.assign({}, baseState, { cabinetTab: 'promos' })),
  settings_pro: Views.settings(Object.assign({}, baseState, { cabinetTab: 'pro' })),
  settings_admin: Views.settings(Object.assign({}, baseState, { me: adminUser, cabinetTab: 'admin', adminOverview: sampleAdminOverview })),
  myAds: Views.myAds(baseState),
  auth: Views.auth(baseState),
};

const appCode = fs.readFileSync(path.join(ROOT, 'public', 'js', 'app.js'), 'utf8');
const serverCode = fs.readFileSync(path.join(ROOT, 'server', 'index.js'), 'utf8');
const swExists = fs.existsSync(path.join(ROOT, 'public', 'sw.js'));

check(
  swExists &&
  html.includes('id="notif-bell-btn"') &&
  html.includes('id="coffeeit-splash"') &&
  html.includes('class="sp-v2-svg"') &&
  html.includes('class="sp-v2-arc"') &&
  !html.includes('splash-picker-fab') &&
  !html.includes('data-open-splashes') &&
  /height:\s*100dvh/.test(css) &&
  /animation-duration:\s*3\.2s/.test(css) &&
  /data-persona="female"/.test(css) &&
  /data-persona="male"/.test(css) &&
  /@keyframes coffeeitArcBreath/.test(css) &&
  /@keyframes coffeeitProgress55/.test(css) &&
  appCode.includes('FIRST_VISIT_SPLASH_MS = 5700') &&
  appCode.includes('getFilterSplashMinMs()') &&
  appCode.includes('playFilterSplash(nextFilters)') &&
  sandbox.window.UI.detectGenderFromName('Алина Соколова') === 'female' &&
  sandbox.window.UI.detectGenderFromName('Иванова Екатерина') === 'female' &&
  sandbox.window.UI.detectGenderFromName('Дмитрий Петров') === 'male' &&
  sandbox.window.UI.detectGenderFromName('Илья Смирнов') === 'male' &&
  sandbox.window.UI.detectGenderFromName('Ерлан') === 'male' &&
  sandbox.window.UI.detectGenderFromName('Магазин ТехноМир') === 'other' &&
  renderedScreens.auth.includes('class="gender-pills"') &&
  renderedScreens.settings_profile.includes('class="gender-pills"') &&
  renderedScreens.home_loading_filtered.includes('filter-c-loader') &&
  renderedScreens.home_loading_filtered.includes('sp-v2-svg') &&
  renderedScreens.home_map_and_subcats.includes('id="save-search-btn"') &&
  renderedScreens.home_grid_discounted.includes('ad-price-old') &&
  renderedScreens.adPage_buyer.includes('ad-price-old') &&
  renderedScreens.adPage_buyer.includes('data-sub-seller=') &&
  renderedScreens.profile.includes('data-sub-seller=') &&
  renderedScreens.favorites.includes('sub-chip-item') &&
  renderedScreens.settings_notifications.includes('id="push-prefs-form"') &&
  /\.notif-feed-list\{/.test(css) &&
  /\.push-pref-item\{/.test(css),
  'Проверка системы Push-уведомлений, подписок на поиск/продавцов и снижения цен не пройдена'
);

check(
  renderedScreens.auth.includes('data-oauth="yandex"') &&
  renderedScreens.auth.includes('data-oauth="telegram"') &&
  renderedScreens.auth.includes('data-auth-tab="login"') &&
  renderedScreens.auth.includes('data-auth-tab="register"') &&
  !renderedScreens.auth.includes('data-oauth="sber"') &&
  !renderedScreens.auth.includes('fill-demo-login') &&
  !renderedScreens.auth.includes('data-open-oauth-setup') &&
  /id="reg-city"[^>]*value=""/.test(renderedScreens.auth),
  'На странице /auth для клиента обнаружены лишние демо-вставки или кнопки настройки'
);
check(
  !renderedScreens.settings_profile.includes('data-cab-tab="admin"') &&
  renderedScreens.settings_admin.includes('data-cab-tab="admin"') &&
  renderedScreens.settings_admin.includes('id="admin-live-overview-root"') &&
  renderedScreens.settings_admin.includes('Кабинет сохранён') &&
  renderedScreens.settings_admin.includes('ТехноКазань') &&
  renderedScreens.settings_admin.includes('admin-regs-list') &&
  renderedScreens.settings_admin.includes('admin-oauth-form') &&
  /\.admin-stats-grid\{/.test(css) &&
  /\.admin-reg-item\{/.test(css),
  'Проверка кабинета администратора (разграничение доступа, автообновление и данные личных кабинетов) не пройдена'
);
check(
  appCode.includes('oauth.yandex.ru/authorize') &&
  appCode.includes('oauth.telegram.org/auth') &&
  appCode.includes('openClientDemoOAuthModal') &&
  serverCode.includes('oauth.telegram.org/auth') &&
  !appCode.includes('id.sber.ru') &&
  !serverCode.includes('oauth.sber.ru'),
  'Проверка провайдеров входа Яндекс ID / Telegram и клиентского демо-режима не пройдена'
);

// На экране 320px внутренний контейнер с карточкой имеет ~268px ширины:
// ни один inline min-width / width в px не должен превышать 250px!
for (const [screenName, markup] of Object.entries(renderedScreens)) {
  check(typeof markup === 'string' && markup.length > 80, `Экран ${screenName} вернул пустую разметку`);
  const pxMatches = markup.matchAll(/(?:^|[;"'])\s*(min-width|width)\s*:\s*(\d+)px/g);
  for (const m of pxMatches) {
    const prop = m[1];
    const val = Number(m[2]);
    if (val > 250) {
      errors.push(`Экран ${screenName} содержит жёсткий inline ${prop}:${val}px (>250px, сломает телефон 320px)`);
    }
  }
}

if (errors.length) {
  console.error('❌ Проверка мобильной адаптации НЕ пройдена:\n - ' + errors.join('\n - '));
  process.exit(1);
}

console.log(`✅ Мобильная адаптация проверена (${Object.keys(renderedScreens).length} экранов, 320px–640px, z-index, темы, Версия ${verMatch[1]})`);
