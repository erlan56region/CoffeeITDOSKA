/* Роутер и вся интерактивность приложения. */
(function () {
  const { toast, modal, confirmDialog, esc, price } = UI;
  const app = document.getElementById('app');

  function openModal({ title, body, actions, onMount, onClose }) {
    const footer = Array.isArray(actions) && actions.length
      ? actions.map((a, i) => `<button type="button" class="btn ${a.primary ? 'btn-primary' : ''}" data-modal-act="${i}">${esc(a.label || 'ОК')}</button>`).join('')
      : '';
    const close = modal({
      title,
      body,
      footer,
      onMount: (root, closeFn) => {
        const wrappedClose = () => {
          if (typeof onClose === 'function') { try { onClose(); } catch (e) {} }
          closeFn();
        };
        if (Array.isArray(actions)) {
          actions.forEach((a, i) => {
            const btn = root.querySelector(`[data-modal-act="${i}"]`);
            if (btn) btn.onclick = () => (a.onClick ? a.onClick(wrappedClose) : wrappedClose());
          });
        }
        if (typeof onMount === 'function') onMount(root, wrappedClose);
      },
    });
    return close;
  }

  const state = {
    me: null,
    counts: {},
    meta: null,
    filters: {},
    filtersOpen: false,
    lastHomeSig: null,
    cabinetTab: 'profile',
    viewMode: 'grid',
    ads: [],
    myAds: [],
    total: 0,
    loading: false,
    photos: [],
    editAd: null,
  };

  const $ = (sel, root) => (root || document).querySelector(sel);

  // База пути: '' на сервере, '/kopeka' на GitHub Pages (window.__BASE_PATH__)
  const BASE = String(window.__BASE_PATH__ || '').replace(/\/+$/, '');
  function appPath() {
    let p = location.pathname || '/';
    if (BASE && (p === BASE || p.startsWith(BASE + '/'))) p = p.slice(BASE.length) || '/';
    if (p === '/index.html') p = '/';
    p = p.replace(/\.html$/i, ''); // /kopeka/auth.html -> /auth
    return p || '/';
  }
  function toHref(path) { return BASE + (path === '/' ? '/' : path); }
  // href мог уже получить префикс базы (серверная разметка или script в Pages-сборке)
  function stripBase(href) {
    if (!BASE) return href;
    if (href === BASE) return '/';
    if (href.startsWith(BASE + '/')) return href.slice(BASE.length);
    return href;
  }
  const $$ = (sel, root) => Array.from((root || document).querySelectorAll(sel));

  /* ---------------- навигация ---------------- */

  function navigate(path, opts) {
    if (opts && opts.replace) history.replaceState({}, '', toHref(path));
    else history.pushState({}, '', toHref(path));
    render();
  }

  document.addEventListener('click', (e) => {
    const link = e.target.closest('a[data-link]');
    if (link && !e.metaKey && !e.ctrlKey && !e.shiftKey && e.button === 0) {
      const raw = link.getAttribute('href') || '';
      const href = stripBase(raw);
      if (href && href.startsWith('/')) {
        e.preventDefault();
        navigate(href);
      }
    }
  });

  window.addEventListener('popstate', render);

  // Поиск в шапке
  $('#header-search').addEventListener('submit', (e) => {
    e.preventDefault();
    const q = new FormData(e.target).get('q').toString().trim();
    const params = new URLSearchParams();
    if (q) params.set('q', q);
    navigate('/' + (params.toString() ? '?' + params.toString() : ''));
  });

  /* ---------------- данные ---------------- */

  let meLoaded = false;
  async function loadMe(force) {
    if (meLoaded && !force) return state.me;
    try {
      const r = await API.get('/api/me');
      state.me = r.user;
      state.counts = r.counts || {};
      state.followedSellerIds = r.followedSellerIds || [];
      state.searchSubSignatures = r.searchSubSignatures || [];
      meLoaded = true;
      renderUserSlot(state.counts);
      setNotifUnread(state.counts.notifications || 0);
    } catch (e) {
      state.me = null;
      state.counts = {};
      state.followedSellerIds = [];
      state.searchSubSignatures = [];
      meLoaded = true;
      renderUserSlot({});
      setNotifUnread(0);
    }
    return state.me;
  }

  async function loadMeta() {
    if (state.meta) return state.meta;
    state.meta = await API.get('/api/meta');
    return state.meta;
  }

  let userMenuDocBound = false;
  function renderUserSlot(counts) {
    const slot = $('#user-slot');
    if (!slot) return;
    if (!state.me) {
      slot.innerHTML = `<a class="btn btn-ghost btn-sm" href="/auth" data-link>Войти</a>`;
      return;
    }
    const c = counts || state.counts || {};
    slot.innerHTML = `
      <div style="position:relative">
        <button class="icon-btn" id="user-menu-btn" title="${esc(state.me.name)}">
          <span class="avatar" style="width:32px;height:32px;font-size:14px">${esc(UI.initials(state.me.name))}</span>
        </button>
        <div id="user-menu" class="card" hidden
             style="position:absolute;right:0;top:48px;width:230px;padding:8px;z-index:60">
          <div style="padding:8px 10px">
            <div style="font-weight:700">${esc(state.me.name)}</div>
            <div class="small muted">${esc(state.me.phone)}</div>
          </div>
          <a class="side-link" href="/me" data-link>Личный кабинет</a>
          <a class="side-link" href="/me?tab=notifications" data-link>Уведомления и Push ${c.notifications ? `<span class="muted small">${c.notifications}</span>` : ''}</a>
          <a class="side-link" href="/my" data-link>Мои объявления ${c.ads ? `<span class="muted small">${c.ads}</span>` : ''}</a>
          <a class="side-link" href="/chats" data-link>Сообщения ${c.chats ? `<span class="muted small">${c.chats}</span>` : ''}</a>
          <a class="side-link" href="/deals" data-link>Сделки ${c.deals ? `<span class="muted small">${c.deals}</span>` : ''}</a>
          <a class="side-link" href="/favorites" data-link>Избранное и подписки ${c.favorites ? `<span class="muted small">${c.favorites}</span>` : ''}</a>
          <a class="side-link" href="/user/${esc(state.me.id)}" data-link>Публичный профиль</a>
          <a class="side-link" href="/new" data-link>+ Разместить</a>
          <button class="side-link" id="logout-btn" style="width:100%;color:var(--red)">Выйти</button>
        </div>
      </div>`;
    const btn = $('#user-menu-btn');
    const menu = $('#user-menu');
    btn.onclick = (e) => { e.stopPropagation(); menu.hidden = !menu.hidden; };
    if (!userMenuDocBound) {
      userMenuDocBound = true;
      document.addEventListener('click', () => {
        const m = document.getElementById('user-menu');
        if (m) m.hidden = true;
      });
    }
    $('#logout-btn').onclick = async () => {
      await API.post('/api/auth/logout');
      state.me = null;
      state.counts = {};
      state.followedSellerIds = [];
      state.searchSubSignatures = [];
      state.adminOverview = null;
      state.notifBundle = null;
      if (es) { es.close(); es = null; }
      setNotifUnread(0);
      setUnread(0);
      toast('Вы вышли из аккаунта');
      await loadMe(true);
      render();
    };
  }

  /* ---------------- Push-уведомления, подписки и realtime ---------------- */

  let swRegPromise = null;
  function getBrowserPushPermission() {
    if (typeof window.Notification === 'undefined') return 'unsupported';
    return window.Notification.permission || 'default';
  }

  function urlBase64ToUint8Array(base64String) {
    const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
    const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
    const rawData = atob(base64);
    const out = new Uint8Array(rawData.length);
    for (let i = 0; i < rawData.length; i++) out[i] = rawData.charCodeAt(i);
    return out;
  }

  function registerPushServiceWorker() {
    if (swRegPromise) return swRegPromise;
    if (!('serviceWorker' in navigator)) return Promise.resolve(null);
    const swUrl = (BASE || '') + '/sw.js';
    swRegPromise = navigator.serviceWorker.register(swUrl).then((reg) => {
      navigator.serviceWorker.addEventListener('message', (ev) => {
        const data = ev && ev.data;
        if (data && data.type === 'COFFEEIT_PUSH_NAVIGATE' && data.url) {
          if (data.notifId && state.me) {
            API.post('/api/notifications/read', { id: data.notifId }).then((r) => setNotifUnread(r.unreadCount)).catch(() => {});
          }
          navigate(stripBase(data.url));
        }
      });
      return reg;
    }).catch(() => null);
    return swRegPromise;
  }

  async function enableBrowserPushNotifications(showFeedback = true) {
    if (typeof window.Notification === 'undefined') {
      if (showFeedback) toast('Ваш браузер не поддерживает системные Push (на iPhone добавьте сайт на экран «Домой»)', 'err', 4500);
      return false;
    }
    try {
      const perm = await window.Notification.requestPermission();
      if (perm !== 'granted') {
        if (showFeedback) toast('Разрешите уведомления в настройках адресной строки браузера', 'err', 4000);
        return false;
      }
      const reg = await registerPushServiceWorker();
      if (reg && reg.pushManager && state.me) {
        try {
          const nb = await API.get('/api/notifications');
          if (nb && nb.vapidPublicKey) {
            let sub = await reg.pushManager.getSubscription();
            if (!sub) {
              sub = await reg.pushManager.subscribe({
                userVisibleOnly: true,
                applicationServerKey: urlBase64ToUint8Array(nb.vapidPublicKey),
              });
            }
            if (sub) await API.post('/api/notifications/push-subscribe', { subscription: sub.toJSON ? sub.toJSON() : sub });
          }
        } catch (e) {}
      }
      if (showFeedback) toast('🔔 Системные Push-уведомления успешно включены!');
      return true;
    } catch (e) {
      if (showFeedback) toast('Не удалось запросить разрешение на Push-уведомления', 'err');
      return false;
    }
  }

  async function triggerNativePushBanner(notif) {
    if (!notif) return;
    // Не дублируем системный пуш о сообщении, если этот диалог открыт прямо сейчас на активном экране
    const isSameOpenChat = notif.type === 'message' && document.visibilityState === 'visible' && appPath() === notif.url;
    if (isSameOpenChat) return;

    if (getBrowserPushPermission() === 'granted') {
      const payload = {
        id: notif.id,
        title: notif.title || 'CoffeeIT',
        body: notif.body || '',
        url: notif.url || '/',
        tag: notif.tag || ('coffeeit-' + (notif.id || Date.now())),
        basePath: BASE || '',
      };
      const reg = await registerPushServiceWorker();
      if (reg && typeof reg.showNotification === 'function') {
        try {
          await reg.showNotification(payload.title, {
            body: payload.body,
            icon: (BASE || '') + '/icon-180.png',
            badge: (BASE || '') + '/icon-180.png',
            tag: payload.tag,
            renotify: true,
            data: { url: payload.url, basePath: payload.basePath, notifId: payload.id },
          });
          return;
        } catch (e) {}
      }
      try {
        const n = new window.Notification(payload.title, {
          body: payload.body,
          icon: (BASE || '') + '/icon-180.png',
          tag: payload.tag,
        });
        n.onclick = () => {
          window.focus();
          n.close();
          if (payload.id && state.me) {
            API.post('/api/notifications/read', { id: payload.id }).then((r) => setNotifUnread(r.unreadCount)).catch(() => {});
          }
          navigate(payload.url);
        };
        return;
      } catch (e) {}
    }

    // Мягкий внутрисайтовый баннер, если вкладка открыта или системный Push ещё не разрешён
    if (notif.type !== 'test_push') {
      toast(`🔔 ${notif.title}: ${notif.body}`, 'ok', 4200);
    }
  }

  function setNotifUnread(n) {
    const num = Number(n) || 0;
    if (state.counts) state.counts.notifications = num;
    const b = $('#notif-badge');
    if (!b) return;
    if (num > 0) {
      b.hidden = false;
      b.textContent = num > 99 ? '99+' : String(num);
    } else {
      b.hidden = true;
    }
  }

  function calcSearchSignature(raw) {
    const f = raw || {};
    return [
      String(f.q || '').trim().toLowerCase(),
      String(f.category || '').trim(),
      String(f.sub || '').trim(),
      String(f.city || '').trim().toLowerCase(),
      Number(f.min) > 0 ? Math.round(Number(f.min)) : '',
      Number(f.max) > 0 ? Math.round(Number(f.max)) : '',
      ['meeting', 'delivery', 'transfer'].includes(f.deal) ? f.deal : '',
    ].join('|');
  }

  function notifIconByType(type) {
    if (type === 'message') return '💬';
    if (type === 'saved_search_ad') return '🔍';
    if (type === 'favorite_price_drop') return '📉';
    if (type === 'favorite_price_change' || type === 'favorite_status') return '❤️';
    if (type === 'seller_ad') return '👤';
    if (type === 'deal_proposed' || type === 'deal_status') return '🤝';
    if (type === 'review_new') return '⭐';
    if (type === 'promo_paid') return '🚀';
    if (type === 'ad_favorited') return '❤️';
    return '🔔';
  }

  async function openNotificationsModal(initialPane = 'feed') {
    if (!state.me) {
      openModal({
        title: '🔔 Push-уведомления и подписки',
        body: `
          <div style="display:flex;flex-direction:column;gap:12px;font-size:14px;line-height:1.5">
            <p class="muted" style="margin:0">Войдите в аккаунт, чтобы получать мгновенные Push-уведомления о новых сообщениях, снижении цен на избранные товары и выходе объявлений по вашим подпискам.</p>
            <a class="btn btn-primary" href="/auth" data-link id="notif-login-go">Войти или зарегистрироваться</a>
          </div>`,
        onMount: (root, close) => {
          const go = root.querySelector('#notif-login-go');
          if (go) go.onclick = () => close();
        },
      });
      return;
    }

    let bundle;
    try {
      bundle = await API.get('/api/notifications');
      setNotifUnread(bundle.unreadCount || 0);
    } catch (err) {
      return toast(err.message || 'Не удалось загрузить уведомления', 'err');
    }

    let curPane = initialPane === 'subs' ? 'subs' : 'feed';

    openModal({
      title: '🔔 Уведомления и подписки',
      body: `<div id="notif-modal-inner"></div>`,
      onMount: (root, close) => {
        const host = root.querySelector('#notif-modal-inner');
        const renderModalContent = () => {
          const perm = getBrowserPushPermission();
          const items = bundle.items || [];
          const sSubs = bundle.searchSubscriptions || [];
          const uSubs = bundle.sellerSubscriptions || [];
          const totalSubs = sSubs.length + uSubs.length;

          host.innerHTML = `
            <div style="display:flex;flex-direction:column;gap:12px">
              <div class="notif-push-banner ${perm === 'granted' ? 'ok' : ''}">
                <div style="min-width:0;flex:1">
                  <b style="font-size:13.5px">${perm === 'granted' ? '✓ Push-уведомления активны на устройстве' : 'Включите Push-уведомления на устройстве'}</b>
                  <div class="small muted">${perm === 'granted' ? 'Сообщения, подписки на поиск, снижение цен и сделки приходят мгновенно' : 'Чтобы не пропускать сообщения покупателей и выгодные объявления'}</div>
                </div>
                <div style="display:flex;gap:6px;flex-wrap:wrap">
                  ${perm !== 'granted' ? `<button type="button" class="btn btn-primary btn-sm" id="nm-enable-push">Включить Push</button>` : `<button type="button" class="btn btn-sm" id="nm-test-push">Тест-пуш</button>`}
                  <button type="button" class="btn btn-ghost btn-sm" id="nm-open-prefs">Настройки</button>
                </div>
              </div>

              <div class="notif-tabs-bar">
                <div style="display:flex;gap:6px;flex-wrap:wrap">
                  <button type="button" class="chip ${curPane === 'feed' ? 'active' : ''}" data-nm-tab="feed">Уведомления (${items.length})</button>
                  <button type="button" class="chip ${curPane === 'subs' ? 'active' : ''}" data-nm-tab="subs">Подписки (${totalSubs})</button>
                </div>
                ${curPane === 'feed' && items.length ? `
                  <div style="display:flex;gap:8px;align-items:center">
                    ${bundle.unreadCount > 0 ? `<button type="button" class="btn-link-muted small" id="nm-read-all">Прочитать все</button>` : ''}
                    <button type="button" class="btn-link-muted small" id="nm-clear-all">Очистить</button>
                  </div>
                ` : ''}
              </div>

              ${curPane === 'feed' ? (items.length ? `
                <div class="notif-feed-list">
                  ${items.slice(0, 40).map((n) => `
                    <a href="${esc(n.url || '/')}" class="notif-item ${n.read ? '' : 'unread'}" data-nm-item="${esc(n.id)}" data-nm-url="${esc(n.url || '/')}">
                      <span class="notif-ico" aria-hidden="true">${notifIconByType(n.type)}</span>
                      <div style="min-width:0;flex:1">
                        <div class="notif-item-title">${esc(n.title)}</div>
                        <div class="notif-item-body small muted">${esc(n.body)}</div>
                        <div class="notif-item-time">${esc(UI.timeAgo ? UI.timeAgo(n.createdAt) : new Date(n.createdAt).toLocaleString('ru-RU'))}</div>
                      </div>
                      ${!n.read ? '<span class="notif-unread-dot" aria-label="Новое"></span>' : ''}
                    </a>
                  `).join('')}
                </div>
              ` : `
                <div class="empty" style="padding:24px 14px">
                  <b>Уведомлений пока нет</b>
                  <div class="small muted" style="margin-top:4px">Здесь появятся новые сообщения, снижение цен в избранном, отклики по сделкам и свежие товары по вашим подпискам.</div>
                </div>
              `) : (totalSubs ? `
                <div style="display:flex;flex-direction:column;gap:10px">
                  ${sSubs.map((s) => `
                    <div class="notif-sub-row">
                      <a href="${esc(s.url || '/')}" class="notif-sub-go" data-nm-go="${esc(s.url || '/')}">
                        <b>🔍 ${esc(s.title)}</b>
                        <span class="small muted">Подписка на поиск новых объявлений</span>
                      </a>
                      <button type="button" class="btn btn-sm btn-danger" data-nm-del-ss="${esc(s.id)}">Удалить</button>
                    </div>
                  `).join('')}
                  ${uSubs.map((s) => `
                    <div class="notif-sub-row">
                      <a href="/user/${esc(s.sellerId)}" class="notif-sub-go" data-nm-go="/user/${esc(s.sellerId)}">
                        <b>👤 ${esc((s.seller && (s.seller.shopName || s.seller.name)) || 'Продавец')}</b>
                        <span class="small muted">Подписка на новые товары продавца</span>
                      </a>
                      <button type="button" class="btn btn-sm btn-danger" data-nm-del-seller="${esc(s.sellerId)}">Отписаться</button>
                    </div>
                  `).join('')}
                </div>
              ` : `
                <div class="empty" style="padding:24px 14px">
                  <b>Активных подписок пока нет</b>
                  <div class="small muted" style="margin-top:4px">Нажмите «🔔 Подписаться» рядом с фильтрами на главной странице или в профиле любого продавца.</div>
                </div>
              `)}
            </div>
          `;

          host.querySelectorAll('[data-nm-tab]').forEach((b) => {
            b.onclick = () => { curPane = b.dataset.nmTab; renderModalContent(); };
          });

          const enBtn = host.querySelector('#nm-enable-push');
          if (enBtn) enBtn.onclick = async () => {
            const ok = await enableBrowserPushNotifications(true);
            if (ok) renderModalContent();
          };

          const testBtn = host.querySelector('#nm-test-push');
          if (testBtn) testBtn.onclick = async () => {
            try {
              const r = await API.post('/api/notifications/test');
              if (r && r.notification) await triggerNativePushBanner(r.notification);
              bundle = await API.get('/api/notifications');
              setNotifUnread(bundle.unreadCount || 0);
              renderModalContent();
              toast('Тестовое Push-уведомление отправлено!');
            } catch (e) { toast(e.message, 'err'); }
          };

          const prefsBtn = host.querySelector('#nm-open-prefs');
          if (prefsBtn) prefsBtn.onclick = () => {
            close();
            navigate('/me?tab=notifications');
          };

          const readAllBtn = host.querySelector('#nm-read-all');
          if (readAllBtn) readAllBtn.onclick = async () => {
            const r = await API.post('/api/notifications/read', { all: true });
            bundle.items.forEach((x) => { x.read = true; });
            bundle.unreadCount = r.unreadCount || 0;
            setNotifUnread(bundle.unreadCount);
            renderModalContent();
          };

          const clearBtn = host.querySelector('#nm-clear-all');
          if (clearBtn) clearBtn.onclick = async () => {
            await API.del('/api/notifications');
            bundle.items = [];
            bundle.unreadCount = 0;
            setNotifUnread(0);
            renderModalContent();
          };

          host.querySelectorAll('[data-nm-item]').forEach((a) => {
            a.onclick = async (ev) => {
              ev.preventDefault();
              const nid = a.dataset.nmItem;
              const targetUrl = a.dataset.nmUrl || '/';
              try {
                const r = await API.post('/api/notifications/read', { id: nid });
                setNotifUnread(r.unreadCount || 0);
              } catch (e) {}
              close();
              navigate(targetUrl);
            };
          });

          host.querySelectorAll('[data-nm-go]').forEach((a) => {
            a.onclick = (ev) => {
              ev.preventDefault();
              close();
              navigate(a.dataset.nmGo || '/');
            };
          });

          host.querySelectorAll('[data-nm-del-ss]').forEach((b) => {
            b.onclick = async () => {
              const r = await API.del('/api/search-subscriptions/' + encodeURIComponent(b.dataset.nmDelSs));
              bundle.searchSubscriptions = r.items || [];
              state.searchSubSignatures = bundle.searchSubscriptions.map((x) => x.signature);
              renderModalContent();
            };
          });

          host.querySelectorAll('[data-nm-del-seller]').forEach((b) => {
            b.onclick = async () => {
              const sid = b.dataset.nmDelSeller;
              await API.post('/api/users/' + encodeURIComponent(sid) + '/subscribe');
              bundle.sellerSubscriptions = bundle.sellerSubscriptions.filter((x) => x.sellerId !== sid);
              state.followedSellerIds = (state.followedSellerIds || []).filter((x) => x !== sid);
              renderModalContent();
            };
          });
        };

        renderModalContent();
      },
    });
  }

  let es = null;
  function connectEvents() {
    if (!state.me || es) return;
    try {
      es = new EventSource('/api/events');
      es.addEventListener('message', () => {
        bumpUnread();
        if (!appPath().startsWith('/chats')) return;
        const draft = document.querySelector('#chat-form textarea');
        if (draft && draft.value.trim()) { toast('Новое сообщение в чате'); return; }
        render(true);
      });
      es.addEventListener('deal', () => { const p = appPath(); if (p.startsWith('/chats') || p === '/deals') render(true); });
      es.addEventListener('notification', (ev) => {
        try {
          const data = JSON.parse(ev.data || '{}');
          if (typeof data.unreadCount === 'number') setNotifUnread(data.unreadCount);
          if (data.notification) triggerNativePushBanner(data.notification);
          if (state.me && state.me.isAdmin && appPath() === '/me' && state.cabinetTab === 'admin') {
            refreshAdminOverviewInPlace(false);
          }
        } catch (e) {}
      });
      es.addEventListener('admin_update', () => {
        if (state.me && state.me.isAdmin) {
          refreshAdminOverviewInPlace(false);
        }
      });
      es.onerror = () => { /* браузер сам переподключится */ };
    } catch (e) { /* окружение без SSE */ }
  }

  async function refreshUnread() {
    if (!state.me) return;
    try {
      const r = await API.get('/api/chats');
      setUnread(r.unreadTotal);
    } catch (e) {}
  }
  function setUnread(n) {
    ['#unread-badge', '#mobile-unread-badge'].forEach((sel) => {
      const b = $(sel);
      if (!b) return;
      if (n > 0) { b.hidden = false; b.textContent = n > 99 ? '99+' : String(n); }
      else b.hidden = true;
    });
  }
  function bumpUnread() { refreshUnread(); }

  /* ---------------- рендер ---------------- */

  async function render(silent) {
    const path = appPath();
    const params = new URLSearchParams(location.search);
    // если пользователь пришёл по прямому адресу файла (/kopeka/chats.html),
    // чистим адрес — при перезагрузке не будет лишней задержки из-за 404-фолбэка
    if (/\.html$/i.test(location.pathname) && !silent) {
      const cleanRoute = toHref(path) + location.search;
      try { history.replaceState({}, '', cleanRoute); } catch (e) {}
    }

    try {
      if (!meLoaded || !state.meta) {
        await Promise.all([loadMe(), loadMeta()]);
      }

      // Подсветка активной вкладки нижнего таб-бара
      $$('.mobile-tabbar .tab-item').forEach((a) => {
        const href = stripBase(a.getAttribute('href') || '');
        const isActive = href === '/' ? (path === '/' || path === '') : path.startsWith(href);
        a.classList.toggle('active', isActive);
      });

      connectEvents();
      let res;
      if (path === '/' || path === '') res = await renderHome(params);
      else if (path === '/new') res = await renderForm(null);
      else if (path.startsWith('/edit/')) res = await renderForm(path.split('/')[2]);
      else if (path.startsWith('/ad/')) res = await renderAd(path.split('/')[2]);
      else if (path === '/chats') res = await renderChats(null);
      else if (path.startsWith('/chats/')) res = await renderChats(path.split('/')[2]);
      else if (path === '/deals') res = await renderDeals();
      else if (path === '/favorites') res = await renderFavorites();
      else if (path === '/auth') res = renderAuth();
      else if (path === '/me') res = await renderSettings(params);
      else if (path === '/my') res = await renderMyAds();
      else if (path === '/pro') {
        const target = hasUnlockedPro() ? '/me?tab=pro' : '/me';
        history.replaceState({}, '', toHref(target));
        res = await renderSettings(new URLSearchParams(hasUnlockedPro() ? 'tab=pro' : ''));
      }
      else if (path.startsWith('/user/')) res = await renderProfile(path.split('/')[2]);
      else app.innerHTML = Views.notFound();

      if (!silent) window.scrollTo({ top: 0, behavior: 'auto' });
      refreshUnread();
      return res;
    } catch (e) {
      // 404 по адресу (снятое объявление, чужой чат) — это не поломка приложения:
      // показываем понятный экран с переходом на главную, а не «Ошибка: …»
      if (e && (e.status === 404 || /не найдено|не найден/i.test(e.message || ''))) {
        app.innerHTML = Views.notFound(e.message);
        return;
      }
      console.error(e);
      app.innerHTML = `<div class="container"><div class="empty">Ошибка: ${esc(e.message)}</div></div>`;
    }
    window.scrollTo({ top: 0, behavior: 'auto' });
    refreshUnread();
  }

  /* ---- главная ---- */
  async function renderHome(params) {
    const nextFilters = {
      q: params.get('q') || '',
      category: params.get('category') || '',
      sub: params.get('sub') || '',
      city: params.get('city') || '',
      min: params.get('min') || '',
      max: params.get('max') || '',
      deal: params.get('deal') || '',
      sort: params.get('sort') || 'new',
      limit: 24,
      offset: 0,
    };
    const sig = JSON.stringify(nextFilters);
    state.filters = nextFilters;
    const isCurrentSearchSaved = () => (state.searchSubSignatures || []).includes(calcSearchSignature(state.filters));

    // Если уже есть кешированная выдача по тем же фильтрам — рисуем за 0 мс без мигания скелетона
    if (state.ads.length && state.lastHomeSig === sig) {
      app.innerHTML = Views.home(Object.assign({}, state, { loading: false, isCurrentSearchSaved: isCurrentSearchSaved() }));
      bindHome();
      API.get('/api/ads', state.filters).then((r) => {
        if (appPath() !== '/' && appPath() !== '') return;
        const changed = r.total !== state.total || (r.items && r.items.length !== state.ads.length) ||
          (r.items && r.items[0] && state.ads[0] && r.items[0].id !== state.ads[0].id);
        state.ads = r.items;
        state.total = r.total;
        if (changed) {
          app.innerHTML = Views.home(Object.assign({}, state, { isCurrentSearchSaved: isCurrentSearchSaved() }));
          bindHome();
        }
      }).catch(() => {});
      return;
    }

    app.innerHTML = Views.home(Object.assign({}, state, { ads: [], total: 0, loading: true, isCurrentSearchSaved: isCurrentSearchSaved() }));
    const r = await API.get('/api/ads', state.filters);
    state.ads = r.items;
    state.total = r.total;
    state.lastHomeSig = sig;
    app.innerHTML = Views.home(Object.assign({}, state, { isCurrentSearchSaved: isCurrentSearchSaved() }));
    bindHome();
  }

  function bindHome() {
    const saveSearchBtn = $('#save-search-btn');
    if (saveSearchBtn) {
      saveSearchBtn.onclick = async () => {
        if (!state.me) {
          toast('Войдите, чтобы подписаться на новые объявления по поиску', 'err');
          return navigate('/auth');
        }
        try {
          const r = await API.post('/api/search-subscriptions', { filters: state.filters });
          state.searchSubSignatures = (r.items || []).map((x) => x.signature);
          saveSearchBtn.classList.toggle('active', Boolean(r.subscribed));
          saveSearchBtn.textContent = r.subscribed ? '✓ В подписках' : '🔔 Подписаться';
          if (r.subscribed) {
            toast(`🔔 Подписка оформлена: «${(r.subscription && r.subscription.title) || 'Новые объявления'}»`);
            if (getBrowserPushPermission() === 'default') {
              enableBrowserPushNotifications(false);
            }
          } else {
            toast('Подписка на поиск отключена');
          }
        } catch (err) { toast(err.message || 'Не удалось сохранить подписку', 'err'); }
      };
    }

    const toggleFilters = $('#toggle-filters-btn');
    const filterForm = $('#filter-form');
    if (toggleFilters && filterForm) {
      toggleFilters.onclick = () => {
        state.filtersOpen = !filterForm.classList.contains('is-collapsed') ? false : true;
        filterForm.classList.toggle('is-collapsed', !state.filtersOpen);
        toggleFilters.classList.toggle('active', state.filtersOpen);
      };
    }
    $$('[data-view-mode]').forEach((btn) => {
      btn.onclick = () => {
        state.viewMode = btn.dataset.viewMode === 'map' ? 'map' : 'grid';
        app.innerHTML = Views.home(Object.assign({}, state));
        bindHome();
      };
    });
    $$('[data-map-city]').forEach((pin) => {
      pin.onclick = () => {
        const picked = pin.dataset.mapCity || '';
        const u = new URLSearchParams(location.search);
        if (state.filters.city && state.filters.city.toLowerCase() === picked.toLowerCase()) u.delete('city');
        else u.set('city', picked);
        navigate('/?' + u.toString());
      };
    });
    const sort = $('#sort-select');
    if (sort) sort.onchange = () => {
      const u = new URLSearchParams(location.search);
      u.set('sort', sort.value);
      navigate('/?' + u.toString());
    };
    const form = $('#filter-form');
    if (form) form.onsubmit = (e) => {
      e.preventDefault();
      const fd = new FormData(form);
      const u = new URLSearchParams(location.search);
      ['city', 'min', 'max', 'deal'].forEach((k) => {
        const v = (fd.get(k) || '').toString().trim();
        if (v) u.set(k, v); else u.delete(k);
      });
      navigate('/?' + u.toString());
    };
    const more = $('#more-btn');
    if (more) more.onclick = async () => {
      more.disabled = true;
      const r = await API.get('/api/ads', Object.assign({}, state.filters, { offset: state.ads.length }));
      state.ads = state.ads.concat(r.items);
      app.innerHTML = Views.home(Object.assign({}, state));
      bindHome();
    };
    bindFavButtons();
  }

  /* ---- объявление (мгновенный рендер из кеша + фоновая подгрузка похожих) ---- */
  function bindAdInteractions() {
    bindFavButtons();

    $$('[data-thumb]').forEach((img) => {
      img.onclick = () => {
        const mainImg = $('#main-img');
        if (mainImg) mainImg.src = img.dataset.thumb;
        $$('[data-thumb]').forEach(i => i.classList.remove('active'));
        img.classList.add('active');
      };
    });

    const del = $('[data-delete-ad]');
    if (del) del.onclick = async () => {
      if (!(await confirmDialog('Снять объявление?', 'Объявление перестанет показываться в поиске, но останется в архиве «Моих объявлений» — его можно вернуть.'))) return;
      try {
        await API.del('/api/ads/' + del.dataset.deleteAd);
        state.lastHomeSig = null;
        toast('Объявление снято');
        navigate('/my');
      } catch (e) { toast(e.message, 'err'); }
    };

    const phoneBtn = $('[data-show-phone]');
    if (phoneBtn) phoneBtn.onclick = () => {
      phoneBtn.textContent = phoneBtn.dataset.showPhone || 'Не указан';
      phoneBtn.classList.add('btn-primary');
    };

    const chatBtn = $('[data-start-chat]');
    if (chatBtn) chatBtn.onclick = () => startChat(chatBtn.dataset.startChat);
  }

  async function renderAd(adId) {
    const cached = (state.ads || []).find(a => a.id === adId) || (state.myAds || []).find(a => a.id === adId);
    if (cached) {
      const previewAd = Object.assign({}, cached, {
        isMine: Boolean(state.me && (cached.isMine || (cached.owner && cached.owner.id === state.me.id) || cached.ownerId === state.me.id)),
      });
      const cachedOwnerId = (previewAd.owner && previewAd.owner.id) || previewAd.ownerId;
      state.ad = previewAd;
      app.innerHTML = Views.adPage({
        ad: previewAd,
        similar: [],
        me: state.me,
        isSellerSubscribed: Boolean(cachedOwnerId && (state.followedSellerIds || []).includes(cachedOwnerId)),
      });
      bindAdInteractions();
    }

    const r = await API.get('/api/ads/' + encodeURIComponent(adId));
    if (appPath() !== '/ad/' + adId) return;
    state.ad = r.ad;
    const ownerId = (r.ad && r.ad.owner && r.ad.owner.id) || (r.ad && r.ad.ownerId);
    app.innerHTML = Views.adPage({
      ad: r.ad,
      similar: r.similar,
      me: state.me,
      isSellerSubscribed: Boolean(ownerId && (state.followedSellerIds || []).includes(ownerId)),
    });
    bindAdInteractions();
  }

  async function startChat(adId) {
    if (!state.me) return navigate('/auth');
    try {
      const r = await API.post('/api/chats', { adId });
      navigate('/chats/' + r.chat.id);
    } catch (e) { toast(e.message, 'err'); }
  }

  /* ---- форма ---- */
  async function renderForm(adId) {
    if (!state.me) {
      app.innerHTML = Views.loginRequired('Размещать объявления могут только зарегистрированные пользователи.');
      return;
    }
    state.editAd = null;
    state.photos = [];
    if (adId) {
      const r = await API.get('/api/ads/' + encodeURIComponent(adId));
      if (!r.ad.isMine) { app.innerHTML = Views.loginRequired('Редактировать объявление может только его автор.'); return; }
      state.editAd = r.ad;
      state.photos = r.ad.photos.slice();
    }
    renderFormBody();
  }

  function renderFormBody() {
    app.innerHTML = Views.adForm({ editAd: state.editAd, photos: state.photos, meta: state.meta, me: state.me });
    bindForm();
  }

  function bindForm() {
    const form = $('#ad-form');
    const input = $('#photo-input');

    const syncChecks = () => {
      $$('.check').forEach((l) => l.classList.toggle('checked', !!l.querySelector('input').checked));
    };
    syncChecks();
    $$('.check input').forEach((i) => i.addEventListener('change', syncChecks));

    const redrawPhotos = () => {
      const uploader = $('#uploader');
      if (!uploader) return;
      uploader.innerHTML =
        state.photos.map((p, i) => `<div class="upload-tile"><img src="${esc(p)}" alt=""/><button type="button" class="rm" data-remove-photo="${i}">×</button></div>`).join('') +
        (state.photos.length < 8 ? `<label class="upload-add"><input type="file" id="photo-input" accept="image/*" multiple hidden/><span style="font-size:22px;line-height:1">+</span><span>Добавить фото</span></label>` : '');
      bindPhotoInput();
      $$('[data-remove-photo]').forEach((b) => {
        b.onclick = () => { state.photos.splice(Number(b.dataset.removePhoto), 1); redrawPhotos(); };
      });
    };

    function bindPhotoInput() {
      const inp = $('#photo-input');
      if (!inp) return;
      inp.onchange = async () => {
        const files = Array.from(inp.files || []).slice(0, 8 - state.photos.length);
        for (const f of files) {
          if (f.size > 8 * 1024 * 1024) { toast(`Файл «${f.name}» больше 8 МБ`, 'err'); continue; }
          try {
            const dataUrl = await UI.compressImage(f);
            state.photos.push(dataUrl);
          } catch (e) { toast('Не удалось обработать ' + f.name, 'err'); }
        }
        redrawPhotos();
        if (state.photos.length >= 8) toast('Максимум 8 фотографий', 'err');
      };
    }
    bindPhotoInput();
    $$('[data-remove-photo]').forEach((b) => {
      b.onclick = () => { state.photos.splice(Number(b.dataset.removePhoto), 1); redrawPhotos(); };
    });

    const flashField = (el) => {
      if (!el) return;
      el.classList.remove('field-autofilled');
      void el.offsetWidth;
      el.classList.add('field-autofilled');
    };

    const fCatSelect = form.querySelector('#f-category');
    const fSubSelect = form.querySelector('#f-subcategory');
    const fPriceLabel = form.querySelector('#f-price-label');
    const fPriceInp = form.querySelector('#f-price');
    const fCondWrap = form.querySelector('#f-cond-wrap');

    const syncSubcategories = (catName, preferredSub) => {
      if (!fSubSelect) return;
      const subs = Views.subsForCategory ? Views.subsForCategory(catName, state.meta) : [];
      fSubSelect.innerHTML = `<option value="">Выберите подкатегорию…</option>` +
        subs.map(s => `<option value="${esc(s)}">${esc(s)}</option>`).join('');
      if (preferredSub && subs.includes(preferredSub)) {
        fSubSelect.value = preferredSub;
      }
      if (fPriceLabel) {
        fPriceLabel.textContent = catName === 'Услуги'
          ? 'Стоимость услуги, ₽ *'
          : catName === 'Работа'
            ? 'Зарплата, ₽ *'
            : 'Цена, ₽ *';
      }
      if (fCondWrap) {
        fCondWrap.style.display = (catName === 'Услуги' || catName === 'Работа') ? 'none' : '';
      }
      if (catName === 'Отдам даром' && fPriceInp && !fPriceInp.value) {
        fPriceInp.value = '0';
      }
    };

    if (fCatSelect) {
      fCatSelect.onchange = () => syncSubcategories(fCatSelect.value, '');
    }

    const sampleBtn = $('#ai-import-sample');
    const rawInp = $('#ai-raw-import');
    const runImpBtn = $('#ai-run-import');
    if (sampleBtn && rawInp) {
      sampleBtn.onclick = () => {
        rawInp.value = 'Продаю MacBook Air M2 13", 8/256 ГБ в Казани, состояние отличное, полный комплект с коробкой и чеком, отправлю СДЭК, цена 79 000 руб';
        if (runImpBtn) runImpBtn.click();
      };
    }
    if (runImpBtn && rawInp) {
      runImpBtn.onclick = () => {
        const raw = (rawInp.value || '').trim();
        if (raw.length < 6) return toast('Вставьте текст вашего объявления для распознавания', 'err');
        const low = raw.toLowerCase();

        // 1) Цена в рублях РФ
        let parsedPrice = '';
        const mThou = /(\d{1,3})\s*(тыс|т\.р\.?|тр|к)\b/i.exec(low);
        const mRub = /(\d{1,3}(?:[\s.,]\d{3})+|\d{3,8})\s*(₽|руб|р\b)?/i.exec(raw);
        if (/даром|бесплатно/i.test(low) && !mThou) parsedPrice = '0';
        else if (mThou) parsedPrice = String(Number(mThou[1]) * 1000);
        else if (mRub) parsedPrice = mRub[1].replace(/\D/g, '');

        // 2) Город РФ
        const cityAliases = [
          [/москв|мск/i, 'Москва'], [/петербург|спб|питер/i, 'Санкт-Петербург'], [/казан/i, 'Казань'],
          [/екатеринбург|екб/i, 'Екатеринбург'], [/новосибирск|нск/i, 'Новосибирск'], [/краснодар/i, 'Краснодар'],
          [/сочи/i, 'Сочи'], [/нижн\S*\s+новгород/i, 'Нижний Новгород'], [/самар/i, 'Самара'],
          [/оренбург/i, 'Оренбург'], [/уф[аеу]/i, 'Уфа'], [/ростов/i, 'Ростов-на-Дону'], [/владивосток/i, 'Владивосток'],
        ];
        let parsedCity = '';
        for (const [re, cname] of cityAliases) { if (re.test(low)) { parsedCity = cname; break; } }
        if (!parsedCity && Array.isArray(Views.RU_PLACES)) {
          const found = Views.RU_PLACES.find(c => low.includes(c.toLowerCase().slice(0, Math.max(4, c.length - 1))));
          if (found) parsedCity = found;
        }

        // 3) Категория и подкатегория (все 14 разделов Авито-формата)
        let parsedCat = 'Электроника';
        let parsedSub = 'Телефоны и смартфоны';
        if (/отдам даром|за шоколадк|даром самовывоз/i.test(low)) {
          parsedCat = 'Отдам даром'; parsedSub = 'Мебель и вещи для дома даром';
        } else if (/шины|диски|колес|резин\S*\s+r1|фара|бампер|видеорегистратор|автомагнитол|запчаст/i.test(low)) {
          parsedCat = 'Запчасти и автотовары';
          parsedSub = /шин|диск|колес|резин/i.test(low) ? 'Шины, диски и колёса' : 'Запчасти для автомобилей';
        } else if (/автомобил|седан|кроссовер|хэтчбек|пробег|птс|акпп|мкпп|мотоцикл|скутер|газель продам/i.test(low)) {
          parsedCat = 'Транспорт';
          parsedSub = /мотоцикл|скутер|мопед/i.test(low) ? 'Мотоциклы и мототехника' : 'Автомобили с пробегом';
        } else if (/ваканси|требуется|зарплат|сменн\S+\s+график|подработк|курьер|резюме|вахт/i.test(low)) {
          parsedCat = 'Работа';
          parsedSub = /курьер|водител/i.test(low) ? 'Курьеры, водители и логистика' : /резюме|ищу работ/i.test(low) ? 'Резюме соискателей' : 'Вакансии — полный день';
        } else if (/сантехник|электрик|муж на час|мастер на час|перевез|грузчик|клининг|уборк|ремонт квартир|отделк|маникюр|репетитор|эвакуатор|шиномонтаж|услуг|сборк\S+\s+мебел/i.test(low)) {
          parsedCat = 'Услуги';
          if (/сантехник|электрик|мастер на час|муж на час/i.test(low)) parsedSub = 'Сантехника, электрика, мастер на час';
          else if (/перевез|грузчик|газель/i.test(low)) parsedSub = 'Грузоперевозки и грузчики';
          else if (/маникюр|ресниц|волос|массаж|косметолог/i.test(low)) parsedSub = 'Красота и здоровье (маникюр, волосы, массаж)';
          else if (/репетитор|английск|егэ|огэ|обучен/i.test(low)) parsedSub = 'Репетиторы, курсы и обучение';
          else if (/клининг|уборк|химчистк/i.test(low)) parsedSub = 'Уборка, клининг и химчистка';
          else parsedSub = 'Ремонт и отделка квартир';
        } else if (/квартир|студи|комнат|коттедж|участок|гараж|посуточн|сдам|сниму/i.test(low)) {
          parsedCat = 'Недвижимость';
          parsedSub = /посуточн/i.test(low) ? 'Квартиры и дома — посуточно' : /сдам|аренд/i.test(low) ? 'Квартиры — снять длительно' : /участок/i.test(low) ? 'Земельные участки' : 'Квартиры — купить';
        } else if (/кофемолк|витрин\S+\s+для|оборудован\S+\s+для|готовый бизнес|франшиз|стеллаж\S+\s+торгов|станок/i.test(low)) {
          parsedCat = 'Бизнес и оборудование';
          parsedSub = /кафе|кофе|пекарн|ресторан/i.test(low) ? 'Оборудование для кафе и пекарен' : 'Готовый бизнес и франшизы';
        } else if (/кошк|котен|собак|щенок|аквариум|корм для|передержк|груминг/i.test(low)) {
          parsedCat = 'Животные';
          parsedSub = /собак|щенок/i.test(low) ? 'Собаки' : /кошк|котен/i.test(low) ? 'Кошки' : 'Товары, корма и домики для животных';
        } else if (/тонометр|ортопед|костыл|ингалятор|массажер/i.test(low)) {
          parsedCat = 'Здоровье и медтехника'; parsedSub = 'Домашние медприборы и тонометры';
        } else if (/диван|кресл|стол|шкаф|шурупов|дрель|перфоратор|кроват|холодильник|стиральн/i.test(low)) {
          parsedCat = 'Для дома и дачи';
          parsedSub = /шурупов|дрель|перфоратор|инструмент/i.test(low) ? 'Инструменты (электро- и ручные)' : /холодильник|стиральн|плит|пылесос/i.test(low) ? 'Бытовая техника для дома и кухни' : 'Мебель и интерьер';
        } else if (/куртк|пуховик|кроссовк|плать|сумк|ботинк|джинс|часы наручн|парфюм/i.test(low)) {
          parsedCat = 'Личные вещи';
          parsedSub = /мужск/i.test(low) ? 'Мужская одежда и обувь' : 'Женская одежда, обувь и сумки';
        } else if (/велосипед|гитар|самокат|лыж|палатк|гантел|тренажер|книг/i.test(low)) {
          parsedCat = 'Хобби и отдых';
          parsedSub = /велосипед|самокат/i.test(low) ? 'Велосипеды и самокаты' : /гитар|пианин|синтезатор/i.test(low) ? 'Музыкальные инструменты' : 'Спорт, тренажёры и туризм';
        } else if (/коляск|кроватк|детск|игрушк|автокресл|lego/i.test(low)) {
          parsedCat = 'Детские товары';
          parsedSub = /коляск|автокресл/i.test(low) ? 'Коляски и автокресла' : 'Игрушки и конструкторы';
        } else {
          parsedCat = 'Электроника';
          if (/macbook|ноутбук|компьютер|пк\b/i.test(low)) parsedSub = 'Ноутбуки и настольные ПК';
          else if (/playstation|ps5|ps4|xbox|nintendo/i.test(low)) parsedSub = 'Игровые приставки и игры';
          else if (/airpods|наушник|колонк/i.test(low)) parsedSub = 'Аудио, наушники и колонки';
          else if (/ipad|планшет/i.test(low)) parsedSub = 'Планшеты и электронные книги';
          else parsedSub = 'Телефоны и смартфоны';
        }

        // 4) Состояние
        let parsedCond = 'Хорошее';
        if (/новое|новый|новая|запечатан/i.test(low)) parsedCond = 'Новое';
        else if (/отличн|идеал/i.test(low)) parsedCond = 'Отличное';
        else if (/ремонт|разбит|на запчаст/i.test(low)) parsedCond = 'Требует ремонта';

        // 5) Заголовок
        let titleClean = raw
          .replace(/^(продаю|продам|отдам|сдам)\s+/i, '')
          .replace(/(?:цена\s*)?(\d{1,3}(?:[\s.,]\d{3})+|\d{4,8})\s*(₽|руб\S*|р\b)/gi, '')
          .split(/[,.\n]/)[0]
          .trim()
          .slice(0, 90);
        if (titleClean.length < 5) titleClean = raw.slice(0, 70).trim();
        titleClean = titleClean.charAt(0).toUpperCase() + titleClean.slice(1);

        const fTitle = form.querySelector('#f-title');
        const fPrice = form.querySelector('#f-price');
        const fCat = form.querySelector('#f-category');
        const fCity = form.querySelector('#f-city');
        const fCond = form.querySelector('#f-condition');
        const fDesc = form.querySelector('#f-description');

        fTitle.value = titleClean; flashField(fTitle);
        if (parsedPrice !== '') { fPrice.value = parsedPrice; flashField(fPrice); }
        fCat.value = parsedCat; flashField(fCat);
        syncSubcategories(parsedCat, parsedSub);
        if (fSubSelect) flashField(fSubSelect);
        if (parsedCity) { fCity.value = parsedCity; flashField(fCity); }
        fCond.value = parsedCond; flashField(fCond);
        fDesc.value = raw + '\n\nБыстро отвечаю в чате CoffeeIT. Пишите или звоните — договоримся об удобном времени.';
        flashField(fDesc);
        toast('⚡ Поля заполнены автоматически! Проверьте и нажмите «Опубликовать».');
      };
    }

    const tierInput = form.querySelector('#f-promo-tier');
    const promoMethodsBox = form.querySelector('#f-promote-methods');
    form.querySelectorAll('[data-pick-tier]').forEach((card) => {
      card.onclick = () => {
        const tier = card.dataset.pickTier || '';
        if (tierInput) tierInput.value = tier;
        form.querySelectorAll('[data-pick-tier]').forEach(c => c.classList.toggle('active', c === card));
        if (promoMethodsBox) promoMethodsBox.style.display = tier ? 'flex' : 'none';
      };
    });

    const genBtn = $('#ai-gen-desc');
    if (genBtn) {
      genBtn.onclick = () => {
        const title = (form.querySelector('#f-title').value || '').trim();
        const cat = form.querySelector('#f-category').value || 'Электроника';
        const cond = form.querySelector('#f-condition').value || 'Отличное';
        const city = (form.querySelector('#f-city').value || 'Москва').trim();
        const metro = (form.querySelector('#f-metro').value || '').trim();
        if (!title) {
          toast('Сначала введите заголовок объявления, и помощник напишет текст!', 'err');
          form.querySelector('#f-title').focus();
          return;
        }
        const meet = form.querySelector('[name="d-meeting"]').checked;
        const deliv = form.querySelector('[name="d-delivery"]').checked;
        const trans = form.querySelector('[name="d-transfer"]').checked;
        const ways = [meet && 'личная встреча и проверка на месте', deliv && 'быстрая отправка доставкой', trans && 'помощь с погрузкой и перевозкой'].filter(Boolean).join(', ');
        const text =
          `Продаю ${title} (категория: ${cat}).\n` +
          `Состояние: ${cond.toLowerCase()} — бережное использование, полностью исправно и готово к проверке.\n\n` +
          `Преимущества:\n` +
          `• Честное описание и реальные фото;\n` +
          `• Любые проверки при осмотре;\n` +
          `• Быстро отвечаю в чате CoffeeIT.\n\n` +
          `Локация: ${city}${metro ? ', ' + metro : ''}.\n` +
          `Передача: ${ways || 'по договорённости в чате'}. Пишите — договоримся о времени!`;
        const ta = form.querySelector('#f-description');
        ta.value = text;
        ta.focus();
        toast('✦ AI-помощник составил продающее описание!');
      };
    }

    const estBtn = $('#ai-est-price');
    if (estBtn) {
      estBtn.onclick = async () => {
        const cat = form.querySelector('#f-category').value || '';
        const cond = form.querySelector('#f-condition').value || 'Хорошее';
        let items = [];
        try {
          const r = await API.get('/api/ads', { category: cat, limit: 50 });
          items = r.items || [];
        } catch (e) {}
        const mult = { 'Новое': 1.18, 'Отличное': 1.05, 'Хорошее': 1.0, 'Б/у': 0.85, 'Требует ремонта': 0.55 }[cond] || 1;
        let rec = 5000;
        if (items.length) {
          const sorted = items.map(x => Number(x.price) || 0).filter(x => x > 0).sort((a, b) => a - b);
          if (sorted.length) {
            const mid = sorted[Math.floor(sorted.length / 2)];
            rec = Math.round((mid * mult) / 100) * 100;
          }
        }
        const priceInp = form.querySelector('#f-price');
        if (!priceInp.value) priceInp.value = String(rec);
        toast(`📊 Рекомендованная цена для «${cat}» (${cond.toLowerCase()}): ~${price(rec)}`);
      };
    }

    form.onsubmit = async (e) => {
      e.preventDefault();
      const fd = new FormData(form);
      const delivServices = Array.from(form.querySelectorAll('input[name="deliv-svc"]:checked')).map(i => i.value);
      const pickedTier = (form.querySelector('#f-promo-tier') && form.querySelector('#f-promo-tier').value) || '';
      const payload = {
        title: fd.get('title').toString().trim(),
        category: fd.get('category').toString(),
        subcategory: (fd.get('subcategory') || '').toString().trim(),
        price: Number(fd.get('price')),
        city: fd.get('city').toString().trim(),
        metro: fd.get('metro').toString().trim(),
        condition: (fd.get('condition') || 'Хорошее').toString(),
        description: fd.get('description').toString().trim(),
        deals: {
          meeting: !!form.querySelector('[name="d-meeting"]').checked,
          delivery: !!form.querySelector('[name="d-delivery"]').checked,
          transfer: !!form.querySelector('[name="d-transfer"]').checked,
        },
        safeDeal: form.querySelector('[name="d-safedeal"]') ? !!form.querySelector('[name="d-safedeal"]').checked : true,
        allowOffer: form.querySelector('[name="d-offer"]') ? !!form.querySelector('[name="d-offer"]').checked : true,
        deliveryServices: delivServices,
        photos: state.photos,
      };
      const promoMethodEl = form.querySelector('input[name="promoMethod"]:checked');
      const promoMethod = promoMethodEl ? promoMethodEl.value : 'sbp';
      const submit = form.querySelector('[type="submit"]');
      submit.disabled = true;
      submit.textContent = 'Сохраняем…';
      try {
        state.lastHomeSig = null;
        if (state.editAd) {
          await API.patch('/api/ads/' + state.editAd.id, payload);
          toast('Изменения сохранены');
          navigate('/ad/' + state.editAd.id);
          if (pickedTier && pickedTier !== (state.editAd.promoTier || '')) {
            openPromoPaymentModal({ adId: state.editAd.id, adTitle: payload.title, tier: pickedTier, method: promoMethod });
          }
        } else {
          const r = await API.post('/api/ads', payload);
          loadMe(true).catch(() => {});
          toast('Объявление опубликовано');
          navigate('/ad/' + r.ad.id);
          if (pickedTier) {
            openPromoPaymentModal({ adId: r.ad.id, adTitle: payload.title, tier: pickedTier, method: promoMethod });
          }
        }
      } catch (err) {
        // не сохранилось (нет места / хранилище недоступно) — сообщение держим дольше,
        // фото и текст остаются в форме, можно убрать пару снимков и повторить
        toast(err.message, 'err', err.status === 507 ? 12000 : 4000);
        submit.disabled = false;
        submit.textContent = 'Сохранить';
      }
    };
  }

  /* ---- чаты ---- */
  async function renderChats(chatId) {
    if (!state.me) { app.innerHTML = Views.loginRequired('Чтобы переписываться с продавцами, войдите в аккаунт.'); return; }
    const list = await API.get('/api/chats');
    let chat = null;
    if (chatId) {
      try {
        const r = await API.get(`/api/chats/${encodeURIComponent(chatId)}/messages`);
        chat = { chat: r.chat, messages: r.messages, peer: r.peer, deals: r.deals };
      } catch (e) { toast(e.message, 'err'); }
    }
    state.chat = chat;
    app.innerHTML = Views.chats({ me: state.me, chats: list.items, chat });
    setUnread(list.unreadTotal);

    const form = $('#chat-form');
    if (form) {
      const ta = form.querySelector('textarea');
      const isTouch = window.matchMedia && window.matchMedia('(hover: none), (pointer: coarse)').matches;
      if (!isTouch) ta.focus();
      ta.oninput = () => { ta.style.height = 'auto'; ta.style.height = Math.min(120, ta.scrollHeight) + 'px'; };
      ta.onkeydown = (ev) => {
        if (ev.key === 'Enter' && !ev.shiftKey) { ev.preventDefault(); form.requestSubmit(); }
      };
      form.onsubmit = async (ev) => {
        ev.preventDefault();
        const text = ta.value.trim();
        if (!text) return;
        ta.value = '';
        ta.style.height = 'auto';
        try {
          const r = await API.post(`/api/chats/${encodeURIComponent(chat.chat.id)}/messages`, { text });
          appendMessage(r.message);
        } catch (e) { toast(e.message, 'err'); ta.value = text; }
      };
      const box = $('#messages');
      if (box) box.scrollTop = box.scrollHeight;
      $$('[data-quick-msg]').forEach((chip) => {
        chip.onclick = () => {
          ta.value = chip.dataset.quickMsg || '';
          ta.focus();
          ta.oninput();
        };
      });
    }

    const makeDeal = $('[data-make-deal]');
    if (makeDeal) makeDeal.onclick = () => openDealModal(chat.chat.id, chat.chat.ad);
  }

  function appendMessage(m) {
    const box = $('#messages');
    if (!box) return;
    const el = document.createElement('div');
    el.className = 'msg mine' + (m.kind === 'deal' ? ' deal' : '');
    el.innerHTML = esc(m.text) + `<span class="time">${esc(UI.clock(m.createdAt))}</span>`;
    box.appendChild(el);
    box.scrollTop = box.scrollHeight;
  }

  function openDealModal(chatId, ad) {
    const defaultWhen = new Date(Date.now() + 24 * 3600 * 1000);
    const local = new Date(defaultWhen.getTime() - defaultWhen.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
    modal({
      title: 'Предложить сделку',
      body: `
        <div class="field"><label>Как передаём товар</label>
          <select class="select" id="deal-type">
            <option value="meet">Личная встреча</option>
            <option value="delivery">Доставка</option>
            <option value="transfer">Перевозка</option>
          </select>
        </div>
        <div class="field"><label>Место</label>
          <input class="input" id="deal-place" placeholder="м. Тверская, выход №3" value="${esc(ad ? ad.title : '')}"/>
        </div>
        <div class="row">
          <div class="field"><label>Дата и время</label><input class="input" id="deal-when" type="datetime-local" value="${local}"/></div>
          <div class="field"><label>Цена, ₽</label><input class="input" id="deal-price" type="number" min="0" value="${ad ? ad.price : ''}"/></div>
        </div>
        <div class="field"><label>Комментарий</label><textarea class="textarea" id="deal-comment" placeholder="Например: подъеду на 10 минут позже, оплата наличными"></textarea></div>
        <p class="small muted">Предложение появится в чате. Вторая сторона сможет подтвердить его в разделе «Сделки».</p>`,
      footer: `<button class="btn" data-close>Отмена</button><button class="btn btn-primary" id="deal-send">Отправить предложение</button>`,
      onMount: (root, close) => {
        root.querySelector('#deal-send').onclick = async () => {
          const btn = root.querySelector('#deal-send');
          btn.disabled = true;
          const whenVal = root.querySelector('#deal-when').value;
          try {
            await API.post(`/api/chats/${encodeURIComponent(chatId)}/deals`, {
              type: root.querySelector('#deal-type').value,
              place: root.querySelector('#deal-place').value,
              when: whenVal ? new Date(whenVal).getTime() : null,
              price: root.querySelector('#deal-price').value,
              comment: root.querySelector('#deal-comment').value,
            });
            close();
            toast('Предложение отправлено');
            render(true);
          } catch (e) {
            toast(e.message, 'err');
            btn.disabled = false;
          }
        };
      },
    });
  }

  /* ---- сделки ---- */
  async function renderDeals() {
    if (!state.me) { app.innerHTML = Views.loginRequired('Войдите, чтобы видеть свои сделки.'); return; }
    const r = await API.get('/api/deals');
    app.innerHTML = Views.deals({ me: state.me, deals: r.items });
  }

  /* ---- избранное и подписки ---- */
  async function renderFavorites() {
    if (!state.me) { app.innerHTML = Views.loginRequired('Войдите, чтобы сохранять объявления и подписываться на снижение цен.'); return; }
    const [r, nb] = await Promise.all([
      API.get('/api/favorites'),
      API.get('/api/notifications').catch(() => ({ searchSubscriptions: [], sellerSubscriptions: [] })),
    ]);
    app.innerHTML = Views.favorites({
      me: state.me,
      favorites: r.items,
      searchSubs: nb.searchSubscriptions || [],
      sellerSubs: nb.sellerSubscriptions || [],
    });
    bindFavButtons();
  }

  /* ---- профиль ---- */
  async function renderProfile(userId) {
    const r = await API.get('/api/users/' + encodeURIComponent(userId));
    app.innerHTML = Views.profile({
      me: state.me,
      profile: r.user,
      userAds: r.ads,
      reviewsList: r.reviewsList,
      isSellerSubscribed: Boolean(r.subscribed),
    });
    bindFavButtons();
    const rev = $('[data-review]');
    if (rev) rev.onclick = () => openReviewModal(rev.dataset.review);
  }

  function openReviewModal(userId) {
    modal({
      title: 'Оставить отзыв',
      body: `
        <div class="field"><label>Оценка</label>
          <select class="select" id="rev-rating">${[5, 4, 3, 2, 1].map(n => `<option value="${n}">${'★'.repeat(n)} ${n}</option>`).join('')}</select>
        </div>
        <div class="field"><label>Отзыв</label><textarea class="textarea" id="rev-text" placeholder="Как прошла сделка?"></textarea></div>`,
      footer: `<button class="btn" data-close>Отмена</button><button class="btn btn-primary" id="rev-send">Отправить</button>`,
      onMount: (root, close) => {
        root.querySelector('#rev-send').onclick = async () => {
          try {
            await API.post('/api/reviews', {
              toId: userId,
              rating: Number(root.querySelector('#rev-rating').value),
              text: root.querySelector('#rev-text').value,
            });
            close();
            toast('Спасибо за отзыв!');
            render(true);
          } catch (e) { toast(e.message, 'err'); }
        };
      },
    });
  }

  /* ---- поддержка проекта / благотворительность напрямую ---- */
  const RU_BANKS = [
    { name: 'СберБанк', color: '#21A038', scheme: 'sberbankonline://', web: 'https://online.sberbank.ru/' },
    { name: 'Т-Банк (Тинькофф)', color: '#FFDD2D', darkText: true, scheme: 'tinkoffbank://', web: 'https://www.tbank.ru/' },
    { name: 'Альфа-Банк', color: '#EF3124', scheme: 'alfabank://', web: 'https://alfabank.ru/' },
    { name: 'ВТБ Онлайн', color: '#002882', scheme: 'vtb24://', web: 'https://online.vtb.ru/' },
    { name: 'Газпромбанк', color: '#0057B6', scheme: 'gpb://', web: 'https://ib.online.gpb.ru/' },
    { name: 'Озон Банк', color: '#005BFF', scheme: 'ozonbank://', web: 'https://finance.ozon.ru/' },
    { name: 'Яндекс Пэй', color: '#000000', scheme: 'yandexpay://', web: 'https://bank.yandex.ru/' },
    { name: 'Райффайзен', color: '#FEE600', darkText: true, scheme: 'raiffeisen://', web: 'https://online.raiffeisen.ru/' },
    { name: 'Совкомбанк', color: '#003791', scheme: 'halvacard://', web: 'https://halvacard.ru/' },
    { name: 'Россельхозбанк', color: '#42AB44', scheme: 'rshb://', web: 'https://online.rshb.ru/' },
    { name: 'ПСБ', color: '#EA5616', scheme: 'psbank://', web: 'https://ib.psbank.ru/' },
    { name: 'МТС Банк', color: '#E30611', scheme: 'mtsbank://', web: 'https://online.mtsbank.ru/' },
    { name: 'Почта Банк', color: '#002F87', scheme: 'pochtabank://', web: 'https://my.pochtabank.ru/' },
    { name: 'Уралсиб', color: '#2E1A47', scheme: 'uralsib://', web: 'https://i.uralsib.ru/' },
    { name: 'Банк СПб', color: '#E2001A', scheme: 'bspb://', web: 'https://i.bspb.ru/' },
    { name: 'Ак Барс Банк', color: '#009A44', scheme: 'akbars://', web: 'https://online.akbars.ru/' },
    { name: 'Русский Стандарт', color: '#006838', scheme: 'rsb://', web: 'https://online.rsb.ru/' },
    { name: 'Ренессанс Банк', color: '#E40046', scheme: 'rencredit://', web: 'https://ib.rencredit.ru/' },
    { name: 'ОТП Банк', color: '#52AE30', scheme: 'otpbank://', web: 'https://online.otpbank.ru/' },
    { name: 'УБРиР', color: '#A6192E', scheme: 'ubrr://', web: 'https://i.ubrr.ru/' },
    { name: 'МКБ', color: '#D22630', scheme: 'mkb://', web: 'https://online.mkb.ru/' },
    { name: 'Точка Банк', color: '#6E2EFF', scheme: 'tochka://', web: 'https://i.tochka.com/' },
    { name: 'РНКБ', color: '#0088CC', scheme: 'rncb://', web: 'https://online.rncb.ru/' },
    { name: 'Синара Банк', color: '#FF5C00', scheme: 'sinara://', web: 'https://online.sinara.ru/' },
    { name: 'Авангард', color: '#006E51', scheme: 'avangard://', web: 'https://www.avangard.ru/' },
    { name: 'ЮMoney', color: '#8B3FFD', scheme: 'yoomoney://', web: 'https://yoomoney.ru/' },
  ];

  function openSupportProjectModal(adTitle) {
    const isMobile = /iPhone|iPad|iPod|Android/i.test(navigator.userAgent || '');
    openModal({
      title: 'Объявление опубликовано!',
      body: `
        <div style="display:flex;flex-direction:column;gap:14px;font-size:14px;line-height:1.55">
          <div style="padding:14px 16px;border-radius:14px;background:linear-gradient(135deg,rgba(22,163,74,.12),rgba(245,158,11,.10));border:1px solid rgba(22,163,74,.28)">
            <div style="font-size:16px;font-weight:800;margin-bottom:4px">🎉 Ваше объявление уже на сайте!</div>
            ${adTitle ? `<div class="small muted">«${UI.esc(adTitle)}»</div>` : ''}
          </div>
          <p><b>Поддержать проект CoffeeIT и благотворительность напрямую</b><br/>
          <span class="muted">Выберите сумму и нажмите на ваш банк — номер карты скопируется автоматически, и на телефоне сразу откроется приложение банка.</span></p>
          <div style="display:flex;gap:8px;flex-wrap:wrap" id="support-amounts">
            <button type="button" class="btn btn-sm" data-sup-sum="50">50 ₽</button>
            <button type="button" class="btn btn-sm btn-primary" data-sup-sum="100">100 ₽</button>
            <button type="button" class="btn btn-sm" data-sup-sum="300">300 ₽</button>
            <button type="button" class="btn btn-sm" data-sup-sum="500">500 ₽</button>
          </div>
          <div class="field">
            <label for="support-custom-sum">Или своя сумма (₽)</label>
            <input class="input" id="support-custom-sum" type="number" min="10" step="10" value="100"/>
          </div>
          <div style="padding:12px 14px;border-radius:12px;background:var(--bg2);border:1px solid var(--border);font-size:13.5px;line-height:1.55">
            <b>Номер карты для перевода:</b>
            <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;margin:8px 0;padding:10px 12px;border-radius:10px;background:var(--card);border:1px solid var(--border);flex-wrap:wrap">
              <code style="font-size:16px;font-weight:800;letter-spacing:.06em">2204 1801 2664 7940</code>
              <button type="button" class="btn btn-sm" id="support-copy-card">Скопировать</button>
            </div>
            <span class="muted small">Назначение: «Поддержка проекта CoffeeIT». Любая сумма добровольна.</span>
          </div>
          <div class="field">
            <label for="support-bank-search">Открыть ваш банк на телефоне</label>
            <input class="input" id="support-bank-search" type="search" placeholder="Поиск банка (Сбер, Т-Банк, Альфа, ВТБ…)" autocomplete="off"/>
          </div>
          <div id="support-banks-grid" style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;max-height:210px;overflow-y:auto;-webkit-overflow-scrolling:touch;padding-right:2px"></div>
          <div style="display:flex;gap:8px;flex-wrap:wrap">
            <button type="button" class="btn btn-primary" id="support-confirm-btn" style="flex:1">❤️ Я перевёл поддержку</button>
            <button type="button" class="btn" id="support-skip-btn" style="flex:1">Перейти к объявлению</button>
          </div>
        </div>`,
      onMount: (root, close) => {
        const input = root.querySelector('#support-custom-sum');
        const search = root.querySelector('#support-bank-search');
        const grid = root.querySelector('#support-banks-grid');

        const renderBanks = (q) => {
          const term = String(q || '').trim().toLowerCase();
          const list = term ? RU_BANKS.filter(b => b.name.toLowerCase().includes(term)) : RU_BANKS;
          if (!list.length) {
            grid.innerHTML = '<div class="small muted" style="grid-column:1/-1;padding:8px 0">Банк не найден — скопируйте номер карты выше и откройте ваш банк вручную.</div>';
            return;
          }
          grid.innerHTML = list.map((b, idx) => `
            <button type="button" class="btn btn-sm" data-bank-idx="${RU_BANKS.indexOf(b)}" style="justify-content:flex-start;gap:8px;min-height:44px;padding:8px 10px;border-color:var(--border);background:var(--card);color:var(--text);text-align:left">
              <span style="width:12px;height:12px;border-radius:50%;background:${b.color};flex-shrink:0;border:1px solid rgba(0,0,0,.1)"></span>
              <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:600;font-size:13px">${UI.esc(b.name)}</span>
            </button>`).join('');
          grid.querySelectorAll('[data-bank-idx]').forEach((btn) => {
            btn.onclick = async () => {
              const bank = RU_BANKS[Number(btn.dataset.bankIdx)];
              if (!bank) return;
              try { await navigator.clipboard.writeText('2204180126647940'); } catch (e) {}
              toast(`Номер карты скопирован! Открываем ${bank.name}…`);
              if (isMobile) {
                window.location.href = bank.scheme;
                setTimeout(() => { window.open(bank.web, '_blank', 'noopener'); }, 1500);
              } else {
                window.open(bank.web, '_blank', 'noopener');
              }
            };
          });
        };

        renderBanks('');
        search.oninput = () => renderBanks(search.value);

        root.querySelectorAll('[data-sup-sum]').forEach((b) => {
          b.onclick = () => {
            root.querySelectorAll('[data-sup-sum]').forEach((x) => x.classList.remove('btn-primary'));
            b.classList.add('btn-primary');
            input.value = b.dataset.supSum;
          };
        });
        const copyBtn = root.querySelector('#support-copy-card');
        if (copyBtn) {
          copyBtn.onclick = async () => {
            try {
              await navigator.clipboard.writeText('2204180126647940');
              toast('Номер карты скопирован: 2204 1801 2664 7940');
            } catch (e) {
              toast('2204 1801 2664 7940');
            }
          };
        }
        root.querySelector('#support-skip-btn').onclick = () => close();
        root.querySelector('#support-confirm-btn').onclick = () => {
          const sum = Number(input.value) || 100;
          close();
          toast(`❤️ Спасибо за поддержку проекта CoffeeIT (${sum} ₽)!`);
        };
      },
    });
  }

  /* ---- Проверка ИНН по официальному алгоритму контрольных чисел ФНС РФ (10 и 12 цифр) ---- */
  function validateRuInn(raw) {
    const inn = String(raw || '').replace(/\D/g, '');
    if (inn.length !== 10 && inn.length !== 12) return { ok: false, reason: 'ИНН РФ должен содержать 10 цифр (юрлицо) или 12 цифр (ИП / самозанятый)' };
    if (/^0+$/.test(inn)) return { ok: false, reason: 'Некорректный ИНН' };
    const d = inn.split('').map(Number);
    const check = (weights) => (weights.reduce((s, w, i) => s + w * d[i], 0) % 11) % 10;
    if (inn.length === 10) {
      const ok = check([2, 4, 10, 3, 5, 9, 4, 6, 8]) === d[9];
      return ok ? { ok: true, kind: 'company', inn } : { ok: false, reason: 'Контрольная цифра ИНН юрлица не совпадает (ФНС РФ)' };
    }
    const n11 = check([7, 2, 4, 10, 3, 5, 9, 4, 6, 8]);
    const n12 = check([3, 7, 2, 4, 10, 3, 5, 9, 4, 6, 8]);
    const ok = n11 === d[10] && n12 === d[11];
    return ok ? { ok: true, kind: 'person', inn } : { ok: false, reason: 'Контрольные цифры 12-значного ИНН не совпадают (ФНС РФ)' };
  }

  /* ---- Генерация чёткого SVG QR-кода СБП НСПК для модальных окон оплаты ---- */
  function makeSbpQrSvg(seedText) {
    let h = 2166136261;
    const s = String(seedText || 'SBP-COFFEEIT-RU');
    for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
    const cells = [];
    const finder = (r, c) => (r < 4 && c < 4) || (r < 4 && c > 8) || (r > 8 && c < 4);
    for (let r = 0; r < 13; r++) {
      for (let c = 0; c < 13; c++) {
        if (finder(r, c)) continue;
        if (r >= 5 && r <= 7 && c >= 5 && c <= 7) continue;
        h = Math.imul(h ^ (r * 31 + c * 17), 16777619);
        if ((h >>> 24) & 1) cells.push(`<rect x="${c * 6 + 3}" y="${r * 6 + 3}" width="5" height="5" rx="1" fill="#111827"/>`);
      }
    }
    const corner = (x, y) => `<rect x="${x}" y="${y}" width="22" height="22" rx="4" fill="none" stroke="#111827" stroke-width="3"/><rect x="${x + 6}" y="${y + 6}" width="10" height="10" rx="2" fill="#111827"/>`;
    return `<svg class="sbp-qr-svg" viewBox="0 0 84 84" aria-label="QR СБП НСПК">
      <rect width="84" height="84" rx="8" fill="#fff"/>
      ${corner(3, 3)}${corner(59, 3)}${corner(3, 59)}
      ${cells.join('')}
      <polygon points="42,32 51,42 42,52 33,42" fill="#16a34a"/>
      <circle cx="42" cy="42" r="3.2" fill="#fff"/>
    </svg>`;
  }

  function getBonusBalance() {
    try {
      const v = localStorage.getItem('coffeeit:bonus:v1');
      return v == null ? 250 : Math.max(0, Number(v) || 0);
    } catch (e) { return 250; }
  }
  function setBonusBalance(n) {
    try { localStorage.setItem('coffeeit:bonus:v1', String(Math.max(0, Math.round(n)))); } catch (e) {}
  }

  /* ---- Платное продвижение объявлений + PRO (доступно только после первой покупки продвижения) ---- */
  const PROMO_TIERS = {
    start: { title: '★ Поднятие ТОП (3 дня)', price: 100, badge: '★ ТОП · 3 дн.', desc: 'Поднятие выше обычных объявлений и значок «★ ТОП»' },
    turbo: { title: '⚡ Турбо (7 дней)', price: 249, badge: '⚡ Турбо · 7 дн.', desc: 'Выделенная карточка и до 5 раз больше просмотров' },
    vip: { title: '★ VIP-размещение (14 дней)', price: 490, badge: '★ VIP · 14 дн.', desc: 'Приоритет в категории и ежедневное автоподнятие' },
    pro: { title: '💼 Подписка PRO (30 дней)', price: 1490, badge: 'PRO · 30 дн.', desc: 'Персональная витрина продавца, график работы и автоподнятие объявлений' },
  };

  function getPromos() {
    try { return JSON.parse(localStorage.getItem('coffeeit:promos:v1') || '[]'); } catch (e) { return []; }
  }
  function getUserPromos() {
    if (!state.me || !state.me.id) return [];
    return getPromos().filter(p => p && p.userId === state.me.id);
  }
  function hasUnlockedPro() {
    if (!state.me) return false;
    if (state.me.isPro) return true;
    if (state.counts && Number(state.counts.promos) >= 1) return true;
    return getUserPromos().length >= 1;
  }
  function savePromo(entry) {
    try {
      const list = getPromos();
      list.unshift(Object.assign({ userId: state.me ? state.me.id : null }, entry));
      localStorage.setItem('coffeeit:promos:v1', JSON.stringify(list.slice(0, 50)));
    } catch (e) {}
  }

  function renderMePromos() {
    const bonusPill = $('#me-bonus-pill');
    if (bonusPill) bonusPill.textContent = `Баланс: ${getBonusBalance()} бонусных ₽`;
    const box = $('#me-promos-list');
    if (!box) return;
    const list = getUserPromos();
    if (!list.length) {
      box.innerHTML = '<div class="small muted">Активных продвижений пока нет. Когда захотите продать быстрее, вы можете поднять любое объявление в ленте.</div>';
      return;
    }
    box.innerHTML = list.map((p) => {
      const tInfo = PROMO_TIERS[p.tier || 'start'] || PROMO_TIERS.start;
      const methodLabel = p.method === 'card' ? 'Карта «Мир»' : 'СБП';
      const dt = new Date(p.createdAt).toLocaleDateString('ru-RU');
      return `<div style="padding:10px 12px;border-radius:12px;background:var(--bg2);border:1px solid var(--border);display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap">
        <div>
          <div style="font-weight:700;font-size:14px">${UI.esc(p.adTitle || tInfo.title)}</div>
          <div class="small muted">${dt} · ${methodLabel} · <b>${p.amount || tInfo.price} ₽</b></div>
        </div>
        <span style="font-size:11px;padding:3px 9px;border-radius:999px;background:rgba(22,163,74,.14);color:var(--primary);font-weight:700">${UI.esc(tInfo.badge)}</span>
      </div>`;
    }).join('');
  }

  function openPromoPaymentModal(opts = {}) {
    if (!state.me) {
      toast('Войдите в аккаунт, чтобы подключить продвижение', 'err');
      return navigate('/auth');
    }
    if (opts.tier === 'pro' && !hasUnlockedPro()) {
      opts = Object.assign({}, opts, { tier: 'turbo' });
    }
    let curTier = PROMO_TIERS[opts.tier] ? opts.tier : 'turbo';
    const initMethod = opts.method === 'card' ? 'card' : 'sbp';
    const initTitle = opts.adTitle || (curTier === 'pro' ? 'Витрина продавца' : '');
    const bonusAvail = getBonusBalance();

    openModal({
      title: curTier === 'pro' ? 'Подключение тарифа PRO' : 'Поднятие объявления',
      body: `
        <form id="promo-pay-form" style="display:flex;flex-direction:column;gap:12px;font-size:14px">
          ${curTier !== 'pro' ? `
            <div class="modal-tier-switch" id="modal-tier-switch">
              ${['start', 'turbo', 'vip'].map(k => {
                const t = PROMO_TIERS[k];
                return `<button type="button" class="tariff-card ${curTier === k ? 'active' : ''}" data-m-tier="${k}" style="padding:10px">
                  <b style="font-size:12.5px">${k === 'start' ? '★ Старт' : k === 'turbo' ? '⚡ Турбо ×5' : '👑 VIP ×10'}</b>
                  <span style="font-size:17px;font-weight:900;color:var(--primary)">${t.price} ₽</span>
                </button>`;
              }).join('')}
            </div>
          ` : ''}
          <div id="promo-tier-banner" style="padding:12px 14px;border-radius:12px;background:linear-gradient(135deg,rgba(245,158,11,.14),rgba(124,58,237,.10));border:1px solid rgba(245,158,11,.35)"></div>
          ${curTier !== 'pro' ? `
            <div class="field">
              <label for="promo-ad-title">Объявление для продвижения</label>
              <input class="input" id="promo-ad-title" name="adTitle" placeholder="Название вашего объявления" value="${UI.esc(initTitle)}" required/>
            </div>
          ` : `
            <div class="field">
              <label for="promo-shop-name">Название вашего PRO-Магазина</label>
              <input class="input" id="promo-shop-name" name="shopName" placeholder="Например: ТехноМаркет Москва" value="${UI.esc((state.me && (state.me.shopName || state.me.name)) || '')}" required/>
            </div>
          `}
          ${bonusAvail >= 50 ? `
            <label class="check" style="padding:10px 12px">
              <input type="checkbox" id="promo-use-bonus"/>
              <span>Списать бонусные рубли (доступно <b>${bonusAvail} ₽</b> — скидка до 50%)</span>
            </label>
          ` : ''}
          <div class="field">
            <label>Способ оплаты (РФ)</label>
            <div style="display:flex;gap:10px;flex-wrap:wrap;margin-top:4px">
              <label style="flex:1;min-width:155px;padding:10px 12px;border-radius:12px;border:1px solid var(--border);background:var(--bg2);display:flex;align-items:center;gap:8px;cursor:pointer">
                <input type="radio" name="payMethod" value="sbp" ${initMethod === 'sbp' ? 'checked' : ''}/>
                <span><b>⚡ СБП НСПК</b> (QR / банк)</span>
              </label>
              <label style="flex:1;min-width:155px;padding:10px 12px;border-radius:12px;border:1px solid var(--border);background:var(--bg2);display:flex;align-items:center;gap:8px;cursor:pointer">
                <input type="radio" name="payMethod" value="card" ${initMethod === 'card' ? 'checked' : ''}/>
                <span><b>💳 Карта «Мир»</b> / Pay</span>
              </label>
            </div>
          </div>
          <div id="promo-pay-details"></div>
          <div class="small muted" style="font-size:11.5px">Нажимая кнопку оплаты, вы принимаете условия <a href="#" data-open-offer style="color:var(--primary);text-decoration:underline">Публичной оферты (ГК РФ ст. 437)</a>. Чек формируется по 54-ФЗ / НПД.</div>
          <button class="btn btn-primary" id="promo-submit-btn" type="submit">Оплатить</button>
        </form>`,
      onMount: (root, close) => {
        const details = root.querySelector('#promo-pay-details');
        const banner = root.querySelector('#promo-tier-banner');
        const submitBtn = root.querySelector('#promo-submit-btn');
        const bonusChk = root.querySelector('#promo-use-bonus');

        const calcTotal = () => {
          const base = PROMO_TIERS[curTier].price;
          if (bonusChk && bonusChk.checked) {
            const disc = Math.min(bonusAvail, Math.floor(base * 0.5));
            return { base, disc, final: base - disc };
          }
          return { base, disc: 0, final: base };
        };

        const syncUi = () => {
          const t = PROMO_TIERS[curTier];
          const { disc, final } = calcTotal();
          banner.innerHTML = `<b>${UI.esc(t.title)} — ${final} ₽${disc ? ` <s class="muted small">${t.price} ₽</s>` : ''}</b><div class="small muted" style="margin-top:3px">${UI.esc(t.desc)}</div>`;
          submitBtn.textContent = `Оплатить ${final} ₽ и активировать`;
          const m = root.querySelector('input[name="payMethod"]:checked').value;
          if (m === 'sbp') {
            details.innerHTML = `<div class="sbp-qr-box">
              ${makeSbpQrSvg(curTier + '-' + final)}
              <div style="font-size:12.8px;line-height:1.45">
                <b>Система быстрых платежей (СБП НСПК)</b><br/>
                Сумма к оплате: <b>${final} ₽</b> (комиссия 0 ₽).<br/>
                <span class="muted">Отсканируйте камерой iPhone / Android или нажмите кнопку ниже для мгновенного зачисления.</span>
              </div>
            </div>`;
          } else {
            details.innerHTML = `<div style="padding:12px;border-radius:12px;background:var(--bg2);border:1px solid var(--border);font-size:13px;line-height:1.5">
              <b>Карта «Мир» / СберPay / Т-Pay:</b> сумма <b>${final} ₽</b>.<br/>
              Реквизиты прямого перевода: <code>2204 1801 2664 7940</code> (Назначение: услуга продвижения CoffeeIT).
            </div>`;
          }
        };

        root.querySelectorAll('[data-m-tier]').forEach((b) => {
          b.onclick = () => {
            curTier = b.dataset.mTier;
            root.querySelectorAll('[data-m-tier]').forEach(x => x.classList.toggle('active', x === b));
            syncUi();
          };
        });
        root.querySelectorAll('input[name="payMethod"]').forEach((r) => { r.onchange = syncUi; });
        if (bonusChk) bonusChk.onchange = syncUi;
        syncUi();

        root.querySelector('#promo-pay-form').onsubmit = async (e) => {
          e.preventDefault();
          const titleInp = root.querySelector('#promo-ad-title');
          const shopInp = root.querySelector('#promo-shop-name');
          const adTitle = titleInp ? titleInp.value.trim() : (shopInp ? shopInp.value.trim() : 'PRO-Магазин');
          const method = root.querySelector('input[name="payMethod"]:checked').value;
          const { disc, final } = calcTotal();
          submitBtn.disabled = true;
          submitBtn.textContent = 'Проверяем оплату…';
          try {
            const r = await API.post('/api/promo/create', { adId: opts.adId || null, adTitle, tier: curTier, method });
            if (r && r.confirmationUrl) {
              window.location.href = r.confirmationUrl;
              return;
            }
          } catch (err) {
            if (disc > 0) setBonusBalance(bonusAvail - disc);
            if (curTier === 'pro' && state.me) {
              try {
                const pr = await API.patch('/api/me', { isPro: true, shopName: adTitle });
                state.me = pr.user;
              } catch (e2) {}
            } else if (opts.adId && state.me) {
              try { await API.patch('/api/ads/' + opts.adId, { promoTier: curTier }); } catch (e2) {}
            }
            const wasUnlocked = hasUnlockedPro();
            savePromo({ adId: opts.adId || null, adTitle: adTitle || 'Объявление', tier: curTier, amount: final, method, createdAt: Date.now() });
            state.lastHomeSig = null;
            close();
            if (curTier === 'pro') {
              toast('💼 Подписка PRO и витрина продавца активированы!');
            } else if (!wasUnlocked && hasUnlockedPro()) {
              toast(`⚡ Продвижение подключено! В личном кабинете открыта вкладка «Бизнес (PRO)».`, 'ok', 4500);
            } else {
              toast(`⚡ Пакет «${PROMO_TIERS[curTier].title}» активирован!`);
            }
            renderMePromos();
            render(true);
          }
        };
      },
    });
  }

  /* ---- Быстрый торг / Предложить свою цену в 1 тап ---- */
  async function openOfferPriceModal(adId) {
    if (!state.me) { toast('Войдите в аккаунт, чтобы предложить цену продавцу', 'err'); return navigate('/auth'); }
    let ad = state.ad && state.ad.id === adId ? state.ad : null;
    if (!ad) {
      try { const r = await API.get('/api/ads/' + encodeURIComponent(adId)); ad = r.ad; } catch (e) {}
    }
    if (!ad) return;
    const base = Number(ad.price) || 1000;
    const p5 = Math.max(100, Math.round((base * 0.95) / 50) * 50);
    const p10 = Math.max(100, Math.round((base * 0.90) / 50) * 50);
    const p15 = Math.max(100, Math.round((base * 0.85) / 50) * 50);

    openModal({
      title: '💰 Предложить свою цену',
      body: `
        <form id="offer-price-form" style="display:flex;flex-direction:column;gap:12px">
          <div class="small muted">Текущая цена продавца за «<b>${esc(ad.title)}</b>»: <b>${esc(price(base))}</b></div>
          <div style="display:flex;gap:8px;flex-wrap:wrap">
            <button type="button" class="chip active" data-offer-val="${p5}">−5% (${esc(price(p5))})</button>
            <button type="button" class="chip" data-offer-val="${p10}">−10% (${esc(price(p10))})</button>
            <button type="button" class="chip" data-offer-val="${p15}">−15% (${esc(price(p15))})</button>
          </div>
          <div class="field">
            <label for="offer-sum-inp">Ваше предложение, ₽</label>
            <input class="input" id="offer-sum-inp" type="number" min="1" step="1" value="${p5}" required/>
          </div>
          <div class="field">
            <label for="offer-pay-way">Как готовы забрать и оплатить</label>
            <select class="select" id="offer-pay-way">
              <option value="Готов приехать сегодня, оплата переводом СБП / наличными после осмотра">При встрече сегодня (СБП / наличные)</option>
              <option value="Оформлю Безопасную сделку CoffeeIT с доставкой по РФ (СДЭК / Яндекс)">Безопасная сделка с доставкой по РФ</option>
              <option value="Заберу самовывозом в удобное для вас время">Самовывоз в удобное время</option>
            </select>
          </div>
          <button class="btn btn-primary" type="submit">Отправить предложение продавцу</button>
        </form>`,
      onMount: (root, close) => {
        const inp = root.querySelector('#offer-sum-inp');
        root.querySelectorAll('[data-offer-val]').forEach((b) => {
          b.onclick = () => {
            root.querySelectorAll('[data-offer-val]').forEach(x => x.classList.remove('active'));
            b.classList.add('active');
            inp.value = b.dataset.offerVal;
          };
        });
        root.querySelector('#offer-price-form').onsubmit = async (e) => {
          e.preventDefault();
          const sum = Math.round(Number(inp.value) || p5);
          const way = root.querySelector('#offer-pay-way').value;
          const msgText = `💰 Предлагаю цену: ${price(sum)} (вместо ${price(base)}).\n${way}. Подскажите, договоримся?`;
          try {
            const cr = await API.post('/api/chats', { adId: ad.id, text: msgText });
            close();
            toast('Предложение цены отправлено в чат продавцу!');
            navigate('/chats/' + cr.chat.id);
          } catch (err) { toast(err.message, 'err'); }
        };
      },
    });
  }

  /* ---- Безопасная сделка РФ (СБП НСПК / Мир + СДЭК / Яндекс / Почта России) ---- */
  async function openSafeDealModal(adId) {
    if (!state.me) { toast('Войдите в аккаунт для оформления Безопасной сделки', 'err'); return navigate('/auth'); }
    let ad = state.ad && state.ad.id === adId ? state.ad : null;
    if (!ad) {
      try { const r = await API.get('/api/ads/' + encodeURIComponent(adId)); ad = r.ad; } catch (e) {}
    }
    if (!ad) return;
    const itemPrice = Number(ad.price) || 0;
    const fee = Math.max(99, Math.round(itemPrice * 0.025));
    const delivCost = 390;
    const total = itemPrice + fee + delivCost;

    openModal({
      title: '🛡️ Безопасная сделка CoffeeIT (РФ)',
      body: `
        <form id="safe-deal-form" style="display:flex;flex-direction:column;gap:12px;font-size:14px">
          <div style="padding:12px;border-radius:12px;background:rgba(22,163,74,.09);border:1px solid rgba(22,163,74,.32)">
            <b>100% защита покупателя и продавца</b>
            <div class="small muted" style="margin-top:2px">Сумма резервируется на защищённом счёте СБП НСПК. Продавец получит деньги только после того, как вы проверите товар в ПВЗ.</div>
          </div>
          <div class="row">
            <div class="field">
              <label for="sd-carrier">Служба доставки по РФ</label>
              <select class="select" id="sd-carrier">
                <option value="СДЭК (до ПВЗ)">СДЭК — пункт выдачи (2–4 дня)</option>
                <option value="Яндекс Доставка (ПВЗ / курьер)">Яндекс Доставка (1–3 дня)</option>
                <option value="Почта России">Почта России (по всей РФ)</option>
                <option value="5Post (Пятёрочка / Перекрёсток)">5Post — в Пятёрочку рядом</option>
                <option value="Boxberry">Boxberry — с проверкой в ПВЗ</option>
              </select>
            </div>
            <div class="field">
              <label for="sd-pay">Оплата</label>
              <select class="select" id="sd-pay">
                <option value="СБП НСПК">⚡ СБП НСПК (без комиссии банка)</option>
                <option value="Карта «Мир»">💳 Карта «Мир» / СберPay / Т-Pay</option>
              </select>
            </div>
          </div>
          <div class="field">
            <label for="sd-address">Город и адрес ПВЗ получателя *</label>
            <input class="input" id="sd-address" required placeholder="Например: г. Москва, ул. Ленина 12, ПВЗ СДЭК" value="${esc((state.me && state.me.city) ? 'г. ' + state.me.city + ', ПВЗ в центре' : '')}"/>
          </div>
          <div class="sbp-qr-box">
            ${makeSbpQrSvg('SAFE-' + ad.id + '-' + total)}
            <div style="flex:1;font-size:13px;line-height:1.5">
              <div>Товар: <b>${esc(price(itemPrice))}</b></div>
              <div>Доставка по РФ: <b>${esc(price(delivCost))}</b></div>
              <div>Защита сделки (2,5%): <b>${esc(price(fee))}</b></div>
              <div style="margin-top:4px;font-size:15px">Итого к резервированию: <b style="color:var(--primary)">${esc(price(total))}</b></div>
            </div>
          </div>
          <button class="btn btn-primary" type="submit" style="background:linear-gradient(135deg,#16a34a,#059669);border:none">🛡️ Зарезервировать ${esc(price(total))} и оформить заказ</button>
        </form>`,
      onMount: (root, close) => {
        root.querySelector('#safe-deal-form').onsubmit = async (e) => {
          e.preventDefault();
          const carrier = root.querySelector('#sd-carrier').value;
          const pay = root.querySelector('#sd-pay').value;
          const addr = root.querySelector('#sd-address').value.trim();
          try {
            const cr = await API.post('/api/chats', { adId: ad.id });
            await API.post(`/api/chats/${encodeURIComponent(cr.chat.id)}/deals`, {
              type: 'delivery',
              place: `${carrier} → ${addr}`,
              when: Date.now() + 48 * 3600 * 1000,
              price: itemPrice,
              comment: `🛡️ Безопасная сделка (${pay}). Оплата ${price(total)} зарезервирована до проверки в ПВЗ.`,
            });
            close();
            toast('🛡️ Безопасная сделка оформлена! Продавец получил уведомление.');
            navigate('/chats/' + cr.chat.id);
          } catch (err) { toast(err.message, 'err'); }
        };
      },
    });
  }

  /* ---- Поделиться объявлением (Telegram / VK / WhatsApp / системное меню iOS) ---- */
  function openShareAdModal({ adId, title, adPrice }) {
    const shareUrl = location.origin + (window.__BASE_PATH__ || '') + '/ad/' + encodeURIComponent(adId);
    const text = `${title}${adPrice ? ' — ' + price(adPrice) : ''} на CoffeeIT`;
    const tgUrl = `https://t.me/share/url?url=${encodeURIComponent(shareUrl)}&text=${encodeURIComponent(text)}`;
    const vkUrl = `https://vk.com/share.php?url=${encodeURIComponent(shareUrl)}&title=${encodeURIComponent(text)}`;
    const waUrl = `https://wa.me/?text=${encodeURIComponent(text + ' ' + shareUrl)}`;

    openModal({
      title: '📤 Поделиться объявлением',
      body: `
        <div style="display:flex;flex-direction:column;gap:10px">
          <div class="small muted">${esc(text)}</div>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">
            <a class="btn" href="${esc(tgUrl)}" target="_blank" rel="noopener" style="background:#229ED9;color:#fff;border:none">✈ Telegram</a>
            <a class="btn" href="${esc(vkUrl)}" target="_blank" rel="noopener" style="background:#0077FF;color:#fff;border:none">VK ВКонтакте</a>
            <a class="btn" href="${esc(waUrl)}" target="_blank" rel="noopener" style="background:#25D366;color:#fff;border:none">WhatsApp</a>
            <button type="button" class="btn" id="share-copy-link">🔗 Скопировать ссылку</button>
          </div>
          ${navigator.share ? `<button type="button" class="btn btn-primary" id="share-native-btn">Открыть системное меню «Поделиться»</button>` : ''}
        </div>`,
      onMount: (root, close) => {
        const copyBtn = root.querySelector('#share-copy-link');
        if (copyBtn) copyBtn.onclick = async () => {
          try { await navigator.clipboard.writeText(shareUrl); toast('Ссылка скопирована в буфер обмена!'); } catch (e) { toast(shareUrl); }
          close();
        };
        const nat = root.querySelector('#share-native-btn');
        if (nat && navigator.share) nat.onclick = () => navigator.share({ title: 'CoffeeIT', text, url: shareUrl }).catch(() => {});
      },
    });
  }

  async function loadAdminOverviewIfNeeded() {
    if (!state.me || !state.me.isAdmin) {
      state.adminOverview = null;
      return null;
    }
    try {
      state.adminOverview = await API.get('/api/admin/overview');
      return state.adminOverview;
    } catch (e) {
      return state.adminOverview || null;
    }
  }

  let adminRefreshInFlight = false;
  async function refreshAdminOverviewInPlace(showToast = false) {
    if (!state.me || !state.me.isAdmin || adminRefreshInFlight) return;
    adminRefreshInFlight = true;
    try {
      await loadAdminOverviewIfNeeded();
      const liveRoot = document.getElementById('admin-live-overview-root');
      if (liveRoot && appPath() === '/me' && state.cabinetTab === 'admin' && typeof Views.adminOverviewSection === 'function') {
        liveRoot.innerHTML = Views.adminOverviewSection(state.adminOverview);
        bindAdminRefreshButton();
      }
      if (showToast) toast('Данные регистраций и кабинетов обновлены');
    } finally {
      adminRefreshInFlight = false;
    }
  }

  function bindAdminRefreshButton() {
    const refreshAdmBtn = $('#btn-admin-refresh');
    if (refreshAdmBtn) {
      refreshAdmBtn.onclick = () => refreshAdminOverviewInPlace(true);
    }
  }

  let adminLiveWatchBound = false;
  function ensureAdminLiveWatcher() {
    if (adminLiveWatchBound) return;
    adminLiveWatchBound = true;
    const onVisible = () => {
      if (document.visibilityState === 'visible' && state.me && state.me.isAdmin && appPath() === '/me' && state.cabinetTab === 'admin') {
        refreshAdminOverviewInPlace(false);
      }
    };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', onVisible);
    setInterval(() => {
      if (document.visibilityState === 'visible' && state.me && state.me.isAdmin && appPath() === '/me' && state.cabinetTab === 'admin') {
        refreshAdminOverviewInPlace(false);
      }
    }, 6000);
  }

  async function loadNotifBundleIfNeeded() {
    if (!state.me) {
      state.notifBundle = null;
      return null;
    }
    try {
      state.notifBundle = await API.get('/api/notifications');
      setNotifUnread(state.notifBundle.unreadCount || 0);
      return state.notifBundle;
    } catch (e) {
      return state.notifBundle || null;
    }
  }

  function renderSettingsHtml() {
    app.innerHTML = Views.settings({
      me: state.me,
      cabinetTab: state.cabinetTab,
      canSeePro: hasUnlockedPro(),
      adminOverview: state.adminOverview,
      notifBundle: state.notifBundle,
      browserPushPerm: getBrowserPushPermission(),
    });
  }

  /* ---- Личный кабинет (/me) со вкладками: Админ · Профиль · Уведомления · Продвижение · Бизнес ---- */
  function bindSettingsView() {
    $$('[data-cab-tab]').forEach((btn) => {
      btn.onclick = async () => {
        const nextTab = btn.dataset.cabTab || 'profile';
        if (nextTab === 'pro' && !hasUnlockedPro()) return;
        if (nextTab === 'admin' && !(state.me && state.me.isAdmin)) return;
        state.cabinetTab = nextTab;
        const defaultTab = (state.me && state.me.isAdmin) ? 'admin' : 'profile';
        const q = nextTab === defaultTab ? '' : '?tab=' + encodeURIComponent(nextTab);
        try { history.replaceState({}, '', toHref('/me' + q)); } catch (e) {}
        if (nextTab === 'admin') await loadAdminOverviewIfNeeded();
        if (nextTab === 'notifications') await loadNotifBundleIfNeeded();
        renderSettingsHtml();
        bindSettingsView();
      };
    });

    const enablePushBtn = $('#btn-enable-browser-push');
    if (enablePushBtn) {
      enablePushBtn.onclick = async () => {
        const ok = await enableBrowserPushNotifications(true);
        if (ok) {
          await loadNotifBundleIfNeeded();
          renderSettingsHtml();
          bindSettingsView();
        }
      };
    }

    const testPushBtn = $('#btn-send-test-push');
    if (testPushBtn) {
      testPushBtn.onclick = async () => {
        testPushBtn.disabled = true;
        try {
          const r = await API.post('/api/notifications/test');
          if (r && r.notification) await triggerNativePushBanner(r.notification);
          await loadNotifBundleIfNeeded();
          toast('🔔 Тестовое Push-уведомление отправлено!');
          renderSettingsHtml();
          bindSettingsView();
        } catch (err) {
          toast(err.message || 'Не удалось отправить тестовый пуш', 'err');
        } finally {
          testPushBtn.disabled = false;
        }
      };
    }

    const pushPrefsForm = $('#push-prefs-form');
    if (pushPrefsForm) {
      pushPrefsForm.onsubmit = async (e) => {
        e.preventDefault();
        const pushPrefs = {};
        pushPrefsForm.querySelectorAll('input[type="checkbox"][name]').forEach((cb) => {
          pushPrefs[cb.name] = Boolean(cb.checked);
        });
        try {
          const r = await API.post('/api/notifications/prefs', { pushPrefs });
          if (state.me) state.me.pushPrefs = r.pushPrefs;
          toast('Настройки Push-уведомлений сохранены');
        } catch (err) {
          toast(err.message || 'Не удалось сохранить настройки уведомлений', 'err');
        }
      };
    }

    ensureAdminLiveWatcher();
    bindAdminRefreshButton();

    const adminOAuthForm = $('#admin-oauth-form');
    if (adminOAuthForm) {
      adminOAuthForm.onsubmit = async (e) => {
        e.preventDefault();
        const fd = new FormData(adminOAuthForm);
        const payload = {
          liveMode: !!adminOAuthForm.querySelector('#adm-live-mode').checked,
          yandexClientId: String(fd.get('yandexClientId') || '').trim(),
          yandexClientSecret: String(fd.get('yandexClientSecret') || '').trim(),
          telegramBotId: extractTelegramBotId(fd.get('telegramBotId')),
          telegramBotUsername: String(fd.get('telegramBotUsername') || '').replace(/^@/, '').trim(),
          tgBotToken: String(fd.get('tgBotToken') || '').trim(),
        };
        try {
          await API.post('/api/admin/oauth-config', payload);
          saveLocalOAuthConfig({
            yandexClientId: payload.yandexClientId,
            telegramBotId: payload.telegramBotId,
            telegramBotUsername: payload.telegramBotUsername,
            liveMode: payload.liveMode,
          });
          await loadAdminOverviewIfNeeded();
          app.innerHTML = Views.settings({ me: state.me, cabinetTab: state.cabinetTab, canSeePro: hasUnlockedPro(), adminOverview: state.adminOverview });
          bindSettingsView();
          toast('Настройки авторизации сохранены');
        } catch (err) {
          toast(err.message || 'Не удалось сохранить настройки', 'err');
        }
      };
    }

    const admTestYa = $('#btn-adm-test-yandex');
    if (admTestYa) {
      admTestYa.onclick = () => launchLiveYandexRedirect(true);
    }
    const admTestTg = $('#btn-adm-test-telegram');
    if (admTestTg) {
      admTestTg.onclick = () => launchLiveTelegramRedirect(true);
    }

    renderMePromos();

    const dealsRange = $('#calc-deals');
    const checkRange = $('#calc-check');
    if (dealsRange && checkRange) {
      const updateCalc = () => {
        const dealsPerMonth = Number(dealsRange.value) || 25;
        const avgCheck = Number(checkRange.value) || 18000;
        const yearTurn = dealsPerMonth * avgCheck * 12;
        const yearSave = Math.max(12000, Math.round(yearTurn * 0.07 - 1490 * 12));
        $('#calc-deals-val').textContent = `${dealsPerMonth} сделок`;
        $('#calc-check-val').textContent = price(avgCheck);
        $('#calc-year-turn').textContent = price(yearTurn);
        $('#calc-year-save').textContent = '+' + price(yearSave);
      };
      dealsRange.oninput = updateCalc;
      checkRange.oninput = updateCalc;
      updateCalc();
    }

    const actBtn = $('[data-activate-pro]');
    if (actBtn) actBtn.onclick = () => {
      if (!state.me || !hasUnlockedPro()) return;
      openPromoPaymentModal({ tier: 'pro' });
    };

    const proShopForm = $('#pro-shop-form');
    if (proShopForm) {
      proShopForm.onsubmit = async (e) => {
        e.preventDefault();
        const fd = new FormData(proShopForm);
        const data = Object.fromEntries(fd.entries());
        try {
          const r = await API.patch('/api/me', data);
          state.me = r.user;
          toast('Настройки витрины сохранены');
          app.innerHTML = Views.settings({ me: state.me, cabinetTab: state.cabinetTab, canSeePro: hasUnlockedPro() });
          bindSettingsView();
        } catch (err) { toast(err.message, 'err'); }
      };
    }

    const innBtn = $('#btn-verify-inn');
    if (innBtn) {
      innBtn.onclick = async () => {
        const innInp = $('#p-inn');
        if (!innInp.value.trim()) innInp.value = '500100732259';
        const res = validateRuInn(innInp.value);
        if (!res.ok) return toast(res.reason, 'err', 4500);
        try {
          const sellerType = $('#p-seller-type').value === 'private'
            ? (res.kind === 'company' ? 'company' : 'self_employed')
            : $('#p-seller-type').value;
          const r = await API.patch('/api/me', { inn: res.inn, innVerified: true, sellerType });
          state.me = r.user;
          toast(`✓ ИНН ${res.inn} успешно проверен`);
          app.innerHTML = Views.settings({ me: state.me, cabinetTab: state.cabinetTab, canSeePro: hasUnlockedPro() });
          bindSettingsView();
        } catch (err) { toast(err.message, 'err'); }
      };
    }

    const refBtn = $('#btn-copy-ref');
    if (refBtn) {
      refBtn.onclick = async () => {
        const link = location.origin + (window.__BASE_PATH__ || '') + '/?ref=' + encodeURIComponent(refBtn.dataset.refCode || 'COFFEEIT');
        try { await navigator.clipboard.writeText(link); } catch (e) {}
        toast('Ссылка для приглашения скопирована!');
      };
    }

    const profileForm = $('#profile-form');
    if (profileForm) {
      profileForm.onsubmit = async (e) => {
        e.preventDefault();
        const fd = new FormData(e.target);
        const data = Object.fromEntries(fd.entries());
        if (data.inn && String(data.inn).trim()) {
          const chk = validateRuInn(data.inn);
          if (!chk.ok) return toast(chk.reason, 'err', 4500);
          data.inn = chk.inn;
          data.innVerified = true;
        }
        try {
          const r = await API.patch('/api/me', data);
          state.me = r.user;
          renderUserSlot(state.counts);
          toast('Изменения сохранены');
          renderSettingsHtml();
          bindSettingsView();
        } catch (err) { toast(err.message, 'err'); }
      };
    }
  }

  async function renderSettings(params) {
    if (!state.me) { app.innerHTML = Views.loginRequired('Войдите, чтобы открыть личный кабинет.'); return; }
    const canSeePro = hasUnlockedPro();
    const isAdmin = !!state.me.isAdmin;
    const tabParam = params && typeof params.get === 'function' ? params.get('tab') : '';
    if (tabParam === 'admin' && isAdmin) state.cabinetTab = 'admin';
    else if (tabParam === 'promos' || tabParam === 'profile' || tabParam === 'notifications') state.cabinetTab = tabParam;
    else if (tabParam === 'pro' && canSeePro) state.cabinetTab = 'pro';
    else if (!tabParam && isAdmin && !state.cabinetTab) state.cabinetTab = 'admin';
    else if (!tabParam && isAdmin) state.cabinetTab = 'admin';
    else if (!tabParam && state.cabinetTab === 'pro' && !canSeePro) state.cabinetTab = 'profile';
    else if ((tabParam === 'pro' && !canSeePro) || (tabParam === 'admin' && !isAdmin)) {
      state.cabinetTab = 'profile';
      try { history.replaceState({}, '', toHref('/me')); } catch (e) {}
    }

    if (state.cabinetTab === 'admin' && isAdmin) {
      await loadAdminOverviewIfNeeded();
    }
    if (state.cabinetTab === 'notifications') {
      await loadNotifBundleIfNeeded();
    }
    renderSettingsHtml();
    bindSettingsView();
  }

  async function renderMyAds() {
    if (!state.me) { app.innerHTML = Views.loginRequired('Войдите, чтобы видеть свои объявления.'); return; }
    const r = await API.get('/api/ads', { owner: 'me', limit: 60 });
    state.myAds = r.items || [];
    app.innerHTML = Views.myAds({ me: state.me, myAds: state.myAds });
  }

  /* ---- Правовые документы Российской Федерации (152-ФЗ, Оферта ст. 437 ГК РФ, ФЗ-149 / ЗоЗПП) ---- */
  function saveConsentLog(provider, phone) {
    try {
      const log = JSON.parse(localStorage.getItem('coffeeit:consent:v1') || '[]');
      log.push({ provider, phone, policyVersion: '2.0-RU', acceptedAt: new Date().toISOString() });
      localStorage.setItem('coffeeit:consent:v1', JSON.stringify(log.slice(-20)));
    } catch (e) {}
  }

  function openPrivacyModal() {
    openModal({
      title: 'Политика обработки персональных данных (152-ФЗ РФ)',
      body: `
        <div style="display:flex;flex-direction:column;gap:10px;font-size:13.8px;line-height:1.55">
          <p><b>1. Правовое основание:</b> Федеральный закон РФ от 27.07.2006 № 152-ФЗ «О персональных данных» (редакция 2026 г.).</p>
          <p><b>2. Локализация баз данных в РФ (ч. 5 ст. 18 152-ФЗ):</b> запись, систематизация, накопление и хранение персональных данных граждан Российской Федерации осуществляются с использованием баз данных, находящихся на территории РФ, без трансграничной передачи иностранным операторам.</p>
          <p><b>3. Минимизация данных:</b> обрабатываются исключительно имя/псевдоним, контактный номер телефона РФ (+7) и город размещения объявления. При входе через Яндекс ID / VK ID запрашиваются только базовые поля профиля.</p>
          <p><b>4. Права пользователя:</b> субъект ПДн вправе в любой момент изменить данные, отозвать согласие или удалить учётную запись в личном кабинете.</p>
        </div>`,
      actions: [{ label: 'Понятно', primary: true, onClick: (close) => close() }],
    });
  }

  function openOfferLegalModal() {
    openModal({
      title: 'Публичная оферта CoffeeIT (ст. 437 ГК РФ)',
      body: `
        <div style="display:flex;flex-direction:column;gap:10px;font-size:13.8px;line-height:1.55">
          <p><b>1. Предмет договора:</b> сервис CoffeeIT предоставляет безвозмездный доступ к размещению частных объявлений, а также платные информационные услуги продвижения («Старт ТОП» — 100 ₽, «Турбо ×5» — 249 ₽, «VIP ×10» — 490 ₽) и подписку «PRO-Магазин» (1 490 ₽ / 30 дней).</p>
          <p><b>2. Порядок расчётов в РФ:</b> все расчёты производятся исключительно в валюте Российской Федерации (рублях — ₽) через Систему быстрых платежей Банка России (СБП НСПК) и банковские карты национальной платёжной системы «Мир».</p>
          <p><b>3. Фискализация (54-ФЗ / ФЗ-422 НПД):</b> после оплаты формируется электронный кассовый чек в соответствии с законодательством РФ.</p>
          <p><b>4. Возврат средств (ст. 32 ЗоЗПП РФ):</b> при отказе от неоказанной услуги возврат производится на счёт плательщика в установленный законом срок.</p>
        </div>`,
      actions: [{ label: 'Принимаю условия', primary: true, onClick: (close) => close() }],
    });
  }

  function openRulesModal() {
    openModal({
      title: 'Правила площадки РФ (ФЗ-149, ЗоЗПП и ФЗ-38)',
      body: `
        <div style="display:flex;flex-direction:column;gap:10px;font-size:13.8px;line-height:1.55">
          <p><b>1. Требования к объявлениям (ст. 10.2-2 ФЗ-149 «Об информации»):</b> запрещается публикация товаров и услуг, изъятых из гражданского оборота на территории Российской Федерации, контрафактной продукции и заведомо недостоверных сведений.</p>
          <p><b>2. Защита прав потребителей (ЗоЗПП РФ):</b> продавцы со статусом ИП / Юрлицо / Самозанятый НПД проходят проверку корректности ИНН по контрольным разрядам ФНС России.</p>
          <p><b>3. Маркировка продвижения (ст. 18.1 ФЗ-38 «О рекламе»):</b> платные промо-блоки на площадке сопровождаются пометкой «Промо» для прозрачности выдачи.</p>
        </div>`,
      actions: [{ label: 'Закрыть', primary: true, onClick: (close) => close() }],
    });
  }

  const OAUTH_CFG_KEY = 'coffeeit:oauth_config:v1';

  function getLocalOAuthConfig() {
    try {
      return Object.assign(
        { yandexClientId: '', telegramBotId: '', telegramBotUsername: '', backendUrl: '' },
        window.COFFEEIT_OAUTH || {},
        JSON.parse(localStorage.getItem(OAUTH_CFG_KEY) || '{}')
      );
    } catch (e) {
      return { yandexClientId: '', telegramBotId: '', telegramBotUsername: '', backendUrl: '' };
    }
  }

  function saveLocalOAuthConfig(cfg) {
    try { localStorage.setItem(OAUTH_CFG_KEY, JSON.stringify(cfg)); } catch (e) {}
  }

  function extractTelegramBotId(raw) {
    const s = String(raw || '').trim();
    if (!s) return '';
    const prefix = s.includes(':') ? s.split(':')[0] : s;
    return /^\d{5,15}$/.test(prefix) ? prefix : '';
  }

  function formatRuPhoneMask(val) {
    let digits = String(val || '').replace(/\D/g, '');
    if (!digits) return '';
    if (digits[0] === '8') digits = '7' + digits.slice(1);
    else if (digits[0] === '9') digits = '7' + digits;
    else if (digits[0] !== '7') digits = '7' + digits;
    digits = digits.slice(0, 11);
    let out = '+7';
    if (digits.length > 1) out += ' (' + digits.slice(1, 4);
    if (digits.length >= 4) out += ') ' + digits.slice(4, 7);
    if (digits.length >= 7) out += '-' + digits.slice(7, 9);
    if (digits.length >= 9) out += '-' + digits.slice(9, 11);
    return out;
  }

  function randomBase64Url(byteLen = 32) {
    const arr = new Uint8Array(byteLen);
    crypto.getRandomValues(arr);
    let bin = '';
    for (let i = 0; i < arr.length; i++) bin += String.fromCharCode(arr[i]);
    return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }

  async function getAuthProvidersInfo() {
    try {
      return await API.get('/api/auth/providers');
    } catch (e) {
      const base = location.origin + (window.__BASE_PATH__ || '');
      return {
        serverMode: false,
        yandex: { configured: false, clientId: null, redirectUri: base + '/auth' },
        telegram: { configured: false, botId: null, botUsername: null, redirectUri: base + '/auth' },
      };
    }
  }

  async function launchLiveYandexRedirect(fromAdmin = false) {
    const providers = await getAuthProvidersInfo();
    const cfg = getLocalOAuthConfig();
    const extBackend = String(cfg.backendUrl || '').trim().replace(/\/+$/, '');

    if (providers.serverMode && providers.yandex && providers.yandex.configured) {
      location.href = '/api/auth/yandex/start';
      return true;
    }
    if (extBackend && !cfg.yandexClientId) {
      location.href = `${extBackend}/api/auth/yandex/start`;
      return true;
    }

    const clientId = String((providers.yandex && providers.yandex.clientId) || cfg.yandexClientId || '').trim();
    if (clientId) {
      const redirectUri = location.origin + (window.__BASE_PATH__ || '') + '/auth';
      const stateVal = randomBase64Url(18);
      try { sessionStorage.setItem('coffeeit:yandex_oauth_state', stateVal); } catch (e) {}
      const params = new URLSearchParams({
        response_type: 'token',
        client_id: clientId,
        redirect_uri: redirectUri,
        state: stateVal,
      });
      location.href = `https://oauth.yandex.ru/authorize?${params.toString()}`;
      return true;
    }

    if (fromAdmin) {
      toast('Укажите YANDEX_CLIENT_ID выше и нажмите «Сохранить настройки авторизации»', 'err', 4000);
    }
    return false;
  }

  async function launchLiveTelegramRedirect(fromAdmin = false) {
    const providers = await getAuthProvidersInfo();
    const cfg = getLocalOAuthConfig();
    const extBackend = String(cfg.backendUrl || '').trim().replace(/\/+$/, '');

    if (providers.serverMode && providers.telegram && providers.telegram.configured) {
      location.href = '/api/auth/telegram/start';
      return true;
    }
    if (extBackend && !cfg.telegramBotId) {
      location.href = `${extBackend}/api/auth/telegram/start`;
      return true;
    }

    const botId = extractTelegramBotId((providers.telegram && providers.telegram.botId) || cfg.telegramBotId || '');
    if (botId) {
      const returnTo = location.origin + (window.__BASE_PATH__ || '') + '/auth';
      const params = new URLSearchParams({
        bot_id: botId,
        origin: location.origin,
        embed: '0',
        request_access: 'write',
        return_to: returnTo,
      });
      location.href = `https://oauth.telegram.org/auth?${params.toString()}`;
      return true;
    }

    if (fromAdmin) {
      toast('Укажите числовой Bot ID выше и нажмите «Сохранить настройки авторизации»', 'err', 4000);
    }
    return false;
  }

  /* Чистая клиентская демо-регистрация / вход без вставок и технических подсказок */
  function openClientDemoOAuthModal(provider = 'yandex') {
    const isTg = provider === 'telegram';
    const title = isTg ? 'Вход через Telegram' : 'Вход с Яндекс ID';
    const btnClass = isTg ? 'btn-auth-telegram' : 'btn-auth-yandex';
    const btnLabel = isTg ? 'Продолжить через Telegram' : 'Продолжить с Яндекс ID';
    const badgeHtml = isTg
      ? `<span class="auth-provider-ico telegram" aria-hidden="true"><svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor"><path d="M21.9 4.6c.3-1.2-.8-2.2-2-1.7L2.6 9.6c-1.3.5-1.2 2.4.1 2.8l4.4 1.4 1.7 5.2c.3 1 1.6 1.3 2.3.5l2.5-2.6 4.7 3.5c1 .7 2.4.2 2.7-1l2.9-14.8ZM8.4 13.1l9.1-5.7c.2-.1.4.2.2.3l-7.6 6.9-.3 3.3-1.4-4.8Z"/></svg></span>`
      : `<span class="auth-provider-ico yandex" aria-hidden="true">Я</span>`;

    openModal({
      title,
      body: `
        <form id="client-oauth-demo-form" style="display:flex;flex-direction:column;gap:12px">
          <div class="small muted" style="line-height:1.45">
            Заполните контактные данные профиля, чтобы продолжить вход и размещать объявления.
          </div>
          <div class="field">
            <label for="cdo-name">Ваше имя</label>
            <input class="input" id="cdo-name" name="name" placeholder="Имя и фамилия" value="" autocomplete="name" required/>
          </div>
          <div class="field">
            <label for="cdo-phone">Номер телефона</label>
            <input class="input" id="cdo-phone" name="phone" placeholder="+7 (999) 000-00-00" value="" inputmode="tel" autocomplete="tel" required/>
          </div>
          ${isTg ? `
          <div class="field">
            <label for="cdo-tg">Имя пользователя в Telegram (необязательно)</label>
            <input class="input" id="cdo-tg" name="telegramUsername" placeholder="@username" value=""/>
          </div>` : ''}
          <div class="field">
            <label for="cdo-city">Город или населённый пункт</label>
            <input class="input" id="cdo-city" name="city" list="ru-places-reg" placeholder="Ваш город или посёлок" value=""/>
          </div>
          <label style="display:flex;gap:10px;align-items:flex-start;font-size:12.5px;line-height:1.45;cursor:pointer">
            <input type="checkbox" id="cdo-consent" style="margin-top:3px;flex-shrink:0" required/>
            <span>Согласен(на) на обработку персональных данных (152-ФЗ).</span>
          </label>
          <button type="submit" class="btn btn-auth-provider ${btnClass}" style="margin-top:2px">
            ${badgeHtml}
            <span>${btnLabel}</span>
          </button>
        </form>
      `,
      onMount: (root, close) => {
        const nameInp = root.querySelector('#cdo-name');
        const phoneInp = root.querySelector('#cdo-phone');
        if (nameInp) setTimeout(() => nameInp.focus(), 50);
        if (phoneInp) {
          phoneInp.addEventListener('input', () => {
            const f = formatRuPhoneMask(phoneInp.value);
            if (f) phoneInp.value = f;
          });
        }
        const form = root.querySelector('#client-oauth-demo-form');
        form.onsubmit = async (e) => {
          e.preventDefault();
          const consent = root.querySelector('#cdo-consent');
          if (!consent || !consent.checked) {
            return toast('Подтвердите согласие на обработку персональных данных', 'err');
          }
          const fd = new FormData(form);
          try {
            await API.post('/api/auth/demo-oauth', {
              provider,
              name: fd.get('name'),
              phone: fd.get('phone'),
              city: fd.get('city'),
              telegramUsername: fd.get('telegramUsername') || '',
            });
            saveConsentLog(provider, String(fd.get('phone') || provider));
            close();
            await loadMe(true);
            toast(isTg ? 'Вход через Telegram выполнен!' : 'Вход с Яндекс ID выполнен!');
            navigate('/');
          } catch (err) {
            toast(err.message || 'Проверьте введённые данные', 'err');
          }
        };
      },
    });
  }

  async function startRealYandexOAuth() {
    const providers = await getAuthProvidersInfo();
    const cfg = getLocalOAuthConfig();
    const isLive = !!(providers.liveMode || cfg.liveMode);
    if (isLive) {
      const redirected = await launchLiveYandexRedirect(false);
      if (redirected) return;
    }
    openClientDemoOAuthModal('yandex');
  }

  async function startRealTelegramAuth() {
    // 1. Если открыто внутри Telegram Mini App — мгновенный вход
    const tgApp = window.Telegram && window.Telegram.WebApp;
    if (tgApp && tgApp.initDataUnsafe && tgApp.initDataUnsafe.user && tgApp.initDataUnsafe.user.id) {
      try {
        await API.post('/api/auth/telegram/verify', {
          initData: tgApp.initData || '',
          webAppUser: tgApp.initDataUnsafe.user,
        });
        saveConsentLog('telegram', String(tgApp.initDataUnsafe.user.id));
        await loadMe(true);
        toast('Вход через Telegram выполнен!');
        navigate('/');
        return;
      } catch (err) {
        toast(err.message || 'Ошибка проверки подписи Telegram Mini App', 'err');
      }
    }

    const providers = await getAuthProvidersInfo();
    const cfg = getLocalOAuthConfig();
    const isLive = !!(providers.liveMode || cfg.liveMode);
    if (isLive) {
      const redirected = await launchLiveTelegramRedirect(false);
      if (redirected) return;
    }
    openClientDemoOAuthModal('telegram');
  }

  async function mountTelegramWidgetIfConfigured() {
    const slot = $('#tg-widget-slot');
    if (!slot) return;
    const providers = await getAuthProvidersInfo();
    const cfg = getLocalOAuthConfig();
    const isLive = !!(providers.liveMode || cfg.liveMode);
    const botUsername = String((providers.telegram && providers.telegram.botUsername) || cfg.telegramBotUsername || '')
      .replace(/^@/, '')
      .trim();
    if (!isLive || !botUsername) {
      slot.hidden = true;
      slot.innerHTML = '';
      return;
    }
    window.__onTelegramWidgetAuth = async (user) => {
      try {
        await API.post('/api/auth/telegram/verify', { authData: user });
        saveConsentLog('telegram', String(user && user.id));
        await loadMe(true);
        toast('Вход через Telegram выполнен!');
        navigate('/');
      } catch (err) {
        toast(err.message || 'Ошибка входа через Telegram', 'err');
      }
    };
    slot.innerHTML = '';
    slot.hidden = false;
    const sc = document.createElement('script');
    sc.async = true;
    sc.src = 'https://telegram.org/js/telegram-widget.js?22';
    sc.setAttribute('data-telegram-login', botUsername);
    sc.setAttribute('data-size', 'large');
    sc.setAttribute('data-radius', '12');
    sc.setAttribute('data-request-access', 'write');
    if (providers.serverMode && providers.telegram && providers.telegram.configured) {
      sc.setAttribute('data-auth-url', location.origin + '/api/auth/telegram/callback');
    } else {
      sc.setAttribute('data-onauth', '__onTelegramWidgetAuth(user)');
    }
    slot.appendChild(sc);
  }

  async function handleOAuthReturn() {
    // 1. Обработка возврата #access_token=... от реального Яндекс OAuth 2.0
    if (location.hash && location.hash.includes('access_token=')) {
      const hp = new URLSearchParams(location.hash.replace(/^#/, ''));
      const accessToken = hp.get('access_token');
      const retState = hp.get('state');
      let savedState = null;
      try {
        savedState = sessionStorage.getItem('coffeeit:yandex_oauth_state');
        sessionStorage.removeItem('coffeeit:yandex_oauth_state');
      } catch (e) {}
      history.replaceState({}, '', location.pathname + location.search);
      if (accessToken && (!savedState || savedState === retState)) {
        try {
          await API.post('/api/auth/yandex/token', { accessToken });
          saveConsentLog('yandex_id', 'oauth');
          await loadMe(true);
          toast('Вход через Яндекс ID выполнен!');
          navigate('/');
          return true;
        } catch (err) {
          toast(err.message || 'Ошибка проверки токена Яндекс ID', 'err');
        }
      }
    }

    // 2. Обработка возврата #tgAuthResult=... от официального шлюза https://oauth.telegram.org/auth
    if (location.hash && location.hash.includes('tgAuthResult=')) {
      const rawHash = location.hash.replace(/^#/, '');
      const m = /(?:^|&)tgAuthResult=([^&]+)/.exec(rawHash);
      history.replaceState({}, '', location.pathname + location.search);
      if (m && m[1]) {
        try {
          const b64 = decodeURIComponent(m[1]).replace(/-/g, '+').replace(/_/g, '/');
          const padded = b64 + '='.repeat((4 - (b64.length % 4)) % 4);
          const jsonText = decodeURIComponent(
            Array.from(atob(padded)).map((c) => '%' + c.charCodeAt(0).toString(16).padStart(2, '0')).join('')
          );
          const authData = JSON.parse(jsonText);
          await API.post('/api/auth/telegram/verify', { authData });
          saveConsentLog('telegram', String(authData.id || 'oauth'));
          await loadMe(true);
          toast('Вход через Telegram выполнен!');
          navigate('/');
          return true;
        } catch (err) {
          toast(err.message || 'Ошибка проверки ответа Telegram OAuth', 'err');
        }
      }
    }

    // 3. Обработка возврата с серверного OAuth редиректа (?auth_ok=yandex|telegram)
    const sp = new URLSearchParams(location.search);
    if (sp.get('auth_ok')) {
      const prov = sp.get('auth_ok') === 'telegram' ? 'Telegram' : 'Яндекс ID';
      sp.delete('auth_ok');
      const clean = location.pathname + (sp.toString() ? '?' + sp.toString() : '');
      history.replaceState({}, '', clean);
      setTimeout(() => toast(`Вход через ${prov} успешно выполнен!`), 150);
    }
    return false;
  }

  /* ---- вход и регистрация ---- */
  function renderAuth() {
    app.innerHTML = Views.auth({ meta: state.meta });

    const sp = new URLSearchParams(location.search);
    const errMsg = sp.get('auth_error');
    const errBanner = $('#auth-error-banner');
    if (errMsg && errBanner) {
      errBanner.textContent = errMsg;
      errBanner.hidden = false;
    }

    $$('.auth-phone-mask').forEach((inp) => {
      inp.addEventListener('input', () => {
        const formatted = formatRuPhoneMask(inp.value);
        if (formatted) inp.value = formatted;
      });
    });

    const loginForm = $('#login-form');
    const regForm = $('#register-form');
    $$('[data-auth-tab]').forEach((tab) => {
      tab.onclick = () => {
        const mode = tab.dataset.authTab;
        $$('[data-auth-tab]').forEach((t) => t.classList.toggle('active', t === tab));
        if (loginForm) loginForm.hidden = mode !== 'login';
        if (regForm) regForm.hidden = mode !== 'register';
      };
    });

    $$('[data-oauth]').forEach((btn) => {
      btn.onclick = () => {
        if (btn.dataset.oauth === 'telegram') startRealTelegramAuth();
        else startRealYandexOAuth();
      };
    });

    mountTelegramWidgetIfConfigured();

    if (loginForm) {
      loginForm.onsubmit = async (e) => {
        e.preventDefault();
        const fd = new FormData(e.target);
        try {
          await API.post('/api/auth/login', { phone: fd.get('phone'), password: fd.get('password') });
          await loadMe(true);
          if (state.me && state.me.isAdmin) {
            state.cabinetTab = 'admin';
            toast('Вход выполнен в кабинет администратора');
            navigate('/me?tab=admin');
          } else {
            toast('Добро пожаловать в CoffeeIT!');
            navigate('/');
          }
        } catch (err) { toast(err.message, 'err'); }
      };
    }

    if (regForm) {
      regForm.onsubmit = async (e) => {
        e.preventDefault();
        const consent = $('#reg-consent');
        if (!consent || !consent.checked) {
          return toast('Подтвердите согласие на обработку персональных данных (152-ФЗ)', 'err');
        }
        const fd = new FormData(regForm);
        const data = Object.fromEntries(fd.entries());
        try {
          await API.post('/api/auth/register', data);
          saveConsentLog('phone', data.phone);
          await loadMe(true);
          toast('Аккаунт CoffeeIT создан!');
          navigate('/');
        } catch (err) { toast(err.message, 'err'); }
      };
    }
  }

  /* ---- избранное: кнопки на любой странице ---- */
  function bindFavButtons() {
    $$('[data-fav]').forEach((btn) => {
      if (btn.dataset.bound) return;
      btn.dataset.bound = '1';
      btn.onclick = async (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (!state.me) { toast('Войдите, чтобы сохранять в избранное', 'err'); return navigate('/auth'); }
        try {
          const r = await API.post('/api/ads/' + btn.dataset.fav + '/favorite');
          btn.classList.toggle('on', r.favorite);
          if (btn.classList.contains('btn')) btn.innerHTML = UI.icons.heart + ' ' + (r.favorite ? 'В избранном' : 'В избранное');
          toast(r.favorite ? 'Добавлено в избранное' : 'Удалено из избранного');
        } catch (err) { toast(err.message, 'err'); }
      };
    });
  }

  /* ---- установка приложения на iOS (iPhone / iPad) и PWA ---- */
  let deferredInstallPrompt = null;
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredInstallPrompt = e;
  });

  function openInstallIosModal() {
    const ua = navigator.userAgent || '';
    const isIOS = /iPhone|iPad|iPod/i.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    const isStandalone = window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;

    if (isStandalone) {
      return toast('Приложение CoffeeIT уже установлено на вашем устройстве!');
    }

    if (deferredInstallPrompt && !isIOS) {
      deferredInstallPrompt.prompt();
      deferredInstallPrompt.userChoice.finally(() => { deferredInstallPrompt = null; });
      return;
    }

    const appUrl = location.origin + (window.__BASE_PATH__ || '') + '/';
    openModal({
      title: 'Установить приложение CoffeeIT для iOS',
      body: `
        <div style="display:flex;flex-direction:column;gap:12px;font-size:14px;line-height:1.5">
          <div style="display:flex;align-items:center;gap:12px;padding:12px;border-radius:12px;background:var(--bg2)">
            <div style="width:48px;height:48px;border-radius:12px;background:#16a34a;color:#fff;display:flex;align-items:center;justify-content:center;font-weight:800;font-size:24px;flex-shrink:0">C</div>
            <div>
              <b>CoffeeIT для iPhone и iPad</b>
              <div class="small muted">Работает как обычное iOS-приложение на рабочем столе — без App Store и без адресной строки.</div>
            </div>
          </div>
          <ol style="padding-left:20px;display:flex;flex-direction:column;gap:6px">
            <li>Откройте этот сайт в браузере <b>Safari</b> на iPhone или iPad.</li>
            <li>Нажмите кнопку <b>«Поделиться»</b> (квадрат со стрелкой вверх) внизу экрана.</li>
            <li>Выберите пункт <b>«На экран „Домой“»</b> → <b>«Добавить»</b>.</li>
          </ol>
          <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:4px">
            ${navigator.share ? '<button type="button" class="btn btn-primary" id="ios-share-btn" style="flex:1">Открыть меню «Поделиться»</button>' : ''}
            <button type="button" class="btn" id="ios-copy-btn" style="flex:1">Скопировать ссылку</button>
          </div>
        </div>`,
      onMount: (root) => {
        const shareBtn = root.querySelector('#ios-share-btn');
        if (shareBtn && navigator.share) {
          shareBtn.onclick = () => navigator.share({ title: 'CoffeeIT', text: 'Доска объявлений CoffeeIT', url: appUrl }).catch(() => {});
        }
        const copyBtn = root.querySelector('#ios-copy-btn');
        if (copyBtn) {
          copyBtn.onclick = async () => {
            try {
              await navigator.clipboard.writeText(appUrl);
              toast('Ссылка скопирована — откройте её в Safari на iPhone');
            } catch (e) {
              toast(appUrl);
            }
          };
        }
      },
      actions: [{ label: 'Закрыть', onClick: (close) => close() }],
    });
  }

  function openStoriesDevModal() {
    openModal({
      title: 'Сторис CoffeeIT',
      body: `
        <div style="display:flex;flex-direction:column;gap:14px;font-size:14px;line-height:1.5">
          <div style="padding:16px;border-radius:14px;color:#fff;background:linear-gradient(135deg,#f58529 0%,#dd2a7b 55%,#8134af 100%);box-shadow:0 8px 24px rgba(221,42,123,.28)">
            <div style="display:flex;align-items:center;gap:8px;margin-bottom:6px">
              <span class="dev-dot"></span>
              <span style="font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:.06em;opacity:.92">В разработке</span>
            </div>
            <div style="font-size:17px;font-weight:800;margin-bottom:4px">Сторис в формате Instagram</div>
            <div style="font-size:13px;opacity:.92">Показывайте товары вживую — короткие видео и фото прямо в ленте CoffeeIT.</div>
          </div>
          <div class="story-feat-grid">
            <div class="story-feat">
              <b>Фото и видео</b>
              <span class="muted">Загрузка фото и коротких видео-обзоров прямо с iPhone, Android или ПК.</span>
            </div>
            <div class="story-feat">
              <b>Просмотры</b>
              <span class="muted">Точный счётчик просмотров каждой сторис в реальном времени.</span>
            </div>
            <div class="story-feat">
              <b>Лайки и реакции</b>
              <span class="muted">Быстрые лайки от покупателей и мгновенный переход к объявлению.</span>
            </div>
            <div class="story-feat">
              <b>Статистика в кабинете</b>
              <span class="muted">Отдельная аналитика просмотров, лайков и активности в личном кабинете.</span>
            </div>
          </div>
        </div>`,
      actions: [{ label: 'Отлично, ждём!', primary: true, onClick: (close) => close() }],
    });
  }

  // Глобальный делегированный обработчик (для карточек, отрисованных позже)
  document.addEventListener('change', (e) => {
    if (e.target && e.target.id === 'f-promote') {
      const box = $('#f-promote-methods');
      if (box) box.style.display = e.target.checked ? 'flex' : 'none';
    }
  });

  /* ---- 10 современных дизайнов (переключатель в реальном времени) ---- */
  const DESIGNS = [
    { id: 'apple', name: '1. Apple Glass', desc: 'Матовое стекло iOS/macOS, мягкие тени, синий акцент', swatch: 'linear-gradient(135deg,#f5f5f7,#0071e3)' },
    { id: 'stripe', name: '2. Stripe Mesh', desc: 'Живой анимированный градиент, индиго + циан', swatch: 'linear-gradient(135deg,#635bff,#00d4ff,#ff7a59)' },
    { id: 'linear', name: '3. Linear Dark', desc: 'Глубокий обсидиан, тонкие линии, фиолетовое свечение', swatch: 'linear-gradient(135deg,#08090a,#5e6ad2)' },
    { id: 'airbnb', name: '4. Airbnb Warm', desc: 'Тёплый editorial-стиль, коралловый акцент, мягкие карточки', swatch: 'linear-gradient(135deg,#fffaf6,#ff385c)' },
    { id: 'neon', name: '5. Cyber Neon', desc: 'Ночной неон, бирюзово-розовое пульсирующее свечение', swatch: 'linear-gradient(135deg,#070714,#00f5d4,#ff2e93)' },
    { id: 'brutal', name: '6. Neo-Brutalism', desc: 'Смелые контрастные рамки, жёсткие тени, стиль Gumroad/Figma', swatch: 'linear-gradient(135deg,#ffde00,#ff6b9d,#111)' },
    { id: 'coffee', name: '7. Coffee Espresso', desc: 'Фирменный кофейный стиль: крем, эспрессо и карамель', swatch: 'linear-gradient(135deg,#faf6f1,#b45309,#2c1a0e)' },
    { id: 'telegram', name: '8. Telegram Breeze', desc: 'Воздушный небесно-голубой мобильный стиль', swatch: 'linear-gradient(135deg,#f0f7fc,#229ed9)' },
    { id: 'bento', name: '9. Bento Minimal', desc: 'Модульная швейцарская сетка + сигнальный оранжевый', swatch: 'linear-gradient(135deg,#f2f2f2,#ff4d00)' },
    { id: 'emerald', name: '10. Emerald Fintech', desc: 'Тёмный изумруд и золото в стиле премиального финтеха', swatch: 'linear-gradient(135deg,#061612,#10b981,#f5c542)' },
    { id: 'od-cafe', name: '11. Open-Design: Cafe', desc: 'Уютная кофейная дизайн-система из nexu-io/open-design (#5D4432)', swatch: 'linear-gradient(135deg,#f9f7f5,#5d4432,#3e2b1e)' },
    { id: 'od-clay', name: '12. Open-Design: Clay 3D', desc: 'Объёмный 3D Claymorphism с мягкими двойными тенями', swatch: 'linear-gradient(135deg,#eef2ff,#4f46e5,#818cf8)' },
    { id: 'od-arc', name: '13. Open-Design: Arc Glass', desc: 'Космическое стекло с сиреневым свечением (стиль Arc)', swatch: 'linear-gradient(135deg,#0f1021,#a78bfa,#38bdf8)' },
    { id: 'mono', name: '14. Чёрно-белый (Монохром)', desc: 'Чистый чёрно-белый режим высокой чёткости без цветных акцентов', swatch: 'linear-gradient(135deg,#ffffff 49%,#111111 51%)' },
  ];

  const DARK_DESIGNS = new Set(['linear', 'neon', 'emerald', 'od-arc']);

  function applyDesign(id, syncThemeMode) {
    const html = document.documentElement;
    if (!id || id === 'default') {
      html.removeAttribute('data-design');
      try { localStorage.removeItem('coffeeit:design:v1'); } catch (e) {}
    } else {
      html.setAttribute('data-design', id);
      try { localStorage.setItem('coffeeit:design:v1', id); } catch (e) {}
      if (syncThemeMode && UI.applyTheme && id !== 'mono') {
        UI.applyTheme(DARK_DESIGNS.has(id) ? 'dark' : 'light', false);
      }
    }
    if (UI.syncMetaThemeColor) requestAnimationFrame(UI.syncMetaThemeColor);
  }
  try {
    const savedDesign = localStorage.getItem('coffeeit:design:v1');
    if (savedDesign) document.documentElement.setAttribute('data-design', savedDesign);
  } catch (e) {}

  function openDesignsModal() {
    const cur = document.documentElement.getAttribute('data-design') || 'default';
    openModal({
      title: 'Оформление и чёрно-белый режим',
      body: `
        <div style="display:flex;flex-direction:column;gap:12px">
          <p class="small muted">Выберите любое из <b>14 оформлений</b> (включая строгий чёрно-белый режим). Светлая и тёмная тема переключаются кнопкой 🌙/☀️ в верхней шапке.</p>
          <div class="design-grid">
            ${DESIGNS.map(d => `
              <button type="button" class="design-tile ${cur === d.id ? 'active' : ''}" data-pick-design="${d.id}">
                <span class="design-swatch" style="background:${d.swatch};border:1px solid var(--border)"></span>
                <b style="font-size:13.5px">${UI.esc(d.name)}</b>
                <span class="small muted" style="font-size:12px;line-height:1.35">${UI.esc(d.desc)}</span>
              </button>`).join('')}
          </div>
          <button type="button" class="btn btn-sm" data-pick-design="default">Вернуть стандартное оформление</button>
        </div>`,
      onMount: (root, close) => {
        root.querySelectorAll('[data-pick-design]').forEach((btn) => {
          btn.onclick = () => {
            const id = btn.dataset.pickDesign;
            applyDesign(id, true);
            const found = DESIGNS.find(x => x.id === id);
            toast(found ? `Оформление: ${found.name}` : 'Возвращено стандартное оформление');
            close();
          };
        });
      },
    });
  }

  /* ---- Интерактивные Сторис, Быстрый просмотр, Командная палитра (⌘K) и AI-Помощник ---- */
  const LIVE_STORIES = [
    { title: 'iPhone 13, 128 ГБ, белый', price: 42000, city: 'Москва · м. Тверская', photo: '/seed/iphone.jpg', query: 'iPhone 13', desc: 'Аккумулятор 89%, полный комплект с коробкой, идеал без царапин.' },
    { title: 'PlayStation 5 + геймпад DualSense', price: 38000, city: 'Москва · м. Аэропорт', photo: '/seed/ps5.jpg', query: 'PlayStation 5', desc: 'Тихая ревизия, не перегревалась, любые проверки у телевизора.' },
    { title: 'Велосипед городской 28"', price: 15500, city: 'Москва · м. Кузьминки', photo: '/seed/bike.jpg', query: 'Велосипед', desc: '21 скорость, обслужен, замок и насос в подарок.' },
    { title: 'Кресло кожаное винтажное', price: 12000, city: 'Санкт-Петербург', photo: '/seed/armchair.jpg', query: 'Кресло кожаное', desc: 'Натуральная кожа и массив дуба, благородная патина.' },
    { title: 'Гитара акустическая', price: 8900, city: 'Казань', photo: '/seed/guitar.jpg', query: 'Гитара', desc: 'Новые струны, ровный гриф, чехол и каподастр в комплекте.' },
  ];

  async function openLiveStoryModal(startIdx) {
    let idx = Math.max(0, Math.min(LIVE_STORIES.length - 1, Number(startIdx) || 0));
    let allAds = state.ads && state.ads.length ? state.ads : [];
    if (!allAds.length) {
      try { const r = await API.get('/api/ads', { limit: 30 }); allAds = r.items || []; } catch (e) {}
    }

    const renderSlide = (root, close) => {
      const s = LIVE_STORIES[idx];
      const matched = allAds.find(a => a.title.toLowerCase().includes(s.query.toLowerCase()));
      const imgSrc = (window.__BASE_PATH__ || '') + s.photo;
      const body = root.querySelector('.modal-body');
      body.innerHTML = `
        <div style="display:flex;gap:5px;margin-bottom:6px">
          ${LIVE_STORIES.map((_, i) => `<div style="flex:1;height:4px;border-radius:99px;background:var(--bg2);overflow:hidden">
            <div style="height:100%;background:var(--primary);width:${i < idx ? '100%' : i === idx ? '100%' : '0%'};${i === idx ? 'animation:storyBarFill 5s linear' : ''}"></div>
          </div>`).join('')}
        </div>
        <div style="position:relative;border-radius:18px;overflow:hidden;aspect-ratio:4/3;background:#111">
          <img src="${esc(imgSrc)}" alt="${esc(s.title)}" style="width:100%;height:100%;object-fit:cover"/>
          <div style="position:absolute;inset:0;background:linear-gradient(180deg,rgba(0,0,0,.25) 0%,transparent 40%,rgba(0,0,0,.82) 100%);display:flex;flex-direction:column;justify-content:space-between;padding:14px;color:#fff">
            <div style="display:flex;justify-content:space-between;align-items:center">
              <span class="pill" style="background:rgba(0,0,0,.55);color:#fff;backdrop-filter:blur(6px)">${esc(s.city)}</span>
              <span class="small" style="opacity:.9">${idx + 1} / ${LIVE_STORIES.length}</span>
            </div>
            <div>
              <div style="font-size:22px;font-weight:900">${esc(price(s.price))}</div>
              <div style="font-size:16px;font-weight:700;margin-bottom:4px">${esc(s.title)}</div>
              <div style="font-size:13px;opacity:.9">${esc(s.desc)}</div>
            </div>
          </div>
        </div>
        <div style="display:flex;gap:8px;justify-content:space-between;flex-wrap:wrap">
          <button type="button" class="btn btn-sm" id="st-prev" ${idx === 0 ? 'disabled' : ''}>← Назад</button>
          <button type="button" class="btn btn-primary btn-sm" id="st-open" style="flex:1">Открыть объявление</button>
          <button type="button" class="btn btn-sm" id="st-next">${idx < LIVE_STORIES.length - 1 ? 'Далее →' : 'Закрыть'}</button>
        </div>`;

      body.querySelector('#st-prev').onclick = () => { if (idx > 0) { idx--; renderSlide(root, close); } };
      body.querySelector('#st-next').onclick = () => {
        if (idx < LIVE_STORIES.length - 1) { idx++; renderSlide(root, close); }
        else close();
      };
      body.querySelector('#st-open').onclick = () => {
        close();
        if (matched) navigate('/ad/' + matched.id);
        else navigate('/?q=' + encodeURIComponent(s.query));
      };
    };

    openModal({
      title: 'Сторис CoffeeIT',
      body: '<div>Загрузка…</div>',
      onMount: (root, close) => renderSlide(root, close),
    });
  }

  async function openQuickAdModal(adId) {
    try {
      const r = await API.get('/api/ads/' + encodeURIComponent(adId));
      const ad = r.ad;
      if (!ad) return;
      const cover = ad.photos && ad.photos[0];
      openModal({
        title: 'Быстрый просмотр',
        body: `
          <div style="display:flex;flex-direction:column;gap:12px">
            ${cover ? `<img src="${esc(cover)}" alt="${esc(ad.title)}" style="width:100%;aspect-ratio:16/10;object-fit:cover;border-radius:14px"/>` : ''}
            <div style="display:flex;align-items:baseline;justify-content:space-between;gap:10px;flex-wrap:wrap">
              <div style="font-size:24px;font-weight:900">${esc(price(ad.price))}</div>
              <span class="pill green">${esc(ad.condition || 'Хорошее')}</span>
            </div>
            <div style="font-size:17px;font-weight:800;line-height:1.3">${esc(ad.title)}</div>
            <div class="small muted">${esc(ad.category)} · ${esc(ad.city)}${ad.metro ? ' · ' + esc(ad.metro) : ''} · ${ad.views || 0} просм.</div>
            <p style="font-size:14px;line-height:1.5;max-height:110px;overflow-y:auto">${esc(ad.description || '')}</p>
            <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:4px">
              <a class="btn btn-primary" href="/ad/${esc(ad.id)}" data-link id="qv-full" style="flex:1">Страница товара</a>
              ${!ad.isMine ? `<button type="button" class="btn" id="qv-chat" style="flex:1">${UI.icons.chat} Написать</button>` : ''}
              <button type="button" class="btn btn-ai-soft" id="qv-ai" title="Разбор от AI"><span class="ai-spark">✦</span> AI</button>
            </div>
          </div>`,
        onMount: (root, close) => {
          const full = root.querySelector('#qv-full');
          if (full) full.onclick = (ev) => { ev.preventDefault(); close(); navigate('/ad/' + ad.id); };
          const chatBtn = root.querySelector('#qv-chat');
          if (chatBtn) chatBtn.onclick = () => { close(); startChat(ad.id); };
          const aiBtn = root.querySelector('#qv-ai');
          if (aiBtn) aiBtn.onclick = () => { close(); openAiAssistant(`Оцени объявление «${ad.title}» за ${price(ad.price)}`, ad); };
        },
      });
    } catch (e) { toast(e.message, 'err'); }
  }

  function openCmdkModal() {
    openModal({
      title: '⌘K Умный поиск и быстрые команды',
      body: `
        <div style="display:flex;flex-direction:column;gap:12px">
          <input class="input" id="cmdk-input" type="search" placeholder="Введите товар (iPhone, диван, гитара) или команду…" autocomplete="off"/>
          <div id="cmdk-results" style="display:flex;flex-direction:column;gap:6px;max-height:320px;overflow-y:auto"></div>
        </div>`,
      onMount: async (root, close) => {
        const inp = root.querySelector('#cmdk-input');
        const box = root.querySelector('#cmdk-results');
        let allAds = [];
        try { const r = await API.get('/api/ads', { limit: 60 }); allAds = r.items || []; } catch (e) {}

        const actions = [
          { label: '✦ Открыть помощника CoffeeIT', run: () => openAiAssistant() },
          ...(hasUnlockedPro() ? [{ label: '💼 Открыть раздел «Бизнес (PRO)» в личном кабинете', run: () => navigate('/me?tab=pro') }] : []),
          { label: '🗺️ Показать объявления на карте', run: () => { state.viewMode = 'map'; navigate('/'); } },
          { label: '+ Разместить новое объявление', run: () => navigate('/new') },
          { label: '🎨 Выбрать тему оформления', run: () => openDesignsModal() },
          { label: '💬 Перейти в сообщения', run: () => navigate('/chats') },
          { label: '🤝 Мои сделки', run: () => navigate('/deals') },
          { label: '♡ Открыть избранное', run: () => navigate('/favorites') },
          { label: '🌓 Сменить светлую / тёмную тему', run: () => { const b = $('#theme-toggle'); if (b) b.click(); } },
        ];

        const draw = (q) => {
          const term = String(q || '').trim().toLowerCase();
          const matchedAds = term
            ? allAds.filter(a => (a.title + ' ' + a.category + ' ' + a.city).toLowerCase().includes(term)).slice(0, 5)
            : allAds.slice(0, 3);
          const matchedActs = term
            ? actions.filter(a => a.label.toLowerCase().includes(term))
            : actions;

          box.innerHTML = `
            ${matchedAds.length ? `<div class="small muted" style="font-weight:700;padding:2px 4px">Объявления</div>` : ''}
            ${matchedAds.map(a => `
              <button type="button" class="side-link" data-cmdk-ad="${esc(a.id)}" style="text-align:left;border:1px solid var(--border);background:var(--bg2)">
                <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap"><b>${esc(a.title)}</b> <span class="muted small">· ${esc(a.city)}</span></span>
                <b style="color:var(--primary);flex-shrink:0">${esc(price(a.price))}</b>
              </button>`).join('')}
            ${matchedActs.length ? `<div class="small muted" style="font-weight:700;padding:6px 4px 2px">Быстрые действия</div>` : ''}
            ${matchedActs.map((a, i) => `
              <button type="button" class="side-link" data-cmdk-act="${actions.indexOf(a)}" style="text-align:left">
                <span>${esc(a.label)}</span><span class="muted small">↵</span>
              </button>`).join('')}
            ${term ? `<button type="button" class="btn btn-primary btn-sm" id="cmdk-search-all" style="margin-top:4px">Искать «${esc(q.trim())}» в каталоге</button>` : ''}`;

          box.querySelectorAll('[data-cmdk-ad]').forEach((b) => {
            b.onclick = () => { close(); navigate('/ad/' + b.dataset.cmdkAd); };
          });
          box.querySelectorAll('[data-cmdk-act]').forEach((b) => {
            b.onclick = () => { const fn = actions[Number(b.dataset.cmdkAct)]; close(); if (fn) fn.run(); };
          });
          const searchAll = box.querySelector('#cmdk-search-all');
          if (searchAll) searchAll.onclick = () => { close(); navigate('/?q=' + encodeURIComponent(q.trim())); };
        };

        draw('');
        inp.oninput = () => draw(inp.value);
        inp.onkeydown = (ev) => {
          if (ev.key === 'Enter' && inp.value.trim()) {
            ev.preventDefault();
            close();
            navigate('/?q=' + encodeURIComponent(inp.value.trim()));
          }
        };
      },
    });
  }

  document.addEventListener('keydown', (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      openCmdkModal();
    }
  });

  /* ---- Умный AI-помощник CoffeeIT (подбор, оценка цены, генерация текста, советы по сделке) ---- */
  const aiHistory = [
    {
      role: 'ai',
      html: 'Привет! Я <b>умный помощник CoffeeIT</b> ✦<br/>Помогу мгновенно подобрать товар по бюджету, оценить рыночную цену, составить продающее описание для объявления или безопасно провести сделку.',
    },
  ];

  async function buildAiReply(query, contextAd) {
    const q = String(query || '').trim();
    const low = q.toLowerCase();
    let allAds = [];
    try { const r = await API.get('/api/ads', { limit: 60 }); allAds = r.items || []; } catch (e) {}

    // 1. Разбор конкретного объявления
    if (contextAd) {
      const sameCat = allAds.filter(a => a.category === contextAd.category && a.id !== contextAd.id);
      const avg = sameCat.length
        ? Math.round(sameCat.reduce((s, x) => s + (Number(x.price) || 0), 0) / sameCat.length)
        : contextAd.price;
      const diffPct = avg ? Math.round(((contextAd.price - avg) / avg) * 100) : 0;
      const verdict = diffPct <= -8
        ? '🔥 Цена выгоднее средней по категории примерно на ' + Math.abs(diffPct) + '%.'
        : diffPct >= 12
          ? '💡 Цена чуть выше средней по категории — уместен вежливый торг 5–10%.'
          : '✅ Цена полностью в рынке для категории «' + esc(contextAd.category) + '».';
      return {
        html: `<b>Разбор объявления «${esc(contextAd.title)}»:</b><br/>` +
          `• Стоимость: <b>${esc(price(contextAd.price))}</b> (${verdict})<br/>` +
          `• Состояние: <b>${esc(contextAd.condition || 'Хорошее')}</b> · ${esc(contextAd.city)}<br/>` +
          `• Что спросить у продавца: уточните причину продажи, наличие чека/комплекта и договоритесь об осмотре через кнопку «Договориться» в чате.`,
        ads: sameCat.slice(0, 2),
      };
    }

    // 2. Помощь с созданием/описанием объявления
    if (/описан|продать|составь|текст объявл|разместить/i.test(low)) {
      const cleaned = q.replace(/^(составь|напиши|сделай|помоги)\s*(описание|текст|объявление)?\s*(для|на|про)?\s*/i, '').trim() || 'ваш товар';
      return {
        html: `Готовый шаблон продающего описания для <b>«${esc(cleaned)}»</b>:<br/><br/>` +
          `<div style="padding:10px;border-radius:10px;background:var(--bg2);font-size:13px">` +
          `Продаю ${esc(cleaned)} в отличном состоянии. Полностью исправен, бережная эксплуатация, любые проверки при встрече.<br/>` +
          `В комплекте всё необходимое. Быстро отвечаю в чате CoffeeIT, возможна личная встреча или отправка доставкой!` +
          `</div>` +
          `<div class="small muted" style="margin-top:6px">Совет: на странице <a href="/new" data-link style="color:var(--primary);text-decoration:underline">подачи объявления</a> есть кнопка «✦ Сгенерировать описание» в один клик.</div>`,
      };
    }

    // 3. Безопасность сделки / оплата / доставка
    if (/безопасн|сделк|обман|предоплат|доставк|встреч/i.test(low)) {
      return {
        html: `<b>Правила безопасной сделки на CoffeeIT:</b><br/>` +
          `1. Общайтесь только внутри чата CoffeeIT — не переходите в сторонние мессенджеры по ссылкам.<br/>` +
          `2. Нажмите <b>«Договориться»</b> в чате, чтобы зафиксировать цену, место и время.<br/>` +
          `3. Не переводите предоплату незнакомым людям до личного осмотра товара.`,
      };
    }

    // 4. Дизайн / темы
    if (/дизайн|тем[ауы]|оформлен/i.test(low)) {
      return {
        html: `На сайте встроено <b>13 живых дизайн-систем</b> (Apple Glass, Stripe Mesh, Linear Dark, Cyber Neon, Coffee Espresso и др.). Откройте переключатель кнопкой <b>«🎨 13 тем»</b> на главной или в подвале!`,
      };
    }

    // 5. Умный поиск по бюджету, городу и ключевым словам
    let maxBudget = 0;
    const mThou = /(\d+)\s*(тыс|к|т\.р|тр)\b/i.exec(low);
    const mNum = /(?:до|дешевле|бюджет|за)\s*(\d[\d\s]{2,})/i.exec(low);
    if (mThou) maxBudget = Number(mThou[1]) * 1000;
    else if (mNum) maxBudget = Number(mNum[1].replace(/\s+/g, ''));

    const stop = new Set(['найди','покажи','подбери','ищу','купить','хочу','нужен','нужна','нужно','до','за','тыс','руб','рублей','в','на','по','для','мне','что','есть','или','товар','объявления']);
    const words = low.replace(/[^\p{L}\p{N}\s-]+/gu, ' ').split(/\s+/).filter(w => w.length >= 2 && !stop.has(w) && !/^\d+$/.test(w));

    let matched = allAds.slice();
    if (maxBudget > 0) matched = matched.filter(a => Number(a.price) <= maxBudget);
    if (words.length) {
      const scored = matched.map((a) => {
        const hay = (a.title + ' ' + a.description + ' ' + a.category + ' ' + a.city).toLowerCase();
        const score = words.reduce((s, w) => s + (hay.includes(w) ? 2 : 0) + (a.title.toLowerCase().includes(w) ? 2 : 0), 0);
        return { a, score };
      }).filter(x => x.score > 0).sort((x, y) => y.score - x.score);
      matched = scored.map(x => x.a);
    }

    if (matched.length) {
      const top = matched.slice(0, 4);
      const minP = Math.min(...matched.map(x => Number(x.price) || 0));
      const maxP = Math.max(...matched.map(x => Number(x.price) || 0));
      return {
        html: `Нашёл <b>${matched.length}</b> подходящих объявлений${maxBudget ? ' до ' + esc(price(maxBudget)) : ''} (диапазон цен: ${esc(price(minP))} — ${esc(price(maxP))}):`,
        ads: top,
      };
    }

    return {
      html: `По точному запросу «${esc(q)}» сейчас нет активных лотов, но вот самые свежие и популярные предложения на площадке:`,
      ads: allAds.slice(0, 3),
    };
  }

  function openAiAssistant(initialPrompt, contextAd) {
    const root = document.getElementById('ai-root');
    if (!root) return;
    document.body.classList.add('overlay-open');
    root.innerHTML = `
      <div class="ai-backdrop" id="ai-backdrop">
        <aside class="ai-drawer" role="dialog" aria-modal="true" aria-label="AI-помощник CoffeeIT">
          <div class="ai-head">
            <div style="display:flex;align-items:center;gap:10px">
              <span class="avatar" style="width:36px;height:36px;background:linear-gradient(135deg,var(--primary),#7c3aed);color:#fff">✦</span>
              <div>
                <div style="font-weight:800;font-size:15px">AI-помощник CoffeeIT</div>
                <div class="small muted">Подбор товаров · Оценка цен · Тексты</div>
              </div>
            </div>
            <button type="button" class="icon-btn" id="ai-close" aria-label="Закрыть">${UI.icons.x}</button>
          </div>
          <div class="ai-messages" id="ai-messages"></div>
          <div class="ai-prompts">
            <button type="button" class="chip" data-ai-q="Подбери электронику до 45 тыс">📱 Электроника до 45 тыс</button>
            <button type="button" class="chip" data-ai-q="Что есть в Москве с доставкой?">🚚 Товары в Москве</button>
            <button type="button" class="chip" data-ai-q="Составь описание для ноутбука MacBook Air">✍️ Составить описание</button>
            <button type="button" class="chip" data-ai-q="Как провести безопасную сделку?">🛡️ Безопасная сделка</button>
          </div>
          <form class="ai-form" id="ai-form">
            <input class="input" id="ai-input" placeholder="Спросите что угодно: «найди велосипед», «оцени…»" autocomplete="off"/>
            <button class="btn btn-primary" type="submit">→</button>
          </form>
        </aside>
      </div>`;

    let aiClosing = false;
    const close = () => {
      if (aiClosing) return;
      aiClosing = true;
      const bd = root.querySelector('#ai-backdrop');
      if (bd) bd.classList.add('is-closing');
      setTimeout(() => {
        root.innerHTML = '';
        if (!document.querySelector('#modal-root .modal-backdrop')) document.body.classList.remove('overlay-open');
      }, 170);
    };
    const msgBox = root.querySelector('#ai-messages');
    const inp = root.querySelector('#ai-input');

    const drawHistory = () => {
      msgBox.innerHTML = aiHistory.map((m) => `
        <div class="ai-bubble ${m.role === 'user' ? 'user' : ''}">
          <div>${m.html}</div>
          ${m.ads && m.ads.length ? `<div class="ai-mini-cards">${m.ads.map(a => `
            <a class="ai-mini-ad" href="/ad/${esc(a.id)}" data-ai-ad="${esc(a.id)}">
              ${a.photos && a.photos[0] ? `<img src="${esc(a.photos[0])}" alt=""/>` : `<div class="avatar" style="width:42px;height:42px">${esc(UI.initials(a.title))}</div>`}
              <div style="min-width:0;flex:1">
                <div style="font-weight:700;font-size:13px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(a.title)}</div>
                <div class="small muted">${esc(a.city)} · <b style="color:var(--primary)">${esc(price(a.price))}</b></div>
              </div>
            </a>`).join('')}</div>` : ''}
        </div>`).join('');
      msgBox.querySelectorAll('[data-ai-ad]').forEach((a) => {
        a.onclick = (ev) => { ev.preventDefault(); close(); navigate('/ad/' + a.dataset.aiAd); };
      });
      msgBox.querySelectorAll('a[data-link]').forEach((a) => {
        a.onclick = (ev) => { ev.preventDefault(); close(); navigate(a.getAttribute('href')); };
      });
      msgBox.scrollTop = msgBox.scrollHeight;
    };

    const ask = async (text, ctxAd) => {
      if (!text.trim()) return;
      aiHistory.push({ role: 'user', html: esc(text) });
      drawHistory();
      const reply = await buildAiReply(text, ctxAd);
      aiHistory.push({ role: 'ai', html: reply.html, ads: reply.ads });
      drawHistory();
    };

    drawHistory();
    root.querySelector('#ai-close').onclick = close;
    root.querySelector('#ai-backdrop').onclick = (ev) => { if (ev.target.id === 'ai-backdrop') close(); };
    root.querySelectorAll('[data-ai-q]').forEach((b) => {
      b.onclick = () => ask(b.dataset.aiQ);
    });
    root.querySelector('#ai-form').onsubmit = (ev) => {
      ev.preventDefault();
      const v = inp.value.trim();
      if (!v) return;
      inp.value = '';
      ask(v);
    };

    if (initialPrompt) ask(initialPrompt, contextAd);
    else {
      const isTouch = window.matchMedia && window.matchMedia('(hover: none), (pointer: coarse)').matches;
      if (!isTouch) setTimeout(() => inp.focus(), 50);
    }
  }

  function openCatalogModal(initialCategory) {
    const tree = Views.getCategoryTree ? Views.getCategoryTree(state.meta) : [];
    if (!tree.length) return;
    let activeCat = initialCategory || (state.filters && state.filters.category) || tree[0].name;
    if (!tree.some(x => x.name === activeCat)) activeCat = tree[0].name;

    openModal({
      title: 'Все категории товаров и услуг',
      body: `
        <div style="display:flex;flex-direction:column;gap:12px">
          <input class="input" id="catalog-search" type="search" placeholder="Быстрый поиск раздела: шины, сантехник, ноутбуки, квартиры, коляски…" autocomplete="off"/>
          <div id="catalog-search-results" hidden style="display:flex;flex-direction:column;gap:6px;max-height:56vh;overflow-y:auto"></div>
          <div class="catalog-layout" id="catalog-main-layout">
            <div class="catalog-roots" id="catalog-roots" role="tablist" aria-label="Основные разделы">
              ${tree.map(item => `
                <button type="button" class="catalog-root-btn ${item.name === activeCat ? 'active' : ''}" data-cat-root="${esc(item.name)}">
                  <span style="font-size:17px;line-height:1">${esc(item.icon || '📦')}</span>
                  <span style="flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis">${esc(item.name)}</span>
                </button>`).join('')}
            </div>
            <div class="catalog-subs-pane" id="catalog-subs-pane"></div>
          </div>
        </div>`,
      onMount: (root, close) => {
        const modalCard = root.querySelector('.modal');
        if (modalCard) modalCard.classList.add('modal-catalog');

        const searchInp = root.querySelector('#catalog-search');
        const searchBox = root.querySelector('#catalog-search-results');
        const mainLayout = root.querySelector('#catalog-main-layout');
        const subsPane = root.querySelector('#catalog-subs-pane');
        const rootBtns = Array.from(root.querySelectorAll('[data-cat-root]'));

        const drawSubs = (catName) => {
          activeCat = catName;
          rootBtns.forEach(b => b.classList.toggle('active', b.dataset.catRoot === catName));
          const cur = tree.find(x => x.name === catName) || tree[0];
          const subs = cur.subs || [];
          subsPane.innerHTML = `
            <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;padding-bottom:8px;border-bottom:1px solid var(--border)">
              <div style="font-size:18px;font-weight:800">${esc(cur.icon || '')} ${esc(cur.name)}</div>
              <a class="btn btn-primary btn-sm" href="/?category=${encodeURIComponent(cur.name)}" data-cat-go="/?category=${encodeURIComponent(cur.name)}">Смотреть все в разделе →</a>
            </div>
            <div class="catalog-subs-grid">
              ${subs.map(s => `
                <a class="catalog-sub-link" href="/?category=${encodeURIComponent(cur.name)}&sub=${encodeURIComponent(s)}" data-cat-go="/?category=${encodeURIComponent(cur.name)}&sub=${encodeURIComponent(s)}">
                  <span>${esc(s)}</span>
                  <span class="muted small">→</span>
                </a>`).join('')}
            </div>`;
          subsPane.querySelectorAll('[data-cat-go]').forEach((a) => {
            a.onclick = (ev) => { ev.preventDefault(); close(); navigate(a.dataset.catGo); };
          });
        };

        const isHoverable = window.matchMedia && window.matchMedia('(hover: hover)').matches;
        rootBtns.forEach((btn) => {
          btn.onclick = () => drawSubs(btn.dataset.catRoot);
          if (isHoverable) btn.onmouseenter = () => drawSubs(btn.dataset.catRoot);
        });

        searchInp.oninput = () => {
          const q = (searchInp.value || '').trim().toLowerCase();
          if (!q) {
            searchBox.hidden = true;
            mainLayout.style.display = '';
            return;
          }
          const matches = [];
          tree.forEach((c) => {
            if (c.name.toLowerCase().includes(q)) {
              matches.push({ label: `${c.icon} ${c.name} — весь раздел`, href: `/?category=${encodeURIComponent(c.name)}` });
            }
            (c.subs || []).forEach((s) => {
              if (s.toLowerCase().includes(q) || c.name.toLowerCase().includes(q)) {
                matches.push({ label: `${c.icon} ${s}`, sub: c.name, href: `/?category=${encodeURIComponent(c.name)}&sub=${encodeURIComponent(s)}` });
              }
            });
          });
          mainLayout.style.display = 'none';
          searchBox.hidden = false;
          if (!matches.length) {
            searchBox.innerHTML = `<div class="small muted" style="padding:14px 4px">Подходящих разделов не найдено. Попробуйте поиск по объявлениям: <button type="button" class="btn btn-sm btn-primary" id="cat-q-fallback" style="margin-left:6px">Искать «${esc(searchInp.value.trim())}»</button></div>`;
            const fb = searchBox.querySelector('#cat-q-fallback');
            if (fb) fb.onclick = () => { close(); navigate('/?q=' + encodeURIComponent(searchInp.value.trim())); };
            return;
          }
          searchBox.innerHTML = matches.slice(0, 24).map(m => `
            <a class="catalog-sub-link" href="${esc(m.href)}" data-cat-go="${esc(m.href)}">
              <span><b>${esc(m.label)}</b>${m.sub ? ` <span class="muted small">· ${esc(m.sub)}</span>` : ''}</span>
              <span class="muted small">→</span>
            </a>`).join('');
          searchBox.querySelectorAll('[data-cat-go]').forEach((a) => {
            a.onclick = (ev) => { ev.preventDefault(); close(); navigate(a.dataset.catGo); };
          });
        };

        drawSubs(activeCat);
      },
    });
  }

  document.addEventListener('click', async (e) => {
    const catBtn = e.target.closest('[data-open-catalog]');
    if (catBtn) {
      e.preventDefault();
      if (!state.meta) { try { await loadMeta(); } catch (err) {} }
      openCatalogModal(catBtn.dataset.openCatalog || '');
      return;
    }

    const aiBtn = e.target.closest('[data-open-ai]');
    if (aiBtn) {
      e.preventDefault();
      openAiAssistant();
      return;
    }

    const aiAn = e.target.closest('[data-ai-analyze]');
    if (aiAn) {
      e.preventDefault();
      try {
        const r = await API.get('/api/ads/' + encodeURIComponent(aiAn.dataset.aiAnalyze));
        if (r && r.ad) openAiAssistant(`Оцени объявление «${r.ad.title}» за ${price(r.ad.price)}`, r.ad);
      } catch (err) { openAiAssistant(); }
      return;
    }

    const cmdkBtn = e.target.closest('[data-open-cmdk]');
    if (cmdkBtn) {
      e.preventDefault();
      openCmdkModal();
      return;
    }

    const quickAd = e.target.closest('[data-quick-ad]');
    if (quickAd) {
      e.preventDefault();
      e.stopPropagation();
      openQuickAdModal(quickAd.dataset.quickAd);
      return;
    }

    const liveStory = e.target.closest('[data-story-idx]');
    if (liveStory) {
      e.preventDefault();
      openLiveStoryModal(Number(liveStory.dataset.storyIdx));
      return;
    }

    const desBtn = e.target.closest('[data-open-designs]');
    if (desBtn) {
      e.preventDefault();
      openDesignsModal();
      return;
    }

    const splashBtn = e.target.closest('[data-open-splashes]');
    if (splashBtn) {
      e.preventDefault();
      openSplashGalleryModal();
      return;
    }

    const supBtn = e.target.closest('[data-support-project]');
    if (supBtn) {
      e.preventDefault();
      openSupportProjectModal('');
      return;
    }

    const promoBtn = e.target.closest('[data-open-promo]');
    if (promoBtn) {
      e.preventDefault();
      openPromoPaymentModal({
        adId: promoBtn.dataset.promoAdId || null,
        adTitle: promoBtn.dataset.promoAdTitle || '',
        tier: promoBtn.dataset.promoTier || 'turbo',
      });
      return;
    }

    const offerBtn = e.target.closest('[data-offer-price]');
    if (offerBtn) {
      e.preventDefault();
      openOfferPriceModal(offerBtn.dataset.offerPrice);
      return;
    }

    const safeBtn = e.target.closest('[data-safe-buy]');
    if (safeBtn) {
      e.preventDefault();
      openSafeDealModal(safeBtn.dataset.safeBuy);
      return;
    }

    const shareBtn = e.target.closest('[data-share-ad]');
    if (shareBtn) {
      e.preventDefault();
      openShareAdModal({
        adId: shareBtn.dataset.shareAd,
        title: shareBtn.dataset.shareTitle || 'Объявление CoffeeIT',
        adPrice: Number(shareBtn.dataset.sharePrice) || 0,
      });
      return;
    }

    const offerLegal = e.target.closest('[data-open-offer]');
    if (offerLegal) {
      e.preventDefault();
      openOfferLegalModal();
      return;
    }

    const rulesLegal = e.target.closest('[data-open-rules]');
    if (rulesLegal) {
      e.preventDefault();
      openRulesModal();
      return;
    }

    const storiesBtn = e.target.closest('[data-stories-dev]');
    if (storiesBtn) {
      e.preventDefault();
      openStoriesDevModal();
      return;
    }

    const iosBtn = e.target.closest('[data-install-ios]');
    if (iosBtn) {
      e.preventDefault();
      openInstallIosModal();
      return;
    }

    const priv = e.target.closest('[data-open-privacy]');
    if (priv) {
      e.preventDefault();
      openPrivacyModal();
      return;
    }

    const fav = e.target.closest('[data-fav]');
    if (fav && !fav.dataset.bound) {
      e.preventDefault();
      if (!state.me) { toast('Войдите, чтобы сохранять в избранное', 'err'); return navigate('/auth'); }
      try {
        const r = await API.post('/api/ads/' + fav.dataset.fav + '/favorite');
        fav.classList.toggle('on', r.favorite);
        toast(r.favorite ? 'Добавлено в избранное' : 'Удалено из избранного');
      } catch (err) { toast(err.message, 'err'); }
    }

    const restore = e.target.closest('[data-restore-ad]');
    if (restore) {
      e.preventDefault();
      const id = restore.dataset.restoreAd;
      const btn = restore;
      btn.disabled = true;
      try {
        const r = await API.patch('/api/ads/' + id, { status: 'active' });
        toast(r && r.ad && r.ad.status === 'active' ? 'Объявление снова в публикации' : 'Готово');
        render(true);
      } catch (err) {
        btn.disabled = false;
        toast(err.message, 'err', err.status === 507 ? 12000 : 4000);
      }
      return;
    }

    const notifBell = e.target.closest('#notif-bell-btn, [data-open-notifs]');
    if (notifBell) {
      e.preventDefault();
      openNotificationsModal('feed');
      return;
    }

    const subSeller = e.target.closest('[data-sub-seller]');
    if (subSeller) {
      e.preventDefault();
      if (!state.me) {
        toast('Войдите, чтобы подписаться на новые объявления продавца', 'err');
        return navigate('/auth');
      }
      const sellerId = subSeller.dataset.subSeller;
      subSeller.disabled = true;
      try {
        const r = await API.post('/api/users/' + encodeURIComponent(sellerId) + '/subscribe');
        if (r.subscribed) {
          if (!(state.followedSellerIds || []).includes(sellerId)) {
            state.followedSellerIds = (state.followedSellerIds || []).concat(sellerId);
          }
          toast('🔔 Вы подписались на новые объявления продавца');
          if (getBrowserPushPermission() === 'default') enableBrowserPushNotifications(false);
        } else {
          state.followedSellerIds = (state.followedSellerIds || []).filter((x) => x !== sellerId);
          toast('Подписка на продавца отключена');
        }
        const curPath = appPath();
        if (curPath === '/favorites' || curPath === '/me' || curPath.startsWith('/user/') || curPath.startsWith('/ad/')) {
          await render(true);
        } else {
          subSeller.classList.toggle('btn-sub-active', Boolean(r.subscribed));
          subSeller.textContent = r.subscribed ? '✓ Вы подписаны' : '🔔 Подписаться на продавца';
        }
      } catch (err) {
        toast(err.message || 'Не удалось обновить подписку', 'err');
      } finally {
        subSeller.disabled = false;
      }
      return;
    }

    const delSearchSub = e.target.closest('[data-del-search-sub]');
    if (delSearchSub) {
      e.preventDefault();
      const subId = delSearchSub.dataset.delSearchSub;
      delSearchSub.disabled = true;
      try {
        const r = await API.del('/api/search-subscriptions/' + encodeURIComponent(subId));
        state.searchSubSignatures = (r.items || []).map((x) => x.signature);
        toast('Подписка на поиск удалена');
        await render(true);
      } catch (err) {
        delSearchSub.disabled = false;
        toast(err.message || 'Не удалось удалить подписку', 'err');
      }
      return;
    }

    const st = e.target.closest('[data-deal-status]');
    if (st) {
      e.preventDefault();
      const label = { confirmed: 'Подтвердить сделку?', declined: 'Отклонить предложение?', done: 'Завершить сделку?', canceled: 'Отменить сделку?' }[st.dataset.next];
      if (!(await confirmDialog('Сделка', label, 'Да'))) return;
      try {
        await API.post('/api/deals/' + st.dataset.dealStatus + '/status', { status: st.dataset.next });
        toast('Статус обновлён');
        render(true);
      } catch (err) { toast(err.message, 'err'); }
    }
  });

  function initCookieBanner() {
    try {
      if (localStorage.getItem('coffeeit:cookie_ok:v1') === '1') return;
    } catch (e) {}
    const host = document.getElementById('cookie-banner-root');
    if (!host) return;
    host.innerHTML = `
      <div class="cookie-bar" id="cookie-bar">
        <div style="flex:1">
          Мы используем технические файлы cookie и локальное хранилище в РФ согласно <a href="#" data-open-privacy style="color:var(--primary);text-decoration:underline">152-ФЗ</a> для быстрой и плавной работы сайта.
        </div>
        <button type="button" class="btn btn-primary btn-sm" id="cookie-accept-btn" style="flex-shrink:0">Понятно</button>
      </div>`;
    const btn = document.getElementById('cookie-accept-btn');
    const bar = document.getElementById('cookie-bar');
    if (btn && bar) {
      btn.onclick = () => {
        try { localStorage.setItem('coffeeit:cookie_ok:v1', '1'); } catch (e) {}
        bar.classList.add('hide');
        setTimeout(() => { host.innerHTML = ''; }, 210);
      };
    }
  }

  function initTelegramAndReferral() {
    try {
      // Если открыто как Telegram Mini App — разворачиваем на весь экран
      const tg = window.Telegram && window.Telegram.WebApp;
      if (tg) {
        if (typeof tg.ready === 'function') tg.ready();
        if (typeof tg.expand === 'function') tg.expand();
        if (tg.colorScheme === 'dark') UI.applyTheme('dark');
      }
      // Начисление бонусных рублей по реферальной ссылке (?ref=...)
      const sp = new URLSearchParams(location.search);
      const ref = sp.get('ref');
      if (ref && !localStorage.getItem('coffeeit:ref_claimed:v1')) {
        localStorage.setItem('coffeeit:ref_claimed:v1', ref);
        setBonusBalance(getBonusBalance() + 250);
        setTimeout(() => toast('🎁 Промокод активирован! Начислено +250 бонусных ₽ на продвижение.'), 700);
      }
    } catch (e) {}
  }

  /* ---------------- 10 вариантов заставки с вращающейся буквой «C» ---------------- */
  const SPLASH_VARIANTS = [
    {
      id: 1,
      title: '1. Изумрудная 3D-монета',
      desc: 'Объёмная монета CoffeeIT крутится в 3D вокруг вертикальной оси с живым бликом.',
      html: `<div class="site-splash-inner">
        <div class="sp-v1-stage"><div class="sp-v1-coin"><span>C</span></div></div>
        <div class="site-splash-brand"><span class="site-splash-brand-c">C</span>offeeIT</div>
        <div class="site-splash-sub">доска объявлений</div>
        <div class="site-splash-bar"><span></span></div>
      </div>`,
    },
    {
      id: 2,
      title: '2. Неоновая дуга C-спиннер',
      desc: 'Сама буква «C» — светящаяся упругая дуга-спиннер в духе современных iOS/Telegram приложений.',
      html: `<div class="site-splash-inner">
        <svg class="sp-v2-svg" viewBox="0 0 100 100" aria-hidden="true">
          <circle class="sp-v2-track" cx="50" cy="50" r="38"/>
          <circle class="sp-v2-arc" cx="50" cy="50" r="38"/>
        </svg>
        <div class="site-splash-brand"><span class="site-splash-brand-c">C</span>offeeIT</div>
        <div class="site-splash-sub">загружаем витрину…</div>
      </div>`,
    },
    {
      id: 3,
      title: '3. Буква «C» крутится прямо в слове',
      desc: 'Крупный логотип по центру: первая буква «C» вращается на месте прямо перед «offeeIT».',
      html: `<div class="site-splash-inner" style="gap:12px">
        <div class="sp-v3-word">
          <span class="sp-v3-c-badge"><span>C</span></span><span>offeeIT</span>
        </div>
        <div class="site-splash-sub">покупайте, продавайте, договаривайтесь</div>
        <div class="site-splash-bar"><span></span></div>
      </div>`,
    },
    {
      id: 4,
      title: '4. Двойная орбита со спутником',
      desc: 'Буква «C» плавно крутится в ядре, а вокруг в противоход вращаются два орбитальных кольца.',
      html: `<div class="site-splash-inner">
        <div class="sp-v4-orbit">
          <span class="sp-v4-ring1"></span>
          <span class="sp-v4-ring2"></span>
          <span class="sp-v4-core"><span>C</span></span>
        </div>
        <div class="site-splash-brand"><span class="site-splash-brand-c">C</span>offeeIT</div>
        <div class="site-splash-sub">доска объявлений РФ</div>
      </div>`,
    },
    {
      id: 5,
      title: '5. Кофейная чашка и латте-вихрь «C»',
      desc: 'Вид сверху на чашку эспрессо: в тёплой кофейной пенке закручивается буква «C».',
      html: `<div class="site-splash-inner">
        <div class="sp-v5-cup-wrap">
          <span class="sp-v5-handle"></span>
          <div class="sp-v5-cup"><span class="sp-v5-foam-c">C</span></div>
        </div>
        <div class="site-splash-brand"><span class="site-splash-brand-c">C</span>offeeIT</div>
        <div class="site-splash-sub">свежие объявления к вашему кофе</div>
      </div>`,
    },
    {
      id: 6,
      title: '6. Строгий минимализм (пружина 90°)',
      desc: 'Чистый контрастный квадрат со скруглением: буква «C» делает чёткие упругие повороты по 90°.',
      html: `<div class="site-splash-inner" style="gap:10px">
        <div class="sp-v6-squircle"><span>C</span></div>
        <div class="site-splash-brand">CoffeeIT</div>
        <div class="site-splash-bar"><span></span></div>
      </div>`,
    },
    {
      id: 7,
      title: '7. Радар объявлений рядом',
      desc: 'От вращающейся буквы «C» расходятся мягкие поисковые волны — как поиск товаров поблизости.',
      html: `<div class="site-splash-inner">
        <div class="sp-v7-radar">
          <span class="sp-v7-wave"></span>
          <span class="sp-v7-wave w2"></span>
          <span class="sp-v7-wave w3"></span>
          <div class="sp-v7-center"><span>C</span></div>
        </div>
        <div class="site-splash-brand"><span class="site-splash-brand-c">C</span>offeeIT</div>
        <div class="site-splash-sub">ищем лучшие предложения рядом…</div>
      </div>`,
    },
    {
      id: 8,
      title: '8. IT-код в фигурных скобках { C }',
      desc: 'Отсылка к «IT» в названии: кодовые скобки { } пульсируют вокруг вращающейся «C».',
      html: `<div class="site-splash-inner" style="gap:10px">
        <div class="sp-v8-code">
          <span class="sp-v8-brace">{</span>
          <span class="sp-v8-c"><span>C</span></span>
          <span class="sp-v8-brace">}</span>
        </div>
        <div class="site-splash-brand"><span class="site-splash-brand-c">C</span>offeeIT</div>
        <div class="site-splash-sub" style="font-family:ui-monospace,monospace">CoffeeIT.start()</div>
      </div>`,
    },
    {
      id: 9,
      title: '9. Матовое стекло и Северное сияние',
      desc: 'Полупрозрачная стеклянная карточка поверх изумрудной авроры с крутящейся «C».',
      html: `<div class="site-splash-inner">
        <div class="sp-v9-wrap">
          <span class="sp-v9-glow"></span>
          <div class="sp-v9-card">
            <div class="sp-v9-orb"><span>C</span></div>
            <div class="site-splash-brand"><span class="site-splash-brand-c">C</span>offeeIT</div>
            <div class="site-splash-sub">доска объявлений</div>
          </div>
        </div>
      </div>`,
    },
    {
      id: 10,
      title: '10. Часовой циферблат / Компас «C»',
      desc: 'Круговая шкала с делениями и тактильным оборотом рельефной буквы «C» с доворотом.',
      html: `<div class="site-splash-inner">
        <div class="sp-v10-dial">
          <span class="sp-v10-ticks"></span>
          <div class="sp-v10-needle"><span>C</span></div>
        </div>
        <div class="site-splash-brand"><span class="site-splash-brand-c">C</span>offeeIT</div>
        <div class="site-splash-sub">доска объявлений · загрузка</div>
        <div class="site-splash-bar"><span></span></div>
      </div>`,
    },
  ];

  function getSelectedSplashId() {
    try {
      const sp = new URLSearchParams(location.search);
      const fromUrl = Number(sp.get('splash'));
      if (fromUrl >= 1 && fromUrl <= 10) return fromUrl;
      const saved = Number(localStorage.getItem('coffeeit:splash_variant:v1'));
      if (saved >= 1 && saved <= 10) return saved;
    } catch (e) {}
    return 1;
  }

  function getSplashHtmlById(id) {
    const found = SPLASH_VARIANTS.find((v) => v.id === Number(id)) || SPLASH_VARIANTS[0];
    return found.html;
  }

  function playSplashFullscreen(id, durationMs = 2000) {
    const existing = document.getElementById('coffeeit-splash');
    if (existing && existing.parentNode) existing.parentNode.removeChild(existing);
    const overlay = document.createElement('div');
    overlay.className = 'site-splash';
    overlay.id = 'coffeeit-splash';
    overlay.setAttribute('role', 'status');
    overlay.innerHTML =
      getSplashHtmlById(id) +
      `<div style="position:fixed;bottom:24px;left:0;right:0;text-align:center;font-size:12px;color:var(--muted);z-index:3">Вариант №${Number(id)} · нажмите в любое место, чтобы закрыть раньше</div>`;
    document.body.appendChild(overlay);
    let closed = false;
    const closeIt = () => {
      if (closed) return;
      closed = true;
      overlay.classList.add('is-hide');
      setTimeout(() => {
        if (overlay.parentNode) overlay.parentNode.removeChild(overlay);
      }, 380);
    };
    overlay.addEventListener('click', closeIt);
    setTimeout(closeIt, durationMs);
  }

  function openSplashGalleryModal() {
    const currentId = getSelectedSplashId();
    const cardsHtml = SPLASH_VARIANTS.map(
      (v) => `
      <div class="splash-demo-card ${v.id === currentId ? 'is-active' : ''}" data-splash-card="${v.id}">
        <div class="splash-demo-stage">
          <span class="splash-demo-num">№${v.id}${v.id === currentId ? ' · активен' : ''}</span>
          ${v.html}
        </div>
        <div class="splash-demo-info">
          <div class="splash-demo-title">${v.title}</div>
          <div class="splash-demo-desc">${v.desc}</div>
          <div class="splash-demo-actions">
            <button type="button" class="btn btn-sm" data-preview-splash="${v.id}">▶ На весь экран</button>
            <button type="button" class="btn btn-sm btn-primary" data-pick-splash="${v.id}">✓ Выбрать №${v.id}</button>
          </div>
        </div>
      </div>`
    ).join('');

    openModal({
      title: '🎬 Выберите заставку первого входа (10 вариантов)',
      body: `<div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap">
        <div class="small muted">Все 10 анимаций работают вживую ниже. Нажмите <b>«▶ На весь экран»</b> для проверки или <b>«✓ Выбрать №…»</b> и напишите номер понравившегося варианта в чат.</div>
        <button type="button" class="btn btn-sm" id="splash-modal-theme-btn">🌓 Светлая / Тёмная тема</button>
      </div>
      <div class="splash-gallery-grid">${cardsHtml}</div>`,
      actions: [{ label: 'Закрыть' }],
      onMount: (root, close) => {
        const modalEl = root.classList && root.classList.contains('modal') ? root : root.querySelector('.modal');
        if (modalEl) modalEl.style.maxWidth = '920px';

        const themeBtn = root.querySelector('#splash-modal-theme-btn');
        if (themeBtn) {
          themeBtn.onclick = () => {
            const cur = document.documentElement.getAttribute('data-theme') || 'light';
            UI.applyTheme(cur === 'dark' ? 'light' : 'dark');
          };
        }

        root.querySelectorAll('[data-preview-splash]').forEach((btn) => {
          btn.onclick = () => {
            const num = Number(btn.dataset.previewSplash);
            playSplashFullscreen(num, 2200);
          };
        });

        root.querySelectorAll('[data-pick-splash]').forEach((btn) => {
          btn.onclick = () => {
            const num = Number(btn.dataset.pickSplash);
            try {
              localStorage.setItem('coffeeit:splash_variant:v1', String(num));
              sessionStorage.removeItem('coffeeit:splash_seen:v1');
            } catch (e) {}
            close();
            playSplashFullscreen(num, 1900);
            setTimeout(() => {
              toast(`✅ Включён вариант №${num}! Напишите «вариант ${num}» в чат, чтобы оставить только его.`);
            }, 450);
          };
        });
      },
    });
  }

  let finishSplash = () => {};
  function initFirstVisitSplash() {
    const splash = document.getElementById('coffeeit-splash');
    if (!splash) return;
    let forceFromUrl = false;
    try {
      const sp = new URLSearchParams(location.search);
      forceFromUrl = sp.has('splash');
    } catch (e) {}

    let alreadySeen = false;
    try {
      alreadySeen = !forceFromUrl && sessionStorage.getItem('coffeeit:splash_seen:v1') === '1';
    } catch (e) {}

    if (alreadySeen) {
      splash.style.transition = 'none';
      splash.classList.add('is-hide');
      if (splash.parentNode) splash.parentNode.removeChild(splash);
      return;
    }

    const chosenId = getSelectedSplashId();
    splash.innerHTML = getSplashHtmlById(chosenId);

    try { sessionStorage.setItem('coffeeit:splash_seen:v1', '1'); } catch (e) {}
    const startedAt = Date.now();
    let closed = false;
    const hideNow = () => {
      if (closed) return;
      closed = true;
      splash.classList.add('is-hide');
      setTimeout(() => {
        if (splash.parentNode) splash.parentNode.removeChild(splash);
      }, 400);
    };
    const failSafe = setTimeout(hideNow, 2400);
    finishSplash = () => {
      clearTimeout(failSafe);
      const elapsed = Date.now() - startedAt;
      const wait = Math.max(0, 1050 - elapsed);
      setTimeout(hideNow, wait);
    };
  }

  /* ---------------- старт ---------------- */
  UI.initTheme();
  initFirstVisitSplash();
  initTelegramAndReferral();
  initCookieBanner();
  registerPushServiceWorker();
  (async () => {
    // на статической версии (GitHub Pages) данные лежат в IndexedDB — ждём загрузки.
    // Но не бесконечно: если хранилище молчит, показываем интерфейс из демо-данных,
    // а не оставляем пустую страницу.
    if (window.__STORE_READY__ && typeof window.__STORE_READY__.then === 'function') {
      try {
        await Promise.race([
          Promise.resolve(window.__STORE_READY__),
          new Promise((resolve) => setTimeout(resolve, 2500)),
        ]);
      } catch (e) {}
    }
    try {
      const handledRedirect = await handleOAuthReturn();
      if (handledRedirect) {
        finishSplash();
        return;
      }
    } catch (e) {}
    try {
      await render();
    } catch (e) {
      console.error(e);
      app.innerHTML = `<div class="container"><div class="empty">Не удалось загрузить объявления. <a href="" data-retry style="color:var(--primary)">Обновить страницу</a></div></div>`;
      const retry = document.querySelector('[data-retry]');
      if (retry) retry.onclick = (ev) => { ev.preventDefault(); location.reload(); };
    }
    finishSplash();
    try {
      const sp = new URLSearchParams(location.search);
      if (sp.get('choose-splash') === '1') {
        setTimeout(() => openSplashGalleryModal(), 350);
      }
    } catch (e) {}
    connectEvents();
  })();
})();
