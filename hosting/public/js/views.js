/* Шаблоны страниц. Каждый view возвращает HTML-строку; app.js навешивает обработчики. */
(function () {
  const { esc, price, timeAgo, dateTime, clock, initials, icons, compact } = UI;

  // Метка поля: связываем с контролом через for/id, иначе клик по подписи не фокусирует
  // поле и скринридер не читает название («Имя», «Телефон», …).
  const label = (text, id) => `<label${id ? ` for="${id}"` : ''}>${esc(text)}</label>`;

  const noPhoto = (title) => `
    <div class="noimg" style="background:linear-gradient(135deg,var(--primary-soft),var(--bg2));color:var(--muted)">
      <div>
        <div style="font-size:26px;font-weight:900;color:var(--primary);opacity:.5">${esc(initials(title))}</div>
        <div>${esc(title || 'Без фото')}</div>
      </div>
    </div>`;

  const RF_DELIVERY_LABELS = {
    cdek: 'СДЭК',
    yandex: 'Яндекс Доставка',
    pochta: 'Почта России',
    fivepost: '5Post (Пятёрочка)',
    boxberry: 'Boxberry',
    pecom: 'ПЭК / Деловые Линии',
  };

  const DEFAULT_CAT_ICONS = {
    'Транспорт': '🚗',
    'Запчасти и автотовары': '🔧',
    'Недвижимость': '🏠',
    'Работа': '💼',
    'Услуги': '🛠️',
    'Личные вещи': '🧥',
    'Для дома и дачи': '🛋️',
    'Электроника': '📱',
    'Хобби и отдых': '🎸',
    'Животные': '🐾',
    'Детские товары': '🍼',
    'Бизнес и оборудование': '🏭',
    'Здоровье и медтехника': '🏥',
    'Отдам даром': '🎁',
  };

  function getCategoryTree(meta) {
    if (meta && Array.isArray(meta.categoryTree) && meta.categoryTree.length) return meta.categoryTree;
    const cats = (meta && Array.isArray(meta.categories) && meta.categories.length)
      ? meta.categories
      : Object.keys(DEFAULT_CAT_ICONS);
    return cats.map(name => ({ name, icon: DEFAULT_CAT_ICONS[name] || '📦', subs: [] }));
  }

  function catIcon(name, meta) {
    if (meta && Array.isArray(meta.categoryTree)) {
      const found = meta.categoryTree.find(x => x.name === name);
      if (found && found.icon) return found.icon;
    }
    return DEFAULT_CAT_ICONS[name] || '📦';
  }

  function subsForCategory(name, meta) {
    const tree = getCategoryTree(meta);
    const found = tree.find(x => x.name === name);
    return found && Array.isArray(found.subs) ? found.subs : [];
  }

  function getAdPromoTier(ad) {
    if (!ad) return '';
    try {
      const list = JSON.parse(localStorage.getItem('coffeeit:promos:v1') || '[]');
      const local = list.find(p => (p.adId && p.adId === ad.id) || (p.adTitle && p.adTitle === ad.title));
      if (local) return local.tier || 'start';
    } catch (e) {}
    return ad.promoTier || '';
  }

  function isAdPromoted(ad) {
    return Boolean(getAdPromoTier(ad));
  }

  function sellerStatusBadge(owner) {
    if (!owner) return '';
    const parts = [];
    if (owner.sberVerified) {
      parts.push('<span class="pill green" style="font-size:11px">СберБанк ✓</span>');
    }
    if (owner.sellerType === 'self_employed') {
      parts.push(`<span class="pill green" style="font-size:11px">Самозанятый${owner.innVerified ? ' · ИНН ✓' : ''}</span>`);
    } else if (owner.sellerType === 'company') {
      parts.push(`<span class="pill green" style="font-size:11px">Юрлицо / ИП${owner.innVerified ? ' · ИНН ✓' : ''}</span>`);
    } else if (owner.innVerified) {
      parts.push('<span class="pill green" style="font-size:11px">ИНН проверен ✓</span>');
    }
    return parts.join(' ');
  }

  function adCard(ad, opts) {
    if (!ad) return '';
    const o = opts || {};
    const cover = ad.photos && ad.photos[0];
    const tier = (!ad.status || ad.status === 'active') ? getAdPromoTier(ad) : '';
    const staggerStyle = typeof o.index === 'number' ? ` style="--stagger-i:${Math.min(11, o.index)}"` : '';
    const tierBadge = tier === 'vip'
      ? '<span class="promo-badge vip">★ VIP</span>'
      : tier === 'turbo'
        ? '<span class="promo-badge turbo">⚡ Турбо</span>'
        : tier === 'start'
          ? '<span class="promo-badge start">★ ТОП</span>'
          : '';
    return `
    <article class="ad-card ${tier ? 'tier-' + esc(tier) : ''}" data-ad-id="${esc(ad.id)}"${staggerStyle}>
      <a class="ad-thumb" href="/ad/${esc(ad.id)}" data-link>
        ${cover ? `<img src="${esc(cover)}" alt="${esc(ad.title)}" loading="lazy" decoding="async"/>` : noPhoto(ad.title)}
        ${tierBadge}
        ${ad.status && ad.status !== 'active' ? `<span class="pill ${ad.status === 'sold' ? 'gold' : 'red'}" style="position:absolute;left:8px;top:8px">${ad.status === 'sold' ? 'Продано' : 'В архиве'}</span>` : ''}
        ${ad.condition && ad.condition !== 'Б/у' ? `<span class="ad-cond-badge">${esc(ad.condition)}</span>` : ''}
      </a>
      ${o.showFav !== false && ad.status === 'active' ? `
        <button type="button" class="ad-quick" data-quick-ad="${esc(ad.id)}" title="Быстрый просмотр" aria-label="Быстрый просмотр">${icons.eye}</button>
        <button class="ad-fav ${ad.favorite ? 'on' : ''}" data-fav="${esc(ad.id)}" aria-label="В избранное">${icons.heart}</button>` : ''}
      <div class="ad-body">
        <div class="ad-price">
          ${esc(price(ad.price))}
          ${ad.prevPrice && ad.prevPrice > ad.price ? `<span class="ad-price-old" title="Старая цена ${esc(price(ad.prevPrice))}">↓ ${esc(price(ad.prevPrice))}</span>` : ''}
        </div>
        <a class="ad-name" href="/ad/${esc(ad.id)}" data-link>${esc(ad.title)}</a>
        <div class="ad-tags">
          ${ad.safeDeal ? '<span class="safe-pill" title="Безопасная сделка через СБП">Безопасная сделка</span>' : ''}
          ${ad.deals && ad.deals.delivery ? '<span class="tag tag-accent">Доставка</span>' : (ad.deals && ad.deals.meeting ? '<span class="tag">Встреча</span>' : '')}
          ${ad.deals && ad.deals.transfer ? '<span class="tag">Перевозка</span>' : ''}
        </div>
        <div class="ad-meta">
          <span>${esc(ad.city)}${ad.metro ? ' · ' + esc(ad.metro) : ''}</span>
          <span>·</span>
          <span>${esc(timeAgo(ad.createdAt))}</span>
          ${tier ? '<span class="erid-tag" style="margin-left:auto">Промо</span>' : ''}
        </div>
      </div>
    </article>`;
  }

  const sidebar = (state) => {
    const meta = state.meta || { categories: [], cities: [] };
    const cat = state.filters.category || '';
    const sub = state.filters.sub || '';
    const tree = getCategoryTree(meta);
    return `
    <aside class="sidebar">
      <div class="card card-pad sidebar-cats-card">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:8px">
          <div class="card-title" style="margin:0">Категории</div>
          <button type="button" class="btn btn-ghost btn-sm" data-open-catalog style="height:28px;padding:0 8px;font-size:12px">Все разделы ⊞</button>
        </div>
        <div>
          <a class="side-link ${cat ? '' : 'active'}" href="/" data-link><span>✨ Все объявления</span> <span class="muted small">${compact(meta.stats ? meta.stats.ads : '')}</span></a>
          ${tree.map((item) => {
            const c = item.name;
            const isAct = cat === c;
            const subs = item.subs || [];
            return `
              <a class="side-link ${isAct && !sub ? 'active' : ''}" href="/?category=${encodeURIComponent(c)}" data-link ${isAct ? 'style="font-weight:700;color:var(--primary)"' : ''}>
                <span>${esc(item.icon || catIcon(c, meta))} ${esc(c)}</span>
              </a>
              ${isAct && subs.length ? `<div class="side-sublist">
                ${subs.map(s => `<a class="side-sublink ${sub === s ? 'active' : ''}" href="/?category=${encodeURIComponent(c)}&sub=${encodeURIComponent(s)}" data-link>${esc(s)}</a>`).join('')}
              </div>` : ''}`;
          }).join('')}
        </div>
      </div>
      <div class="card card-pad">
        <div class="card-title">Просто и удобно</div>
        <p class="small muted" style="margin-bottom:12px">Подайте объявление бесплатно за минуту, договоритесь в чате о личной встрече или доставке СДЭК, Яндекс и Почтой России.</p>
        <a class="btn btn-primary btn-sm" href="/new" data-link style="width:100%">+ Подать объявление</a>
      </div>
    </aside>`;
  };

  const RF_MAP_CITIES = [
    { city: 'Санкт-Петербург', x: 18, y: 28 },
    { city: 'Москва', x: 22, y: 46 },
    { city: 'Нижний Новгород', x: 29, y: 47 },
    { city: 'Краснодар', x: 18, y: 74 },
    { city: 'Сочи', x: 19, y: 84 },
    { city: 'Казань', x: 35, y: 50 },
    { city: 'Самара', x: 36, y: 62 },
    { city: 'Оренбург', x: 42, y: 69 },
    { city: 'Екатеринбург', x: 48, y: 51 },
    { city: 'Новосибирск', x: 64, y: 60 },
    { city: 'Иркутск', x: 76, y: 66 },
    { city: 'Владивосток', x: 90, y: 78 },
  ];

  function rfMapSection(state) {
    const items = state.ads || [];
    const activeCity = state.filters.city || '';
    const counts = {};
    items.forEach((a) => { counts[a.city] = (counts[a.city] || 0) + 1; });
    return `
    <div class="rf-map-wrap">
      <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;margin-bottom:12px">
        <div>
          <b style="font-size:15.5px">🗺️ Интерактивная география объявлений по России</b>
          <div class="small muted">Нажмите на город на карте РФ, чтобы отфильтровать товары рядом или с доставкой СДЭК / Почтой России</div>
        </div>
        ${activeCity ? `<a class="btn btn-sm" href="/" data-link>Показать всю Россию</a>` : ''}
      </div>
      <div class="rf-map-scroll">
        <div class="rf-map-stage">
          <svg class="rf-map-svg" viewBox="0 0 1000 420" preserveAspectRatio="none" aria-hidden="true">
            <path fill="currentColor" d="M60,150 L135,92 L225,85 L310,115 L415,96 L530,78 L660,88 L790,74 L915,112 L955,195 L910,315 L840,340 L760,295 L645,288 L515,295 L395,298 L285,310 L175,342 L120,295 L88,225 Z"/>
            <g stroke="currentColor" stroke-dasharray="4 6" stroke-width="1.2" opacity=".45" fill="none">
              <path d="M220,193 Q285,205 350,210 T480,214 T640,252 T900,326"/>
              <path d="M180,118 L220,193 L180,310"/>
            </g>
          </svg>
          ${RF_MAP_CITIES.map((p) => {
            const cnt = counts[p.city] || 0;
            const isAct = activeCity.toLowerCase() === p.city.toLowerCase();
            return `<button type="button" class="rf-pin ${isAct ? 'active' : ''}" data-map-city="${esc(p.city)}" style="left:${p.x}%;top:${p.y}%">
              <span>${esc(p.city)}</span>
              ${cnt ? `<span class="rf-pin-count">${cnt}</span>` : ''}
            </button>`;
          }).join('')}
        </div>
      </div>
    </div>`;
  }

  function home(state) {
    const f = state.filters;
    const items = state.ads || [];
    const meta = state.meta || { categories: [], cities: [] };
    const stats = meta.stats || {};
    return `
    <div class="container">
      <div class="hero hero-2026">
        <div class="hero-grid">
          <div class="hero-main">
            <div class="hero-badge"><span class="live-dot"></span>Бесплатная подача объявлений · Удобно с телефона и ПК</div>
            <h1>Покупайте и продавайте<br/><span class="hero-grad-text">легко и спокойно</span> на CoffeeIT</h1>
            <p>Находите нужные вещи рядом с домом или с доставкой по всей России, общайтесь в быстром чате и договаривайтесь без лишней суеты.</p>
            <div class="hero-actions">
              <a class="btn btn-primary" href="/new" data-link>+ Разместить объявление</a>
              <button type="button" class="btn btn-ai-soft" data-open-ai><span class="ai-spark">✦</span> Подобрать с помощником</button>
              <button type="button" class="btn btn-ghost" data-open-designs>🎨 Оформление</button>
            </div>
          </div>
          <div class="hero-bento">
            <div class="bento-stat">
              <span class="bento-num">${stats.ads || items.length || 12}+</span>
              <span class="bento-lbl">Активных объявлений</span>
            </div>
            <div class="bento-stat">
              <span class="bento-num">0 ₽</span>
              <span class="bento-lbl">Комиссия со сделок</span>
            </div>
            <button type="button" class="bento-ai-card" data-open-ai>
              <div style="display:flex;align-items:center;gap:8px;font-weight:700;font-size:14px">
                <span class="ai-spark">✦</span><span>Умный AI-ассистент</span>
              </div>
              <span class="small muted">Напишет продающий текст, оценит цену или найдёт товар по запросу →</span>
            </button>
          </div>
        </div>
      </div>

      <div class="cat-strip" aria-label="Быстрые категории">
        <button type="button" class="cat-pill" data-open-catalog><span>⊞</span><b>Все категории</b></button>
        <a class="cat-pill ${!f.category ? 'active' : ''}" href="/" data-link><span>✨</span><b>Все</b></a>
        ${getCategoryTree(state.meta).map((item) => {
          const c = item.name;
          return `<a class="cat-pill ${f.category === c ? 'active' : ''}" href="/?category=${encodeURIComponent(c)}" data-link><span>${esc(item.icon || '📦')}</span><b>${esc(c)}</b></a>`;
        }).join('')}
      </div>

      <div class="stories-card">
        <div class="stories-head">
          <div style="display:flex;align-items:center;gap:10px">
            <b style="font-size:16px">Живые Сторис CoffeeIT</b>
            <span class="pill green" style="font-size:11px">Новинка</span>
          </div>
          <span class="small muted">Нажмите на кружок, чтобы посмотреть обзор товара и сразу перейти к сделке</span>
        </div>
        <div class="stories-row">
          <button type="button" class="story-item" data-story-idx="0">
            <span class="story-ring"><span class="story-inner story-photo" style="background-image:url('${esc((window.__BASE_PATH__ || '') + '/seed/iphone.jpg')}')"></span></span>
            <span class="story-label">iPhone 13</span>
          </button>
          <button type="button" class="story-item" data-story-idx="1">
            <span class="story-ring"><span class="story-inner story-photo" style="background-image:url('${esc((window.__BASE_PATH__ || '') + '/seed/ps5.jpg')}')"></span></span>
            <span class="story-label">PS5 + геймпад</span>
          </button>
          <button type="button" class="story-item" data-story-idx="2">
            <span class="story-ring"><span class="story-inner story-photo" style="background-image:url('${esc((window.__BASE_PATH__ || '') + '/seed/bike.jpg')}')"></span></span>
            <span class="story-label">Велосипед 28"</span>
          </button>
          <button type="button" class="story-item" data-story-idx="3">
            <span class="story-ring"><span class="story-inner story-photo" style="background-image:url('${esc((window.__BASE_PATH__ || '') + '/seed/armchair.jpg')}')"></span></span>
            <span class="story-label">Винтаж кресло</span>
          </button>
          <button type="button" class="story-item" data-story-idx="4">
            <span class="story-ring"><span class="story-inner story-photo" style="background-image:url('${esc((window.__BASE_PATH__ || '') + '/seed/guitar.jpg')}')"></span></span>
            <span class="story-label">Акустика</span>
          </button>
          <button type="button" class="story-item" data-stories-dev>
            <span class="story-ring" style="background:var(--border);box-shadow:none"><span class="story-inner">
              <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>
            </span></span>
            <span class="story-label">Добавить</span>
          </button>
        </div>
      </div>

      <div class="layout">
        ${sidebar(state)}
        <section>
          <div class="page-head">
            <div>
              <div class="page-title">${f.q ? 'Поиск: ' + esc(f.q) : cat(f)}</div>
              <div class="muted small">${state.total || 0} объявлений${f.city ? ' · ' + esc(f.city) : ''}${f.deal ? ' · ' + dealLabel(f.deal) : ''}</div>
            </div>
            <div class="chips" style="align-items:center">
              <button type="button" class="chip save-search-chip ${state.isCurrentSearchSaved ? 'active' : ''}" id="save-search-btn" title="Получать Push-уведомления о новых объявлениях по этому запросу">
                ${state.isCurrentSearchSaved ? '✓ В подписках' : '🔔 Подписаться'}
              </button>
              <button type="button" class="chip mobile-filter-btn ${(f.city || f.min || f.max || f.deal || state.filtersOpen) ? 'active' : ''}" id="toggle-filters-btn">
                Фильтры${(f.city || f.min || f.max || f.deal) ? ' •' : ''}
              </button>
              <div class="view-switch" role="group" aria-label="Режим отображения">
                <button type="button" class="${state.viewMode === 'map' ? '' : 'active'}" data-view-mode="grid">Списком</button>
                <button type="button" class="${state.viewMode === 'map' ? 'active' : ''}" data-view-mode="map">На карте</button>
              </div>
              <select class="chip" id="sort-select" style="height:34px">
                <option value="new" ${f.sort === 'new' ? 'selected' : ''}>Сначала свежие</option>
                <option value="price-asc" ${f.sort === 'price-asc' ? 'selected' : ''}>Дешевле</option>
                <option value="price-desc" ${f.sort === 'price-desc' ? 'selected' : ''}>Дороже</option>
                <option value="views" ${f.sort === 'views' ? 'selected' : ''}>Популярные</option>
              </select>
            </div>
          </div>

          ${f.category ? (() => {
            const subs = subsForCategory(f.category, meta);
            if (!subs.length) return '';
            return `<div class="subcat-bar" aria-label="Подкатегории раздела">
              <a class="subcat-chip ${!f.sub ? 'active' : ''}" href="/?category=${encodeURIComponent(f.category)}" data-link>Все в разделе</a>
              ${subs.map(s => `<a class="subcat-chip ${f.sub === s ? 'active' : ''}" href="/?category=${encodeURIComponent(f.category)}&sub=${encodeURIComponent(s)}" data-link>${esc(s)}</a>`).join('')}
            </div>`;
          })() : ''}

          ${state.viewMode === 'map' ? rfMapSection(state) : ''}

          <form class="card card-pad filter-collapsible filter-form-bar ${(f.city || f.min || f.max || f.deal || state.filtersOpen) ? '' : 'is-collapsed'}" id="filter-form">
            <div class="field filter-field-city">${label('Город РФ', 'filter-city')}
              <select class="select" name="city" id="filter-city">
                <option value="">Вся Россия</option>
                ${meta.cities.map(c => `<option ${f.city === c ? 'selected' : ''}>${esc(c)}</option>`).join('')}
              </select>
            </div>
            <div class="field filter-field-price">${label('Цена от, ₽', 'filter-min')}<input class="input" name="min" id="filter-min" type="number" min="0" value="${esc(f.min || '')}" placeholder="0"/></div>
            <div class="field filter-field-price">${label('Цена до, ₽', 'filter-max')}<input class="input" name="max" id="filter-max" type="number" min="0" value="${esc(f.max || '')}" placeholder="∞"/></div>
            <div class="field filter-field-deal">${label('Получение', 'filter-deal')}
              <select class="select" name="deal" id="filter-deal">
                <option value="">Любое</option>
                <option value="meeting" ${f.deal === 'meeting' ? 'selected' : ''}>Личная встреча</option>
                <option value="delivery" ${f.deal === 'delivery' ? 'selected' : ''}>Доставка по РФ</option>
                <option value="transfer" ${f.deal === 'transfer' ? 'selected' : ''}>Перевозка</option>
              </select>
            </div>
            <button class="btn btn-primary filter-submit-btn" type="submit">Показать</button>
            ${(f.city || f.min || f.max || f.deal || f.category || f.sub) ? '<a class="btn btn-ghost filter-reset-btn" href="/" data-link>Сбросить</a>' : ''}
          </form>

          ${state.loading ? skeletonGrid(f) : (items.length ? `
            <div class="grid">${items.map((a, idx) => adCard(a, { index: idx })).join('')}</div>
            ${state.total > items.length ? `<div style="text-align:center;margin-top:22px"><button class="btn" id="more-btn">Показать ещё ${Math.min(24, state.total - items.length)}</button></div>` : ''}
          ` : `<div class="empty"><h3 style="margin-bottom:6px">Ничего не нашлось</h3><p>Попробуйте изменить фильтры или <a href="/new" data-link style="color:var(--primary)">разместите своё объявление</a>.</p></div>`)}
        </section>
      </div>
    </div>`;
  }

  function cat(f) {
    if (f.category && f.sub) return esc(f.sub);
    return f.category ? esc(f.category) : 'Свежие объявления';
  }
  function dealLabel(d) {
    return { meeting: 'личная встреча', delivery: 'доставка', transfer: 'перевозка' }[d] || d;
  }
  function skeletonGrid(f = {}) {
    const parts = [];
    if (f.category) parts.push(f.sub ? `${f.category} · ${f.sub}` : f.category);
    if (f.city) parts.push(f.city);
    if (f.q) parts.push(`«${f.q}»`);
    const labelText = parts.length ? `Подбираем: ${esc(parts.join(' · '))}…` : 'Обновляем объявления…';
    return `<div class="filter-c-loader" role="status" aria-live="polite">
      <svg class="sp-v2-svg" viewBox="0 0 100 100" aria-hidden="true">
        <circle class="sp-v2-track" cx="50" cy="50" r="38"/>
        <circle class="sp-v2-arc" cx="50" cy="50" r="38"/>
      </svg>
      <span style="font-size:13.5px;font-weight:700;color:var(--text)">${labelText}</span>
    </div>
    <div class="grid">${Array.from({ length: 6 }).map(() => socketCard()).join('')}</div>`;
  }
  function socketCard() {
    return `<div class="ad-card" style="border:0;box-shadow:none"><div class="skeleton" style="aspect-ratio:4/3"></div><div style="padding:12px"><div class="skeleton" style="height:18px;width:50%;margin-bottom:8px"></div><div class="skeleton" style="height:14px"></div></div></div>`;
  }

  /* ---------------- страница объявления ---------------- */
  function adPage(state) {
    const ad = state.ad;
    if (!ad) return notFound();
    const cover = ad.photos && ad.photos[0];
    const owner = ad.owner || {};
    const isMine = ad.isMine;
    const statusPill = ad.status === 'active'
      ? '<span class="pill green">Активно</span>'
      : ad.status === 'sold'
        ? '<span class="pill gold">Продано</span>'
        : '<span class="pill red">Снято с публикации</span>';
    return `
    <div class="container">
      <div class="muted small ad-breadcrumbs">
        <a href="/" data-link>Главная</a> / <a href="/?category=${encodeURIComponent(ad.category)}" data-link>${esc(ad.category)}</a>${ad.subcategory ? ` / <a href="/?category=${encodeURIComponent(ad.category)}&sub=${encodeURIComponent(ad.subcategory)}" data-link>${esc(ad.subcategory)}</a>` : ''} / <span>${esc(ad.title)}</span>
      </div>
      <div class="ad-page">
        <div>
          <div class="gallery">
            ${cover ? `<img class="main-img" id="main-img" src="${esc(cover)}" alt="${esc(ad.title)}"/>` : noPhoto(ad.title)}
            ${ad.photos.length > 1 ? `<div class="gallery-thumbs">${ad.photos.map((p, i) => `<img src="${esc(p)}" data-thumb="${esc(p)}" class="${i === 0 ? 'active' : ''}" alt=""/>`).join('')}</div>` : ''}
          </div>

          <div class="ad-details">
            <div class="chips" style="margin-bottom:10px">
              ${statusPill}
              <span class="pill">${icons.eye} ${ad.views} просмотров</span>
              <span class="pill">${esc(timeAgo(ad.createdAt))}</span>
            </div>
            <h1>${esc(ad.title)}</h1>
            <div style="display:flex;align-items:baseline;gap:10px;flex-wrap:wrap">
              <div class="price-big">${esc(price(ad.price))}</div>
              ${ad.prevPrice && ad.prevPrice > ad.price ? `<span class="ad-price-old" style="font-size:16px">${esc(price(ad.prevPrice))}</span><span class="pill green">↓ Снижена на ${esc(price(ad.prevPrice - ad.price))}</span>` : ''}
            </div>

            <dl class="specs">
              <div class="spec"><dt>Категория</dt><dd>${esc(ad.category)}</dd></div>
              ${ad.subcategory ? `<div class="spec"><dt>Подкатегория</dt><dd>${esc(ad.subcategory)}</dd></div>` : ''}
              ${ad.category !== 'Услуги' && ad.category !== 'Работа' ? `<div class="spec"><dt>Состояние</dt><dd>${esc(ad.condition)}</dd></div>` : ''}
              <div class="spec"><dt>Город</dt><dd>${esc(ad.city)}</dd></div>
              <div class="spec"><dt>Район / метро</dt><dd>${esc(ad.metro || '—')}</dd></div>
            </dl>

            <h3 style="margin:18px 0 6px;font-size:16px">Описание</h3>
            <p class="description">${esc(ad.description || 'Продавец не добавил описание.')}</p>

            <h3 style="margin:22px 0 8px;font-size:16px">Доставка по РФ и способы сделки</h3>
            <div class="deal-options">
              ${ad.safeDeal ? `<div class="deal-option" style="border-color:rgba(22,163,74,.38);background:rgba(22,163,74,.05)"><span class="ic" style="background:rgba(22,163,74,.16);color:#16a34a">🛡️</span><div><b>Безопасная сделка CoffeeIT (СБП НСПК / Карта «Мир»)</b><div class="small muted">Деньги резервируются и переводятся продавцу только после осмотра товара в ПВЗ или при получении.</div></div></div>` : ''}
              ${ad.deals.meeting ? `<div class="deal-option"><span class="ic">${icons.meet}</span><div><b>Личная встреча</b><div class="small muted">Договоритесь о времени и месте в чате, проверьте товар на месте.</div></div></div>` : ''}
              ${ad.deals.delivery ? `<div class="deal-option"><span class="ic">${icons.delivery}</span><div><b>Доставка по всей России</b><div class="small muted">Доступные службы: ${(ad.deliveryServices && ad.deliveryServices.length ? ad.deliveryServices : ['cdek', 'yandex', 'pochta']).map(k => esc(RF_DELIVERY_LABELS[k] || k)).join(' · ')}.</div></div></div>` : ''}
              ${ad.deals.transfer ? `<div class="deal-option"><span class="ic">${icons.transfer}</span><div><b>Перевозка / Грузовое такси</b><div class="small muted">Помощь с погрузкой и перевозкой крупногабаритных покупок.</div></div></div>` : ''}
            </div>
          </div>
        </div>

        <aside class="side-sticky">
          <div class="card card-pad">
            <div class="owner">
              <div class="avatar lg">${esc(initials(owner.name))}</div>
              <div style="min-width:0">
                <a href="/user/${esc(owner.id)}" data-link><b>${esc(owner.shopName || owner.name || 'Продавец')}</b></a>
                <div style="display:flex;gap:4px;flex-wrap:wrap;margin:4px 0">${sellerStatusBadge(owner)}</div>
                <div class="small muted">${owner.rating ? '★ ' + owner.rating + ' · ' + owner.reviews + ' отзывов' : 'На площадке'} · ${esc(owner.city || '')}</div>
              </div>
            </div>
            <div style="display:flex;flex-direction:column;gap:8px;margin-top:14px">
              ${isMine ? `
                ${ad.status === 'active' ? (() => {
                  const curTier = getAdPromoTier(ad);
                  return curTier
                    ? `<div style="padding:10px 12px;border-radius:12px;background:rgba(245,158,11,.12);border:1px solid rgba(245,158,11,.3);color:#b45309;font-weight:700;font-size:13.5px;text-align:center">${curTier === 'vip' ? '★ VIP продвижение активно' : curTier === 'turbo' ? '⚡ Турбо-продвижение активно' : '★ Объявление поднято в ленте'}</div>`
                    : `<button type="button" class="btn" data-open-promo data-promo-ad-id="${esc(ad.id)}" data-promo-ad-title="${esc(ad.title)}">⚡ Поднять просмотры</button>`;
                })() : ''}
                ${ad.status === 'active' ? `<a class="btn btn-primary" href="/edit/${esc(ad.id)}" data-link>Редактировать</a>` : ''}
                <a class="btn" href="/chats" data-link>Сообщения по объявлению</a>
                <button type="button" class="btn" data-share-ad="${esc(ad.id)}" data-share-title="${esc(ad.title)}" data-share-price="${esc(ad.price)}">Поделиться ссылкой</button>
                ${ad.status === 'active'
                  ? `<button class="btn btn-danger" data-delete-ad="${esc(ad.id)}">${icons.trash} Снять с публикации</button>`
                  : ad.status === 'archived'
                    ? `<button class="btn btn-primary" data-restore-ad="${esc(ad.id)}">${icons.check} Вернуть в публикацию</button>`
                    : ''}
              ` : `
                <button class="btn btn-primary" data-start-chat="${esc(ad.id)}">${icons.chat} Написать продавцу</button>
                ${ad.status === 'active' && (ad.safeDeal || (ad.deals && ad.deals.delivery)) && ad.price > 0 ? `
                  <button type="button" class="btn" data-safe-buy="${esc(ad.id)}" style="border-color:rgba(22,163,74,.38);color:#15803d;font-weight:700">Купить с доставкой</button>
                ` : ''}
                <div class="ad-btn-pair">
                  ${ad.status === 'active' && ad.allowOffer !== false && ad.price > 0
                    ? `<button type="button" class="btn" data-offer-price="${esc(ad.id)}">Предложить цену</button>`
                    : `<a class="btn" href="/user/${esc(owner.id)}" data-link>Профиль</a>`}
                  <button class="btn" data-show-phone="${esc(owner.phone || '')}">Телефон</button>
                </div>
                <div class="ad-btn-pair">
                  <button class="btn" data-fav="${esc(ad.id)}">${icons.heart} ${ad.favorite ? 'В избранном' : 'В избранное'}</button>
                  <button type="button" class="btn" data-share-ad="${esc(ad.id)}" data-share-title="${esc(ad.title)}" data-share-price="${esc(ad.price)}">Поделиться</button>
                </div>
                <button type="button" class="btn btn-sm ${state.isSellerSubscribed ? 'btn-sub-active' : ''}" data-sub-seller="${esc(owner.id)}">
                  ${state.isSellerSubscribed ? '✓ Вы подписаны на продавца' : '🔔 Подписаться на продавца'}
                </button>
                <button type="button" class="btn btn-ghost btn-sm" data-ai-analyze="${esc(ad.id)}" style="margin-top:2px"><span class="ai-spark">✦</span> Спросить помощника об объявлении</button>
              `}
            </div>
            <p class="small muted" style="margin-top:12px">Не переводите предоплату на незнакомые реквизиты — проверяйте товар при встрече или оформляйте безопасную сделку с резервированием оплаты.</p>
          </div>
        </aside>
      </div>

      ${state.similar && state.similar.length ? `
        <h2 style="margin:30px 0 14px;font-size:20px">Похожие объявления</h2>
        <div class="grid">${state.similar.map((a, idx) => adCard(a, { index: idx })).join('')}</div>` : ''}
    </div>`;
  }

  /* ---------------- форма объявления ---------------- */
  function adForm(state) {
    const ad = state.editAd;
    const meta = state.meta || { categories: [], cities: [] };
    const photos = state.photos || (ad ? ad.photos.slice() : []);
    const v = ad || {};
    const deals = v.deals || { meeting: true, delivery: true, transfer: false };
    const delivSet = new Set(Array.isArray(v.deliveryServices) && v.deliveryServices.length ? v.deliveryServices : ['cdek', 'yandex', 'pochta']);
    return `
    <div class="container">
      <div class="page-head"><div>
        <div class="page-title">${ad ? 'Редактировать объявление' : 'Новое объявление'}</div>
        <div class="muted small">Размещение бесплатное. Заполните вручную или перенесите готовый текст за 3 секунды с помощью AI.</div>
      </div></div>

      <form class="form" id="ad-form">
        ${!ad ? `
        <details class="ai-import-box">
          <summary>
            <span><span class="ai-spark">✦</span> Есть готовый текст объявления? Заполнить поля автоматически</span>
            <span class="small muted">за 3 сек ▾</span>
          </summary>
          <p class="small muted" style="margin-bottom:10px">Вставьте текст объявления (например, из заметок или другой площадки) — заголовок, цена, категория и город подставятся сами.</p>
          <div style="display:flex;gap:8px;flex-wrap:wrap">
            <input class="input" id="ai-raw-import" placeholder="Например: Продаю MacBook Air M2 256 ГБ в Казани, отличное состояние, 79 000 руб..." style="flex:1;min-width:220px"/>
            <button type="button" class="btn btn-sm" id="ai-import-sample">Пример</button>
            <button type="button" class="btn btn-primary btn-sm" id="ai-run-import">Заполнить</button>
          </div>
        </details>` : ''}

        <div class="card card-pad">
          <div class="card-title">Фотографии <span class="muted small">до 8 штук</span></div>
          <div class="uploader" id="uploader">
            ${photos.map((p, i) => uploadTile(p, i)).join('')}
            ${photos.length < 8 ? `<label class="upload-add">
              <input type="file" id="photo-input" accept="image/*" multiple hidden/>
              <span style="font-size:22px;line-height:1">+</span><span>Добавить фото</span>
            </label>` : ''}
          </div>
          <p class="hint small muted" style="margin-top:8px">Первое фото станет обложкой. JPG/PNG/WEBP до 4 МБ (сжимается автоматически без потери чёткости).</p>
        </div>

        <div class="card card-pad" style="display:flex;flex-direction:column;gap:14px">
          <div class="field">
            <label for="f-title">Заголовок *</label>
            <input class="input" id="f-title" name="title" maxlength="120" required placeholder="Например: iPhone 13, 128 ГБ, белый, Ростест" value="${esc(v.title || '')}"/>
          </div>
          <div class="row">
            <div class="field">
              <label for="f-category">Категория *</label>
              <select class="select" id="f-category" name="category" required>
                ${getCategoryTree(meta).map(item => `<option value="${esc(item.name)}" ${v.category === item.name ? 'selected' : ''}>${esc(item.icon ? item.icon + ' ' + item.name : item.name)}</option>`).join('')}
              </select>
            </div>
            <div class="field">
              <label for="f-subcategory">Подкатегория</label>
              <select class="select" id="f-subcategory" name="subcategory">
                ${(() => {
                  const curCat = v.category || (getCategoryTree(meta)[0] && getCategoryTree(meta)[0].name) || '';
                  const subs = subsForCategory(curCat, meta);
                  return `<option value="">Выберите подкатегорию…</option>` +
                    subs.map(s => `<option value="${esc(s)}" ${v.subcategory === s ? 'selected' : ''}>${esc(s)}</option>`).join('');
                })()}
              </select>
            </div>
          </div>
          <div class="row">
            <div class="field">
              <label for="f-price" id="f-price-label">${v.category === 'Услуги' ? 'Стоимость услуги, ₽ *' : v.category === 'Работа' ? 'Зарплата, ₽ *' : 'Цена, ₽ *'}</label>
              <input class="input" id="f-price" name="price" type="number" min="0" step="1" required placeholder="0" value="${v.price != null ? esc(v.price) : ''}"/>
            </div>
            <div class="field" id="f-cond-wrap" style="${(v.category === 'Услуги' || v.category === 'Работа') ? 'display:none' : ''}">
              <label for="f-condition">Состояние</label>
              <select class="select" id="f-condition" name="condition">
                ${['Новое', 'Отличное', 'Хорошее', 'Б/у', 'Требует ремонта'].map(x => `<option ${v.condition === x ? 'selected' : ''}>${x}</option>`).join('')}
              </select>
            </div>
          </div>
          <div class="row">
            <div class="field">
              <label for="f-city">Населённый пункт РФ *</label>
              <input class="input" id="f-city" name="city" list="ru-places" placeholder="Начните вводить город, пгт или село" required value="${esc(v.city || (state.me && state.me.city) || 'Москва')}"/>
              ${ruPlacesDatalist(meta, 'ru-places')}
            </div>
            <div class="field">
              <label for="f-metro">Район, ЖК или станция метро</label>
              <input class="input" id="f-metro" name="metro" placeholder="м. Тверская / Центр" value="${esc(v.metro || '')}"/>
            </div>
          </div>
          <div class="field">
            <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap">
              <label for="f-description">Описание</label>
              <div class="ai-desc-tools">
                <button type="button" class="btn btn-sm btn-ai-soft" id="ai-gen-desc"><span class="ai-spark">✦</span> Сгенерировать описание</button>
                <button type="button" class="btn btn-sm" id="ai-est-price">📊 Оценить рыночную цену</button>
              </div>
            </div>
            <textarea class="textarea" id="f-description" name="description" maxlength="5000" placeholder="Состояние, комплектация, чек/гарантия, возможность торга и отправки по РФ...">${esc(v.description || '')}</textarea>
          </div>
        </div>

        <div class="card card-pad">
          <div class="card-title">Получение, Безопасная сделка СБП и логистика по РФ</div>
          <div style="display:flex;flex-direction:column;gap:8px">
            <label class="check ${v.safeDeal !== false ? 'checked' : ''}"><input type="checkbox" name="d-safedeal" ${v.safeDeal !== false ? 'checked' : ''}/>
              <span><b>🛡️ Безопасная сделка CoffeeIT (СБП НСПК / Карта «Мир»)</b><br/><span class="small muted">Покупатели охотнее берут товары со значком защиты — деньги зачисляются вам сразу после проверки в ПВЗ.</span></span></label>
            <label class="check ${deals.meeting ? 'checked' : ''}"><input type="checkbox" name="d-meeting" ${deals.meeting ? 'checked' : ''}/>
              <span><b>Личная встреча</b><br/><span class="small muted">Осмотр и расчёт при встрече (наличными или переводом СБП).</span></span></label>
            <label class="check ${deals.delivery ? 'checked' : ''}"><input type="checkbox" name="d-delivery" ${deals.delivery ? 'checked' : ''}/>
              <span><b>Доставка по России</b><br/><span class="small muted">СДЭК, Яндекс Доставка, Почта России, 5Post, Boxberry.</span></span></label>
            <div class="deliv-chips-indent">
              ${Object.entries(RF_DELIVERY_LABELS).map(([k, lbl]) => `
                <label class="chip" style="cursor:pointer;height:30px;font-size:12px">
                  <input type="checkbox" name="deliv-svc" value="${k}" ${delivSet.has(k) ? 'checked' : ''} style="accent-color:var(--primary)"/>
                  <span>${esc(lbl)}</span>
                </label>`).join('')}
            </div>
            <label class="check ${deals.transfer ? 'checked' : ''}"><input type="checkbox" name="d-transfer" ${deals.transfer ? 'checked' : ''}/>
              <span><b>Перевозка / Грузчики</b><br/><span class="small muted">Крупногабаритный груз — обсудите транспорт в чате.</span></span></label>
            <label class="check ${v.allowOffer !== false ? 'checked' : ''}"><input type="checkbox" name="d-offer" ${v.allowOffer !== false ? 'checked' : ''}/>
              <span><b>💰 Разрешить кнопку «Предложить свою цену» (Быстрый торг)</b><br/><span class="small muted">Увеличивает отклик покупателей в 3 раза.</span></span></label>
          </div>
        </div>

        <details class="ai-import-box" ${v.promoTier ? 'open' : ''}>
          <summary>
            <span>Дополнительное продвижение (по желанию)</span>
            <span class="small muted">${v.promoTier ? 'Выбрано платное поднятие' : 'Обычное размещение — 0 ₽ ▾'}</span>
          </summary>
          <input type="hidden" id="f-promo-tier" name="promoTier" value="${esc(v.promoTier || '')}"/>
          <div class="tariff-grid" id="form-tariff-grid" style="margin-top:8px">
            <button type="button" class="tariff-card ${!v.promoTier ? 'active' : ''}" data-pick-tier="">
              <div style="font-weight:800;font-size:14.5px">Обычное размещение</div>
              <div style="font-size:20px;font-weight:900;color:var(--muted)">0 ₽</div>
              <div class="small muted">Бесплатный показ в общей ленте и поиске по городу.</div>
            </button>
            <button type="button" class="tariff-card ${v.promoTier === 'start' ? 'active' : ''}" data-pick-tier="start">
              <div style="font-weight:800;font-size:14.5px">★ Поднятие ТОП (3 дня)</div>
              <div style="font-size:20px;font-weight:900;color:var(--primary)">100 ₽</div>
              <div class="small muted">Значок «★ ТОП» и показ выше обычных объявлений.</div>
            </button>
            <button type="button" class="tariff-card ${v.promoTier === 'turbo' ? 'active' : ''}" data-pick-tier="turbo">
              <div style="font-weight:800;font-size:14.5px">⚡ Турбо (7 дней)</div>
              <div style="font-size:20px;font-weight:900;color:var(--primary)">249 ₽</div>
              <div class="small muted">Выделенная карточка и до 5 раз больше просмотров.</div>
            </button>
          </div>
          <div style="margin-top:10px">
            <button type="button" class="tariff-card ${v.promoTier === 'vip' ? 'active' : ''}" data-pick-tier="vip" style="width:100%;flex-direction:row;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:12px">
              <div>
                <div style="font-weight:800;font-size:15px">★ VIP-размещение (14 дней)</div>
                <div class="small muted">Приоритет в категории и ежедневное автоподнятие.</div>
              </div>
              <div style="font-size:22px;font-weight:900;color:var(--primary)">490 ₽</div>
            </button>
          </div>
          <div id="f-promote-methods" style="display:${v.promoTier ? 'flex' : 'none'};flex-direction:column;gap:8px;margin-top:12px;padding:12px;border-radius:12px;background:var(--bg2)">
            <div class="small muted">Способ оплаты:</div>
            <div style="display:flex;gap:14px;flex-wrap:wrap">
              <label style="display:inline-flex;align-items:center;gap:6px;cursor:pointer;font-size:13.5px;font-weight:600">
                <input type="radio" name="promoMethod" value="sbp" checked/> ⚡ СБП (QR / банк)
              </label>
              <label style="display:inline-flex;align-items:center;gap:6px;cursor:pointer;font-size:13.5px;font-weight:600">
                <input type="radio" name="promoMethod" value="card"/> 💳 Карта «Мир» / СберPay / Т-Pay
              </label>
            </div>
          </div>
        </details>

        <div class="actions">
          <button class="btn btn-primary" type="submit">${ad ? 'Сохранить изменения' : 'Опубликовать объявление'}</button>
          <a class="btn" href="${ad ? '/ad/' + esc(ad.id) : '/'}" data-link>Отмена</a>
        </div>
      </form>
    </div>`;
  }

  function uploadTile(p, i) {
    return `<div class="upload-tile"><img src="${esc(p)}" alt=""/><button type="button" class="rm" data-remove-photo="${i}" aria-label="Удалить">×</button></div>`;
  }

  /* ---------------- чаты ---------------- */
  function chats(state) {
    if (!state.me) return loginRequired('Чтобы переписываться с продавцами, войдите в аккаунт.');
    const items = state.chats || [];
    const cur = state.chat;
    return `
    <div class="container">
      <div class="page-head ${cur ? 'chat-page-head-open' : ''}"><div class="page-title">Сообщения</div></div>
      <div class="chat-wrap ${cur ? 'has-open-chat' : 'no-open-chat'}">
        <div class="chat-list">
          ${items.length ? items.map(c => `
            <a class="chat-item ${cur && cur.chat.id === c.id ? 'active' : ''}" href="/chats/${esc(c.id)}" data-link>
              ${c.ad && c.ad.photos[0] ? `<img class="thumb" src="${esc(c.ad.photos[0])}" alt=""/>` : `<div class="thumb" style="display:flex;align-items:center;justify-content:center;color:var(--muted)">${esc(initials(c.peer && c.peer.name))}</div>`}
              <div class="meta">
                <div class="name"><span>${esc(c.peer ? c.peer.name : 'Пользователь')}</span><span class="small muted">${esc(clock(c.updatedAt))}</span></div>
                <div class="last">${c.lastMessage ? esc(c.lastMessage.text) : 'Нет сообщений'}</div>
                <div class="small muted" style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(c.ad ? c.ad.title : '')}</div>
              </div>
              ${c.unread ? `<span class="pill green" style="align-self:center">${c.unread}</span>` : ''}
            </a>`).join('') : `<div class="empty" style="border:0">Пока нет переписок.<br/><a href="/" data-link style="color:var(--primary)">Найти товар</a> и напишите продавцу.</div>`}
        </div>
        <div class="chat-panel">
          ${cur ? chatPanel(state) : `<div class="empty" style="border:0;margin:auto;text-align:center">Выберите диалог слева</div>`}
        </div>
      </div>
    </div>`;
  }

  function chatPanel(state) {
    const chat = state.chat;
    const ad = chat.chat.ad;
    return `
      <div class="chat-head">
        <a class="icon-btn chat-back-btn" href="/chats" data-link aria-label="Все чаты" title="Все чаты">←</a>
        ${ad && ad.photos[0] ? `<img src="${esc(ad.photos[0])}" style="width:44px;height:44px;border-radius:10px;object-fit:cover;flex-shrink:0" alt=""/>` : ''}
        <div style="min-width:0;flex:1">
          <div style="font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(chat.peer ? chat.peer.name : '')}</div>
          <a class="small muted" href="/ad/${esc(chat.chat.adId)}" data-link style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis;display:block">${esc(ad ? ad.title + ' · ' + price(ad.price) : '')}</a>
        </div>
        <button class="btn btn-sm" data-make-deal="${esc(chat.chat.id)}">Договориться</button>
      </div>
      <div class="messages" id="messages">
        ${(chat.messages || []).map(m => `
          <div class="msg ${m.mine ? 'mine' : ''} ${m.kind === 'deal' ? 'deal' : ''}">
            ${esc(m.text)}
            <span class="time">${esc(clock(m.createdAt))}</span>
          </div>`).join('')}
      </div>
      <div class="chat-quick-replies">
        <button type="button" class="chip btn-sm" data-quick-msg="Здравствуйте! Ещё актуально?">Ещё актуально?</button>
        <button type="button" class="chip btn-sm" data-quick-msg="Подскажите, возможен ли небольшой торг?">Возможен торг?</button>
        <button type="button" class="chip btn-sm" data-quick-msg="Когда и где удобно встретиться для осмотра?">Когда встретимся?</button>
        <button type="button" class="chip btn-sm" data-quick-msg="Отправите доставкой?">Отправите доставкой?</button>
      </div>
      <form class="chat-input" id="chat-form">
        <textarea name="text" placeholder="Напишите сообщение..." rows="1" maxlength="2000"></textarea>
        <button class="btn btn-primary" type="submit">Отправить</button>
      </form>`;
  }

  /* ---------------- сделки (в чате) ---------------- */
  function deals(state) {
    if (!state.me) return loginRequired('Войдите, чтобы видеть свои сделки.');
    const items = state.deals || [];
    return `
    <div class="container">
      <div class="page-head">
        <div><div class="page-title">Сделки</div><div class="muted small">Встречи, доставка и перевозка — договорённости из ваших чатов.</div></div>
      </div>
      ${items.length ? `<div class="deal-grid">${items.map(d => `
        <div class="deal-card">
          <div class="top">
            ${d.ad && d.ad.photos[0] ? `<img src="${esc(d.ad.photos[0])}" alt=""/>` : `<div class="avatar">${esc(initials(d.ad ? d.ad.title : ''))}</div>`}
            <div style="min-width:0">
              <a href="/ad/${esc(d.adId)}" data-link style="font-weight:700;display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(d.ad ? d.ad.title : 'Объявление')}</a>
              <div class="small muted">${esc(d.ad ? price(d.ad.price) : '')}</div>
            </div>
            <span class="pill ${d.status === 'confirmed' ? 'green' : d.status === 'done' ? 'gold' : d.status === 'proposed' ? '' : 'red'}" style="margin-left:auto">${esc(d.statusLabel)}</span>
          </div>
          <div class="deal-facts">
            <span><b>${esc(d.typeLabel)}</b> ${d.mine ? '· вы предложили' : '· вам предложили'}</span>
            <span>Место: <b>${esc(d.place || '—')}</b></span>
            <span>Когда: <b>${esc(dateTime(d.when))}</b></span>
            ${d.price != null ? `<span>Цена: <b>${esc(price(d.price))}</b></span>` : ''}
            <span>С кем: <a href="/user/${esc(d.peer.id)}" data-link style="color:var(--primary)">${esc(d.peer.name)}</a></span>
            ${d.comment ? `<span class="small muted">«${esc(d.comment)}»</span>` : ''}
          </div>
          <div class="actions">
            <a class="btn btn-sm" href="/chats/${esc(d.chatId)}" data-link>Открыть чат</a>
            ${!d.mine && d.status === 'proposed' ? `<button class="btn btn-sm btn-primary" data-deal-status="${esc(d.id)}" data-next="confirmed">${icons.check} Подтвердить</button>
              <button class="btn btn-sm btn-danger" data-deal-status="${esc(d.id)}" data-next="declined">${icons.x} Отклонить</button>` : ''}
            ${d.status === 'confirmed' ? `<button class="btn btn-sm" data-deal-status="${esc(d.id)}" data-next="done">Завершить</button>
              <button class="btn btn-sm btn-danger" data-deal-status="${esc(d.id)}" data-next="canceled">Отменить</button>` : ''}
          </div>
        </div>`).join('')}</div>` : `<div class="empty">Сделок пока нет. Откройте чат и нажмите «Договориться», чтобы предложить встречу, доставку или перевозку.</div>`}
    </div>`;
  }

  /* ---------------- избранное и подписки ---------------- */
  function favorites(state) {
    if (!state.me) return loginRequired('Войдите, чтобы сохранять объявления и подписываться на снижение цен.');
    const items = state.favorites || [];
    const searchSubs = state.searchSubs || [];
    const sellerSubs = state.sellerSubs || [];
    return `
    <div class="container">
      <div class="page-head">
        <div>
          <div class="page-title">Избранное и подписки</div>
          <div class="muted small">${items.length} сохранённых объявлений · Push о снижении цен и новых товарах</div>
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          <button type="button" class="btn btn-sm" data-open-notifs>🔔 Уведомления</button>
          <a class="btn btn-sm" href="/me?tab=notifications" data-link>Настроить Push</a>
        </div>
      </div>

      ${(searchSubs.length || sellerSubs.length) ? `
      <div class="card card-pad fav-subs-card" style="margin-bottom:18px;display:flex;flex-direction:column;gap:12px">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap">
          <b>🔔 Ваши активные подписки (${searchSubs.length + sellerSubs.length})</b>
          <span class="small muted">Мы пришлём Push, как только появится подходящее объявление</span>
        </div>
        <div class="subs-pill-list">
          ${searchSubs.map(s => `
            <div class="sub-chip-item">
              <a href="${esc(s.url || '/')}" data-link class="sub-chip-link">🔍 ${esc(s.title)}</a>
              <button type="button" class="sub-chip-del" data-del-search-sub="${esc(s.id)}" title="Отписаться" aria-label="Отписаться">✕</button>
            </div>
          `).join('')}
          ${sellerSubs.map(s => `
            <div class="sub-chip-item">
              <a href="/user/${esc(s.sellerId)}" data-link class="sub-chip-link">👤 ${esc((s.seller && (s.seller.shopName || s.seller.name)) || 'Продавец')}</a>
              <button type="button" class="sub-chip-del" data-sub-seller="${esc(s.sellerId)}" title="Отписаться" aria-label="Отписаться">✕</button>
            </div>
          `).join('')}
        </div>
      </div>` : ''}

      ${items.length ? `<div class="grid">${items.map(a => adCard(a)).join('')}</div>`
        : `<div class="empty">Здесь пока пусто. Нажмите ♡ на объявлении, чтобы сохранить его и получать Push-уведомления о снижении цены, или нажмите «🔔 Подписаться» в поиске на главной.</div>`}
    </div>`;
  }

  function genderPickerField(curGender = 'auto', hintId = '', userObj = null) {
    const g = ['auto', 'female', 'male', 'other'].includes(curGender) ? curGender : 'auto';
    const pInfo = UI.personaInfo ? UI.personaInfo(userObj || g) : { badge: '', paletteHint: '' };
    const opts = [
      { v: 'auto', t: '✨ Авто (по имени)' },
      { v: 'female', t: '🌸 Девушка' },
      { v: 'male', t: '⚡ Мужчина' },
      { v: 'other', t: '🌿 Стандарт' },
    ];
    return `<div class="field">
      <label>Пол и цветовая палитра профиля</label>
      <div class="gender-pills" role="radiogroup" aria-label="Пол и цветовая палитра">
        ${opts.map((o) => `
          <label class="gender-pill-label ${g === o.v ? 'is-checked' : ''}">
            <input type="radio" name="gender" value="${o.v}" ${g === o.v ? 'checked' : ''}/>
            <span>${o.t}</span>
          </label>`).join('')}
      </div>
      <div class="small muted" ${hintId ? `id="${hintId}"` : ''} style="margin-top:4px;font-size:12px">
        ${userObj ? `${esc(pInfo.badge)} · ${esc(pInfo.paletteHint)}` : 'Девушкам включается нежная палитра, мужчинам — брутальная стальная, остальным — классическая CoffeeIT.'}
      </div>
    </div>`;
  }

  /* ---------------- профиль продавца ---------------- */
  function profile(state) {
    const u = state.profile;
    if (!u) return notFound();
    const isMe = state.me && state.me.id === u.id;
    const isProShop = !!(u.isPro && u.shopName);
    const isSub = !!(state.isSellerSubscribed || u.subscribed);
    const subsCnt = Number(u.subscribersCount || 0);
    const uPersona = UI.resolvePersona ? UI.resolvePersona(u) : 'other';
    const uPersonaInfo = UI.personaInfo ? UI.personaInfo(uPersona) : { badge: '' };
    return `
    <div class="container">
      ${isProShop ? `
        <div class="pro-shop-hero">
          <div style="display:flex;gap:16px;align-items:center;flex-wrap:wrap">
            <div class="avatar lg" style="background:rgba(255,255,255,.16);color:#fff;border:2px solid rgba(251,191,36,.65)">${esc(initials(u.shopName || u.name))}</div>
            <div style="flex:1;min-width:200px">
              <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:4px">
                <span class="pill" style="background:rgba(255,255,255,.18);color:#fff;font-weight:700">Витрина продавца</span>
                ${u.innVerified ? `<span class="pill" style="background:rgba(22,163,74,.28);color:#86efac;border:1px solid rgba(134,239,172,.35)">✓ ИНН подтверждён</span>` : ''}
              </div>
              <div style="font-size:24px;font-weight:900;line-height:1.2">${esc(u.shopName || u.name)}</div>
              <div class="small muted" style="margin-top:4px">
                📍 ${esc(u.city || 'Россия')}${u.shopHours ? ' · 🕒 ' + esc(u.shopHours) : ''} · ${u.rating ? '★ ' + u.rating + ' (' + u.reviews + ' отзывов)' : 'На площадке'}${subsCnt ? ' · подписчиков: ' + subsCnt : ''}
              </div>
            </div>
            <div style="display:flex;gap:8px;flex-wrap:wrap">
              ${isMe ? `<a class="btn btn-sm" href="/me?tab=pro" data-link style="background:#fff;color:#111;border:none">Настроить витрину</a>` : `
                <button type="button" class="btn btn-sm" data-sub-seller="${esc(u.id)}" style="background:${isSub ? 'rgba(22,163,74,.92)' : '#fff'};color:${isSub ? '#fff' : '#111'};border:none">${isSub ? '✓ Вы подписаны' : '🔔 Подписаться'}</button>
                ${state.me ? `<button class="btn btn-sm" data-review="${esc(u.id)}" style="background:rgba(255,255,255,.18);color:#fff;border:1px solid rgba(255,255,255,.35)">★ Оставить отзыв</button>` : ''}
              `}
            </div>
          </div>
          ${u.about ? `<p style="margin-top:14px;font-size:14px;line-height:1.5;opacity:.92;max-width:780px">${esc(u.about)}</p>` : ''}
        </div>
      ` : `
        <div class="card card-pad persona-profile-card is-${esc(uPersona)}" style="display:flex;gap:16px;align-items:center;flex-wrap:wrap">
          <div class="avatar lg persona-avatar is-${esc(uPersona)}">${esc(initials(u.name))}</div>
          <div style="flex:1;min-width:200px">
            <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
              <span style="font-size:22px;font-weight:800">${esc(u.name)}</span>
              ${u.verified ? '<span class="pill green">Телефон подтверждён</span>' : ''}
              ${!u.isAdmin && uPersona !== 'other' ? `<span class="persona-pill">${esc(uPersonaInfo.badge)}</span>` : ''}
              ${sellerStatusBadge(u)}
            </div>
            <div class="small muted">${esc(u.city || '')} · на сайте с ${new Date(u.createdAt).toLocaleDateString('ru-RU', { month: 'long', year: 'numeric' })}${subsCnt ? ' · подписчиков: ' + subsCnt : ''}</div>
            <div class="small">${u.rating ? '★ ' + u.rating + ' · ' + u.reviews + ' отзывов' : 'Пока нет отзывов'}</div>
          </div>
          ${isMe ? `<div style="display:flex;gap:8px;flex-wrap:wrap"><a class="btn btn-sm" href="/me" data-link>Личный кабинет</a><a class="btn btn-sm" href="/my" data-link>Мои объявления</a></div>` : `<div style="display:flex;gap:8px;flex-wrap:wrap">
            <button type="button" class="btn btn-sm ${isSub ? 'btn-sub-active' : 'btn-primary'}" data-sub-seller="${esc(u.id)}">${isSub ? '✓ Вы подписаны' : '🔔 Подписаться'}</button>
            ${state.me ? `<button class="btn btn-sm" data-review="${esc(u.id)}">Оставить отзыв</button>` : ''}
          </div>`}
        </div>
        ${u.about ? `<div class="card card-pad" style="margin-top:14px"><div class="card-title">О продавце</div><p>${esc(u.about)}</p></div>` : ''}
      `}

      <h2 style="margin:24px 0 12px;font-size:20px">Объявления продавца (${(state.userAds || []).length})</h2>
      ${(state.userAds || []).length ? `<div class="grid">${state.userAds.map((a, idx) => adCard(a, { index: idx })).join('')}</div>` : `<div class="empty">Объявлений пока нет.</div>`}

      ${(state.reviewsList || []).length ? `<h2 style="margin:24px 0 12px;font-size:20px">Отзывы покупателей</h2>
        <div style="display:flex;flex-direction:column;gap:10px">
          ${state.reviewsList.map(r => `<div class="card card-pad">
            <div style="display:flex;justify-content:space-between;gap:10px"><b>${esc(r.author ? r.author.name : 'Покупатель')}</b><span class="pill gold">★ ${r.rating}</span></div>
            <p class="small" style="margin-top:4px">${esc(r.text)}</p></div>`).join('')}
        </div>` : ''}
    </div>`;
  }

  function settings(state) {
    const u = state.me;
    if (!u) return loginRequired('Войдите, чтобы открыть личный кабинет.');
    const canSeePro = !!state.canSeePro;
    const isAdmin = !!u.isAdmin;
    const rawTab = state.cabinetTab || (isAdmin ? 'admin' : 'profile');
    const activeTab = (rawTab === 'pro' && !canSeePro)
      ? 'profile'
      : (rawTab === 'admin' && !isAdmin)
        ? 'profile'
        : rawTab;
    const refCode = 'CIT-' + String(u.id || 'USER').replace(/[^A-Za-z0-9]/g, '').toUpperCase().slice(-5);
    const isPro = !!u.isPro;
    const adminData = state.adminOverview || null;
    const mePersona = UI.resolvePersona ? UI.resolvePersona(u) : 'other';
    const mePersonaInfo = UI.personaInfo ? UI.personaInfo(mePersona) : { badge: '', paletteHint: '' };

    return `
    <div class="container">
      <div class="card card-pad persona-profile-card is-${esc(mePersona)}" style="display:flex;align-items:center;justify-content:space-between;gap:14px;flex-wrap:wrap;margin-bottom:16px">
        <div style="display:flex;align-items:center;gap:12px;min-width:0">
          <div class="avatar lg persona-avatar is-${esc(mePersona)}">${esc(initials(u.name))}</div>
          <div style="min-width:0">
            <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
              <span class="page-title" style="margin:0;font-size:21px">${isAdmin && activeTab === 'admin' ? 'Кабинет администратора' : esc(u.name)}</span>
              ${!isAdmin ? `<span class="persona-pill">${esc(mePersonaInfo.badge)}</span>` : ''}
            </div>
            <div class="muted small" style="margin-top:2px">${isAdmin ? `${esc(u.name)} · права администратора` : `${esc(mePersonaInfo.paletteHint)} · управление профилем и объявлениями`}</div>
          </div>
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          <a class="btn btn-sm" href="/my" data-link>Мои объявления</a>
          <a class="btn btn-sm" href="/user/${esc(u.id)}" data-link>Публичный профиль</a>
        </div>
      </div>

      <div class="cab-tabs" role="tablist" aria-label="Разделы личного кабинета">
        ${isAdmin ? `<button type="button" class="cab-tab ${activeTab === 'admin' ? 'active' : ''}" data-cab-tab="admin">🛡 Админ-панель</button>` : ''}
        <button type="button" class="cab-tab ${activeTab === 'profile' ? 'active' : ''}" data-cab-tab="profile">Профиль</button>
        <button type="button" class="cab-tab ${activeTab === 'notifications' ? 'active' : ''}" data-cab-tab="notifications">🔔 Уведомления</button>
        <button type="button" class="cab-tab ${activeTab === 'promos' ? 'active' : ''}" data-cab-tab="promos">Продвижение и бонусы</button>
        ${canSeePro ? `<button type="button" class="cab-tab ${activeTab === 'pro' ? 'active' : ''}" data-cab-tab="pro">💼 Бизнес (PRO)</button>` : ''}
      </div>` + (activeTab === 'notifications' ? (() => {
        const prefs = Object.assign({
          messages: true, savedSearches: true, favoriteUpdates: true, sellerAds: true, deals: true, reviews: true,
        }, u.pushPrefs || {}, (state.notifBundle && state.notifBundle.pushPrefs) || {});
        const perm = state.browserPushPerm || 'default';
        const sSubs = (state.notifBundle && state.notifBundle.searchSubscriptions) || [];
        const uSubs = (state.notifBundle && state.notifBundle.sellerSubscriptions) || [];
        const permBadge = perm === 'granted'
          ? '<span class="pill green">✓ Системные Push включены</span>'
          : perm === 'denied'
            ? '<span class="pill red">Заблокированы в браузере</span>'
            : '<span class="pill">Ожидают включения</span>';
        const prefRows = [
          { key: 'messages', title: '💬 Новые сообщения в чатах', desc: 'Сообщения от покупателей и продавцов по объявлениям' },
          { key: 'savedSearches', title: '🔍 Новые объявления по подписке на поиск', desc: 'Мгновенный пуш при выходе подходящего товара в сохранённом поиске или категории' },
          { key: 'favoriteUpdates', title: '❤️ Избранные (сохранённые) объявления', desc: 'Снижение цены, изменение стоимости или возвращение товара в продажу' },
          { key: 'sellerAds', title: '👤 Новые объявления продавцов', desc: 'Публикации от продавцов и магазинов, на которых вы подписаны' },
          { key: 'deals', title: '🤝 Сделки, встречи и доставка', desc: 'Новые предложения сделки, подтверждение, завершение и отмена' },
          { key: 'reviews', title: '⭐ Отзывы и активность по вашим объявлениям', desc: 'Новые отзывы покупателей и добавления ваших товаров в избранное' },
        ];
        return `
      <div class="cab-pane notif-settings-pane" style="display:flex;flex-direction:column;gap:16px;max-width:860px">
        <div class="card card-pad" style="display:flex;flex-direction:column;gap:12px">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap">
            <div>
              <div class="card-title" style="margin:0">Системные Push-уведомления на устройстве</div>
              <div class="small muted">Работают на телефоне (Android / iPhone PWA на экране «Домой») и на компьютере даже когда вкладка свёрнута</div>
            </div>
            ${permBadge}
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap">
            ${perm !== 'granted' ? `<button type="button" class="btn btn-primary btn-sm" id="btn-enable-browser-push">🔔 Разрешить Push-уведомления</button>` : ''}
            <button type="button" class="btn btn-sm" id="btn-send-test-push">Проверить тест-пуш</button>
            <button type="button" class="btn btn-ghost btn-sm" data-open-notifs>Открыть ленту уведомлений</button>
          </div>
        </div>

        <form class="card card-pad" id="push-prefs-form" style="display:flex;flex-direction:column;gap:12px">
          <div class="card-title" style="margin:0">Какие уведомления присылать</div>
          <div class="push-pref-list">
            ${prefRows.map((r) => `
              <label class="push-pref-item">
                <input type="checkbox" name="${esc(r.key)}" ${prefs[r.key] !== false ? 'checked' : ''}/>
                <div style="min-width:0;flex:1">
                  <div style="font-weight:700;font-size:14px">${r.title}</div>
                  <div class="small muted">${r.desc}</div>
                </div>
              </label>
            `).join('')}
          </div>
          <div class="actions">
            <button type="submit" class="btn btn-primary btn-sm">Сохранить настройки Push</button>
          </div>
        </form>

        <div class="card card-pad" style="display:flex;flex-direction:column;gap:12px">
          <div class="card-title" style="margin:0">Мои подписки (${sSubs.length + uSubs.length})</div>
          ${(!sSubs.length && !uSubs.length) ? `
            <div class="small muted">У вас пока нет активных подписок. Нажмите «🔔 Подписаться» в поиске на главной странице или на странице любого продавца.</div>
          ` : `
            <div class="subs-pill-list">
              ${sSubs.map(s => `
                <div class="sub-chip-item">
                  <a href="${esc(s.url || '/')}" data-link class="sub-chip-link">🔍 ${esc(s.title)}</a>
                  <button type="button" class="sub-chip-del" data-del-search-sub="${esc(s.id)}" title="Удалить подписку">✕</button>
                </div>
              `).join('')}
              ${uSubs.map(s => `
                <div class="sub-chip-item">
                  <a href="/user/${esc(s.sellerId)}" data-link class="sub-chip-link">👤 ${esc((s.seller && (s.seller.shopName || s.seller.name)) || 'Продавец')}</a>
                  <button type="button" class="sub-chip-del" data-sub-seller="${esc(s.sellerId)}" title="Отписаться">✕</button>
                </div>
              `).join('')}
            </div>
          `}
        </div>
      </div>`;
      })() : '') + (activeTab === 'admin' && isAdmin ? (() => {
        const oa = (adminData && adminData.oauth) || { liveMode: false, yandexClientId: '', telegramBotId: '', telegramBotUsername: '', yandexRedirectUri: '', domain: '' };
        return `
      <div class="cab-pane admin-pane" style="display:flex;flex-direction:column;gap:18px;max-width:940px">
        <div id="admin-live-overview-root">${adminOverviewSection(adminData)}</div>

        <form id="admin-oauth-form" class="card card-pad" style="display:flex;flex-direction:column;gap:14px">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap">
            <div>
              <div class="card-title" style="margin:0">Боевая (реальная) регистрация OAuth 2.0 — Яндекс ID и Telegram</div>
              <div class="small muted">Настройки видны только администратору — обычным клиентам технические окна и ключи не показываются</div>
            </div>
            <span class="pill ${oa.liveMode ? 'green' : ''}">${oa.liveMode ? 'Боевой OAuth включён' : 'Клиентский демо-режим'}</span>
          </div>

          <label style="display:flex;gap:10px;align-items:flex-start;padding:12px;border-radius:12px;background:var(--bg2);border:1px solid var(--border);cursor:pointer;font-size:13.5px;line-height:1.45">
            <input type="checkbox" name="liveMode" id="adm-live-mode" style="margin-top:3px;flex-shrink:0" ${oa.liveMode ? 'checked' : ''}/>
            <span><b>Включить боевой редирект на шлюзы Яндекс ID и Telegram для всех клиентов.</b><br/><span class="small muted">Когда выключено — для любого нового клиента работает чистая клиентская демо-регистрация без технических окон и без вставок.</span></span>
          </label>

          <div class="row">
            <div class="card card-pad" style="padding:13px;background:var(--bg2);box-shadow:none;display:flex;flex-direction:column;gap:8px">
              <b>1. Яндекс ID (oauth.yandex.ru)</b>
              <div class="small muted">Callback URI для <code>oauth.yandex.ru/client/new</code>:</div>
              <code style="display:block;padding:6px 8px;font-size:12px;word-break:break-all">${esc(oa.yandexRedirectUri || '')}</code>
              <div class="field">
                <label for="adm-ya-cid">YANDEX_CLIENT_ID</label>
                <input class="input" id="adm-ya-cid" name="yandexClientId" placeholder="Client ID приложения Яндекса" value="${esc(oa.yandexClientId || '')}"/>
              </div>
              <div class="field">
                <label for="adm-ya-sec">YANDEX_CLIENT_SECRET (для сервера)</label>
                <input class="input" id="adm-ya-sec" name="yandexClientSecret" type="password" placeholder="${oa.hasYandexSecret ? '•••••••• (сохранён)' : 'Client Secret (необязательно для статики)'}"/>
              </div>
              <button type="button" class="btn btn-sm btn-auth-yandex" id="btn-adm-test-yandex">
                <span class="auth-provider-ico yandex" aria-hidden="true">Я</span>
                <span>Проверить реальный вход Яндекс ID</span>
              </button>
            </div>

            <div class="card card-pad" style="padding:13px;background:var(--bg2);box-shadow:none;display:flex;flex-direction:column;gap:8px">
              <b>2. Telegram (oauth.telegram.org)</b>
              <div class="small muted">Домен для <code>@BotFather</code> → <code>/setdomain</code>:</div>
              <code style="display:block;padding:6px 8px;font-size:12px;word-break:break-all">${esc(oa.domain || '')}</code>
              <div class="field">
                <label for="adm-tg-id">Числовой Bot ID (цифры до «:»)</label>
                <input class="input" id="adm-tg-id" name="telegramBotId" inputmode="numeric" placeholder="Например: 7123456789" value="${esc(oa.telegramBotId || '')}"/>
              </div>
              <div class="field">
                <label for="adm-tg-user">Username бота и TG_BOT_TOKEN</label>
                <input class="input" id="adm-tg-user" name="telegramBotUsername" placeholder="Username бота без @" value="${esc(oa.telegramBotUsername || '')}"/>
              </div>
              <div class="field">
                <input class="input" id="adm-tg-tok" name="tgBotToken" type="password" placeholder="${oa.hasTgToken ? '•••••••• (TG_BOT_TOKEN сохранён)' : 'TG_BOT_TOKEN (для сервера)'}"/>
              </div>
              <button type="button" class="btn btn-sm btn-auth-telegram" id="btn-adm-test-telegram">
                <span class="auth-provider-ico telegram" aria-hidden="true">
                  <svg viewBox="0 0 24 24" width="13" height="13" fill="currentColor"><path d="M21.9 4.6c.3-1.2-.8-2.2-2-1.7L2.6 9.6c-1.3.5-1.2 2.4.1 2.8l4.4 1.4 1.7 5.2c.3 1 1.6 1.3 2.3.5l2.5-2.6 4.7 3.5c1 .7 2.4.2 2.7-1l2.9-14.8ZM8.4 13.1l9.1-5.7c.2-.1.4.2.2.3l-7.6 6.9-.3 3.3-1.4-4.8Z"/></svg>
                </span>
                <span>Проверить реальный вход Telegram</span>
              </button>
            </div>
          </div>

          <div class="actions">
            <button type="submit" class="btn btn-primary">Сохранить настройки авторизации</button>
          </div>
        </form>
      </div>`;
      })() : '') + `

      ${activeTab === 'profile' ? `
      <div class="cab-pane">
        <form class="form" id="profile-form">
          <div class="card card-pad" style="display:flex;flex-direction:column;gap:14px">
            <div class="card-title" style="margin:0">Основные данные</div>
            <div class="field">${label('Имя', 'p-name')}<input class="input" name="name" id="p-name" value="${esc(u.name)}" required/></div>
            ${!isAdmin ? genderPickerField(u.gender || 'auto', 'profile-persona-hint', u) : ''}
            <div class="row">
              <div class="field">${label('Телефон (+7)', 'p-phone')}<input class="input" name="phone" id="p-phone" value="${esc(u.phone)}" required/></div>
              <div class="field">${label('Город или населённый пункт', 'p-city')}<input class="input" name="city" id="p-city" list="ru-places-profile" placeholder="Город, посёлок или село" value="${esc(u.city || '')}"/>${ruPlacesDatalist(null, 'ru-places-profile')}</div>
            </div>
            <div class="field">${label('О себе (по желанию)', 'p-about')}<textarea class="textarea" name="about" id="p-about" maxlength="500" placeholder="Например: отвечаю в чате быстро, возможна отправка СДЭК или Яндекс Доставкой">${esc(u.about || '')}</textarea></div>
          </div>

          <details class="ai-import-box" ${u.inn || (u.sellerType && u.sellerType !== 'private') ? 'open' : ''}>
            <summary>
              <span>Подтверждение статуса самозанятого / ИНН (по желанию)</span>
              <span class="small muted">${u.innVerified ? '✓ Проверено' : 'Открыть ▾'}</span>
            </summary>
            <div class="row" style="margin-top:8px">
              <div class="field">
                <label for="p-seller-type">Статус продавца</label>
                <select class="select" name="sellerType" id="p-seller-type">
                  <option value="private" ${(!u.sellerType || u.sellerType === 'private') ? 'selected' : ''}>Частное лицо</option>
                  <option value="self_employed" ${u.sellerType === 'self_employed' ? 'selected' : ''}>Самозанятый (НПД)</option>
                  <option value="company" ${u.sellerType === 'company' ? 'selected' : ''}>ИП / Организация</option>
                </select>
              </div>
              <div class="field">
                <label for="p-inn">ИНН РФ (10 или 12 цифр)</label>
                <div style="display:flex;gap:8px">
                  <input class="input" name="inn" id="p-inn" inputmode="numeric" maxlength="12" placeholder="Например: 500100732259" value="${esc(u.inn || '')}"/>
                  <button type="button" class="btn btn-sm" id="btn-verify-inn" style="height:42px;flex-shrink:0">Проверить</button>
                </div>
              </div>
            </div>
          </details>

          <div class="actions">
            <button class="btn btn-primary" type="submit">Сохранить изменения</button>
          </div>
        </form>
      </div>` : ''}

      ${activeTab === 'promos' ? `
      <div class="cab-pane" style="max-width:760px;display:flex;flex-direction:column;gap:16px">
        <div class="card card-pad">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;margin-bottom:12px">
            <div>
              <div class="card-title" style="margin:0">Продвижение объявлений</div>
              <div class="small muted">Поднимите объявление в ленте, если нужно продать быстрее</div>
            </div>
            <button type="button" class="btn btn-primary btn-sm" data-open-promo>⚡ Поднять объявление</button>
          </div>
          <div id="me-promos-list" style="display:flex;flex-direction:column;gap:8px"></div>
        </div>

        <div class="card card-pad">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;margin-bottom:10px">
            <div>
              <div class="card-title" style="margin:0">Бонусы за приглашение друзей</div>
              <div class="small muted">Поделитесь ссылкой с другом — начислим по <b>250 бонусных ₽</b> на продвижение</div>
            </div>
            <span class="pill green" id="me-bonus-pill" style="font-size:13px;font-weight:700">Баланс: 250 бонусных ₽</span>
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;padding:12px;border-radius:12px;background:var(--bg2);border:1px solid var(--border)">
            <code style="font-size:15px;font-weight:800" id="me-ref-code">${esc(refCode)}</code>
            <span class="small muted" style="flex:1;min-width:160px">Персональный код приглашения</span>
            <button type="button" class="btn btn-sm" id="btn-copy-ref" data-ref-code="${esc(refCode)}">Скопировать ссылку</button>
          </div>
        </div>
      </div>` : ''}

      ${activeTab === 'pro' && canSeePro ? `
      <div class="cab-pane" style="max-width:860px;display:flex;flex-direction:column;gap:18px">
        <div class="card card-pad" style="display:flex;flex-direction:column;gap:12px;border-color:color-mix(in srgb,var(--primary) 35%,var(--border))">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap">
            <div>
              <div style="font-size:19px;font-weight:800">💼 Кабинет регулярного продавца (PRO)</div>
              <div class="small muted">Раздел открыт для вас, так как вы уже пользовались продвижением на CoffeeIT</div>
            </div>
            ${isPro
              ? `<span class="pill green" style="font-weight:700">✓ Подписка PRO активна</span>`
              : `<button type="button" class="btn btn-primary btn-sm" data-activate-pro>Подключить PRO — 1 490 ₽ / мес</button>`}
          </div>
          <p class="small muted" style="margin:0">Для тех, кто продаёт регулярно: персональная витрина с названием и графиком работы, ежедневное автоподнятие объявлений и 0% комиссии с продаж.</p>
        </div>

        <form class="form" id="pro-shop-form" style="max-width:none">
          <div class="card card-pad" style="display:flex;flex-direction:column;gap:14px">
            <div class="card-title" style="margin:0">Настройка витрины продавца</div>
            <div class="row">
              <div class="field">${label('Название витрины или мастерской', 'p-shop-name')}<input class="input" name="shopName" id="p-shop-name" placeholder="Например: Мастерская уюта / Техника с гарантией" value="${esc(u.shopName || '')}"/></div>
              <div class="field">${label('Часы ответа и приёма заказов', 'p-shop-hours')}<input class="input" name="shopHours" id="p-shop-hours" placeholder="Ежедневно 10:00–21:00" value="${esc(u.shopHours || '')}"/></div>
            </div>
            <div class="actions">
              <button class="btn btn-primary btn-sm" type="submit">Сохранить витрину</button>
              ${isPro && u.shopName ? `<a class="btn btn-sm" href="/user/${esc(u.id)}" data-link>Посмотреть витрину</a>` : ''}
            </div>
          </div>
        </form>

        <div class="card card-pad" style="display:flex;flex-direction:column;gap:14px">
          <div class="card-title" style="margin:0">Калькулятор экономии при регулярных продажах</div>
          <div class="row">
            <div class="field">
              <div style="display:flex;justify-content:space-between">
                <label for="calc-deals">Продаж в месяц</label>
                <b id="calc-deals-val" style="color:var(--primary)">25 сделок</b>
              </div>
              <input type="range" id="calc-deals" min="5" max="150" step="5" value="25" style="accent-color:var(--primary)"/>
            </div>
            <div class="field">
              <div style="display:flex;justify-content:space-between">
                <label for="calc-check">Средний чек</label>
                <b id="calc-check-val" style="color:var(--primary)">18 000 ₽</b>
              </div>
              <input type="range" id="calc-check" min="2000" max="100000" step="2000" value="18000" style="accent-color:var(--primary)"/>
            </div>
          </div>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;padding:12px;border-radius:12px;background:var(--bg2);border:1px solid var(--border)">
            <div>
              <div class="small muted">Оборот за год</div>
              <div id="calc-year-turn" style="font-size:18px;font-weight:800">5 400 000 ₽</div>
            </div>
            <div>
              <div class="small muted">Экономия без комиссий с продаж</div>
              <div id="calc-year-save" style="font-size:18px;font-weight:800;color:#16a34a">+360 120 ₽</div>
            </div>
          </div>
        </div>
      </div>` : ''}
    </div>`;
  }

  function proPage(state) {
    return settings(Object.assign({}, state, { cabinetTab: state.canSeePro ? 'pro' : 'profile' }));
  }

  function myAds(state) {
    if (!state.me) return loginRequired('Войдите, чтобы управлять объявлениями.');
    const items = state.myAds || [];
    // снятые объявления не теряются: лежат в архиве и возвращаются в публикацию одной кнопкой
    const active = items.filter(a => a.status === 'active');
    const archived = items.filter(a => a.status !== 'active');
    const card = (a) => `
      <div class="my-ad">
        ${adCard(a, { showFav: false })}
        ${a.status === 'archived' ? `<div class="my-ad-actions"><button class="btn btn-sm btn-primary" data-restore-ad="${esc(a.id)}">Вернуть в публикацию</button></div>` : ''}
      </div>`;
    return `
    <div class="container">
      <div class="page-head">
        <div><div class="page-title">Мои объявления</div><div class="muted small">${active.length} в публикации${archived.length ? ' · ' + archived.length + ' в архиве' : ''}</div></div>
        <a class="btn btn-primary" href="/new" data-link>+ Новое</a>
      </div>
      ${active.length ? `<div class="grid">${active.map(card).join('')}</div>` : `<div class="empty">Вы ещё ничего не размещали. <a href="/new" data-link style="color:var(--primary)">Разместить объявление</a></div>`}
      ${archived.length ? `
        <h2 style="margin:30px 0 12px;font-size:18px">Архив</h2>
        <p class="muted small" style="margin-bottom:12px">Снятые и проданные объявления. В публикацию можно вернуть одним нажатием.</p>
        <div class="grid">${archived.map(card).join('')}</div>` : ''}
    </div>`;
  }

  const RU_PLACES = [
    // Города России
    'Москва','Санкт-Петербург','Новосибирск','Екатеринбург','Казань','Нижний Новгород','Челябинск','Самара','Уфа','Ростов-на-Дону',
    'Омск','Краснодар','Воронеж','Пермь','Волгоград','Саратов','Тюмень','Тольятти','Барнаул','Ижевск',
    'Махачкала','Хабаровск','Ульяновск','Иркутск','Владивосток','Ярославль','Ставрополь','Севастополь','Набережные Челны','Томск',
    'Балашиха','Кемерово','Оренбург','Новокузнецк','Рязань','Астрахань','Пенза','Киров','Липецк','Чебоксары',
    'Калининград','Тула','Курск','Сочи','Улан-Удэ','Тверь','Магнитогорск','Сургут','Брянск','Иваново',
    'Якутск','Владимир','Симферополь','Белгород','Нижний Тагил','Калуга','Чита','Грозный','Волжский','Смоленск',
    'Подольск','Саранск','Вологда','Курган','Череповец','Орёл','Архангельск','Владикавказ','Нижневартовск','Йошкар-Ола',
    'Стерлитамак','Мурманск','Кострома','Новороссийск','Тамбов','Химки','Мытищи','Нальчик','Таганрог','Нижнекамск',
    'Благовещенск','Комсомольск-на-Амуре','Петрозаводск','Королёв','Шахты','Энгельс','Великий Новгород','Люберцы','Братск','Старый Оскол',
    'Ангарск','Сыктывкар','Дзержинск','Псков','Орск','Красногорск','Абакан','Армавир','Балаково','Бийск',
    'Южно-Сахалинск','Одинцово','Уссурийск','Прокопьевск','Рыбинск','Норильск','Волгодонск','Сызрань','Петропавловск-Камчатский','Каменск-Уральский',
    'Новочеркасск','Альметьевск','Златоуст','Северодвинск','Хасавюрт','Керчь','Домодедово','Салават','Миасс','Копейск',
    'Пятигорск','Электросталь','Майкоп','Находка','Березники','Коломна','Щёлково','Серпухов','Ковров','Нефтекамск',
    'Кисловодск','Батайск','Рубцовск','Обнинск','Кызыл','Дербент','Нефтеюганск','Назрань','Каспийск','Долгопрудный',
    'Новочебоксарск','Новомосковск','Ессентуки','Невинномысск','Октябрьский','Раменское','Первоуральск','Михайловск','Реутов','Черкесск',
    'Жуковский','Димитровград','Пушкино','Артём','Камышин','Евпатория','Муром','Ханты-Мансийск','Новый Уренгой','Северск',
    'Орехово-Зуево','Арзамас','Ногинск','Новошахтинск','Бердск','Элиста','Сергиев Посад','Видное','Ачинск','Тобольск',
    'Ноябрьск','Елец','Зеленодольск','Новокуйбышевск','Воткинск','Железногорск','Междуреченск','Воскресенск','Гатчина','Серов',
    'Саров','Ленинск-Кузнецкий','Сарапул','Магадан','Мичуринск','Соликамск','Мурино','Чехов','Клин','Бузулук',
    'Глазов','Канск','Великие Луки','Каменск-Шахтинский','Губкин','Киселёвск','Ейск','Ивантеевка','Лобня','Азов',
    'Анапа','Бугульма','Геленджик','Ухта','Юрга','Усть-Илимск','Всеволожск','Новоуральск','Кузнецк','Бор',
    'Кинешма','Озёрск','Новотроицк','Кропоткин','Чайковский','Черногорск','Усолье-Сибирское','Ялта','Дубна','Балашов',
    'Елабуга','Новоалтайск','Выборг','Егорьевск','Верхняя Пышма','Наро-Фоминск','Минеральные Воды','Троицк','Чапаевск','Минусинск',
    'Биробиджан','Шадринск','Белово','Туймазы','Сертолово','Буйнакск','Ишим','Кирово-Чепецк','Анжеро-Судженск','Дмитров',
    'Сосновый Бор','Горно-Алтайск','Лыткарино','Павловский Посад','Белорецк','Ступино','Гудермес','Ишимбай','Донской','Когалым',
    'Кириши','Клинцы','Фрязино','Белогорск','Сальск','Туапсе','Кудрово','Воркута','Нерюнгри','Нягань',
    'Мелеуз','Тихвин','Лабинск','Свободный','Алексин','Александров','Борисоглебск','Кстово','Лесосибирск','Заречный',
    'Ревда','Славянск-на-Кубани','Тихорецк','Крымск','Кумертау','Россошь','Полевской','Шуя','Котлас','Зеленогорск',
    'Прохладный','Искитим','Михайловка','Апатиты','Белебей','Чистополь','Анадырь','Нарьян-Мар','Салехард',
    // Посёлки, пгт, сёла и станицы
    'пгт Нахабино','пгт Томилино','пгт Малаховка','пгт Красково','пгт Сириус','пгт Яблоновский','пгт Энем','пгт Ильский','пгт Афипский','пгт Джубга',
    'пгт Дагомыс','пгт Лазаревское','пгт Красная Поляна','пгт Гурзуф','пгт Коктебель','пгт Форос','пгт Ливадия','пгт Партенит','пгт Симеиз','пгт Заокский',
    'пгт Шушенское','пгт Солнечный','пгт Берёзовка','пгт Емельяново','пгт Кольцово','пгт Краснообск','пгт Листвянка','пгт Аршан','пгт Домбай','пгт Архыз',
    'пгт Шерегеш','пгт Полазна','пгт Приобье','пгт Фёдоровский','пгт Белый Яр','пгт Пойковский','пгт Излучинск','пгт Пангоды','пгт Уренгой','пгт Тазовский',
    'пгт Ванино','пос. Бугры','пос. Новое Девяткино','пос. Янино-1','пос. Шушары','пос. Парголово','пос. Металлострой','пос. Стрельна','пос. Рощино','пос. Токсово',
    'пос. Коммунарка','пос. Внуково','пос. Переделкино','пос. Барвиха','пос. Жуковка','пос. Архангельское','пос. Павловская Слобода','пос. Пироговский','пос. Совхоз имени Ленина','пос. Молоково',
    'пос. Мисайлово','пос. Дрожжино','пос. Боброво','пос. Развилка','пос. Октябрьский','пос. Островцы','пос. Быково','пос. Удельная','пос. Монино','пос. Загорянский',
    'пос. Тучково','пос. Шаховская','пос. Михнево','пос. Столбовая','пос. Кузнечики',
    'с. Дивеево','с. Болдино','с. Павловская','с. Каневская','с. Ленинградская','с. Кущёвская','с. Динская','с. Кочубеевское','с. Иглино','с. Кармаскалы',
    'с. Чишмы','с. Толбазы','с. Пестрецы','с. Высокая Гора','с. Лаишево','с. Усады','с. Куюки','с. Новая Усмань','с. Ямное','с. Чалтырь',
    'с. Покровское','с. Самарское','с. Майма','с. Чемал','с. Манжерок',
    'ст. Староминская','ст. Брюховецкая','ст. Выселки','ст. Северская','ст. Полтавская','ст. Новотитаровская','ст. Елизаветинская','ст. Голубицкая','ст. Тамань'
  ];

  function ruPlacesDatalist(meta, id = 'ru-places') {
    const extra = (meta && Array.isArray(meta.cities)) ? meta.cities : [];
    const seen = new Set();
    const all = [];
    for (const c of [...extra, ...RU_PLACES]) {
      if (c && !seen.has(c)) { seen.add(c); all.push(c); }
    }
    return `<datalist id="${id}">${all.map(c => `<option value="${esc(c)}"></option>`).join('')}</datalist>`;
  }

  /* ---------------- вход / регистрация (реальный Сбер ID OIDC + Яндекс ID OAuth 2.0) ---------------- */
  function auth(state) {
    const meta = state.meta || {};
    return `
    <div class="container auth-shell">
      <div class="card card-pad auth-main-card">
        <div style="text-align:center;margin-bottom:4px">
          <div class="page-title" style="font-size:24px;margin-bottom:4px">Вход и регистрация</div>
          <div class="muted small">Войдите через Яндекс ID, Telegram или по номеру телефона</div>
        </div>

        <div id="auth-error-banner" class="auth-alert-err" hidden></div>

        <div class="auth-providers-stack">
          <button type="button" class="btn btn-auth-provider btn-auth-yandex" data-oauth="yandex">
            <span class="auth-provider-ico yandex" aria-hidden="true">Я</span>
            <span>Войти с Яндекс ID</span>
          </button>
          <button type="button" class="btn btn-auth-provider btn-auth-telegram" data-oauth="telegram">
            <span class="auth-provider-ico telegram" aria-hidden="true">
              <svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor"><path d="M21.9 4.6c.3-1.2-.8-2.2-2-1.7L2.6 9.6c-1.3.5-1.2 2.4.1 2.8l4.4 1.4 1.7 5.2c.3 1 1.6 1.3 2.3.5l2.5-2.6 4.7 3.5c1 .7 2.4.2 2.7-1l2.9-14.8ZM8.4 13.1l9.1-5.7c.2-.1.4.2.2.3l-7.6 6.9-.3 3.3-1.4-4.8Z"/></svg>
            </span>
            <span>Войти через Telegram</span>
          </button>
        </div>

        <div id="tg-widget-slot" class="tg-widget-slot" hidden></div>

        <div class="auth-divider"><span>или по номеру и паролю</span></div>

        <div class="auth-mode-tabs" role="tablist">
          <button type="button" class="auth-mode-tab active" data-auth-tab="login">Вход</button>
          <button type="button" class="auth-mode-tab" data-auth-tab="register">Регистрация</button>
        </div>

        <form id="login-form" class="auth-subform">
          <div class="field">${label('Телефон', 'login-phone')}<input class="input auth-phone-mask" name="phone" id="login-phone" placeholder="+7 (999) 000-00-00" autocomplete="tel" required/></div>
          <div class="field">${label('Пароль', 'login-password')}<input class="input" name="password" id="login-password" type="password" placeholder="Введите пароль" autocomplete="current-password" required/></div>
          <button class="btn btn-primary" type="submit">Войти</button>
        </form>

        <form id="register-form" class="auth-subform" hidden>
          <div class="field">${label('Ваше имя', 'reg-name')}<input class="input" name="name" id="reg-name" placeholder="Имя и фамилия" autocomplete="name" required/></div>
          ${genderPickerField('auto', 'reg-persona-hint', null)}
          <div class="field">
            ${label('Номер телефона РФ', 'reg-phone')}
            <input class="input auth-phone-mask" name="phone" id="reg-phone" placeholder="+7 (999) 000-00-00" inputmode="tel" autocomplete="tel" required/>
          </div>
          <div class="row">
            <div class="field">${label('Пароль', 'reg-password')}<input class="input" name="password" id="reg-password" type="password" placeholder="Минимум 6 символов" autocomplete="new-password" required/></div>
            <div class="field">${label('Город или посёлок', 'reg-city')}<input class="input" name="city" id="reg-city" list="ru-places-reg" placeholder="Ваш город или посёлок" value=""/>${ruPlacesDatalist(meta, 'ru-places-reg')}</div>
          </div>
          <label style="display:flex;gap:10px;align-items:flex-start;font-size:12.5px;line-height:1.45;cursor:pointer">
            <input type="checkbox" name="consent" id="reg-consent" style="margin-top:3px;flex-shrink:0" required/>
            <span>Даю согласие на обработку персональных данных согласно <a href="#" data-open-privacy style="color:var(--primary);text-decoration:underline">Политике конфиденциальности</a> (152-ФЗ).</span>
          </label>
          <button class="btn btn-primary" id="reg-submit-btn" type="submit">Зарегистрироваться</button>
        </form>

        <div class="small muted" style="text-align:center;font-size:11.5px;line-height:1.45;padding-top:4px;border-top:1px solid var(--border)">
          Продолжая вход или регистрацию, вы принимаете <a href="#" data-open-offer style="color:var(--primary)">Оферту</a> и <a href="#" data-open-privacy style="color:var(--primary)">Политику ПДн (152-ФЗ)</a>.
        </div>
      </div>
    </div>`;
  }

  function adminOverviewSection(adminData) {
    const st = (adminData && adminData.stats) || { realRegistrations: 0, savedCabinets: 0, totalUsers: 0, activeAds: 0, totalDeals: 0, byProvider: { phone: 0, yandex: 0, telegram: 0 } };
    const regs = (adminData && adminData.registrations) || [];
    const providerBadge = (p, tgUser) => {
      if (p === 'yandex') return `<span class="pill" style="background:#fc3f1d18;color:#fc3f1d;font-weight:700">Яндекс ID</span>`;
      if (p === 'telegram') return `<span class="pill" style="background:#2aabee1f;color:#229ED9;font-weight:700">Telegram${tgUser ? ' @' + esc(tgUser) : ''}</span>`;
      return `<span class="pill">По номеру</span>`;
    };
    const sellerLabel = (t) => {
      if (t === 'company') return 'Компания / ИП';
      if (t === 'self_employed') return 'Самозанятый (НПД)';
      return 'Частное лицо';
    };
    const fmtTs = (ts) => {
      if (!ts) return '';
      return UI.fmtDate ? UI.fmtDate(ts) : new Date(ts).toLocaleString('ru-RU');
    };
    return `
      <div style="display:flex;flex-direction:column;gap:18px">
        <div class="admin-stats-grid">
          <div class="card card-pad admin-stat-card">
            <div class="small muted">Новых регистраций</div>
            <div class="admin-stat-num">${st.realRegistrations || 0}</div>
          </div>
          <div class="card card-pad admin-stat-card">
            <div class="small muted">Сохранили кабинет</div>
            <div class="admin-stat-num" style="color:var(--primary)">${st.savedCabinets || 0}</div>
          </div>
          <div class="card card-pad admin-stat-card">
            <div class="small muted">Яндекс ID / Telegram</div>
            <div class="admin-stat-num">${(st.byProvider && st.byProvider.yandex) || 0} / ${(st.byProvider && st.byProvider.telegram) || 0}</div>
          </div>
          <div class="card card-pad admin-stat-card">
            <div class="small muted">По номеру (+7)</div>
            <div class="admin-stat-num">${(st.byProvider && st.byProvider.phone) || 0}</div>
          </div>
        </div>

        <div class="card card-pad" style="display:flex;flex-direction:column;gap:12px">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap">
            <div>
              <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
                <div class="card-title" style="margin:0">Регистрации и данные личных кабинетов</div>
                <span class="pill green" style="font-size:11.5px;font-weight:700">● Автообновление активно</span>
              </div>
              <div class="small muted" style="margin-top:2px">Все новые пользователи, зашедшие на сайт, зарегистрировавшиеся и сохранившие данные своего личного кабинета</div>
            </div>
            <button type="button" class="btn btn-sm" id="btn-admin-refresh">↻ Обновить сейчас</button>
          </div>

          ${regs.length === 0 ? `
            <div style="padding:18px 14px;border-radius:12px;background:var(--bg2);text-align:center" class="small muted">
              Пока нет новых клиентских регистраций или сохранённых кабинетов. Зарегистрируйте клиента на странице <a href="/auth" data-link style="color:var(--primary);text-decoration:underline">Вход и регистрация</a> или сохраните профиль в кабинете — данные сразу появятся здесь автоматически.
            </div>
          ` : `
            <div class="admin-regs-list">
              ${regs.map((r) => `
                <div class="admin-reg-item">
                  <div style="display:flex;flex-direction:column;gap:5px;min-width:0;flex:1">
                    <div style="display:flex;align-items:center;gap:7px;flex-wrap:wrap">
                      <a href="/user/${esc(r.id)}" data-link style="font-weight:800;color:var(--text);text-decoration:underline;text-underline-offset:2px">${esc(r.name)}</a>
                      ${providerBadge(r.authProvider, r.telegramUsername)}
                      ${UI.personaInfo ? `<span class="pill" style="font-weight:700">${esc(UI.personaInfo(r).short)}</span>` : ''}
                      ${r.hasSavedCabinet ? '<span class="pill green" style="font-weight:700">✓ Кабинет сохранён</span>' : ''}
                      ${r.isPro ? '<span class="pill gold" style="font-weight:700">PRO</span>' : ''}
                    </div>
                    <div class="small" style="word-break:break-word;line-height:1.45">
                      <b>${esc(r.phone)}</b> · г. ${esc(r.city || '—')} · ${esc(sellerLabel(r.sellerType))}${r.inn ? ` · ИНН <code>${esc(r.inn)}</code>${r.innVerified ? ' ✓' : ''}` : ''}
                    </div>
                    ${r.shopName || r.about ? `
                      <div class="small muted" style="word-break:break-word;line-height:1.4">
                        ${r.shopName ? `Витрина: <b>${esc(r.shopName)}</b>${r.shopHours ? ' (' + esc(r.shopHours) + ')' : ''}${r.about ? ' · ' : ''}` : ''}${r.about ? `О себе: «${esc(r.about)}»` : ''}
                      </div>
                    ` : ''}
                    <div class="small muted" style="word-break:break-word">
                      Объявлений: <b>${r.adsCount || 0}</b> · Избранное: <b>${r.favoritesCount || 0}</b> · Подписок: <b>${r.subsCount || 0}</b> · Сделок: <b>${r.dealsCount || 0}</b>
                    </div>
                  </div>
                  <div class="small muted" style="display:flex;flex-direction:column;align-items:flex-end;gap:2px;flex-shrink:0;font-size:12px">
                    <span>Рег.: ${esc(fmtTs(r.createdAt))}</span>
                    ${r.cabinetSavedAt ? `<span style="color:var(--primary);font-weight:600">Кабинет: ${esc(fmtTs(r.cabinetSavedAt))}</span>` : ''}
                    ${r.lastLoginAt && r.lastLoginAt !== r.createdAt ? `<span>Вход: ${esc(fmtTs(r.lastLoginAt))}</span>` : ''}
                  </div>
                </div>
              `).join('')}
            </div>
          `}
        </div>
      </div>`;
  }

  function loginRequired(text) {
    return `<div class="container"><div class="empty" style="max-width:560px;margin:40px auto">
      <h3 style="margin-bottom:8px">Нужен аккаунт</h3>
      <p style="margin-bottom:16px">${esc(text)}</p>
      <a class="btn btn-primary" href="/auth" data-link>Войти или зарегистрироваться</a>
    </div></div>`;
  }

  // detail — уточнение от сервера/хранилища («Объявление не найдено», «Чат не найден»)
  function notFound(detail) {
    const hint = detail && !/^страница/i.test(detail) ? esc(detail) + '. ' : '';
    return `<div class="container"><div class="empty" style="max-width:560px;margin:40px auto">
      <h3 style="margin-bottom:8px">Страница не найдена</h3>
      <p style="margin-bottom:16px">${hint}Возможно, объявление снято с публикации или ссылка устарела.</p>
      <a class="btn btn-primary" href="/" data-link>На главную</a>
    </div></div>`;
  }

  window.Views = { home, adPage, adForm, chats, chatPanel, deals, favorites, profile, settings, adminOverviewSection, myAds, proPage, auth, notFound, adCard, loginRequired, RU_PLACES, RF_DELIVERY_LABELS, getCategoryTree, subsForCategory, catIcon };
})();
