// Cloudflare Worker: принимает маяк визита с сайта, рассылает уведомления
// администраторам в Telegram и обслуживает вебхук бота + админ-API для GUI.
//
// Секреты (Settings -> Variables and Secrets):
//   BOT_TOKEN, ADMIN_KEY, WEBHOOK_SECRET
// Переменные:
//   OWNER_TZ (по умолчанию Asia/Yekaterinburg),
//   ALLOWED_ORIGIN (по умолчанию https://flowybio.github.io)
// KV-привязка: ADMINS (списки администраторов и ожидающих).
// Подробности: bot/README.md.

const DEFAULT_ORIGIN = 'https://flowybio.github.io';
const DEFAULT_TZ = 'Asia/Yekaterinburg';
const MAX_BODY = 2048;
const MAX_ADMIN_BODY = 4096;
const MAX_PENDING = 30;
const DUP_WINDOW_MS = 5000;
const KV_ADMINS = 'admins';
const KV_PENDING = 'pending';

export default {
  async fetch(request, env = {}) {
    const url = new URL(request.url);

    if (url.pathname === '/telegram') return handleTelegram(request, env);
    if (url.pathname === '/admin' || url.pathname.startsWith('/admin/')) {
      return handleAdmin(request, env, url);
    }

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

    const admins = await readAdmins(env);
    if (!admins.length) return reply(204);

    const tz = env.OWNER_TZ || DEFAULT_TZ;
    const when = formatTime(nowMs, tz);
    const geo = formatGeo(cf);
    const browser = parseUA(ua);
    const path = clean(body.path, 200) || '/';
    const ref = clean(body.ref, 300);
    const local = [clean(body.lang, 40), clean(body.screen, 40)].filter(Boolean).join(' · ');
    const provider = clean(cf.asOrganization, 120);

    const lines = [
      '🔔 <b>Новый визит на сайт</b>',
      `🕒 <b>Когда:</b> ${esc(when)} (${esc(tz)})`,
      `🌍 <b>Регион:</b> ${esc(geo)}`,
      `📡 <b>IP:</b> <code>${esc(ip)}</code>${provider ? ` · ${esc(provider)}` : ''}`,
      `🧭 <b>Браузер:</b> ${esc(browser)}`,
      `📄 <b>Страница:</b> ${esc(path)}${ref ? ` · откуда: ${esc(ref)}` : ' · прямой заход'}`,
    ];
    if (local) lines.push(`⚙️ ${esc(local)}`);
    const text = lines.join('\n');

    const results = await Promise.all(admins.map((admin) => tgApi(env, 'sendMessage', {
      chat_id: admin.id,
      text,
      parse_mode: 'HTML',
      link_preview_options: { is_disabled: true },
    })));
    if (!results.some((r) => r.ok)) return reply(502, 'telegram error');
    return reply(204);
  },
};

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

function formatTime(ms, tz) {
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
    return `${get('day')}.${get('month')}.${get('year')}, ${get('hour')}:${get('minute')}:${get('second')}`;
  } catch {
    return date.toISOString().replace('T', ' ').slice(0, 19) + ' UTC';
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
