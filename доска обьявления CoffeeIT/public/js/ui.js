/* Утилиты UI: форматирование, тосты, модальные окна, иконки. */
(function () {
  const esc = (s) => String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');

  const price = (n) => {
    if (n == null || n === '' || Number.isNaN(Number(n))) return 'Цена не указана';
    const v = Number(n);
    if (v === 0) return 'Даром';
    return v.toLocaleString('ru-RU').replace(/,/g, ' ') + ' ₽';
  };

  const compact = (n) => (n >= 1000 ? (n / 1000).toFixed(n % 1000 === 0 ? 0 : 1).replace('.', ',') + ' тыс.' : String(n));

  const timeAgo = (ts) => {
    const diff = Math.max(0, Date.now() - Number(ts || 0));
    const m = Math.floor(diff / 60000);
    if (m < 1) return 'только что';
    if (m < 60) return m + ' мин назад';
    const h = Math.floor(m / 60);
    if (h < 24) return h + ' ч назад';
    const d = Math.floor(h / 24);
    if (d === 1) return 'вчера';
    if (d < 7) return d + ' дн назад';
    return new Date(Number(ts)).toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' });
  };

  const dateTime = (ts) => {
    if (!ts) return 'не выбрано';
    return new Date(Number(ts)).toLocaleString('ru-RU', {
      day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit',
    });
  };

  const clock = (ts) => new Date(Number(ts)).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });

  const initials = (name) => String(name || '?').trim().charAt(0).toUpperCase();

  const icons = {
    heart: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 20s-7-4.5-7-9a4 4 0 0 1 7-2.6A4 4 0 0 1 19 11c0 4.5-7 9-7 9Z"/></svg>',
    meet: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 21s7-5.5 7-11a7 7 0 1 0-14 0c0 5.5 7 11 7 11Z"/><circle cx="12" cy="10" r="2.5"/></svg>',
    delivery: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 7h11v9H3zM14 10h4l3 3v3h-7z"/><circle cx="7" cy="18" r="1.6"/><circle cx="17" cy="18" r="1.6"/></svg>',
    transfer: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2"><path d="M2 16h20M4 16V9h11l4 4v3"/><circle cx="8" cy="18" r="1.6"/><circle cx="17" cy="18" r="1.6"/></svg>',
    eye: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2"><path d="M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6-10-6-10-6Z"/><circle cx="12" cy="12" r="2.5"/></svg>',
    chat: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 12a8 8 0 0 1-8 8H8l-4 3v-5.5A8 8 0 1 1 21 12Z"/></svg>',
    trash: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 7h16M9 7V5h6v2M6 7l1 13h10l1-13"/></svg>',
    check: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.4"><path d="m4 12 5 5L20 6"/></svg>',
    x: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.4"><path d="M6 6l12 12M18 6 6 18"/></svg>',
  };

  /* ---- тосты ---- */
  // ms — сколько держать сообщение. Важные ошибки (например, «не удалось сохранить»)
  // показываем дольше и разрешаем закрыть кликом, иначе их легко не заметить.
  function toast(text, kind, ms) {
    const host = document.getElementById('toasts');
    if (!host) return;
    const el = document.createElement('div');
    el.className = 'toast' + (kind === 'err' ? ' err' : '');
    // ошибки объявляем сразу (role=alert), обычные сообщения — вежливо (status)
    el.setAttribute('role', kind === 'err' ? 'alert' : 'status');
    el.textContent = text;
    const life = Number(ms) > 0 ? Number(ms) : 2600;
    host.appendChild(el);
    if (life > 4000) {
      el.style.cursor = 'pointer';
      el.title = 'Нажмите, чтобы закрыть';
      el.addEventListener('click', () => el.remove());
    }
    setTimeout(() => { el.classList.add('toast-out'); }, life);
    setTimeout(() => el.remove(), life + 260);
  }

  /* ---- модальное окно ---- */
  let modalOpener = null; // куда вернуть фокус после закрытия

  function modal({ title, body, footer, onMount }) {
    const root = document.getElementById('modal-root');
    root.innerHTML = '';
    modalOpener = document.activeElement;
    document.body.classList.add('overlay-open');
    const backdrop = document.createElement('div');
    backdrop.className = 'modal-backdrop';
    backdrop.innerHTML = `
      <div class="modal" role="dialog" aria-modal="true" aria-label="${esc(title || 'Диалог')}">
        <div class="modal-sheet-grabber" aria-hidden="true"></div>
        <div class="modal-head"><strong>${esc(title || '')}</strong>
          <button class="icon-btn" data-close aria-label="Закрыть">${icons.x}</button></div>
        <div class="modal-body">${body || ''}</div>
        ${footer ? `<div class="modal-foot">${footer}</div>` : ''}
      </div>`;
    root.appendChild(backdrop);
    // Видимость проверяем через computed style: offsetParent в некоторых окружениях
    // (и в jsdom) всегда null, из-за этого фокус не переходил в диалог.
    const isVisible = (el) => {
      if (el.disabled || el.hidden || el.getAttribute('aria-hidden') === 'true') return false;
      try {
        const st = window.getComputedStyle(el);
        if (st.display === 'none' || st.visibility === 'hidden') return false;
      } catch (e) {}
      return true;
    };
    const focusables = () => Array.from(backdrop.querySelectorAll('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'))
      .filter(isVisible);
    let closed = false;
    const close = () => {
      if (closed) return;
      closed = true;
      document.removeEventListener('keydown', onKey);
      const opener = modalOpener;
      modalOpener = null;
      backdrop.classList.add('is-closing');
      setTimeout(() => {
        if (backdrop.parentNode === root) root.removeChild(backdrop);
        if (!root.children.length && !document.getElementById('ai-backdrop')) {
          document.body.classList.remove('overlay-open');
        }
        if (opener && opener.focus) { try { opener.focus(); } catch (e) {} }
      }, 170);
    };
    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop || e.target.closest('[data-close]')) close();
    });
    function onKey(e) {
      if (e.key === 'Escape') { close(); return; }
      // Tab внутри диалога не должен уводить фокус на страницу под ним
      if (e.key === 'Tab') {
        const list = focusables();
        if (!list.length) return;
        const first = list[0], last = list[list.length - 1];
        if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
      }
    }
    document.addEventListener('keydown', onKey);
    if (onMount) onMount(backdrop, close);
    // На тач-экранах (iPhone / Android) не открываем клавиатуру автоматически при открытии окна
    const isTouch = window.matchMedia && window.matchMedia('(hover: none), (pointer: coarse)').matches;
    const list = focusables();
    const input = !isTouch && list.find((el) => /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName));
    try { (input || backdrop.querySelector('[data-close]') || list[0] || backdrop).focus(); } catch (e) {}
    return { close, el: backdrop };
  }

  function confirmDialog(title, text, okLabel = 'Удалить') {
    return new Promise((resolve) => {
      modal({
        title,
        body: `<p>${esc(text)}</p>`,
        footer: `<button class="btn" data-close>Отмена</button><button class="btn btn-danger" data-ok>${esc(okLabel)}</button>`,
        onMount: (root, close) => {
          root.querySelector('[data-ok]').onclick = () => { close(); resolve(true); };
          root.querySelector('[data-close]').onclick = () => { close(); resolve(false); };
          root.querySelector('.modal-foot [data-close]').onclick = () => { close(); resolve(false); };
        },
      });
    });
  }

  /* ---- тема (светлый / тёмный режим) ---- */
  const THEME_KEY = 'kopeikino:theme';
  const MOON_SVG = '<svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8Z"/></svg>';
  const SUN_SVG = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.5 1.5M17.5 17.5 19 19M19 5l-1.5 1.5M6.5 17.5 5 19"/></svg>';

  function syncMetaThemeColor() {
    try {
      const meta = document.getElementById('meta-theme-color') || document.querySelector('meta[name="theme-color"]');
      if (!meta) return;
      const bg = window.getComputedStyle(document.documentElement).getPropertyValue('--bg').trim();
      if (bg) meta.setAttribute('content', bg);
    } catch (e) {}
  }

  function syncThemeBtn(t) {
    const btn = document.getElementById('theme-toggle');
    if (!btn) return;
    const isDark = t === 'dark';
    btn.innerHTML = isDark ? SUN_SVG : MOON_SVG;
    btn.setAttribute('aria-pressed', isDark ? 'true' : 'false');
    const lbl = isDark ? 'Переключить на светлый режим' : 'Переключить на тёмный режим';
    btn.setAttribute('title', lbl);
    btn.setAttribute('aria-label', lbl);
  }

  function applyTheme(t, showToast) {
    const next = t === 'dark' ? 'dark' : 'light';
    document.documentElement.setAttribute('data-theme', next);
    document.documentElement.style.colorScheme = next;
    try { localStorage.setItem(THEME_KEY, next); } catch (e) {}
    syncThemeBtn(next);
    requestAnimationFrame(syncMetaThemeColor);
    if (showToast) {
      toast(next === 'dark' ? '🌙 Тёмный режим включён' : '☀️ Светлый режим включён');
    }
  }

  const PERSONA_KEY = 'coffeeit:persona:v1';

  const FEMALE_NAMES = new Set([
    'анна','аня','анечка','анюта','мария','маша','маруся','марья','екатерина','катя','катюша',
    'елена','лена','ольга','оля','наталья','наталия','наташа','татьяна','таня','ирина','ира',
    'светлана','света','юлия','юля','анастасия','настя','дарья','даша','алина','полина','поля',
    'ксения','ксюша','оксана','виктория','вика','марина','людмила','люда','галина','галя',
    'валентина','надежда','надя','любовь','люба','вероника','ника','валерия','лера','кристина',
    'диана','софия','софья','соня','милана','мила','камила','камилла','алиса','ева','варвара','варя',
    'василиса','кира','маргарита','рита','инна','алла','ярослава','яна','ульяна','таисия','тая',
    'элина','эвелина','карина','зарина','динара','айгуль','гульнара','альбина','лилия','лиля',
    'алия','мадина','сабина','лейла','амина','нинель','адель','николь','ангелина','геля','гелена',
    'снежана','жанна','лариса','тамара','зоя','раиса','нина','вера','лиза','елизавета','злата',
    'арина','агата','майя','стефания','есения','дарина','регина','элмира','эльмира','роза',
    'александрина','влада','владислава','станислава','мирослава','евгения','аннастасия',
    'anna','maria','elena','olga','alina','daria','julia','ekaterina','victoria','polina','sofia','diana'
  ]);

  const MALE_NAMES = new Set([
    'александр','алексей','леша','алеша','андрей','антон','артем','артемий','артур','борис','боря',
    'вадим','валерий','василий','вася','виктор','витя','виталий','владимир','вова','володя',
    'владислав','влад','вячеслав','слава','георгий','гоша','жора','глеб','григорий','гриша',
    'даниил','данил','данила','даня','денис','дмитрий','дима','евгений','егор','иван','ваня',
    'игорь','илья','кирилл','константин','костя','лев','леонид','леня','максим','макс','марат',
    'матвей','михаил','миша','никита','николай','коля','олег','павел','паша','петр','петя',
    'роман','рома','руслан','семен','сергей','сережа','станислав','стас','степан','степа',
    'тимофей','тима','тимур','федор','федя','эдгар','эдуард','эдик','юрий','юра','ярослав','ярик',
    'ерлан','арман','нурлан','азамат','дамир','рамиль','ильдар','фарид','рустам','аслан','мурат',
    'ришат','рифат','айдар','альберт','роберт','гена','геннадий','анатолий','толя','кузьма',
    'лука','фома','савва','добрыня','захар','макар','платон','арсений','сева','всеволод','герман',
    'демид','марк','давид','карен','арсен','тигран','геворг','рубен','баходур','фархад','эльдар',
    'alex','ivan','dmitry','sergey','maxim','andrey','mikhail','nikita','roman','pavel','artem','erlan'
  ]);

  const NEUTRAL_WORDS = new Set([
    'администратор','модератор','магазин','компания','сервис','центр','доставка','склад',
    'техномир','техно','маркет','шоп','coffeeit','пользователь','клиент','продавец','покупатель',
    'ип','ооо','ао','саша','женя','валя'
  ]);

  function detectGenderFromName(rawName) {
    const clean = String(rawName || '')
      .toLowerCase()
      .replace(/ё/g, 'е')
      .replace(/[^a-zа-я\s-]/gi, ' ')
      .trim();
    if (!clean) return 'other';
    const tokens = clean.split(/[\s-]+/).filter(Boolean);
    if (!tokens.length) return 'other';
    for (const t of tokens) {
      if (NEUTRAL_WORDS.has(t)) return 'other';
    }
    // 1. Точное совпадение по словарям имён (проверяем оба первых слова на случай «Иванова Анна» / «Анна Иванова»)
    for (const t of tokens.slice(0, 2)) {
      if (FEMALE_NAMES.has(t)) return 'female';
      if (MALE_NAMES.has(t)) return 'male';
    }
    // 2. По отчеству («-овна/-евна/-ична» vs «-ович/-евич/-ич»)
    for (const t of tokens) {
      if (/(овна|евна|ична|инична)$/.test(t)) return 'female';
      if (/(ович|евич)$/.test(t)) return 'male';
    }
    // 3. По фамилии («-ова/-ева/-ина/-ская/-цкая» vs «-ов/-ев/-ин/-ский/-цкий»)
    for (const t of tokens) {
      if (t.length >= 5 && /(ова|ева|ина|ская|цкая)$/.test(t)) return 'female';
      if (t.length >= 4 && /(ов|ев|ский|цкий)$/.test(t)) return 'male';
    }
    // 4. Морфологическая эвристика по первому слову (только кириллица >= 3 букв)
    const first = tokens[0];
    if (/^[а-я]{3,}$/.test(first)) {
      if (/(ия|ья|на|ра|ла|та|са|ша|да|ва|га|ка|жа|за|фа|па|ма|я)$/.test(first)) return 'female';
      if (/[бвгджзйклмнпрстфхцчшщ]$/.test(first)) return 'male';
    }
    return 'other';
  }

  function resolvePersona(userOrNull) {
    if (!userOrNull || userOrNull.isAdmin) return 'other';
    if (userOrNull.sellerType === 'company' && (!userOrNull.gender || userOrNull.gender === 'auto')) {
      return 'other';
    }
    const g = String(userOrNull.gender || 'auto');
    if (g === 'female' || g === 'male' || g === 'other') return g;
    return detectGenderFromName(userOrNull.name);
  }

  function personaInfo(userOrKey) {
    const key = typeof userOrKey === 'string' ? userOrKey : resolvePersona(userOrKey);
    if (key === 'female') {
      return { key: 'female', badge: '🌸 Женский профиль', paletteHint: 'Нежная розовая палитра', short: '🌸 Женский' };
    }
    if (key === 'male') {
      return { key: 'male', badge: '⚡ Мужской профиль', paletteHint: 'Брутальная стальная палитра', short: '⚡ Мужской' };
    }
    return { key: 'other', badge: '🌿 Классический профиль', paletteHint: 'Фирменная изумрудная палитра', short: '🌿 Стандарт' };
  }

  function applyUserPalette(userOrKey, persist = true) {
    const key = typeof userOrKey === 'string'
      ? (['female', 'male', 'other'].includes(userOrKey) ? userOrKey : 'other')
      : resolvePersona(userOrKey);
    const html = document.documentElement;
    if (key === 'female' || key === 'male') {
      html.setAttribute('data-persona', key);
    } else {
      html.removeAttribute('data-persona');
    }
    if (persist) {
      try {
        if (key === 'female' || key === 'male') localStorage.setItem(PERSONA_KEY, key);
        else localStorage.removeItem(PERSONA_KEY);
      } catch (e) {}
    }
    requestAnimationFrame(syncMetaThemeColor);
    return key;
  }

  let themeDelegated = false;
  function initTheme() {
    let t = 'light';
    try {
      const saved = localStorage.getItem(THEME_KEY);
      if (saved === 'dark' || saved === 'light') t = saved;
      else if (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches) t = 'dark';
      const savedPersona = localStorage.getItem(PERSONA_KEY);
      if (savedPersona === 'female' || savedPersona === 'male') {
        document.documentElement.setAttribute('data-persona', savedPersona);
      }
    } catch (e) {}
    applyTheme(t, false);
    if (!themeDelegated) {
      themeDelegated = true;
      document.addEventListener('click', (e) => {
        const btn = e.target.closest('#theme-toggle');
        if (!btn) return;
        e.preventDefault();
        const cur = document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light';
        applyTheme(cur === 'dark' ? 'light' : 'dark', true);
      });
    }
  }

  /* ---- чтение файлов в dataURL ---- */
  function readFileAsDataUrl(file) {
    return new Promise((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve(r.result);
      r.onerror = () => reject(new Error('Не удалось прочитать файл'));
      r.readAsDataURL(file);
    });
  }

  /* ---- ресайз картинки перед загрузкой (экономим трафик) ---- */
  async function compressImage(file, maxSide = 1100, quality = 0.78) {
    if (!/^image\//.test(file.type) || /gif$/.test(file.type)) return readFileAsDataUrl(file);
    const dataUrl = await readFileAsDataUrl(file);
    const img = await new Promise((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = () => reject(new Error('Битое изображение'));
      i.src = dataUrl;
    });
    const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
    if (scale === 1 && file.size < 400 * 1024) return dataUrl;
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(img.width * scale);
    canvas.height = Math.round(img.height * scale);
    canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', quality);
  }

  window.UI = {
    esc, price, compact, timeAgo, dateTime, clock, initials, icons,
    toast, modal, confirmDialog, initTheme, applyTheme, syncMetaThemeColor,
    detectGenderFromName, resolvePersona, personaInfo, applyUserPalette,
    compressImage, readFileAsDataUrl,
  };
})();
