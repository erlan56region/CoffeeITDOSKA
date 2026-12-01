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
    if (owner.isPro) parts.push('<span class="pro-mini-pill">👑 PRO-Магазин</span>');
    if (owner.sellerType === 'self_employed') {
      parts.push(`<span class="pill green" style="font-size:11px">Самозанятый НПД${owner.innVerified ? ' · ИНН РФ ✓' : ''}</span>`);
    } else if (owner.sellerType === 'company') {
      parts.push(`<span class="pill green" style="font-size:11px">ИП / Юрлицо РФ${owner.innVerified ? ' · ИНН ✓' : ''}</span>`);
    } else if (owner.innVerified) {
      parts.push('<span class="pill green" style="font-size:11px">ИНН РФ проверен ✓</span>');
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
      ? '<span class="promo-badge vip">👑 VIP ×10</span>'
      : tier === 'turbo'
        ? '<span class="promo-badge turbo">⚡ ТУРБО ×5</span>'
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
        <div style="display:flex;align-items:baseline;justify-content:space-between;gap:6px">
          <div class="ad-price">${esc(price(ad.price))}</div>
          ${ad.owner && ad.owner.isPro ? '<span class="pro-mini-pill" title="Проверенный PRO-магазин">👑 PRO</span>' : ''}
        </div>
        <a class="ad-name" href="/ad/${esc(ad.id)}" data-link>${esc(ad.title)}</a>
        <div class="ad-tags">
          ${ad.safeDeal ? '<span class="safe-pill" title="Безопасная сделка через СБП / Карту Мир">🛡️ СБП</span>' : ''}
          ${ad.deals && ad.deals.meeting ? '<span class="tag">Встреча</span>' : ''}
          ${ad.deals && ad.deals.delivery ? '<span class="tag tag-accent">Доставка РФ</span>' : ''}
          ${ad.deals && ad.deals.transfer ? '<span class="tag">Перевозка</span>' : ''}
        </div>
        <div class="ad-meta">
          <span>${esc(ad.city)}${ad.metro ? ' · ' + esc(ad.metro) : ''}</span>
          <span>·</span>
          <span>${esc(timeAgo(ad.createdAt))}</span>
          ${tier ? '<span class="erid-tag" style="margin-left:auto" title="Платное продвижение на площадке (ФЗ-38)">Промо</span>' : ''}
        </div>
      </div>
    </article>`;
  }

  const sidebar = (state) => {
    const meta = state.meta || { categories: [], cities: [] };
    const cat = state.filters.category || '';
    return `
    <aside class="sidebar">
      <div class="card card-pad">
        <div class="card-title">Категории</div>
        <div>
          <a class="side-link ${cat ? '' : 'active'}" href="/" data-link>Все объявления <span class="muted small">${compact(meta.stats ? meta.stats.ads : '')}</span></a>
          ${meta.categories.map((c) => `
            <a class="side-link ${cat === c ? 'active' : ''}" href="/?category=${encodeURIComponent(c)}" data-link>${esc(c)}</a>`).join('')}
        </div>
      </div>
      <div class="card card-pad" style="background:linear-gradient(145deg,color-mix(in srgb,var(--primary) 11%,var(--card)),var(--card));border-color:color-mix(in srgb,var(--primary) 32%,var(--border))">
        <div style="display:flex;align-items:center;gap:6px;font-weight:800;font-size:15px;margin-bottom:6px">
          <span class="pro-crown">👑</span><span>PRO-Магазин для бизнеса</span>
        </div>
        <p class="small muted" style="margin-bottom:12px">Безлимит объявлений, витрина компании, проверка ИНН ФНС РФ и автоподнятие за <b>1 490 ₽/мес</b> без комиссии с продаж.</p>
        <a class="btn btn-primary btn-sm" href="/pro" data-link style="width:100%">Открыть витрину →</a>
      </div>
      <div class="card card-pad">
        <div class="card-title">Стандарт безопасности РФ</div>
        <p class="small muted" style="margin-bottom:10px">Расчёты через СБП (НСПК) и карты «Мир», доставка СДЭК, Яндекс и Почтой России, чек 54-ФЗ / НПД.</p>
        <a class="btn btn-sm" href="/new" data-link style="width:100%">+ Подать объявление</a>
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
            <div class="hero-badge"><span class="live-dot"></span>РФ Классифайд 2026 · СБП &amp; МИР · 0% комиссии продавцам</div>
            <h1>Покупайте и продавайте<br/><span class="hero-grad-text">по всей России</span> на CoffeeIT</h1>
            <p>Безопасные расчёты через СБП НСПК и карты «Мир», доставка СДЭК, Яндекс и Почтой России, умный AI-помощник и PRO-витрины с проверкой ИНН ФНС.</p>
            <div class="hero-actions">
              <a class="btn btn-primary" href="/new" data-link>+ Подать объявление</a>
              <button type="button" class="btn btn-ai-soft" data-open-ai><span class="ai-spark">✦</span> Подобрать с AI</button>
              <a class="btn" href="/pro" data-link><span class="pro-crown">👑</span> PRO-Магазин</a>
              <button type="button" class="btn btn-ghost" data-open-designs>🎨 13 тем</button>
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
        <a class="cat-pill ${!f.category ? 'active' : ''}" href="/" data-link><span>✨</span><b>Все</b></a>
        ${(state.meta && state.meta.categories ? state.meta.categories : []).map((c) => {
          const ico = { 'Электроника':'📱','Транспорт':'🚗','Недвижимость':'🏠','Для дома и дачи':'🛋️','Личные вещи':'🧥','Хобби и отдых':'🎸','Детские товары':'🍼','Работа':'💼','Услуги':'🛠️','Животные':'🐾' }[c] || '📦';
          return `<a class="cat-pill ${f.category === c ? 'active' : ''}" href="/?category=${encodeURIComponent(c)}" data-link><span>${ico}</span><b>${esc(c)}</b></a>`;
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
              <div class="view-switch" role="group" aria-label="Режим отображения">
                <button type="button" class="${state.viewMode === 'map' ? '' : 'active'}" data-view-mode="grid">Плиткой</button>
                <button type="button" class="${state.viewMode === 'map' ? 'active' : ''}" data-view-mode="map">🗺️ На карте РФ</button>
              </div>
              <select class="chip" id="sort-select" style="height:34px">
                <option value="new" ${f.sort === 'new' ? 'selected' : ''}>Сначала новые и VIP</option>
                <option value="price-asc" ${f.sort === 'price-asc' ? 'selected' : ''}>Дешевле</option>
                <option value="price-desc" ${f.sort === 'price-desc' ? 'selected' : ''}>Дороже</option>
                <option value="views" ${f.sort === 'views' ? 'selected' : ''}>Популярные</option>
              </select>
            </div>
          </div>

          ${state.viewMode === 'map' ? rfMapSection(state) : ''}

          <form class="card card-pad" id="filter-form" style="margin-bottom:18px;display:flex;gap:10px;flex-wrap:wrap;align-items:flex-end">
            <div class="field" style="flex:1;min-width:150px">${label('Город РФ', 'filter-city')}
              <select class="select" name="city" id="filter-city">
                <option value="">Вся Россия</option>
                ${meta.cities.map(c => `<option ${f.city === c ? 'selected' : ''}>${esc(c)}</option>`).join('')}
              </select>
            </div>
            <div class="field" style="width:120px">${label('Цена от, ₽', 'filter-min')}<input class="input" name="min" id="filter-min" type="number" min="0" value="${esc(f.min || '')}" placeholder="0"/></div>
            <div class="field" style="width:120px">${label('Цена до, ₽', 'filter-max')}<input class="input" name="max" id="filter-max" type="number" min="0" value="${esc(f.max || '')}" placeholder="∞"/></div>
            <div class="field" style="min-width:150px">${label('Получение', 'filter-deal')}
              <select class="select" name="deal" id="filter-deal">
                <option value="">Любое</option>
                <option value="meeting" ${f.deal === 'meeting' ? 'selected' : ''}>Личная встреча</option>
                <option value="delivery" ${f.deal === 'delivery' ? 'selected' : ''}>Доставка по РФ</option>
                <option value="transfer" ${f.deal === 'transfer' ? 'selected' : ''}>Перевозка</option>
              </select>
            </div>
            <button class="btn btn-primary" type="submit">Показать</button>
            ${(f.city || f.min || f.max || f.deal || f.category) ? '<a class="btn btn-ghost" href="/" data-link>Сбросить</a>' : ''}
          </form>

          ${state.loading ? skeletonGrid() : (items.length ? `
            <div class="grid">${items.map((a, idx) => adCard(a, { index: idx })).join('')}</div>
            ${state.total > items.length ? `<div style="text-align:center;margin-top:22px"><button class="btn" id="more-btn">Показать ещё ${Math.min(24, state.total - items.length)}</button></div>` : ''}
          ` : `<div class="empty"><h3 style="margin-bottom:6px">Ничего не нашлось</h3><p>Попробуйте изменить фильтры или <a href="/new" data-link style="color:var(--primary)">разместите своё объявление</a>.</p></div>`)}
        </section>
      </div>
    </div>`;
  }

  function cat(f) {
    return f.category ? esc(f.category) : 'Свежие объявления';
  }
  function dealLabel(d) {
    return { meeting: 'личная встреча', delivery: 'доставка', transfer: 'перевозка' }[d] || d;
  }
  function skeletonGrid() {
    return `<div class="grid">${Array.from({ length: 6 }).map(() => socketCard()).join('')}</div>`;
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
      <div class="muted small" style="margin-bottom:14px">
        <a href="/" data-link>Главная</a> / <a href="/?category=${encodeURIComponent(ad.category)}" data-link>${esc(ad.category)}</a> / ${esc(ad.title)}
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
            <div class="price-big">${esc(price(ad.price))}</div>

            <dl class="specs">
              <div class="spec"><dt>Категория</dt><dd>${esc(ad.category)}</dd></div>
              <div class="spec"><dt>Состояние</dt><dd>${esc(ad.condition)}</dd></div>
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
                <div class="small muted">${owner.rating ? '★ ' + owner.rating + ' · ' + owner.reviews + ' отзывов' : 'Новый продавец'} · ${esc(owner.city || '')}</div>
              </div>
            </div>
            <div style="display:flex;flex-direction:column;gap:8px;margin-top:14px">
              ${ad.status === 'active' ? (() => {
                const curTier = getAdPromoTier(ad);
                return curTier
                  ? `<div style="padding:10px 12px;border-radius:12px;background:rgba(245,158,11,.14);border:1px solid rgba(245,158,11,.35);color:#b45309;font-weight:700;font-size:13.5px;text-align:center">${curTier === 'vip' ? '👑 VIP Максимум ×10 активен' : curTier === 'turbo' ? '⚡ Турбо ×5 активно' : '★ Объявление в ТОПе просмотров'}</div>`
                  : `<button type="button" class="btn" data-open-promo data-promo-ad-id="${esc(ad.id)}" data-promo-ad-title="${esc(ad.title)}" style="background:linear-gradient(135deg,#f59e0b,#db2777);color:#fff;border:none;font-weight:700">⚡ Ускорить продажу ×5–×10 (от 100 ₽)</button>`;
              })() : ''}
              ${isMine ? `
                ${ad.status === 'active' ? `<a class="btn btn-primary" href="/edit/${esc(ad.id)}" data-link>Редактировать</a>` : ''}
                <a class="btn" href="/chats" data-link>Сообщения по объявлению</a>
                <button type="button" class="btn" data-share-ad="${esc(ad.id)}" data-share-title="${esc(ad.title)}" data-share-price="${esc(ad.price)}">📤 Поделиться в Telegram / VK</button>
                ${ad.status === 'active'
                  ? `<button class="btn btn-danger" data-delete-ad="${esc(ad.id)}">${icons.trash} Снять с публикации</button>`
                  : ad.status === 'archived'
                    ? `<button class="btn btn-primary" data-restore-ad="${esc(ad.id)}">${icons.check} Вернуть в публикацию</button>`
                    : ''}
              ` : `
                ${ad.status === 'active' && (ad.safeDeal || (ad.deals && ad.deals.delivery)) && ad.price > 0 ? `
                  <button type="button" class="btn" data-safe-buy="${esc(ad.id)}" style="background:linear-gradient(135deg,#16a34a,#059669);color:#fff;border:none;font-weight:700">🛡️ Купить с доставкой (СБП / Мир)</button>
                ` : ''}
                <button class="btn btn-primary" data-start-chat="${esc(ad.id)}">${icons.chat} Написать продавцу</button>
                ${ad.status === 'active' && ad.allowOffer !== false && ad.price > 0 ? `
                  <button type="button" class="btn" data-offer-price="${esc(ad.id)}" style="font-weight:700">💰 Предложить свою цену</button>
                ` : ''}
                <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">
                  <button class="btn" data-fav="${esc(ad.id)}">${icons.heart} ${ad.favorite ? 'В избранном' : 'Избранное'}</button>
                  <button type="button" class="btn" data-share-ad="${esc(ad.id)}" data-share-title="${esc(ad.title)}" data-share-price="${esc(ad.price)}">📤 Поделиться</button>
                </div>
                <button type="button" class="btn btn-ai-soft" data-ai-analyze="${esc(ad.id)}"><span class="ai-spark">✦</span> Оценка цены и рисков от AI</button>
                <a class="btn" href="/user/${esc(owner.id)}" data-link>${owner.isPro ? '👑 Открыть витрину магазина' : 'Профиль продавца'}</a>
                <button class="btn btn-ghost" data-show-phone="${esc(owner.phone || '')}">Показать телефон РФ</button>
              `}
            </div>
            <p class="small muted" style="margin-top:12px">Для защиты средств используйте «Безопасную сделку CoffeeIT» через СБП НСПК — продавец получит оплату только после вашей проверки товара.</p>
          </div>

          <div class="card card-pad">
            <div class="card-title">Гарантии и стандарты РФ</div>
            <div class="deal-options">
              <div class="deal-option"><span class="ic">⚡</span><div><b>СБП и карты «Мир»</b><div class="small muted">Мгновенное резервирование без скрытых комиссий иностранных систем.</div></div></div>
              <div class="deal-option"><span class="ic">🧾</span><div><b>Прозрачность по 54-ФЗ / НПД</b><div class="small muted">Продавцы со значком ИНН РФ проверены по контрольному разряду ФНС.</div></div></div>
            </div>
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
        <div class="card card-pad" style="background:linear-gradient(135deg,color-mix(in srgb,var(--primary) 10%,var(--card)),color-mix(in srgb,#8b5cf6 7%,var(--card)));border-color:color-mix(in srgb,var(--primary) 34%,var(--border))">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;margin-bottom:8px">
            <div style="font-weight:800;font-size:15px"><span class="ai-spark">✦</span> Быстрый перенос объявления из текста за 3 секунды</div>
            <button type="button" class="btn btn-sm" id="ai-import-sample">Подставить пример</button>
          </div>
          <p class="small muted" style="margin-bottom:10px">Скопируйте текст вашего объявления с любой старой доски или из Telegram — AI сам заполнит заголовок, цену в ₽, категорию, город РФ и состояние.</p>
          <div style="display:flex;gap:8px;flex-wrap:wrap">
            <input class="input" id="ai-raw-import" placeholder="Например: Продаю MacBook Air M2 256 ГБ в Казани, состояние отличное, полный комплект, 79 000 руб..." style="flex:1;min-width:220px"/>
            <button type="button" class="btn btn-primary" id="ai-run-import">⚡ Распознать</button>
          </div>
        </div>` : ''}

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
                ${meta.categories.map(c => `<option ${v.category === c ? 'selected' : ''}>${esc(c)}</option>`).join('')}
              </select>
            </div>
            <div class="field">
              <label for="f-price">Цена, ₽ *</label>
              <input class="input" id="f-price" name="price" type="number" min="0" step="1" required placeholder="0" value="${v.price != null ? esc(v.price) : ''}"/>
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
            <label for="f-condition">Состояние</label>
            <select class="select" id="f-condition" name="condition">
              ${['Новое', 'Отличное', 'Хорошее', 'Б/у', 'Требует ремонта'].map(x => `<option ${v.condition === x ? 'selected' : ''}>${x}</option>`).join('')}
            </select>
          </div>
          <div class="field">
            <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap">
              <label for="f-description">Описание</label>
              <div style="display:flex;gap:6px;flex-wrap:wrap">
                <button type="button" class="btn btn-sm btn-ai-soft" id="ai-gen-desc" style="height:28px;font-size:12px;padding:0 10px"><span class="ai-spark">✦</span> Сгенерировать описание</button>
                <button type="button" class="btn btn-sm" id="ai-est-price" style="height:28px;font-size:12px;padding:0 10px">📊 Оценить рыночную цену</button>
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
            <div style="display:flex;gap:8px;flex-wrap:wrap;padding:4px 4px 6px 32px">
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

        <div class="card card-pad">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;margin-bottom:12px">
            <div class="card-title" style="margin:0">Выберите скорость продажи (оплата через СБП / «Мир»)</div>
            <span class="small muted">Чек 54-ФЗ / НПД автоматически</span>
          </div>
          <input type="hidden" id="f-promo-tier" name="promoTier" value="${esc(v.promoTier || '')}"/>
          <div class="tariff-grid" id="form-tariff-grid">
            <button type="button" class="tariff-card ${!v.promoTier ? 'active' : ''}" data-pick-tier="">
              <div style="font-weight:800;font-size:14.5px">Обычное размещение</div>
              <div style="font-size:20px;font-weight:900;color:var(--muted)">0 ₽</div>
              <div class="small muted">Стандартный показ в общей ленте и поиске по городу.</div>
            </button>
            <button type="button" class="tariff-card ${v.promoTier === 'start' ? 'active' : ''}" data-pick-tier="start">
              <div style="font-weight:800;font-size:14.5px">★ Старт ТОП (3 дня)</div>
              <div style="font-size:20px;font-weight:900;color:var(--primary)">100 ₽</div>
              <div class="small muted">Значок «★ ТОП» и поднятие выше обычных объявлений.</div>
            </button>
            <button type="button" class="tariff-card ${v.promoTier === 'turbo' ? 'active' : ''}" data-pick-tier="turbo">
              <span class="tariff-hit">ХИТ ×5</span>
              <div style="font-weight:800;font-size:14.5px">⚡ Турбо ×5 (7 дней)</div>
              <div style="font-size:20px;font-weight:900;color:var(--primary)">249 ₽</div>
              <div class="small muted">Золотая рамка, показ в Сторис и до 5 раз больше звонков.</div>
            </button>
          </div>
          <div style="margin-top:10px">
            <button type="button" class="tariff-card ${v.promoTier === 'vip' ? 'active' : ''}" data-pick-tier="vip" style="width:100%;flex-direction:row;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:12px">
              <div>
                <div style="font-weight:800;font-size:15px">👑 VIP Максимум ×10 (14 дней) + Витрина</div>
                <div class="small muted">Закреп №1 в категории, VIP-корона, автоподнятие каждый день и анонс в Telegram.</div>
              </div>
              <div style="font-size:22px;font-weight:900;color:#7c3aed">490 ₽</div>
            </button>
          </div>
          <div id="f-promote-methods" style="display:${v.promoTier ? 'flex' : 'none'};flex-direction:column;gap:8px;margin-top:12px;padding:12px;border-radius:12px;background:var(--bg2)">
            <div class="small muted">Способ оплаты в рублях РФ:</div>
            <div style="display:flex;gap:14px;flex-wrap:wrap">
              <label style="display:inline-flex;align-items:center;gap:6px;cursor:pointer;font-size:13.5px;font-weight:600">
                <input type="radio" name="promoMethod" value="sbp" checked/> ⚡ СБП НСПК (QR / приложение банка)
              </label>
              <label style="display:inline-flex;align-items:center;gap:6px;cursor:pointer;font-size:13.5px;font-weight:600">
                <input type="radio" name="promoMethod" value="card"/> 💳 Карта «Мир» / СберPay / Т-Pay
              </label>
            </div>
          </div>
        </div>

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
      <div class="page-head"><div class="page-title">Сообщения</div></div>
      <div class="chat-wrap">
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
        ${ad && ad.photos[0] ? `<img src="${esc(ad.photos[0])}" style="width:44px;height:44px;border-radius:10px;object-fit:cover" alt=""/>` : ''}
        <div style="min-width:0;flex:1">
          <div style="font-weight:700">${esc(chat.peer ? chat.peer.name : '')}</div>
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

  /* ---------------- избранное ---------------- */
  function favorites(state) {
    if (!state.me) return loginRequired('Войдите, чтобы сохранять объявления в избранное.');
    const items = state.favorites || [];
    return `
    <div class="container">
      <div class="page-head"><div><div class="page-title">Избранное</div><div class="muted small">${items.length} объявлений</div></div></div>
      ${items.length ? `<div class="grid">${items.map(a => adCard(a)).join('')}</div>`
        : `<div class="empty">Здесь пока пусто. Нажмите ♡ на объявлении, чтобы сохранить его.</div>`}
    </div>`;
  }

  /* ---------------- профиль и витрина PRO-магазина ---------------- */
  function profile(state) {
    const u = state.profile;
    if (!u) return notFound();
    const isMe = state.me && state.me.id === u.id;
    const isProShop = !!(u.isPro || u.shopName);
    return `
    <div class="container">
      ${isProShop ? `
        <div class="pro-shop-hero">
          <div style="display:flex;gap:16px;align-items:center;flex-wrap:wrap">
            <div class="avatar lg" style="background:rgba(255,255,255,.16);color:#fff;border:2px solid rgba(251,191,36,.65)">${esc(initials(u.shopName || u.name))}</div>
            <div style="flex:1;min-width:220px">
              <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:4px">
                <span class="pill" style="background:linear-gradient(135deg,#f59e0b,#db2777);color:#fff;font-weight:800">👑 Официальная PRO-Витрина</span>
                ${u.innVerified ? `<span class="pill" style="background:rgba(22,163,74,.28);color:#86efac;border:1px solid rgba(134,239,172,.35)">✓ ИНН ФНС РФ подтверждён${u.inn ? ' (' + esc(u.inn) + ')' : ''}</span>` : ''}
                ${u.sellerType === 'self_employed' ? '<span class="pill" style="background:rgba(255,255,255,.14);color:#fff">Самозанятый (НПД · 54-ФЗ)</span>' : u.sellerType === 'company' ? '<span class="pill" style="background:rgba(255,255,255,.14);color:#fff">ИП / Юрлицо РФ</span>' : ''}
              </div>
              <div style="font-size:24px;font-weight:900;line-height:1.2">${esc(u.shopName || u.name)}</div>
              <div class="small muted" style="margin-top:4px">
                📍 ${esc(u.city || 'Россия')}${u.shopHours ? ' · 🕒 ' + esc(u.shopHours) : ''} · ${u.rating ? '★ ' + u.rating + ' (' + u.reviews + ' отзывов)' : 'Проверенный продавец'}
              </div>
            </div>
            <div style="display:flex;gap:8px;flex-wrap:wrap">
              ${isMe ? `<a class="btn btn-sm" href="/me" data-link style="background:#fff;color:#111;border:none">Управление витриной</a>` : (state.me ? `<button class="btn btn-sm" data-review="${esc(u.id)}" style="background:#fff;color:#111;border:none">★ Оставить отзыв</button>` : '')}
            </div>
          </div>
          ${u.about ? `<p style="margin-top:14px;font-size:14px;line-height:1.5;opacity:.92;max-width:780px">${esc(u.about)}</p>` : ''}
        </div>
      ` : `
        <div class="card card-pad" style="display:flex;gap:16px;align-items:center;flex-wrap:wrap">
          <div class="avatar lg">${esc(initials(u.name))}</div>
          <div style="flex:1;min-width:200px">
            <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
              <span style="font-size:22px;font-weight:800">${esc(u.name)}</span>
              ${u.verified ? '<span class="pill green">Телефон подтверждён</span>' : ''}
              ${sellerStatusBadge(u)}
            </div>
            <div class="small muted">${esc(u.city || '')} · на сайте с ${new Date(u.createdAt).toLocaleDateString('ru-RU', { month: 'long', year: 'numeric' })}</div>
            <div class="small">${u.rating ? '★ ' + u.rating + ' · ' + u.reviews + ' отзывов' : 'Пока нет отзывов'}</div>
          </div>
          ${isMe ? `<div style="display:flex;gap:8px;flex-wrap:wrap"><a class="btn btn-primary btn-sm" href="/pro" data-link>👑 Открыть PRO-Витрину</a><a class="btn btn-sm" href="/me" data-link>Настройки</a></div>` : (state.me ? `<button class="btn" data-review="${esc(u.id)}">Оставить отзыв</button>` : '')}
        </div>
        ${u.about ? `<div class="card card-pad" style="margin-top:14px"><div class="card-title">О продавце</div><p>${esc(u.about)}</p></div>` : ''}
      `}

      <h2 style="margin:24px 0 12px;font-size:20px">Активные предложения продавца (${(state.userAds || []).length})</h2>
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
    if (!u) return loginRequired('Войдите, чтобы изменить профиль.');
    const refCode = 'CIT-' + String(u.id || 'USER').replace(/[^A-Za-z0-9]/g, '').toUpperCase().slice(-5);
    return `
    <div class="container">
      <div class="page-head">
        <div>
          <div class="page-title">Личный кабинет и статус продавца РФ</div>
          <div class="muted small">Управление профилем, верификацией ИНН ФНС РФ, PRO-витриной и бонусным счётом</div>
        </div>
        <a class="btn btn-primary btn-sm" href="/pro" data-link><span class="pro-crown">👑</span> PRO-Магазин</a>
      </div>

      <form class="form" id="profile-form">
        <div class="card card-pad" style="display:flex;flex-direction:column;gap:14px">
          <div class="card-title" style="margin:0">Основные данные</div>
          <div class="field">${label('Имя или название профиля', 'p-name')}<input class="input" name="name" id="p-name" value="${esc(u.name)}" required/></div>
          <div class="row">
            <div class="field">${label('Телефон РФ (+7)', 'p-phone')}<input class="input" name="phone" id="p-phone" value="${esc(u.phone)}" required/></div>
            <div class="field">${label('Город, посёлок или село РФ', 'p-city')}<input class="input" name="city" id="p-city" list="ru-places-profile" placeholder="Город, посёлок или село" value="${esc(u.city || '')}"/>${ruPlacesDatalist(null, 'ru-places-profile')}</div>
          </div>
          <div class="field">${label('О себе / условия доставки и гарантии', 'p-about')}<textarea class="textarea" name="about" id="p-about" maxlength="500">${esc(u.about || '')}</textarea></div>
        </div>

        <div class="card card-pad" style="display:flex;flex-direction:column;gap:14px">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap">
            <div class="card-title" style="margin:0">🇷🇺 Правовой статус продавца в РФ и витрина</div>
            ${u.innVerified ? '<span class="pill green">✓ ИНН проверен по алгоритму ФНС РФ</span>' : '<span class="pill">Повышает доверие покупателей в 2,4 раза</span>'}
          </div>
          <div class="row">
            <div class="field">
              <label for="p-seller-type">Статус продавца</label>
              <select class="select" name="sellerType" id="p-seller-type">
                <option value="private" ${(!u.sellerType || u.sellerType === 'private') ? 'selected' : ''}>Частное лицо (продажа личных вещей)</option>
                <option value="self_employed" ${u.sellerType === 'self_employed' ? 'selected' : ''}>Самозанятый (плательщик НПД ФНС РФ)</option>
                <option value="company" ${u.sellerType === 'company' ? 'selected' : ''}>ИП / ООО (Юридическое лицо РФ)</option>
              </select>
            </div>
            <div class="field">
              <label for="p-inn">ИНН РФ (10 или 12 цифр)</label>
              <div style="display:flex;gap:8px">
                <input class="input" name="inn" id="p-inn" inputmode="numeric" maxlength="12" placeholder="Например: 500100732259" value="${esc(u.inn || '')}"/>
                <button type="button" class="btn btn-sm" id="btn-verify-inn" style="height:42px;flex-shrink:0">Проверить ИНН</button>
              </div>
            </div>
          </div>
          <div class="row">
            <div class="field">${label('Название PRO-Магазина (для витрины)', 'p-shop-name')}<input class="input" name="shopName" id="p-shop-name" placeholder="Например: Apple Store МСК / Мастерская Уюта" value="${esc(u.shopName || '')}"/></div>
            <div class="field">${label('Часы работы / приёма заказов', 'p-shop-hours')}<input class="input" name="shopHours" id="p-shop-hours" placeholder="Ежедневно 10:00–21:00" value="${esc(u.shopHours || '')}"/></div>
          </div>
        </div>

        <div class="actions"><button class="btn btn-primary" type="submit">Сохранить профиль</button>
          <a class="btn" href="/user/${esc(u.id)}" data-link>${u.isPro || u.shopName ? '👑 Открыть мою витрину' : 'Мой публичный профиль'}</a>
          <a class="btn" href="/my" data-link>Мои объявления</a>
        </div>
      </form>

      <div class="card card-pad" style="margin-top:18px;max-width:760px">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;margin-bottom:10px">
          <div>
            <div class="card-title" style="margin:0">🎁 Бонусный счёт и Реферальная программа</div>
            <div class="small muted">Пригласите продавца по коду — оба получите по <b>250 бонусных ₽</b> на Турбо-продвижение</div>
          </div>
          <span class="pill green" id="me-bonus-pill" style="font-size:13.5px;font-weight:800">Баланс: 250 бонусных ₽</span>
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;padding:12px;border-radius:12px;background:var(--bg2);border:1px solid var(--border)">
          <code style="font-size:15px;font-weight:800" id="me-ref-code">${esc(refCode)}</code>
          <span class="small muted" style="flex:1;min-width:160px">Ваш персональный промокод для друзей и Telegram-каналов</span>
          <button type="button" class="btn btn-sm btn-primary" id="btn-copy-ref" data-ref-code="${esc(refCode)}">Скопировать ссылку</button>
        </div>
      </div>

      <div class="card card-pad" style="margin-top:18px;max-width:760px">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;margin-bottom:12px">
          <div class="card-title" style="margin:0">Активные пакеты продвижения и PRO</div>
          <button type="button" class="btn btn-sm" data-open-promo style="background:linear-gradient(135deg,#f59e0b,#db2777);color:#fff;border:none;font-weight:700">⚡ Подключить Турбо / VIP</button>
        </div>
        <div id="me-promos-list" style="display:flex;flex-direction:column;gap:8px"></div>
      </div>
    </div>`;
  }

  /* ---------------- страница CoffeeIT Бизнес & PRO-Магазины (/pro) ---------------- */
  function proPage(state) {
    const me = state.me;
    const isPro = !!(me && me.isPro);
    return `
    <div class="container">
      <div class="pro-shop-hero">
        <div style="max-width:760px;display:flex;flex-direction:column;gap:12px">
          <div style="display:flex;gap:8px;flex-wrap:wrap">
            <span class="pill" style="background:rgba(255,255,255,.16);color:#fff">🇷🇺 Для самозанятых, ИП, магазинов и частных мастеров РФ</span>
            <span class="pill" style="background:rgba(22,163,74,.32);color:#bbf7d0">0% комиссии с продаж</span>
          </div>
          <h1 style="font-size:32px;line-height:1.15;font-weight:900">Откройте PRO-Магазин на CoffeeIT и продавайте без переплат за клики</h1>
          <p style="font-size:15.5px;opacity:.92">На старых классифайдах продавцы тратят по 15 000 – 50 000 ₽ в месяц только за показы. В CoffeeIT вы получаете собственную брендированную витрину, безлимит объявлений, проверку ИНН ФНС РФ и СБП-сделки за фиксированные <b>1 490 ₽ в месяц</b>.</p>
          <div style="display:flex;gap:10px;flex-wrap:wrap;margin-top:4px">
            ${isPro
              ? `<a class="btn" href="/user/${esc(me.id)}" data-link style="background:#22c55e;color:#fff;border:none;font-weight:800">✓ Ваша PRO-Витрина активна — открыть</a>`
              : `<button type="button" class="btn" data-activate-pro style="background:linear-gradient(135deg,#f59e0b,#db2777);color:#fff;border:none;font-weight:800;padding:0 22px">👑 Подключить PRO-Магазин — 1 490 ₽ / мес</button>`}
            <a class="btn" href="/new" data-link style="background:rgba(255,255,255,.14);color:#fff;border-color:rgba(255,255,255,.25)">+ Выложить товар бесплатно</a>
          </div>
        </div>
      </div>

      <div style="display:grid;grid-template-columns:1.15fr 1fr;gap:20px;margin-bottom:24px" class="auth-grid">
        <div class="card card-pad" style="display:flex;flex-direction:column;gap:14px">
          <div class="card-title" style="font-size:18px;margin:0">📊 Калькулятор выгоды продавца в РФ</div>
          <p class="small muted">Посчитайте, сколько вы экономите и зарабатываете на CoffeeIT по сравнению с платой за каждый просмотр и комиссией 7–11%:</p>
          <div class="field">
            <div style="display:flex;justify-content:space-between">
              <label for="calc-deals">Продаж в месяц</label>
              <b id="calc-deals-val" style="color:var(--primary)">25 сделок</b>
            </div>
            <input type="range" id="calc-deals" min="5" max="150" step="5" value="25" style="accent-color:var(--primary)"/>
          </div>
          <div class="field">
            <div style="display:flex;justify-content:space-between">
              <label for="calc-check">Средний чек товара / услуги</label>
              <b id="calc-check-val" style="color:var(--primary)">18 000 ₽</b>
            </div>
            <input type="range" id="calc-check" min="2000" max="100000" step="2000" value="18000" style="accent-color:var(--primary)"/>
          </div>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;padding:14px;border-radius:14px;background:var(--bg2);border:1px solid var(--border)">
            <div>
              <div class="small muted">Ваш оборот за год</div>
              <div id="calc-year-turn" style="font-size:20px;font-weight:900">5 400 000 ₽</div>
            </div>
            <div>
              <div class="small muted">Экономия на комиссиях за год</div>
              <div id="calc-year-save" style="font-size:20px;font-weight:900;color:#16a34a">+360 120 ₽</div>
            </div>
          </div>
        </div>

        <div class="card card-pad" style="display:flex;flex-direction:column;gap:12px">
          <div class="card-title" style="font-size:18px;margin:0">Что входит в PRO-Магазин (1 490 ₽/мес)</div>
          <div class="deal-options">
            <div class="deal-option"><span class="ic">👑</span><div><b>Брендированная витрина магазина</b><div class="small muted">Обложка, график работы, прямой каталог ваших товаров и бейдж PRO.</div></div></div>
            <div class="deal-option"><span class="ic">🇷🇺</span><div><b>Верификация ИНН ФНС РФ (НПД / ИП / ООО)</b><div class="small muted">Официальный зелёный значок проверенного налогоплательщика РФ.</div></div></div>
            <div class="deal-option"><span class="ic">⚡</span><div><b>Ежедневное автоподнятие и СБП-сделки</b><div class="small muted">Ваши товары всегда выше в поиске + доставка СДЭК, Яндекс и Почтой РФ.</div></div></div>
          </div>
        </div>
      </div>

      <h2 style="font-size:21px;margin:8px 0 14px">Разовые пакеты ускорения продаж (СБП НСПК / Карта «Мир»)</h2>
      <div class="tariff-grid" style="margin-bottom:20px">
        <div class="card card-pad" style="display:flex;flex-direction:column;gap:10px">
          <span class="pill gold" style="align-self:flex-start">★ Старт · 3 дня</span>
          <div style="font-size:26px;font-weight:900">100 ₽</div>
          <p class="small muted" style="flex:1">Поднятие объявления в верх ленты и золотой значок «★ ТОП» на 3 дня.</p>
          <button type="button" class="btn btn-sm" data-open-promo data-promo-tier="start">Выбрать Старт — 100 ₽</button>
        </div>
        <div class="card card-pad" style="display:flex;flex-direction:column;gap:10px;border-color:var(--primary)">
          <span class="pill" style="align-self:flex-start;background:linear-gradient(135deg,#f97316,#db2777);color:#fff">⚡ ХИТ ПРОДАЖ · 7 дней</span>
          <div style="font-size:26px;font-weight:900;color:var(--primary)">249 ₽</div>
          <p class="small muted" style="flex:1">Турбо ×5 просмотров, выделенная рамка карточки и попадание в блок «Живые Сторис».</p>
          <button type="button" class="btn btn-primary btn-sm" data-open-promo data-promo-tier="turbo">Подключить Турбо — 249 ₽</button>
        </div>
        <div class="card card-pad" style="display:flex;flex-direction:column;gap:10px;border-color:rgba(124,58,237,.5)">
          <span class="pill" style="align-self:flex-start;background:linear-gradient(135deg,#7c3aed,#c026d3);color:#fff">👑 VIP Максимум · 14 дней</span>
          <div style="font-size:26px;font-weight:900;color:#7c3aed">490 ₽</div>
          <p class="small muted" style="flex:1">Приоритет №1 в поиске и категории, корона VIP ×10, ежедневное автоподнятие + анонс.</p>
          <button type="button" class="btn btn-sm" data-open-promo data-promo-tier="vip" style="border-color:#7c3aed;color:#7c3aed;font-weight:700">Подключить VIP — 490 ₽</button>
        </div>
      </div>
    </div>`;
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

  /* ---------------- вход / регистрация ---------------- */
  function auth(state) {
    const meta = state.meta || {};
    const demo = meta.demo || { phone: '+79990000001', password: 'demo1234' };
    return `
    <div class="container" style="max-width:940px">
      <div class="page-head"><div>
        <div class="page-title">Вход и регистрация в CoffeeIT</div>
        <div class="muted small">Быстрый вход через Яндекс ID / VK ID или регистрация по телефону с соблюдением 152-ФЗ.</div>
      </div></div>

      <div class="card card-pad" style="margin-bottom:18px">
        <div class="card-title" style="margin-bottom:6px">Быстрая регистрация и вход</div>
        <p class="small muted" style="margin-bottom:14px">Запрашиваем только минимальные данные: имя, контакт и аватар. Перед созданием аккаунта вы подтверждаете согласие на обработку ПДн (ст. 9 152-ФЗ).</p>
        <div style="display:flex;gap:12px;flex-wrap:wrap">
          <button type="button" class="btn" data-oauth="yandex" style="background:#000;color:#fff;border-color:#000;flex:1;min-width:220px;justify-content:center;gap:10px;padding:12px 16px">
            <span style="display:inline-flex;align-items:center;justify-content:center;width:22px;height:22px;border-radius:50%;background:#fc3f1d;color:#fff;font-weight:800;font-size:13px">Я</span>
            <span>Войти с Яндекс ID</span>
          </button>
          <button type="button" class="btn" data-oauth="vk" style="background:#0077ff;color:#fff;border-color:#0077ff;flex:1;min-width:220px;justify-content:center;gap:10px;padding:12px 16px">
            <span style="display:inline-flex;align-items:center;justify-content:center;width:22px;height:22px;border-radius:6px;background:#fff;color:#0077ff;font-weight:800;font-size:11px">VK</span>
            <span>Войти с VK ID</span>
          </button>
          <button type="button" class="btn" data-tg-auth style="background:#229ED9;color:#fff;border-color:#229ED9;flex:1;min-width:220px;justify-content:center;gap:10px;padding:12px 16px">
            <span style="display:inline-flex;align-items:center;justify-content:center;width:22px;height:22px;border-radius:50%;background:#fff;color:#229ED9;font-weight:800;font-size:12px">✈</span>
            <span>Подтвердить номер через Telegram</span>
          </button>
        </div>
      </div>

      <div style="display:grid;grid-template-columns:1fr 1fr;gap:18px" class="auth-grid">
        <form class="card card-pad" id="login-form" style="display:flex;flex-direction:column;gap:14px">
          <div class="card-title">У меня уже есть аккаунт</div>
          <div class="field">${label('Телефон', 'login-phone')}<input class="input" name="phone" id="login-phone" value="${esc(demo.phone)}" autocomplete="tel"/></div>
          <div class="field">${label('Пароль', 'login-password')}<input class="input" name="password" id="login-password" type="password" value="${esc(demo.password)}" autocomplete="current-password"/></div>
          <button class="btn btn-primary" type="submit">Войти</button>
          <p class="small muted">Демо-аккаунт уже подставлен — просто нажмите «Войти».</p>
        </form>
        <form class="card card-pad" id="register-form" style="display:flex;flex-direction:column;gap:14px">
          <div class="card-title">Я новый пользователь</div>
          <div class="field">${label('Имя', 'reg-name')}<input class="input" name="name" id="reg-name" placeholder="Как к вам обращаться" autocomplete="name" required/></div>
          <div class="field">${label('Телефон', 'reg-phone')}<input class="input" name="phone" id="reg-phone" placeholder="+7 999 000-00-00" autocomplete="tel" required/></div>
          <div class="row">
            <div class="field">${label('Пароль', 'reg-password')}<input class="input" name="password" id="reg-password" type="password" placeholder="минимум 6 символов" autocomplete="new-password" required/></div>
            <div class="field">${label('Город или посёлок', 'reg-city')}<input class="input" name="city" id="reg-city" list="ru-places-reg" placeholder="Город, посёлок или село" value="Москва"/>${ruPlacesDatalist(meta, 'ru-places-reg')}</div>
          </div>
          <div class="field">${label('Цель использования (опционально)', 'reg-goal')}
            <select class="select" name="goal" id="reg-goal">
              <option value="">Не указывать</option>
              <option value="buy">Покупать товары</option>
              <option value="sell">Продавать и размещать объявления</option>
              <option value="both">Покупать и продавать</option>
            </select>
          </div>
          <label style="display:flex;gap:10px;align-items:flex-start;font-size:13px;line-height:1.45;cursor:pointer">
            <input type="checkbox" name="consent" id="reg-consent" style="margin-top:3px;flex-shrink:0" required/>
            <span>Я даю согласие на обработку моих персональных данных в соответствии с <a href="#" data-open-privacy style="color:var(--primary);text-decoration:underline">Политикой конфиденциальности CoffeeIT</a> (152-ФЗ).</span>
          </label>
          <button class="btn btn-primary" type="submit">Создать аккаунт</button>
        </form>
      </div>
      <style>@media(max-width:780px){.auth-grid{grid-template-columns:1fr !important}}</style>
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

  window.Views = { home, adPage, adForm, chats, chatPanel, deals, favorites, profile, settings, myAds, proPage, auth, notFound, adCard, loginRequired, RU_PLACES, RF_DELIVERY_LABELS };
})();
