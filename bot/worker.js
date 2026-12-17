// Cloudflare Worker: принимает маяк визита с сайта и пересылает его в Telegram.
// Секреты (Settings -> Variables and Secrets): BOT_TOKEN, CHAT_ID.
// Необязательные переменные: OWNER_TZ (по умолчанию Asia/Yekaterinburg),
// ALLOWED_ORIGIN (через запятую; по умолчанию https://flowybio.github.io).
// Подробная инструкция по установке: bot/README.md.

const DEFAULT_ORIGIN = 'https://flowybio.github.io';
const DEFAULT_TZ = 'Asia/Yekaterinburg';
const MAX_BODY = 2048;
const DUP_WINDOW_MS = 5000;

export default {
  async fetch(request, env = {}) {
    const url = new URL(request.url);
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
    if (!env.BOT_TOKEN || !env.CHAT_ID) return reply(500, 'not configured');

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

    let tg;
    try {
      tg = await fetch(`https://api.telegram.org/bot${env.BOT_TOKEN}/sendMessage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chat_id: env.CHAT_ID,
          text: lines.join('\n'),
          parse_mode: 'HTML',
          link_preview_options: { is_disabled: true },
        }),
      });
    } catch {
      return reply(502, 'telegram error');
    }
    if (!tg.ok) return reply(502, 'telegram error');
    return reply(204);
  },
};

function clean(value, max) {
  if (typeof value !== 'string') return '';
  return value.replace(/[\u0000-\u001f\u007f\u2028\u2029]/g, '').trim().slice(0, max);
}

function esc(value) {
  return String(value ?? '').replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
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
