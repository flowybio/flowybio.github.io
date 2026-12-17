// Панель администратора Qcold: вход по логину/паролю и журнал визитов.
// Работает с Cloudflare Worker (API /api/*), токен сессии хранится в localStorage.
(() => {
  'use strict';

  const API = 'https://flowmostbio-bot.maritydmanuck.workers.dev';
  const TOKEN_KEY = 'qcold-panel-token';
  const THEME_KEY = 'qcold-theme';
  const REFRESH_MS = 60000;
  const MAX_VISITS = 500;

  const $ = (id) => document.getElementById(id);
  const els = {
    themeToggle: $('theme-toggle'),
    loginView: $('login-view'),
    loginForm: $('login-form'),
    loginInput: $('login-input'),
    passwordInput: $('password-input'),
    loginError: $('login-error'),
    loginSubmit: $('login-submit'),
    loginSubmitTitle: $('login-submit-title'),
    dashboard: $('dashboard'),
    whoami: $('whoami'),
    logoutBtn: $('logout-btn'),
    statTotal: $('stat-total'),
    statToday: $('stat-today'),
    statVpn: $('stat-vpn'),
    searchInput: $('search-input'),
    vpnFilter: $('vpn-filter'),
    vpnOnly: $('vpn-only'),
    refreshBtn: $('refresh-btn'),
    dashError: $('dash-error'),
    visits: $('visits'),
    emptyState: $('empty-state'),
    panelFoot: $('panel-foot'),
  };

  let token = '';
  let me = null;
  let visits = [];
  let tz = 'Asia/Yekaterinburg';
  let updatedAt = null;
  let loading = false;
  let refreshTimer = null;

  // ---------- тема (как на сайте) ----------

  function applyTheme(theme) {
    const value = theme === 'light' ? 'light' : 'dark';
    document.documentElement.dataset.theme = value;
    els.themeToggle.setAttribute(
      'aria-label',
      value === 'light' ? 'Включить тёмную тему' : 'Включить светлую тему',
    );
  }

  els.themeToggle.addEventListener('click', () => {
    const next = document.documentElement.dataset.theme === 'light' ? 'dark' : 'light';
    try { localStorage.setItem(THEME_KEY, next); } catch {}
    applyTheme(next);
  });

  applyTheme(document.documentElement.dataset.theme);

  // ---------- хранилище токена ----------

  function readToken() {
    try { return localStorage.getItem(TOKEN_KEY) || ''; } catch { return ''; }
  }

  function writeToken(value) {
    token = value || '';
    try {
      if (token) localStorage.setItem(TOKEN_KEY, token);
      else localStorage.removeItem(TOKEN_KEY);
    } catch {}
  }

  // ---------- сеть ----------

  async function api(path, { method = 'GET', body, auth = true } = {}) {
    const headers = { Accept: 'application/json' };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (auth && token) headers.Authorization = `Bearer ${token}`;
    let res;
    try {
      res = await fetch(API + path, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
        cache: 'no-store',
      });
    } catch {
      const err = new Error('Нет связи с сервером. Проверьте интернет и попробуйте ещё раз.');
      err.network = true;
      throw err;
    }
    let data = null;
    try { data = await res.json(); } catch {}
    if (!res.ok || !data || data.ok === false) {
      const err = new Error((data && data.error) || `Ошибка сервера (${res.status})`);
      err.status = res.status;
      throw err;
    }
    return data;
  }

  // ---------- даты ----------

  function todayLabel(timeZone) {
    try {
      const parts = new Intl.DateTimeFormat('ru-RU', {
        timeZone,
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
      }).formatToParts(new Date());
      const get = (type) => (parts.find((p) => p.type === type) || {}).value || '';
      return `${get('day')}.${get('month')}.${get('year')}`;
    } catch {
      return '';
    }
  }

  function weekday(dateKey) {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateKey || '');
    if (!match) return '';
    try {
      return new Intl.DateTimeFormat('ru-RU', { weekday: 'long', timeZone: 'UTC' })
        .format(new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]))));
    } catch {
      return '';
    }
  }

  function clockLabel(date, timeZone) {
    try {
      return new Intl.DateTimeFormat('ru-RU', {
        timeZone,
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hourCycle: 'h23',
      }).format(date);
    } catch {
      return date.toTimeString().slice(0, 8);
    }
  }

  function plural(n, forms) {
    const n10 = n % 10;
    const n100 = n % 100;
    if (n10 === 1 && n100 !== 11) return `${n} ${forms[0]}`;
    if (n10 >= 2 && n10 <= 4 && (n100 < 12 || n100 > 14)) return `${n} ${forms[1]}`;
    return `${n} ${forms[2]}`;
  }

  // ---------- экраны ----------

  function setLoginError(message) {
    els.loginError.textContent = message || '';
    els.loginError.hidden = !message;
  }

  function setDashError(message) {
    els.dashError.textContent = message || '';
    els.dashError.hidden = !message;
  }

  function showLogin(message = '') {
    els.dashboard.hidden = true;
    els.loginView.hidden = false;
    els.passwordInput.value = '';
    setLoginError(message);
    window.setTimeout(() => {
      if (els.loginInput.value.trim()) els.passwordInput.focus();
      else els.loginInput.focus();
    }, 30);
  }

  function showDashboard() {
    els.loginView.hidden = true;
    els.dashboard.hidden = false;
    setLoginError('');
    setDashError('');
    updateWhoami();
  }

  function updateWhoami() {
    if (!me) {
      els.whoami.textContent = 'Администратор';
      return;
    }
    const name = (me.name || '').trim();
    els.whoami.textContent = name && name !== me.login
      ? `Вы вошли как ${name} (${me.login})`
      : `Вы вошли как ${me.login}`;
  }

  function endSession(message = '') {
    writeToken('');
    me = null;
    visits = [];
    updatedAt = null;
    stopTimer();
    els.visits.replaceChildren();
    els.emptyState.hidden = true;
    els.panelFoot.textContent = '';
    els.whoami.textContent = 'Администратор';
    showLogin(message);
  }

  // ---------- вход / выход ----------

  els.loginForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    const login = els.loginInput.value.trim();
    const password = els.passwordInput.value;
    if (!login || !password) {
      setLoginError('Введите логин и пароль');
      return;
    }
    setLoginError('');
    els.loginSubmit.disabled = true;
    els.loginSubmitTitle.textContent = 'Вход…';
    try {
      const data = await api('/api/login', {
        method: 'POST',
        auth: false,
        body: { login, password },
      });
      writeToken(data.token);
      me = { login: data.login, name: data.name || '' };
      els.passwordInput.value = '';
      showDashboard();
      loadVisits();
      startTimer();
    } catch (err) {
      setLoginError(err.message || 'Не удалось войти');
      els.passwordInput.select();
    } finally {
      els.loginSubmit.disabled = false;
      els.loginSubmitTitle.textContent = 'Войти';
    }
  });

  els.logoutBtn.addEventListener('click', async () => {
    els.logoutBtn.disabled = true;
    try {
      await api('/api/logout', { method: 'POST' });
    } catch {}
    els.logoutBtn.disabled = false;
    endSession('');
  });

  // ---------- журнал ----------

  function haystack(visit) {
    return [
      visit.ip,
      visit.provider,
      visit.geo,
      visit.country,
      visit.browser,
      visit.path,
      visit.ref,
      visit.lang,
      visit.screen,
      visit.browserTz,
      visit.when,
      visit.dateLabel,
      visit.vpnReason,
    ].filter(Boolean).join(' ').toLowerCase();
  }

  function field(label, value, { wide = false, mono = false } = {}) {
    const wrap = document.createElement('div');
    wrap.className = 'visit-field' + (wide ? ' is-wide' : '');
    const name = document.createElement('span');
    name.className = 'visit-label';
    name.textContent = label;
    const val = document.createElement('span');
    val.className = 'visit-value' + (mono ? ' mono' : '');
    val.textContent = value || '—';
    wrap.append(name, val);
    return wrap;
  }

  function renderVisit(visit) {
    const card = document.createElement('article');
    card.className = 'card visit' + (visit.vpn ? ' is-vpn' : '');

    const top = document.createElement('div');
    top.className = 'visit-top';
    const left = document.createElement('div');
    const time = document.createElement('p');
    time.className = 'visit-time';
    time.textContent = visit.time || '—';
    const geo = document.createElement('p');
    geo.className = 'visit-geo';
    geo.textContent = visit.geo || 'неизвестно';
    left.append(time, geo);
    top.append(left);
    if (visit.vpn) {
      const badge = document.createElement('span');
      badge.className = 'vpn-badge';
      badge.textContent = '⚠ VPN';
      top.append(badge);
    }
    card.append(top);

    if (visit.vpn) {
      const warn = document.createElement('div');
      warn.className = 'vpn-warning';
      warn.textContent = '⚠️ Похоже на VPN / прокси / хостинг'
        + (visit.vpnReason ? `: ${visit.vpnReason}` : '')
        + '. Пользователь мог скрывать реальный IP.';
      card.append(warn);
    }

    const grid = document.createElement('div');
    grid.className = 'visit-grid';
    const local = [visit.lang, visit.screen, visit.browserTz].filter(Boolean).join(' · ');
    grid.append(
      field('IP', visit.ip, { mono: true }),
      field('Провайдер', visit.provider || 'неизвестно'),
      field('Браузер и устройство', visit.browser, { wide: true }),
      field('Страница', visit.path || '/'),
      field('Откуда пришёл', visit.ref || 'прямой заход', { wide: true }),
      field('Язык и экран', local, { wide: true }),
    );
    card.append(grid);
    return card;
  }

  function render() {
    const query = els.searchInput.value.trim().toLowerCase();
    const vpnOnly = els.vpnOnly.checked;
    els.vpnFilter.classList.toggle('is-on', vpnOnly);

    const sorted = [...visits].sort((a, b) => (Number(b.ts) || 0) - (Number(a.ts) || 0));
    const filtered = sorted.filter((visit) => {
      if (vpnOnly && !visit.vpn) return false;
      if (!query) return true;
      return haystack(visit).includes(query);
    });

    els.visits.replaceChildren();
    if (!filtered.length) {
      els.emptyState.hidden = false;
      els.emptyState.textContent = visits.length
        ? 'Ничего не найдено — измените запрос или снимите фильтр VPN.'
        : 'Визитов пока нет. Зайдите на сайт — запись появится здесь.';
    } else {
      els.emptyState.hidden = true;
      const groups = new Map();
      for (const visit of filtered) {
        const key = visit.dateKey || visit.dateLabel || 'unknown';
        if (!groups.has(key)) {
          groups.set(key, { key, label: visit.dateLabel || key, items: [] });
        }
        groups.get(key).items.push(visit);
      }
      for (const group of groups.values()) {
        const day = document.createElement('section');
        day.className = 'day';
        const head = document.createElement('div');
        head.className = 'day-head';
        const title = document.createElement('h2');
        title.className = 'day-title';
        const wd = weekday(group.key);
        title.textContent = group.label + (wd ? ` · ${wd}` : '');
        const count = document.createElement('span');
        count.className = 'day-count';
        count.textContent = plural(group.items.length, ['визит', 'визита', 'визитов']);
        head.append(title, count);
        day.append(head);
        for (const visit of group.items) day.append(renderVisit(visit));
        els.visits.append(day);
      }
    }

    const today = todayLabel(tz);
    els.statTotal.textContent = String(visits.length);
    els.statToday.textContent = String(visits.filter((v) => v.dateLabel === today).length);
    els.statVpn.textContent = String(visits.filter((v) => v.vpn).length);

    const parts = [];
    if (updatedAt) parts.push(`Обновлено в ${clockLabel(updatedAt, tz)} (${tz})`);
    if (visits.length) parts.push(`показано ${filtered.length} из ${visits.length}`);
    if (token) parts.push('автообновление раз в минуту');
    els.panelFoot.textContent = parts.join(' · ');
  }

  async function loadVisits({ silent = false } = {}) {
    if (!token || loading) return;
    loading = true;
    if (!silent) els.refreshBtn.disabled = true;
    setDashError('');
    try {
      const data = await api(`/api/visits?limit=${MAX_VISITS}`);
      visits = Array.isArray(data.visits) ? data.visits : [];
      tz = data.tz || tz;
      updatedAt = new Date();
      render();
    } catch (err) {
      if (err.status === 401) {
        endSession('Сессия истекла. Войдите снова.');
        return;
      }
      setDashError(err.message || 'Не удалось загрузить журнал');
    } finally {
      loading = false;
      els.refreshBtn.disabled = false;
    }
  }

  function startTimer() {
    stopTimer();
    refreshTimer = window.setInterval(() => {
      if (!token) return;
      if (document.visibilityState === 'hidden') return;
      loadVisits({ silent: true });
    }, REFRESH_MS);
  }

  function stopTimer() {
    if (refreshTimer !== null) {
      window.clearInterval(refreshTimer);
      refreshTimer = null;
    }
  }

  els.refreshBtn.addEventListener('click', () => loadVisits());
  els.searchInput.addEventListener('input', render);
  els.vpnOnly.addEventListener('change', render);

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && token && !loading) {
      loadVisits({ silent: true });
    }
  });

  // ---------- старт ----------

  (async function init() {
    token = readToken();
    if (!token) {
      showLogin('');
      return;
    }
    showDashboard();
    try {
      const data = await api('/api/me');
      me = { login: data.login, name: data.name || '' };
      updateWhoami();
    } catch (err) {
      if (err.status === 401) {
        endSession('Сессия истекла. Войдите снова.');
        return;
      }
      setDashError(err.message || 'Не удалось проверить сессию');
    }
    loadVisits();
    startTimer();
  })();
})();
