// Cloudflare Worker: принимает маяк визита с сайта, пишет журнал визитов,
// рассылает уведомления администраторам в Telegram, обслуживает вебхук бота,
// админ-API для Python-GUI создателя и API веб-панели администраторов.
//
// Секреты (Settings -> Variables and Secrets):
//   BOT_TOKEN, ADMIN_KEY, WEBHOOK_SECRET
// Переменные:
//   OWNER_TZ (по умолчанию Asia/Yekaterinburg),
//   ALLOWED_ORIGIN (по умолчанию https://flowybio.github.io)
// KV-привязка: ADMINS (админы, ожидающие, аккаунты панели, сессии, журнал визитов).
// Подробности: bot/README.md.

const DEFAULT_ORIGIN = 'https://flowybio.github.io';
const DEFAULT_TZ = 'Asia/Yekaterinburg';
const MAX_BODY = 2048;
const MAX_ADMIN_BODY = 4096;
const MAX_PENDING = 30;
const MAX_VISITS = 500;
const DUP_WINDOW_MS = 5000;
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const LOGIN_MAX_FAILS = 10;
const LOGIN_WINDOW_MS = 5 * 60 * 1000;
const KV_ADMINS = 'admins';
const KV_PENDING = 'pending';
const KV_ACCOUNTS = 'accounts';
const VISIT_PREFIX = 'visit:';
const SESSION_PREFIX = 'sess:';

// --- Определитель VPN / прокси / хостинга ---
// Cloudflare не отдаёт готовый флаг VPN, поэтому проверка составная:
//   1) название провайдера (asOrganization): VPN-бренды, хостинги, облака;
//   2) номер автономной системы (request.cf.asn): известные VPN/хостинг/релей ASN;
//   3) часовой пояс браузера не совпадает с часовым поясом IP — признак прокси/VPN;
//   4) необязательный PROXYCHECK_KEY — внешняя проверка IP через proxycheck.io.
// Это предупреждение, а не приговор: обычный провайдер тоже может попасть под фильтр.
const VPN_PATTERNS = [
  [/\b(?:nordvpn|nord vpn|tefincom|packethub)\b/i, 'NordVPN'],
  [/\b(?:expressvpn|express vpn)\b/i, 'ExpressVPN'],
  [/\b(?:proton\s?vpn|proton\s?ag)\b/i, 'Proton VPN'],
  [/\b(?:mullvad|31173 services)\b/i, 'Mullvad VPN'],
  [/\b(?:private internet access|pia\s?vpn)\b/i, 'PIA VPN'],
  [/\b(?:surfshark)\b/i, 'Surfshark'],
  [/\b(?:cyberghost)\b/i, 'CyberGhost'],
  [/\b(?:windscribe)\b/i, 'Windscribe'],
  [/\b(?:ipvanish)\b/i, 'IPVanish'],
  [/\b(?:hotspot shield|anchorfree)\b/i, 'Hotspot Shield'],
  [/\b(?:tunnelbear)\b/i, 'TunnelBear'],
  [/\b(?:hide\.?me)\b/i, 'Hide.me'],
  [/\b(?:purevpn)\b/i, 'PureVPN'],
  [/\b(?:vyprvpn|golden frog)\b/i, 'VyprVPN'],
  [/\b(?:azirevpn|ivpn|perfect privacy|ovpn|torguard|airvpn|astrill|psiphon|lantern)\b/i, 'VPN-провайдер'],
  [/\b(?:browsec|hola\s?vpn|zenmate|touch\s?vpn|betternet|speedify|adguard\s?vpn|kaspersky\s+secure\s+connection|atlas\s?vpn|keepsolid|private\s?vpn|ivacy|x-?vpn|veepn|urban\s?vpn|planet\s?vpn|hidemyass|hma\s?vpn|hide\s?my\s?[.\-]?\s?name|vpngate|softether|strongvpn|safervpn|ipredator)\b/i, 'VPN-провайдер'],
  [/\b(?:m247|datacamp|clouvider|zenlayer|cdn77|g-?core|stormwall|ddos-?guard|aeza|pq hosting|stark industries|vdsina|hyperhost|ishosting|rt-serv|first server|itldc|3xk|ip volume|flokinet|worldstream|nforce|hivelocity|kamatera|hostwinds|phoenixnap|ruvds|firstvds|justhost|ihc|reg\.ru|netcup|strato|hostinger|ionos|1&1)\b/i, 'VPN/хостинг-провайдер'],
  [/\b(?:cloudflare warp)\b/i, 'Cloudflare WARP'],
  [/\b(?:cloudflare(?:,?\s+inc\.?)?)\b/i, 'Cloudflare WARP / iCloud Private Relay'],
  [/\b(?:digitalocean|hetzner|ovh|scaleway|online s\.a\.s|amazon|aws|google cloud|google llc|microsoft|azure|oracle|linode|akamai|alibaba|tencent|contabo|vultr|choopa|constant company|leaseweb|selectel|timeweb|beget|rackspace|ibm cloud|softlayer|huawei cloud|yandex\s*cloud|sbercloud|vk cloud)\b/i, 'облако/хостинг'],
  [/\b(?:vpn|proxy|hosting|datacenter|datacentre|data cent(?:er|re)|dedicated|vps|vds|colo(?:cation)?|colocation|cdn|virtual private server|root server|server hosting)\b/i, 'VPN/хостинг (название провайдера)'],
];

// Известные автономные системы: VPN-провайдеры, хостинги, Tor-выходы, приватные релеи.
// Ловит случаи, когда в названии провайдера нет слов vpn/proxy/hosting (например, 31173 Services AB).
const VPN_ASN = new Map([
  [136787, 'NordVPN (PacketHub)'],
  [209103, 'Proton VPN'],
  [39351, 'Mullvad VPN'],
  [60068, 'Datacamp — VPN/хостинг-провайдер'],
  [212238, 'Datacamp — VPN/хостинг-провайдер'],
  [9009, 'M247 — VPN/хостинг-провайдер'],
  [202425, 'IP Volume — VPN/хостинг-провайдер'],
  [44477, 'Stark Industries — VPN/хостинг-провайдер'],
  [210644, 'Aeza — VPN/хостинг-провайдер'],
  [200651, 'FlokiNET — VPN/хостинг-провайдер'],
  [43350, 'NForce — VPN/хостинг-провайдер'],
  [62240, 'Clouvider — VPN/хостинг-провайдер'],
  [60729, 'Tor-выход (Artikel10)'],
  [49981, 'WorldStream — хостинг/дата-центр'],
  [21859, 'Zenlayer — хостинг/дата-центр'],
  [14061, 'DigitalOcean — облако/хостинг'],
  [24940, 'Hetzner — облако/хостинг'],
  [16276, 'OVH — облако/хостинг'],
  [35540, 'OVH — облако/хостинг'],
  [16509, 'Amazon AWS — облако/хостинг'],
  [14618, 'Amazon AWS — облако/хостинг'],
  [8075, 'Microsoft Azure — облако/хостинг'],
  [15169, 'Google — облако/хостинг'],
  [396982, 'Google Cloud — облако/хостинг'],
  [31898, 'Oracle Cloud — облако/хостинг'],
  [63949, 'Akamai/Linode — облако/хостинг'],
  [20473, 'Vultr — облако/хостинг'],
  [51167, 'Contabo — облако/хостинг'],
  [12876, 'Scaleway — облако/хостинг'],
  [60781, 'LeaseWeb — хостинг'],
  [50340, 'Selectel — хостинг'],
  [9123, 'Timeweb — хостинг'],
  [198610, 'Beget — хостинг'],
  [197540, 'netcup — хостинг'],
  [13335, 'Cloudflare WARP / iCloud Private Relay'],
  [20940, 'Akamai — возможно iCloud Private Relay/прокси'],
]);

const TZ_MISMATCH_MIN_MINUTES = 60;
const PROXYCHECK_CACHE_TTL_MS = 6 * 60 * 60 * 1000;

export default {
  async fetch(request, env = {}) {
    const url = new URL(request.url);

    if (url.pathname === '/telegram') return handleTelegram(request, env);
    if (url.pathname === '/admin' || url.pathname.startsWith('/admin/')) {
      return handleAdmin(request, env, url);
    }
    if (url.pathname === '/api' || url.pathname.startsWith('/api/')) {
      return handleApi(request, env, url);
    }
    return handleBeacon(request, env, url);
  },
};

async function handleBeacon(request, env, url) {
  const allowed = String(env.ALLOWED_ORIGIN || DEFAULT_ORIGIN)
    .split(',').map((s) => s.trim()).filter(Boolean);
  const origin = request.headers.get('Origin') || '';
  const originAllowed = allowed.includes(origin);
  const cors = {
    'Access-Control-Allow-Origin': originAllowed ? origin : (allowed[0] || DEFAULT_ORIGIN),
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Max-Age': '86400',
    'Vary': 'Origin',
  };
  const reply = (status, text = null) => new Response(text, { status, headers: cors });

  if (request.method === 'OPTIONS') return originAllowed ? reply(204) : reply(403, 'forbidden');
  if (url.pathname === '/health') return reply(200, 'ok');
  if (url.pathname !== '/hit') return reply(404, 'not found');
  if (request.method !== 'POST') return reply(405, 'method not allowed');
  if (!originAllowed) return reply(403, 'forbidden');
  if (!env.BOT_TOKEN) return reply(500, 'not configured');

  const declared = Number(request.headers.get('Content-Length') || 0);
  if (declared > MAX_BODY) return reply(413, 'too large');

  let body = {};
  try {
    const text = await request.text();
    if (text.length > MAX_BODY) return reply(413, 'too large');
    if (text) {
      const parsed = JSON.parse(text);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) body = parsed;
    }
  } catch {
    body = {};
  }

  const cf = request.cf || {};
  const ip = request.headers.get('CF-Connecting-IP') || '—';
  const ua = request.headers.get('User-Agent') || '';
  const nowMs = Date.now();

  // Грубая защита от дублей при быстром reload (в пределах одного isolate).
  const seen = (globalThis.__seen ??= new Map());
  if (seen.size > 500) for (const [k, v] of seen) if (nowMs - v > 60_000) seen.delete(k);
  const last = seen.get(ip) || 0;
  if (nowMs - last < DUP_WINDOW_MS) return reply(204);
  seen.set(ip, nowMs);

  const tz = env.OWNER_TZ || DEFAULT_TZ;
  const time = localTime(nowMs, tz);
  const path = clean(body.path, 200) || '/';
  const ref = clean(body.ref, 300);
  const lang = clean(body.lang, 40);
  const screen = clean(body.screen, 40);
  const provider = clean(cf.asOrganization, 120);
  const geo = formatGeo(cf);
  const browser = parseUA(ua);
  const browserTz = sanitizeTimeZone(body.tz);
  let vpn = detectVpn(cf, { browserTz, nowMs });
  if (!vpn.vpn && env.PROXYCHECK_KEY) {
    const external = await proxycheckLookup(env, ip);
    if (external && external.vpn) vpn = external;
  }

  const visit = {
    id: randomHex(4),
    ts: nowMs,
    iso: new Date(nowMs).toISOString(),
    dateKey: time.dateKey,
    dateLabel: time.dateLabel,
    time: time.time,
    when: time.when,
    tz,
    ip,
    geo,
    country: clean(cf.country, 8),
    provider,
    asn: clean(String(cf.asn ?? ''), 16),
    org: provider,
    browser,
    path,
    ref,
    lang,
    screen,
    browserTz,
    vpn: vpn.vpn,
    vpnReason: vpn.reason,
  };
  await storeVisit(env, visit);

  const admins = await readAdmins(env);
  if (!admins.length) return reply(204);

  const local = [lang, screen].filter(Boolean).join(' · ');
  const lines = [
    '🔔 <b>Новый визит на сайт</b>',
    `🕒 <b>Когда:</b> ${esc(time.when)} (${esc(tz)})`,
    `🌍 <b>Регион:</b> ${esc(geo)}`,
    `📡 <b>IP:</b> <code>${esc(ip)}</code>${provider ? ` · ${esc(provider)}` : ''}`,
    `🧭 <b>Браузер:</b> ${esc(browser)}`,
    `📄 <b>Страница:</b> ${esc(path)}${ref ? ` · откуда: ${esc(ref)}` : ' · прямой заход'}`,
  ];
  if (local) lines.push(`⚙️ ${esc(local)}`);
  if (vpn.vpn) lines.push(`⚠️ <b>VPN/хостинг:</b> похоже — ${esc(vpn.reason)}`);
  const text = lines.join('\n');

  const results = await Promise.all(admins.map((admin) => tgApi(env, 'sendMessage', {
    chat_id: admin.id,
    text,
    parse_mode: 'HTML',
    link_preview_options: { is_disabled: true },
  })));
  if (!results.some((r) => r.ok)) return reply(502, 'telegram error');
  return reply(204);
}

async function handleAdmin(request, env, url) {
  const json = (status, data) => new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });

  if (!env.ADMIN_KEY) return json(500, { ok: false, error: 'ADMIN_KEY is not configured' });
  const headerKey = request.headers.get('X-Admin-Key') || '';
  const bearer = (request.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
  if (!safeEqual(headerKey || bearer, env.ADMIN_KEY)) {
    return json(401, { ok: false, error: 'unauthorized' });
  }
  if (!env.ADMINS) return json(500, { ok: false, error: 'ADMINS KV is not configured' });

  const route = url.pathname.slice('/admin'.length) || '/';

  if (route === '/list' && request.method === 'GET') {
    return json(200, { ok: true, admins: await readAdmins(env), pending: await readPending(env) });
  }

  if (route === '/add' && request.method === 'POST') {
    const body = await readJsonBody(request, MAX_ADMIN_BODY);
    if (!body) return json(400, { ok: false, error: 'bad json' });
    const id = normalizeId(body.id);
    if (!id) return json(400, { ok: false, error: 'invalid id' });
    let name = clean(body.name, 64);
    if (!name) name = await lookupName(env, id);
    const admins = await readAdmins(env);
    const existing = admins.find((a) => a.id === id);
    const now = new Date().toISOString();
    let next;
    if (existing) {
      next = admins.map((a) => (a.id === id ? { ...a, name: name || a.name } : a));
    } else {
      next = [...admins, { id, name, addedAt: now }];
    }
    await kvPutJson(env.ADMINS, KV_ADMINS, next);
    const pending = (await readPending(env)).filter((p) => p.id !== id);
    await kvPutJson(env.ADMINS, KV_PENDING, pending);
    return json(200, { ok: true, admins: next, pending });
  }

  if (route === '/remove' && request.method === 'POST') {
    const body = await readJsonBody(request, MAX_ADMIN_BODY);
    if (!body) return json(400, { ok: false, error: 'bad json' });
    const id = normalizeId(body.id);
    if (!id) return json(400, { ok: false, error: 'invalid id' });
    const admins = (await readAdmins(env)).filter((a) => a.id !== id);
    await kvPutJson(env.ADMINS, KV_ADMINS, admins);
    return json(200, { ok: true, admins, pending: await readPending(env) });
  }

  if (route === '/set-webhook' && request.method === 'POST') {
    const payload = {
      url: `${url.origin}/telegram`,
      allowed_updates: ['message'],
      drop_pending_updates: false,
    };
    if (env.WEBHOOK_SECRET) payload.secret_token = env.WEBHOOK_SECRET;
    const result = await tgApi(env, 'setWebhook', payload);
    if (!result.ok) {
      return json(502, { ok: false, error: result.data?.description || 'telegram error' });
    }
    return json(200, { ok: true, result: result.data?.result ?? true });
  }

  if (route === '/telegram-me' && request.method === 'GET') {
    const result = await tgApi(env, 'getMe', {});
    if (!result.ok) {
      return json(502, { ok: false, error: result.data?.description || 'telegram error' });
    }
    return json(200, { ok: true, result: result.data?.result ?? null });
  }

  // --- аккаунты веб-панели (создаёт только создатель через GUI) ---

  if (route === '/accounts' && request.method === 'GET') {
    const accounts = await readAccounts(env);
    return json(200, { ok: true, accounts: accounts.map(publicAccount) });
  }

  if (route === '/accounts/create' && request.method === 'POST') {
    const body = (await readJsonBody(request, MAX_ADMIN_BODY)) || {};
    const accounts = await readAccounts(env);
    let login = '';
    if (body.login !== undefined && String(body.login).trim() !== '') {
      login = normalizeLogin(body.login);
      if (!login) return json(400, { ok: false, error: 'invalid login' });
      if (accounts.some((a) => a.login === login)) {
        return json(409, { ok: false, error: 'login exists' });
      }
    } else {
      login = generateLogin(accounts);
    }
    const name = clean(body.name, 64);
    const password = generatePassword(18);
    const salt = randomHex(16);
    const hash = await hashPassword(password, salt);
    const account = {
      login,
      name,
      salt,
      hash,
      createdAt: new Date().toISOString(),
      lastLoginAt: '',
    };
    const next = [...accounts, account];
    await kvPutJson(env.ADMINS, KV_ACCOUNTS, next);
    return json(200, {
      ok: true,
      account: publicAccount(account),
      password,
      accounts: next.map(publicAccount),
    });
  }

  if (route === '/accounts/remove' && request.method === 'POST') {
    const body = await readJsonBody(request, MAX_ADMIN_BODY);
    if (!body) return json(400, { ok: false, error: 'bad json' });
    const login = normalizeLogin(body.login);
    if (!login) return json(400, { ok: false, error: 'invalid login' });
    const accounts = await readAccounts(env);
    const next = accounts.filter((a) => a.login !== login);
    await kvPutJson(env.ADMINS, KV_ACCOUNTS, next);
    await revokeSessions(env, login);
    return json(200, { ok: true, accounts: next.map(publicAccount) });
  }

  if (route === '/accounts/reset' && request.method === 'POST') {
    const body = await readJsonBody(request, MAX_ADMIN_BODY);
    if (!body) return json(400, { ok: false, error: 'bad json' });
    const login = normalizeLogin(body.login);
    if (!login) return json(400, { ok: false, error: 'invalid login' });
    const accounts = await readAccounts(env);
    const existing = accounts.find((a) => a.login === login);
    if (!existing) return json(404, { ok: false, error: 'account not found' });
    const password = generatePassword(18);
    const salt = randomHex(16);
    const hash = await hashPassword(password, salt);
    const updated = { ...existing, salt, hash };
    const next = accounts.map((a) => (a.login === login ? updated : a));
    await kvPutJson(env.ADMINS, KV_ACCOUNTS, next);
    await revokeSessions(env, login);
    return json(200, {
      ok: true,
      account: publicAccount(updated),
      password,
      accounts: next.map(publicAccount),
    });
  }

  return json(404, { ok: false, error: 'not found' });
}

async function handleApi(request, env, url) {
  const allowed = String(env.ALLOWED_ORIGIN || DEFAULT_ORIGIN)
    .split(',').map((s) => s.trim()).filter(Boolean);
  const origin = request.headers.get('Origin') || '';
  const originAllowed = allowed.includes(origin);
  const cors = {
    'Access-Control-Allow-Origin': originAllowed ? origin : (allowed[0] || DEFAULT_ORIGIN),
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Authorization, Content-Type',
    'Access-Control-Max-Age': '86400',
    'Vary': 'Origin',
  };
  const json = (status, data) => new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...cors,
    },
  });

  if (request.method === 'OPTIONS') {
    return originAllowed ? new Response(null, { status: 204, headers: cors }) : json(403, { ok: false, error: 'forbidden' });
  }
  if (!env.ADMINS) return json(500, { ok: false, error: 'ADMINS KV is not configured' });

  const route = url.pathname.slice('/api'.length) || '/';

  if (route === '/login' && request.method === 'POST') {
    const ip = request.headers.get('CF-Connecting-IP') || 'unknown';
    const now = Date.now();
    const attempts = (globalThis.__loginAttempts ??= new Map());
    const entry = attempts.get(ip) || { count: 0, since: now };
    if (now - entry.since > LOGIN_WINDOW_MS) {
      entry.count = 0;
      entry.since = now;
    }
    if (entry.count >= LOGIN_MAX_FAILS) {
      return json(429, { ok: false, error: 'Слишком много попыток входа. Попробуйте позже.' });
    }

    const body = await readJsonBody(request, MAX_ADMIN_BODY);
    if (!body) return json(400, { ok: false, error: 'Некорректный запрос' });
    const login = normalizeLogin(body.login);
    const password = typeof body.password === 'string' ? body.password : '';

    let account = null;
    let valid = false;
    if (login && password && password.length <= 128) {
      const accounts = await readAccounts(env);
      account = accounts.find((a) => a.login === login) || null;
      if (account) {
        const hash = await hashPassword(password, account.salt);
        valid = safeEqual(hash, account.hash);
      }
    }
    if (!valid || !account) {
      entry.count += 1;
      attempts.set(ip, entry);
      return json(401, { ok: false, error: 'Неверный логин или пароль' });
    }

    attempts.delete(ip);
    const token = randomHex(32);
    const exp = now + SESSION_TTL_MS;
    await kvPutJson(env.ADMINS, `${SESSION_PREFIX}${token}`, { login: account.login, exp });
    try {
      const accounts = await readAccounts(env);
      const updated = accounts.map((a) => (
        a.login === account.login ? { ...a, lastLoginAt: new Date(now).toISOString() } : a
      ));
      await kvPutJson(env.ADMINS, KV_ACCOUNTS, updated);
    } catch {}
    return json(200, {
      ok: true,
      token,
      login: account.login,
      name: account.name,
      expiresAt: new Date(exp).toISOString(),
    });
  }

  if (route === '/logout' && request.method === 'POST') {
    const token = bearerToken(request);
    if (token) {
      try { await env.ADMINS.delete(`${SESSION_PREFIX}${token}`); } catch {}
    }
    return json(200, { ok: true });
  }

  if (route === '/me' && request.method === 'GET') {
    const auth = await apiAuth(request, env);
    if (!auth) return json(401, { ok: false, error: 'unauthorized' });
    return json(200, { ok: true, login: auth.account.login, name: auth.account.name });
  }

  if (route === '/visits' && request.method === 'GET') {
    const auth = await apiAuth(request, env);
    if (!auth) return json(401, { ok: false, error: 'unauthorized' });
    const rawLimit = Number(url.searchParams.get('limit') || 200);
    const limit = Math.min(Math.max(Number.isFinite(rawLimit) ? Math.trunc(rawLimit) : 200, 1), MAX_VISITS);
    const visits = await readVisits(env, limit);
    return json(200, {
      ok: true,
      visits,
      tz: env.OWNER_TZ || DEFAULT_TZ,
      generatedAt: new Date().toISOString(),
    });
  }

  return json(404, { ok: false, error: 'not found' });
}

async function handleTelegram(request, env) {
  const json = (status, data) => new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });

  if (request.method !== 'POST') return json(405, { ok: false, error: 'method not allowed' });
  if (!env.WEBHOOK_SECRET) return json(500, { ok: false, error: 'WEBHOOK_SECRET is not configured' });
  const secret = request.headers.get('X-Telegram-Bot-Api-Secret-Token') || '';
  if (!safeEqual(secret, env.WEBHOOK_SECRET)) return json(403, { ok: false, error: 'forbidden' });

  let update;
  try {
    const raw = await request.text();
    if (raw.length > 65536) return json(413, { ok: false, error: 'too large' });
    update = JSON.parse(raw);
  } catch {
    return json(400, { ok: false, error: 'bad json' });
  }

  const message = update && typeof update === 'object' ? update.message : null;
  if (!message || !message.from || !message.chat) return json(200, { ok: true });

  const from = message.from;
  const userId = normalizeId(from.id);
  if (!userId) return json(200, { ok: true });

  const displayName = clean(
    from.username ? `@${from.username}` : [from.first_name, from.last_name].filter(Boolean).join(' '),
    64,
  );
  const messageText = typeof message.text === 'string' ? message.text : '';
  const admins = await readAdmins(env);
  const existing = admins.find((a) => a.id === userId);

  if (existing) {
    if (displayName && existing.name !== displayName) {
      const updated = admins.map((a) => (a.id === userId ? { ...a, name: displayName } : a));
      try { await kvPutJson(env.ADMINS, KV_ADMINS, updated); } catch {}
    }
    if (/^\/start(?:@\w+)?(?:\s|$)/i.test(messageText)) {
      await tgApi(env, 'sendMessage', {
        chat_id: message.chat.id,
        text: '✅ <b>Вы администратор.</b>\nУведомления о визитах на сайт будут приходить сюда.',
        parse_mode: 'HTML',
      });
    }
    return json(200, { ok: true });
  }

  await rememberPending(env, userId, displayName);
  const who = displayName || 'Пользователь';
  await tgApi(env, 'sendMessage', {
    chat_id: message.chat.id,
    text: `⛔ <b>${esc(who)}, это приватный бот. Доступ только для администраторов сайта.</b>`,
    parse_mode: 'HTML',
  });
  return json(200, { ok: true });
}

async function apiAuth(request, env) {
  const token = bearerToken(request);
  if (!token) return null;
  const sess = await kvGetJson(env.ADMINS, `${SESSION_PREFIX}${token}`);
  if (!sess || typeof sess !== 'object' || typeof sess.login !== 'string') return null;
  if (!(Number(sess.exp) > Date.now())) return null;
  const accounts = await readAccounts(env);
  const account = accounts.find((a) => a.login === sess.login);
  if (!account) return null;
  return { account, token };
}

function bearerToken(request) {
  const auth = request.headers.get('Authorization') || '';
  const match = auth.match(/^Bearer\s+(.+)$/i);
  return match ? match[1].trim() : '';
}

async function tgApi(env, method, payload) {
  try {
    const res = await fetch(`https://api.telegram.org/bot${env.BOT_TOKEN}/${method}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    let data = null;
    try { data = await res.json(); } catch {}
    const ok = res.ok && Boolean(data) && data.ok !== false;
    return { ok, status: res.status, data };
  } catch (error) {
    return { ok: false, status: 0, data: null, error: String(error) };
  }
}

async function readJsonBody(request, max) {
  const declared = Number(request.headers.get('Content-Length') || 0);
  if (declared > max) return null;
  try {
    const text = await request.text();
    if (text.length > max) return null;
    const parsed = JSON.parse(text || '{}');
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function normalizeId(value) {
  if (value === null || value === undefined) return '';
  const s = String(value).trim();
  return /^[1-9]\d{4,19}$/.test(s) ? s : '';
}

function normalizeLogin(value) {
  const s = String(value ?? '').trim().toLowerCase();
  return /^[a-z0-9._-]{3,32}$/.test(s) ? s : '';
}

function publicAccount(account) {
  return {
    login: account.login,
    name: account.name || '',
    createdAt: account.createdAt || '',
    lastLoginAt: account.lastLoginAt || '',
  };
}

async function readAccounts(env) {
  let list = await kvGetJson(env.ADMINS, KV_ACCOUNTS, []);
  if (!Array.isArray(list)) list = [];
  const out = [];
  for (const a of list) {
    if (!a || typeof a !== 'object') continue;
    const login = normalizeLogin(a.login);
    if (!login || typeof a.salt !== 'string' || typeof a.hash !== 'string') continue;
    out.push({
      login,
      name: clean(a.name, 64),
      salt: a.salt,
      hash: a.hash,
      createdAt: clean(a.createdAt, 40),
      lastLoginAt: clean(a.lastLoginAt, 40),
    });
  }
  return out;
}

async function hashPassword(password, salt) {
  const data = new TextEncoder().encode(`${salt}:${password}`);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return bytesToHex(new Uint8Array(digest));
}

function bytesToHex(bytes) {
  let out = '';
  for (const b of bytes) out += b.toString(16).padStart(2, '0');
  return out;
}

function randomHex(bytes) {
  const buf = new Uint8Array(bytes);
  crypto.getRandomValues(buf);
  return bytesToHex(buf);
}

function generateLogin(accounts) {
  const taken = new Set(accounts.map((a) => a.login));
  for (let i = 0; i < 20; i++) {
    const login = `admin-${randomHex(4)}`;
    if (!taken.has(login)) return login;
  }
  return `admin-${randomHex(8)}`;
}

function generatePassword(length = 18) {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
  const max = 256 - (256 % alphabet.length);
  let out = '';
  while (out.length < length) {
    const buf = new Uint8Array(length * 2);
    crypto.getRandomValues(buf);
    for (const b of buf) {
      if (b < max && out.length < length) out += alphabet[b % alphabet.length];
    }
  }
  return out;
}

async function revokeSessions(env, login) {
  if (!env.ADMINS || typeof env.ADMINS.list !== 'function') return;
  try {
    let cursor;
    do {
      const res = await env.ADMINS.list({ prefix: SESSION_PREFIX, cursor });
      for (const key of res.keys || []) {
        try {
          const raw = await env.ADMINS.get(key.name);
          const sess = raw ? JSON.parse(raw) : null;
          if (sess && sess.login === login && typeof env.ADMINS.delete === 'function') {
            await env.ADMINS.delete(key.name);
          }
        } catch {}
      }
      cursor = res.list_complete ? null : res.cursor;
    } while (cursor);
  } catch {}
}

async function storeVisit(env, visit) {
  if (!env.ADMINS || typeof env.ADMINS.put !== 'function') return;
  try {
    const reversed = String(999999999999999 - visit.ts).padStart(15, '0');
    await env.ADMINS.put(`${VISIT_PREFIX}${reversed}:${visit.id}`, JSON.stringify(visit));
  } catch {}
}

async function readVisits(env, limit) {
  if (!env.ADMINS || typeof env.ADMINS.list !== 'function') return [];
  try {
    const listing = await env.ADMINS.list({ prefix: VISIT_PREFIX, limit });
    const keys = Array.isArray(listing?.keys) ? listing.keys : [];
    const records = await Promise.all(keys.map(async (key) => {
      try {
        const raw = await env.ADMINS.get(key.name);
        return raw ? JSON.parse(raw) : null;
      } catch {
        return null;
      }
    }));
    return records.filter((record) => record && typeof record === 'object');
  } catch {
    return [];
  }
}

function detectVpn(cf, { browserTz = '', nowMs = Date.now() } = {}) {
  const org = clean(cf?.asOrganization, 120);
  const asn = normalizeAsn(cf?.asn);

  if (org) {
    for (const [re, label] of VPN_PATTERNS) {
      if (re.test(org)) {
        return { vpn: true, reason: `${org} — ${label}${asn ? ` (AS${asn})` : ''}` };
      }
    }
  }

  if (asn) {
    const label = VPN_ASN.get(Number(asn));
    if (label) {
      return {
        vpn: true,
        reason: org ? `${org} — ${label} (AS${asn})` : `${label} (AS${asn})`,
      };
    }
  }

  if (browserTz) {
    const ipTz = clean(cf?.timezone, 64);
    if (ipTz) {
      const ipOffset = timeZoneOffsetMinutes(ipTz, nowMs);
      const browserOffset = timeZoneOffsetMinutes(browserTz, nowMs);
      if (ipOffset !== null && browserOffset !== null
        && Math.abs(ipOffset - browserOffset) >= TZ_MISMATCH_MIN_MINUTES) {
        return {
          vpn: true,
          reason: `Часовой пояс браузера ${browserTz} (${formatUtcOffset(browserOffset)}) `
            + `не совпадает с часовым поясом IP ${ipTz} (${formatUtcOffset(ipOffset)})`,
        };
      }
    }
  }

  return { vpn: false, reason: '' };
}

function normalizeAsn(value) {
  if (value === null || value === undefined) return '';
  const s = String(value).trim().replace(/^AS/i, '');
  return /^\d{1,10}$/.test(s) ? String(Number(s)) : '';
}

function sanitizeTimeZone(value) {
  const s = clean(value, 64);
  return /^[A-Za-z][A-Za-z0-9_+\-/]{1,63}$/.test(s) ? s : '';
}

// Смещение часового пояса от UTC в минутах для момента ms (например, Asia/Yekaterinburg -> 300).
function timeZoneOffsetMinutes(timeZone, ms) {
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
    }).formatToParts(new Date(ms));
    const map = {};
    for (const part of parts) {
      if (part.type !== 'literal') map[part.type] = Number(part.value);
    }
    const fields = [map.year, map.month, map.day, map.hour, map.minute, map.second];
    if (!fields.every(Number.isFinite)) return null;
    const asUtc = Date.UTC(map.year, map.month - 1, map.day, map.hour, map.minute, map.second);
    return Math.round((asUtc - Math.floor(ms / 1000) * 1000) / 60000);
  } catch {
    return null;
  }
}

function formatUtcOffset(minutes) {
  const sign = minutes >= 0 ? '+' : '-';
  const abs = Math.abs(minutes);
  const hours = Math.floor(abs / 60);
  const rest = abs % 60;
  return `UTC${sign}${hours}${rest ? ':' + String(rest).padStart(2, '0') : ''}`;
}

// Необязательная внешняя проверка IP по ключу proxycheck.io (бесплатный план — 1000 проверок/день).
// Срабатывает только если локальные признаки VPN не нашли; ошибки/таймаут игнорируются.
async function proxycheckLookup(env, ip) {
  const key = clean(typeof env.PROXYCHECK_KEY === 'string' ? env.PROXYCHECK_KEY : '', 128);
  if (!key || !/^[0-9a-fA-F.:]{3,45}$/.test(ip)) return null;
  const cache = (globalThis.__proxycheckCache ??= new Map());
  const now = Date.now();
  const cached = cache.get(ip);
  if (cached && now - cached.at < PROXYCHECK_CACHE_TTL_MS) return cached.result;
  if (cache.size > 500) {
    for (const [k, v] of cache) if (now - v.at >= PROXYCHECK_CACHE_TTL_MS) cache.delete(k);
    if (cache.size > 500) cache.clear();
  }
  let result = null;
  try {
    const url = `https://proxycheck.io/v2/${encodeURIComponent(ip)}?vpn=1&asn=1&risk=1&key=${encodeURIComponent(key)}`;
    const res = await fetch(url, {
      headers: { Accept: 'application/json', 'User-Agent': 'QcoldVisitBot/1.0' },
      signal: AbortSignal.timeout(1800),
    });
    if (res.ok) {
      const data = await res.json();
      if (data && data.status === 'ok' && data[ip] && typeof data[ip] === 'object') {
        result = interpretProxycheck(ip, data[ip]);
      }
    }
  } catch {}
  if (result) cache.set(ip, { at: now, result });
  return result;
}

function interpretProxycheck(ip, info) {
  const type = clean(typeof info.type === 'string' ? info.type : '', 40);
  const isProxy = String(info.proxy || '').toLowerCase() === 'yes';
  const operator = clean(
    info.operator && typeof info.operator.name === 'string' ? info.operator.name : '',
    60,
  );
  const provider = clean(typeof info.provider === 'string' ? info.provider : '', 80);
  const who = operator || provider || ip;
  const typeLabel = /^vpn$/i.test(type) ? 'VPN'
    : /^tor$/i.test(type) ? 'Tor'
      : /^hosting$/i.test(type) ? 'хостинг/дата-центр'
        : (type || 'прокси');
  if (isProxy) return { vpn: true, reason: `${who} — ${typeLabel} (proxycheck.io)` };
  if (/^hosting$/i.test(type)) {
    return { vpn: true, reason: `${provider || who} — хостинг/дата-центр (proxycheck.io)` };
  }
  return { vpn: false, reason: '' };
}

async function readAdmins(env) {
  let list = await kvGetJson(env.ADMINS, KV_ADMINS, []);
  if (!Array.isArray(list)) list = [];
  const admins = list.map((a) => {
    if (!a || typeof a !== 'object') return null;
    const id = normalizeId(a.id);
    if (!id) return null;
    return { id, name: clean(a.name, 64), addedAt: clean(a.addedAt, 40) };
  }).filter(Boolean);
  if (!admins.length && env.CHAT_ID && normalizeId(env.CHAT_ID)) {
    return [{ id: normalizeId(env.CHAT_ID), name: '', addedAt: '' }];
  }
  return admins;
}

async function readPending(env) {
  let list = await kvGetJson(env.ADMINS, KV_PENDING, []);
  if (!Array.isArray(list)) list = [];
  return list.map((p) => {
    if (!p || typeof p !== 'object') return null;
    const id = normalizeId(p.id);
    if (!id) return null;
    return { id, name: clean(p.name, 64), at: clean(p.at, 40) };
  }).filter(Boolean);
}

async function rememberPending(env, id, name) {
  if (!env.ADMINS) return;
  const pending = await readPending(env);
  const now = new Date().toISOString();
  const existing = pending.find((p) => p.id === id);
  if (existing) {
    existing.name = name || existing.name;
    existing.at = now;
  } else {
    pending.push({ id, name, at: now });
  }
  while (pending.length > MAX_PENDING) pending.shift();
  try { await kvPutJson(env.ADMINS, KV_PENDING, pending); } catch {}
}

async function lookupName(env, id) {
  if (!env.BOT_TOKEN) return '';
  const result = await tgApi(env, 'getChat', { chat_id: id });
  if (!result.ok || !result.data?.result) return '';
  const chat = result.data.result;
  if (chat.username) return `@${chat.username}`;
  return clean([chat.first_name, chat.last_name].filter(Boolean).join(' '), 64);
}

async function kvGetJson(kv, key, fallback) {
  if (!kv || typeof kv.get !== 'function') return fallback;
  try {
    const raw = await kv.get(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

async function kvPutJson(kv, key, value) {
  if (!kv || typeof kv.put !== 'function') throw new Error('KV is not configured');
  await kv.put(key, JSON.stringify(value));
}

function clean(value, max) {
  if (typeof value !== 'string') return '';
  return value.replace(/[\u0000-\u001f\u007f\u2028\u2029]/g, '').trim().slice(0, max);
}

function esc(value) {
  return String(value ?? '').replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
}

function safeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function localTime(ms, tz) {
  const date = new Date(ms);
  try {
    const parts = new Intl.DateTimeFormat('ru-RU', {
      timeZone: tz,
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
    }).formatToParts(date);
    const get = (type) => parts.find((p) => p.type === type)?.value || '';
    const dateLabel = `${get('day')}.${get('month')}.${get('year')}`;
    const time = `${get('hour')}:${get('minute')}:${get('second')}`;
    return {
      dateKey: `${get('year')}-${get('month')}-${get('day')}`,
      dateLabel,
      time,
      when: `${dateLabel}, ${time}`,
    };
  } catch {
    const iso = date.toISOString();
    return {
      dateKey: iso.slice(0, 10),
      dateLabel: iso.slice(0, 10),
      time: iso.slice(11, 19),
      when: `${iso.slice(0, 10)} ${iso.slice(11, 19)} UTC`,
    };
  }
}

function countryName(code) {
  if (!code) return '';
  try {
    const name = new Intl.DisplayNames(['ru'], { type: 'region' }).of(code);
    if (name && name !== code) return name;
  } catch {}
  return code;
}

function formatGeo(cf) {
  const parts = [];
  const push = (value) => {
    const s = clean(value, 80);
    if (s && !parts.some((p) => p.toLowerCase() === s.toLowerCase())) parts.push(s);
  };
  push(countryName(cf.country));
  push(cf.region);
  push(cf.city);
  return parts.join(', ') || 'неизвестно';
}

function parseUA(ua) {
  if (!ua) return 'неизвестно';
  if (/\b(?:bot|crawler|spider|slurp|bingpreview|facebookexternalhit|curl|wget)\b|HeadlessChrome/i.test(ua)) {
    return 'бот/краулер';
  }

  let device = 'компьютер';
  if (/iPad|Tablet|PlayBook|Silk/i.test(ua) || (/Android/i.test(ua) && !/Mobile/i.test(ua))) device = 'планшет';
  else if (/Mobi|iPhone|iPod|Android|Windows Phone/i.test(ua)) device = 'телефон';

  let os = '';
  let m;
  if ((m = ua.match(/Windows NT ([\d.]+)/))) {
    const map = { '10.0': 'Windows 10/11', '6.3': 'Windows 8.1', '6.2': 'Windows 8', '6.1': 'Windows 7' };
    os = map[m[1]] || `Windows ${m[1]}`;
  } else if ((m = ua.match(/Android[ /]([\d.]+)/))) os = `Android ${m[1]}`;
  else if ((m = ua.match(/(?:iPhone|CPU) OS ([\d_]+)/))) os = `iOS ${m[1].replace(/_/g, '.')}`;
  else if (/CrOS/.test(ua)) os = 'ChromeOS';
  else if ((m = ua.match(/Mac OS X ([\d_]+)/))) os = `macOS ${m[1].replace(/_/g, '.')}`;
  else if (/Linux/.test(ua)) os = 'Linux';

  const rules = [
    [/Telegram/i, 'Telegram', 0],
    [/YaBrowser\/([\d.]+)/i, 'Yandex Browser', 1],
    [/Edg(?:e|A|iOS)?\/([\d.]+)/i, 'Edge', 1],
    [/OPR\/([\d.]+)/i, 'Opera', 1],
    [/SamsungBrowser\/([\d.]+)/i, 'Samsung Internet', 1],
    [/FxiOS\/([\d.]+)/i, 'Firefox', 1],
    [/CriOS\/([\d.]+)/i, 'Chrome', 1],
    [/Firefox\/([\d.]+)/i, 'Firefox', 1],
    [/Chrome\/([\d.]+)/i, 'Chrome', 1],
    [/Version\/([\d.]+).*Safari/i, 'Safari', 1],
    [/Safari\/([\d.]+)/i, 'Safari', 1],
  ];
  let browser = 'неизвестный браузер';
  for (const [re, name, group] of rules) {
    const mm = ua.match(re);
    if (mm) {
      const version = group && mm[group] ? ' ' + mm[group].split('.')[0] : '';
      browser = name + version;
      break;
    }
  }
  return [browser, os, device].filter(Boolean).join(' · ');
}
