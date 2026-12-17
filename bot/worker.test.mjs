import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import worker from './worker.js';

const ORIGIN = 'https://flowybio.github.io';
const TOKEN = '123456:TEST_TOKEN';
const ADMIN_KEY = 'test-admin-key';
const WEBHOOK_SECRET = 'test-webhook-secret';
const OWNER = { id: '555001', name: '@owner', addedAt: '2026-12-17T00:00:00.000Z' };
const realFetch = globalThis.fetch;
const realNow = Date.now;
let ipSeq = 0;

const nextIp = () => `203.0.113.${++ipSeq}`;

function makeKv(initial = {}) {
  const store = new Map(Object.entries(initial));
  return {
    store,
    async get(key) { return store.has(key) ? store.get(key) : null; },
    async put(key, value) { store.set(key, String(value)); },
    async delete(key) { store.delete(key); },
    async list({ prefix = '', limit = 1000, cursor } = {}) {
      const names = [...store.keys()].filter((k) => k.startsWith(prefix)).sort();
      const start = cursor ? Number(cursor) : 0;
      const max = Math.max(1, Math.min(1000, Number(limit) || 1000));
      const page = names.slice(start, start + max);
      const done = start + page.length >= names.length;
      return {
        keys: page.map((name) => ({ name })),
        list_complete: done,
        cursor: done ? undefined : String(start + page.length),
      };
    },
  };
}

function makeEnv({ admins = [OWNER], pending = [], ADMINS, ...overrides } = {}) {
  const kv = ADMINS !== undefined ? ADMINS : makeKv({
    admins: JSON.stringify(admins),
    pending: JSON.stringify(pending),
  });
  return {
    BOT_TOKEN: TOKEN,
    ADMIN_KEY,
    WEBHOOK_SECRET,
    OWNER_TZ: 'Asia/Yekaterinburg',
    ADMINS: kv,
    ...overrides,
  };
}

function stored(env, key) {
  return JSON.parse(env.ADMINS.store.get(key));
}

function makeRequest({ method = 'POST', path = '/hit', headers = {}, body, cf = {} } = {}) {
  const req = new Request('https://bot.example' + path, {
    method,
    headers: new Headers(headers),
    body: method === 'GET' || method === 'HEAD' ? undefined : body,
  });
  Object.defineProperty(req, 'cf', { value: cf, configurable: true });
  return req;
}

function mockTelegram(t, handler) {
  const calls = [];
  globalThis.fetch = async (url, init = {}) => {
    const u = String(url);
    const method = u.split('/').pop();
    let body = null;
    try { body = init.body ? JSON.parse(init.body) : null; } catch {}
    const call = { url: u, method, body };
    calls.push(call);
    if (handler) {
      const res = await handler(call);
      if (res) return res;
    }
    return new Response(JSON.stringify({ ok: true, result: true }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  };
  t.after(() => { globalThis.fetch = realFetch; });
  return calls;
}

function tgError(status, description = 'Bad Request') {
  return new Response(JSON.stringify({ ok: false, description }), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function freezeNow(t, ms) {
  Date.now = () => ms;
  t.after(() => { Date.now = realNow; });
}

function visit(overrides = {}) {
  const ip = overrides.ip || nextIp();
  const { ip: _ip, cf = {}, body = {}, headers: extraHeaders = {}, ...rest } = overrides;
  return makeRequest({
    headers: {
      Origin: ORIGIN,
      'Content-Type': 'text/plain;charset=UTF-8',
      'CF-Connecting-IP': ip,
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
      ...extraHeaders,
    },
    body: JSON.stringify({ path: '/', ref: '', lang: 'ru-RU', screen: '1920x1080', ...body }),
    cf: { country: 'RU', region: 'Sverdlovsk Oblast', city: 'Yekaterinburg', asOrganization: 'Rostelecom', ...cf },
    ...rest,
  });
}

function adminRequest(method, path, { key = ADMIN_KEY, body } = {}) {
  const headers = {};
  if (key) headers['X-Admin-Key'] = key;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  return makeRequest({ method, path, headers, body: body === undefined ? undefined : JSON.stringify(body) });
}

function webhookRequest(update, { secret = WEBHOOK_SECRET } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (secret !== null) headers['X-Telegram-Bot-Api-Secret-Token'] = secret;
  return makeRequest({ method: 'POST', path: '/telegram', headers, body: JSON.stringify(update) });
}

function apiRequest(method, path, { token, body, origin = ORIGIN, ip } = {}) {
  const headers = {};
  if (origin) headers.Origin = origin;
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (ip) headers['CF-Connecting-IP'] = ip;
  return makeRequest({ method, path, headers, body: body === undefined ? undefined : JSON.stringify(body) });
}

function messageUpdate({ id = 900001, username = 'stranger', first_name = 'Вася', chatId = id, text = '/start' } = {}) {
  return {
    update_id: 1,
    message: {
      message_id: 10,
      from: { id, is_bot: false, first_name, username },
      chat: { id: chatId, type: 'private' },
      date: 1700000000,
      text,
    },
  };
}

test('визит уходит всем администраторам', async (t) => {
  freezeNow(t, Date.UTC(2026, 11, 17, 10, 30, 0));
  const calls = mockTelegram(t);
  const env = makeEnv({ admins: [OWNER, { id: '555002', name: '@friend', addedAt: '' }] });
  const ip = nextIp();
  const req = visit({
    ip,
    headers: {
      'User-Agent': 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
    },
    body: { path: '/', ref: '', lang: 'ru-RU', screen: '412x915' },
  });

  const res = await worker.fetch(req, env);
  assert.equal(res.status, 204);
  assert.equal(res.headers.get('Access-Control-Allow-Origin'), ORIGIN);
  assert.equal(calls.length, 2);
  assert.deepEqual(calls.map((c) => c.body.chat_id), ['555001', '555002']);
  for (const call of calls) {
    assert.equal(call.url, `https://api.telegram.org/bot${TOKEN}/sendMessage`);
    assert.equal(call.body.parse_mode, 'HTML');
    assert.deepEqual(call.body.link_preview_options, { is_disabled: true });
    assert.equal(
      call.body.text,
      [
        '🔔 <b>Новый визит на сайт</b>',
        '🕒 <b>Когда:</b> 17.12.2026, 15:30:00 (Asia/Yekaterinburg)',
        '🌍 <b>Регион:</b> Россия, Sverdlovsk Oblast, Yekaterinburg',
        `📡 <b>IP:</b> <code>${ip}</code> · Rostelecom`,
        '🧭 <b>Браузер:</b> Chrome 131 · Android 14 · телефон',
        '📄 <b>Страница:</b> / · прямой заход',
        '⚙️ ru-RU · 412x915',
      ].join('\n'),
    );
  }
});

test('если один админ недоступен, остальные всё равно получают визит', async (t) => {
  const calls = mockTelegram(t, ({ body }) => (
    body.chat_id === '555001' ? tgError(403, 'Forbidden: bot was blocked by the user') : null
  ));
  const env = makeEnv({ admins: [OWNER, { id: '555002', name: '', addedAt: '' }] });
  const res = await worker.fetch(visit(), env);
  assert.equal(res.status, 204);
  assert.equal(calls.length, 2);
});

test('если Telegram не принял ни одного получателя — 502', async (t) => {
  mockTelegram(t, () => tgError(400, 'Bad Request: chat not found'));
  const res = await worker.fetch(visit(), makeEnv());
  assert.equal(res.status, 502);
  assert.equal(await res.text(), 'telegram error');
});

test('без администраторов визит возвращает 204 и не зовёт Telegram', async (t) => {
  const calls = mockTelegram(t);
  const res = await worker.fetch(visit(), makeEnv({ admins: [] }));
  assert.equal(res.status, 204);
  assert.equal(calls.length, 0);
});

test('HTML и управляющие символы экранируются, поля обрезаются', async (t) => {
  const calls = mockTelegram(t);
  const req = visit({
    body: {
      path: '/x\u0000<script>',
      ref: 'https://evil.example/?a=1&b=<b>',
      lang: 'ru\u0007-RU',
      screen: '1'.repeat(100) + 'x' + '2'.repeat(100),
    },
    cf: { country: 'DE', region: '<Munich>', city: 'Munich', asOrganization: 'A&B' },
  });

  const res = await worker.fetch(req, makeEnv());
  assert.equal(res.status, 204);
  const text = calls.at(-1).body.text;
  assert.ok(text.includes('📄 <b>Страница:</b> /x&lt;script&gt; · откуда: https://evil.example/?a=1&amp;b=&lt;b&gt;'));
  assert.ok(text.includes(`<code>${req.headers.get('CF-Connecting-IP')}</code> · A&amp;B`));
  assert.ok(text.includes('Германия, &lt;Munich&gt;'));
  assert.ok(text.includes('⚙️ ru-RU · ' + '1'.repeat(40)));
  assert.ok(!text.includes('<script>'));
  assert.ok(!text.includes('\u0000'));
  assert.ok(!text.includes('\u0007'));
});

test('CORS preflight: свой Origin получает 204, чужой 403', async (t) => {
  mockTelegram(t);
  const env = makeEnv();
  const ok = await worker.fetch(makeRequest({
    method: 'OPTIONS',
    headers: { Origin: ORIGIN, 'Access-Control-Request-Method': 'POST' },
  }), env);
  assert.equal(ok.status, 204);
  assert.equal(ok.headers.get('Access-Control-Allow-Origin'), ORIGIN);
  assert.equal(ok.headers.get('Access-Control-Allow-Methods'), 'POST, OPTIONS');

  const bad = await worker.fetch(makeRequest({
    method: 'OPTIONS',
    headers: { Origin: 'https://evil.example' },
  }), env);
  assert.equal(bad.status, 403);
  assert.equal(bad.headers.get('Access-Control-Allow-Origin'), ORIGIN);
});

test('чужой Origin и запрос без Origin отклоняются без Telegram', async (t) => {
  const calls = mockTelegram(t);
  const env = makeEnv();
  for (const headers of [{ Origin: 'https://evil.example' }, {}]) {
    const res = await worker.fetch(makeRequest({
      headers: { ...headers, 'CF-Connecting-IP': nextIp() },
      body: '{}',
    }), env);
    assert.equal(res.status, 403);
  }
  assert.equal(calls.length, 0);
});

test('маршруты и методы', async (t) => {
  const calls = mockTelegram(t);
  const env = makeEnv();
  const health = await worker.fetch(makeRequest({ method: 'GET', path: '/health' }), env);
  assert.equal(health.status, 200);
  assert.equal(await health.text(), 'ok');

  assert.equal((await worker.fetch(makeRequest({ method: 'GET', path: '/other' }), env)).status, 404);
  assert.equal((await worker.fetch(makeRequest({ method: 'GET' }), env)).status, 405);
  assert.equal(calls.length, 0);
});

test('без BOT_TOKEN визит возвращает 500 и не шлёт запрос', async (t) => {
  const calls = mockTelegram(t);
  const res = await worker.fetch(visit(), makeEnv({ BOT_TOKEN: '' }));
  assert.equal(res.status, 500);
  assert.equal(await res.text(), 'not configured');
  assert.equal(calls.length, 0);
});

test('слишком большое тело визита отклоняется', async (t) => {
  const calls = mockTelegram(t);
  const res = await worker.fetch(visit({ body: { path: '/', ref: 'x'.repeat(3000) } }), makeEnv());
  assert.equal(res.status, 413);
  assert.equal(calls.length, 0);
});

test('быстрый повтор с того же IP не создаёт второе сообщение', async (t) => {
  let now = Date.UTC(2026, 11, 17, 12, 0, 0);
  Date.now = () => now;
  t.after(() => { Date.now = realNow; });
  const calls = mockTelegram(t);
  const env = makeEnv();
  const ip = nextIp();

  assert.equal((await worker.fetch(visit({ ip }), env)).status, 204);
  now += 1000;
  assert.equal((await worker.fetch(visit({ ip }), env)).status, 204);
  assert.equal(calls.length, 1);

  now += 6000;
  assert.equal((await worker.fetch(visit({ ip }), env)).status, 204);
  assert.equal(calls.length, 2);
});

test('ошибка сети при обращении к Telegram возвращает 502', async (t) => {
  globalThis.fetch = async () => { throw new Error('network down'); };
  t.after(() => { globalThis.fetch = realFetch; });
  const res = await worker.fetch(visit(), makeEnv());
  assert.equal(res.status, 502);
  assert.equal(await res.text(), 'telegram error');
});

test('разбор User-Agent: браузер, ОС, устройство', async (t) => {
  const calls = mockTelegram(t);
  const env = makeEnv();
  const cases = [
    [
      'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1',
      'Safari 17 · iOS 17.5 · телефон',
    ],
    [
      'Mozilla/5.0 (iPad; CPU OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1',
      'Safari 17 · iOS 17.5 · планшет',
    ],
    [
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:133.0) Gecko/20100101 Firefox/133.0',
      'Firefox 133 · Windows 10/11 · компьютер',
    ],
    [
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0',
      'Edge 131 · Windows 10/11 · компьютер',
    ],
    [
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 YaBrowser/24.10.0.0 Safari/537.36',
      'Yandex Browser 24 · Windows 10/11 · компьютер',
    ],
    [
      'Mozilla/5.0 (Linux; Android 13; SM-S911B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36 Telegram-Android/10.14.2',
      'Telegram · Android 13 · телефон',
    ],
    [
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15',
      'Safari 17 · macOS 10.15.7 · компьютер',
    ],
    [
      'Mozilla/5.0 (X11; CrOS x86_64 14541.0.0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
      'Chrome 131 · ChromeOS · компьютер',
    ],
    [
      'Mozilla/5.0 (Linux; Android 14; SM-X910) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
      'Chrome 131 · Android 14 · планшет',
    ],
    [
      'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)',
      'бот/краулер',
    ],
    ['', 'неизвестно'],
  ];

  for (const [ua, expected] of cases) {
    const req = visit({ headers: { 'User-Agent': ua } });
    assert.equal((await worker.fetch(req, env)).status, 204);
    assert.ok(calls.at(-1).body.text.includes(`🧭 <b>Браузер:</b> ${expected}`), `${ua} -> ${expected}`);
  }
});

test('регион без данных Cloudflare и дубли города/области', async (t) => {
  const calls = mockTelegram(t);
  const env = makeEnv();
  assert.equal((await worker.fetch(visit({ cf: { country: '', region: '', city: '', asOrganization: '' } }), env)).status, 204);
  assert.ok(calls.at(-1).body.text.includes('🌍 <b>Регион:</b> неизвестно'));

  assert.equal((await worker.fetch(visit({ cf: { country: 'RU', region: 'Moscow', city: 'Moscow', asOrganization: '' } }), env)).status, 204);
  assert.ok(calls.at(-1).body.text.includes('🌍 <b>Регион:</b> Россия, Moscow\n'));
});

test('некорректный JSON визита не ломает обработку', async (t) => {
  const calls = mockTelegram(t);
  const req = makeRequest({
    headers: {
      Origin: ORIGIN,
      'Content-Type': 'text/plain',
      'CF-Connecting-IP': nextIp(),
      'User-Agent': 'Mozilla/5.0',
    },
    body: '{not json',
  });
  assert.equal((await worker.fetch(req, makeEnv())).status, 204);
  assert.ok(calls.at(-1).body.text.includes('📄 <b>Страница:</b> / · прямой заход'));
});

// --- Админ-API ---

test('админ-API: без ключа и с неверным ключом — 401', async (t) => {
  const calls = mockTelegram(t);
  const env = makeEnv();
  assert.equal((await worker.fetch(adminRequest('GET', '/admin/list', { key: '' }), env)).status, 401);
  assert.equal((await worker.fetch(adminRequest('GET', '/admin/list', { key: 'wrong' }), env)).status, 401);
  assert.equal((await worker.fetch(adminRequest('GET', '/admin/list', { key: 'x'.repeat(ADMIN_KEY.length) }), env)).status, 401);
  assert.equal(calls.length, 0);
});

test('админ-API: список администраторов и ожидающих', async (t) => {
  mockTelegram(t);
  const env = makeEnv({ pending: [{ id: '900001', name: '@stranger', at: '2026-12-17T10:00:00.000Z' }] });
  const res = await worker.fetch(adminRequest('GET', '/admin/list'), env);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('Cache-Control'), 'no-store');
  assert.deepEqual(await res.json(), {
    ok: true,
    admins: [OWNER],
    pending: [{ id: '900001', name: '@stranger', at: '2026-12-17T10:00:00.000Z' }],
  });
});

test('админ-API: добавление админа по ID сохраняет его и убирает из ожидающих', async (t) => {
  const calls = mockTelegram(t);
  const env = makeEnv({ pending: [{ id: '900001', name: '@friend', at: '2026-12-17T10:00:00.000Z' }] });
  const res = await worker.fetch(adminRequest('POST', '/admin/add', { body: { id: '900001', name: '@friend' } }), env);
  assert.equal(res.status, 200);
  const data = await res.json();
  assert.equal(data.ok, true);
  assert.deepEqual(data.admins.map((a) => a.id), [OWNER.id, '900001']);
  assert.equal(data.admins[1].name, '@friend');
  assert.ok(data.admins[1].addedAt);
  assert.deepEqual(stored(env, 'admins').map((a) => a.id), [OWNER.id, '900001']);
  assert.deepEqual(stored(env, 'pending'), []);
  assert.equal(calls.length, 0);
});

test('админ-API: если имя не указано, берётся из Telegram getChat', async (t) => {
  const calls = mockTelegram(t, ({ method }) => {
    if (method === 'getChat') {
      return new Response(JSON.stringify({ ok: true, result: { id: 900002, username: 'newadmin' } }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    return null;
  });
  const env = makeEnv();
  const res = await worker.fetch(adminRequest('POST', '/admin/add', { body: { id: 900002 } }), env);
  assert.equal(res.status, 200);
  const data = await res.json();
  assert.equal(data.admins.at(-1).name, '@newadmin');
  assert.equal(calls[0].method, 'getChat');
  assert.deepEqual(calls[0].body, { chat_id: '900002' });
});

test('админ-API: повторное добавление обновляет имя, но не плодит дубли', async (t) => {
  mockTelegram(t);
  const env = makeEnv();
  const res = await worker.fetch(adminRequest('POST', '/admin/add', { body: { id: OWNER.id, name: '@owner_new' } }), env);
  assert.equal(res.status, 200);
  const data = await res.json();
  assert.equal(data.admins.filter((a) => a.id === OWNER.id).length, 1);
  assert.equal(data.admins[0].name, '@owner_new');
  assert.equal(data.admins[0].addedAt, OWNER.addedAt);
});

test('админ-API: неверный ID — 400', async (t) => {
  mockTelegram(t);
  const env = makeEnv();
  for (const id of ['abc', '@username', '-12345', '0', '', 12]) {
    const res = await worker.fetch(adminRequest('POST', '/admin/add', { body: { id } }), env);
    assert.equal(res.status, 400);
    assert.equal((await res.json()).error, 'invalid id');
  }
});

test('админ-API: удаление админа', async (t) => {
  mockTelegram(t);
  const env = makeEnv({ admins: [OWNER, { id: '555002', name: '', addedAt: '' }] });
  const res = await worker.fetch(adminRequest('POST', '/admin/remove', { body: { id: OWNER.id } }), env);
  assert.equal(res.status, 200);
  const data = await res.json();
  assert.deepEqual(data.admins.map((a) => a.id), ['555002']);
  assert.deepEqual(stored(env, 'admins').map((a) => a.id), ['555002']);
});

test('админ-API: set-webhook передаёт URL и secret_token в Telegram', async (t) => {
  const calls = mockTelegram(t);
  const env = makeEnv();
  const res = await worker.fetch(adminRequest('POST', '/admin/set-webhook'), env);
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { ok: true, result: true });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].method, 'setWebhook');
  assert.deepEqual(calls[0].body, {
    url: 'https://bot.example/telegram',
    allowed_updates: ['message'],
    drop_pending_updates: false,
    secret_token: WEBHOOK_SECRET,
  });
});

test('админ-API: ошибка Telegram при set-webhook — 502', async (t) => {
  mockTelegram(t, () => tgError(401, 'Unauthorized'));
  const res = await worker.fetch(adminRequest('POST', '/admin/set-webhook'), makeEnv());
  assert.equal(res.status, 502);
  assert.equal((await res.json()).error, 'Unauthorized');
});

test('админ-API: telegram-me и отсутствие KV', async (t) => {
  mockTelegram(t, ({ method }) => {
    if (method === 'getMe') {
      return new Response(JSON.stringify({ ok: true, result: { id: 1, is_bot: true, username: 'test_bot' } }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    return null;
  });
  const env = makeEnv();
  const res = await worker.fetch(adminRequest('GET', '/admin/telegram-me'), env);
  assert.equal(res.status, 200);
  assert.equal((await res.json()).result.username, 'test_bot');

  const noKv = makeEnv({ ADMINS: null });
  assert.equal((await worker.fetch(adminRequest('GET', '/admin/list'), noKv)).status, 500);
});

test('админ-API: Bearer-токен тоже принимается, неизвестный путь — 404', async (t) => {
  mockTelegram(t);
  const env = makeEnv();
  const res = await worker.fetch(makeRequest({
    method: 'GET',
    path: '/admin/list',
    headers: { Authorization: `Bearer ${ADMIN_KEY}` },
  }), env);
  assert.equal(res.status, 200);
  assert.equal((await worker.fetch(adminRequest('GET', '/admin/nope'), env)).status, 404);
});

// --- Вебхук Telegram ---

test('вебхук: без секрета и с неверным секретом — 403', async (t) => {
  const calls = mockTelegram(t);
  const env = makeEnv();
  const update = messageUpdate();
  assert.equal((await worker.fetch(webhookRequest(update, { secret: null }), env)).status, 403);
  assert.equal((await worker.fetch(webhookRequest(update, { secret: 'wrong' }), env)).status, 403);
  assert.equal(calls.length, 0);
});

test('вебхук: незнакомец получает вежливый отказ и попадает в ожидающие', async (t) => {
  const calls = mockTelegram(t);
  const env = makeEnv({ pending: [] });
  const update = messageUpdate({ id: 900001, username: 'stranger', chatId: 900001, text: '/start' });
  const res = await worker.fetch(webhookRequest(update), env);
  assert.equal(res.status, 200);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].method, 'sendMessage');
  assert.equal(calls[0].body.chat_id, 900001);
  assert.equal(calls[0].body.parse_mode, 'HTML');
  assert.equal(
    calls[0].body.text,
    '⛔ <b>@stranger, это приватный бот. Доступ только для администраторов сайта.</b>',
  );
  assert.deepEqual(stored(env, 'pending'), [{
    id: '900001',
    name: '@stranger',
    at: stored(env, 'pending')[0].at,
  }]);
  assert.ok(stored(env, 'pending')[0].at);
});

test('вебхук: незнакомец без username, повтор не плодит записи', async (t) => {
  const calls = mockTelegram(t);
  const env = makeEnv({ pending: [] });
  const update = messageUpdate({ id: 900003, username: null, first_name: 'Пётр', text: 'привет' });
  await worker.fetch(webhookRequest(update), env);
  await worker.fetch(webhookRequest(update), env);
  assert.equal(calls.length, 2);
  assert.equal(calls[0].body.text, '⛔ <b>Пётр, это приватный бот. Доступ только для администраторов сайта.</b>');
  assert.equal(stored(env, 'pending').length, 1);
  assert.equal(stored(env, 'pending')[0].id, '900003');
});

test('вебхук: ожидающие ограничены 30 последними', async (t) => {
  mockTelegram(t);
  const pending = Array.from({ length: 30 }, (_, i) => ({ id: String(900100 + i), name: '', at: 'x' }));
  const env = makeEnv({ pending });
  await worker.fetch(webhookRequest(messageUpdate({ id: 900999, username: 'new', text: '/start' })), env);
  const list = stored(env, 'pending');
  assert.equal(list.length, 30);
  assert.equal(list[0].id, '900101');
  assert.equal(list.at(-1).id, '900999');
});

test('вебхук: администратор получает подтверждение на /start, имя обновляется', async (t) => {
  const calls = mockTelegram(t);
  const env = makeEnv({ admins: [OWNER], pending: [] });
  const update = messageUpdate({ id: 555001, username: 'owner_new', chatId: 555001, text: '/start' });
  const res = await worker.fetch(webhookRequest(update), env);
  assert.equal(res.status, 200);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].body.chat_id, 555001);
  assert.ok(calls[0].body.text.includes('✅ <b>Вы администратор.</b>'));
  assert.equal(stored(env, 'admins')[0].name, '@owner_new');
  assert.deepEqual(stored(env, 'pending'), []);
});

test('вебхук: сообщение админа не /start не вызывает ответа', async (t) => {
  const calls = mockTelegram(t);
  const env = makeEnv();
  const res = await worker.fetch(webhookRequest(messageUpdate({ id: 555001, username: 'owner', text: 'привет' })), env);
  assert.equal(res.status, 200);
  assert.equal(calls.length, 0);
});

test('вебхук: добавляет в pending и при ошибке ответа Telegram', async (t) => {
  mockTelegram(t, () => tgError(403, 'Forbidden'));
  const env = makeEnv({ pending: [] });
  const res = await worker.fetch(webhookRequest(messageUpdate({ id: 900004, username: 'user4', text: '/start' })), env);
  assert.equal(res.status, 200);
  assert.deepEqual(stored(env, 'pending').map((p) => p.id), ['900004']);
});

test('вебхук: плохой JSON — 400, чужой тип update — 200 без действий', async (t) => {
  const calls = mockTelegram(t);
  const env = makeEnv();
  const bad = makeRequest({
    method: 'POST',
    path: '/telegram',
    headers: { 'X-Telegram-Bot-Api-Secret-Token': WEBHOOK_SECRET, 'Content-Type': 'application/json' },
    body: '{oops',
  });
  assert.equal((await worker.fetch(bad, env)).status, 400);
  assert.equal((await worker.fetch(webhookRequest({ update_id: 5, edited_message: {} }), env)).status, 200);
  assert.equal(calls.length, 0);
});

// --- Маяк ---

const beaconSource = fs.readFileSync(new URL('./beacon.js', import.meta.url), 'utf8');

function runBeacon(source, { referrer = 'https://t.me/NoMetaPlse', prerendering = false } = {}) {
  const calls = [];
  const listeners = [];
  const sandbox = {
    location: { origin: ORIGIN, pathname: '/', search: '' },
    document: {
      referrer,
      prerendering,
      addEventListener(type, fn) { listeners.push({ type, fn }); },
    },
    navigator: { language: 'ru-RU' },
    screen: { width: 412, height: 915 },
    Intl: { DateTimeFormat: () => ({ resolvedOptions: () => ({ timeZone: 'Asia/Yekaterinburg' }) }) },
    fetch: (url, init) => {
      calls.push({ url, init });
      return Promise.resolve(new Response(null, { status: 204 }));
    },
    setTimeout: (fn) => { fn(); return 1; },
  };
  vm.runInNewContext(source, sandbox);
  return { calls, listeners };
}

test('beacon: без ENDPOINT ничего не отправляет', () => {
  const src = beaconSource.replace(/const ENDPOINT = '[^']*';/, "const ENDPOINT = '';");
  const { calls, listeners } = runBeacon(src);
  assert.equal(calls.length, 0);
  assert.equal(listeners.length, 0);
});

test('beacon: отправляет один POST с нужными полями', () => {
  const src = beaconSource.replace(/const ENDPOINT = '[^']*';/, "const ENDPOINT = 'https://bot.example/hit';");
  const { calls } = runBeacon(src);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'https://bot.example/hit');
  assert.equal(calls[0].init.method, 'POST');
  assert.equal(calls[0].init.mode, 'cors');
  assert.equal(calls[0].init.keepalive, true);
  assert.equal(calls[0].init.body, JSON.stringify({
    path: '/',
    ref: 'https://t.me/NoMetaPlse',
    lang: 'ru-RU',
    screen: '412x915',
    tz: 'Asia/Yekaterinburg',
  }));
});

test('beacon: свой referrer не отправляется, prerender ждёт активации', () => {
  const src = beaconSource.replace(/const ENDPOINT = '[^']*';/, "const ENDPOINT = 'https://bot.example/hit';");
  const { calls, listeners } = runBeacon(src, { referrer: ORIGIN + '/old', prerendering: true });
  assert.equal(calls.length, 0);
  assert.equal(listeners.length, 1);
  assert.equal(listeners[0].type, 'prerenderingchange');
  listeners[0].fn();
  assert.equal(calls.length, 1);
  assert.equal(JSON.parse(calls[0].init.body).ref, '');
});

// --- Журнал визитов, VPN-детектор и веб-панель ---

test('VPN-детектор: помечает VPN/хостинг и не трогает обычных провайдеров', async (t) => {
  const calls = mockTelegram(t);
  const env = makeEnv();
  const cases = [
    ['M247 Europe SRL', 'VPN/хостинг-провайдер'],
    ['DigitalOcean, LLC', 'облако/хостинг'],
    ['NordVPN', 'NordVPN'],
    ['Hetzner Online GmbH', 'облако/хостинг'],
    ['Best VPN Provider Ltd', 'VPN/хостинг (название провайдера)'],
    ['Rostelecom', false],
    ['MTS PJSC', false],
    ['', false],
  ];
  for (const [org, expected] of cases) {
    const req = visit({ cf: { asOrganization: org } });
    assert.equal((await worker.fetch(req, env)).status, 204);
    const text = calls.at(-1).body.text;
    if (expected === false) {
      assert.ok(!text.includes('VPN/хостинг:'), org);
    } else {
      assert.ok(
        text.includes(`⚠️ <b>VPN/хостинг:</b> похоже — ${org} — ${expected}`),
        `${org} -> ${text}`,
      );
    }
  }
  const visits = [...env.ADMINS.store.entries()]
    .filter(([key]) => key.startsWith('visit:'))
    .map(([, raw]) => JSON.parse(raw));
  const m247 = visits.find((v) => v.provider === 'M247 Europe SRL');
  assert.equal(m247.vpn, true);
  assert.equal(m247.vpnReason, 'M247 Europe SRL — VPN/хостинг-провайдер');
  const mts = visits.find((v) => v.provider === 'MTS PJSC');
  assert.equal(mts.vpn, false);
  assert.equal(mts.vpnReason, '');
  const moscow = visits.find((v) => v.provider === 'Rostelecom');
  assert.equal(moscow.vpn, false);
  const empty = visits.find((v) => v.provider === '');
  assert.equal(empty.vpn, false);
});

test('VPN-детектор: ASN, новые бренды и несовпадение часового пояса', async (t) => {
  freezeNow(t, Date.UTC(2026, 11, 17, 9, 0, 0));
  const calls = mockTelegram(t);
  const env = makeEnv();

  const send = async (overrides) => {
    const res = await worker.fetch(visit(overrides), env);
    assert.equal(res.status, 204);
    return calls.at(-1).body.text;
  };

  // ASN ловит VPN, даже если в названии провайдера нет «vpn»
  let text = await send({ cf: { asOrganization: '31173 Services AB', asn: 39351 } });
  assert.ok(text.includes('31173 Services AB — Mullvad VPN (AS39351)'), text);
  text = await send({ cf: { asOrganization: '', asn: '9009' } });
  assert.ok(text.includes('M247 — VPN/хостинг-провайдер (AS9009)'), text);
  text = await send({ cf: { asOrganization: 'Cloudflare, Inc.', asn: 13335 } });
  assert.ok(text.includes('Cloudflare WARP / iCloud Private Relay (AS13335)'), text);
  text = await send({ cf: { asOrganization: 'Stiftung Erneuerbare Freiheit', asn: 60729 } });
  assert.ok(text.includes('Tor-выход (Artikel10) (AS60729)'), text);
  text = await send({ cf: { asOrganization: 'Rostelecom', asn: 12389 } });
  assert.ok(!text.includes('VPN/хостинг:'), text);

  // новые VPN-бренды и хостинги по названию
  for (const org of ['Surfshark Ltd', 'HideMy.name', 'Browsec LLC', 'Netcup GmbH', 'RUVDS.com', 'Hetzner Online GmbH']) {
    text = await send({ cf: { asOrganization: org } });
    assert.ok(text.includes('VPN/хостинг:'), `${org}: ${text}`);
  }

  // Часовой пояс браузера не совпадает с IP: Москва (UTC+3) vs Берлин (UTC+1) -> флаг
  text = await send({
    cf: { asOrganization: 'Rostelecom', timezone: 'Europe/Berlin' },
    body: { tz: 'Europe/Moscow' },
  });
  assert.ok(text.includes('VPN/хостинг:'), text);
  assert.ok(text.includes('Europe/Moscow (UTC+3)'), text);
  assert.ok(text.includes('Europe/Berlin (UTC+1)'), text);
  assert.ok(text.includes('не совпадает'), text);

  // тот же пояс под другим именем — не флаг
  text = await send({
    cf: { asOrganization: 'Rostelecom', timezone: 'Europe/Moscow' },
    body: { tz: 'Europe/Istanbul' },
  });
  assert.ok(!text.includes('VPN/хостинг:'), text);

  // старый маяк без tz — не флаг
  text = await send({ cf: { asOrganization: 'Rostelecom', timezone: 'Europe/Berlin' } });
  assert.ok(!text.includes('VPN/хостинг:'), text);

  // мусорный tz не ломает обработку
  text = await send({
    cf: { asOrganization: 'Rostelecom', timezone: 'Europe/Berlin' },
    body: { tz: '<script>alert(1)</script>' },
  });
  assert.ok(!text.includes('VPN/хостинг:'), text);

  const visits = [...env.ADMINS.store.entries()]
    .filter(([key]) => key.startsWith('visit:'))
    .map(([, raw]) => JSON.parse(raw));
  const mullvad = visits.find((v) => v.provider === '31173 Services AB');
  assert.equal(mullvad.vpn, true);
  assert.ok(mullvad.vpnReason.includes('AS39351'));
  assert.equal(mullvad.browserTz, '');
  const tzFlagged = visits.find((v) => v.browserTz === 'Europe/Moscow');
  assert.equal(tzFlagged.vpn, true);
  assert.ok(tzFlagged.vpnReason.includes('не совпадает'));
  const istanbul = visits.find((v) => v.browserTz === 'Europe/Istanbul');
  assert.equal(istanbul.vpn, false);
});

test('VPN-детектор: проверка proxycheck.io по ключу и кэш', async (t) => {
  let now = realNow();
  Date.now = () => now;
  t.after(() => { Date.now = realNow; });
  const ip = nextIp();
  const env = makeEnv({ PROXYCHECK_KEY: 'pc-test-key' });
  const pcCalls = [];
  const calls = mockTelegram(t, async (call) => {
    if (call.url.startsWith('https://proxycheck.io/v2/')) {
      pcCalls.push(call.url);
      return new Response(JSON.stringify({
        status: 'ok',
        [ip]: {
          proxy: 'yes',
          type: 'VPN',
          provider: '31173 Services AB',
          operator: { name: 'Mullvad' },
        },
      }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    return undefined;
  });

  let res = await worker.fetch(visit({ ip, cf: { asOrganization: 'Opaque Network LLC', asn: 12345 } }), env);
  assert.equal(res.status, 204);
  assert.equal(pcCalls.length, 1);
  assert.ok(pcCalls[0].includes(`/v2/${ip}?vpn=1`));
  assert.ok(pcCalls[0].includes('key=pc-test-key'));
  let text = calls.at(-1).body.text;
  assert.ok(text.includes('Mullvad — VPN (proxycheck.io)'), text);
  let saved = [...env.ADMINS.store.entries()]
    .filter(([key]) => key.startsWith('visit:')).map(([, raw]) => JSON.parse(raw))
    .find((v) => v.ip === ip);
  assert.equal(saved.vpn, true);
  assert.equal(saved.vpnReason, 'Mullvad — VPN (proxycheck.io)');

  // повторный визит спустя 10 секунд: результат из кэша, внешний запрос не повторяется
  now += 10_000;
  res = await worker.fetch(visit({ ip, cf: { asOrganization: 'Opaque Network LLC', asn: 12345 } }), env);
  assert.equal(res.status, 204);
  assert.equal(pcCalls.length, 1);
  assert.ok(calls.at(-1).body.text.includes('Mullvad — VPN (proxycheck.io)'));
});

test('VPN-детектор: proxycheck не нужен при локальном флаге, сбой не ломает визит', async (t) => {
  const env = makeEnv({ PROXYCHECK_KEY: 'pc-test-key' });
  let pcCalls = 0;
  const calls = mockTelegram(t, async (call) => {
    if (call.url.startsWith('https://proxycheck.io/v2/')) {
      pcCalls += 1;
      throw new Error('proxycheck down');
    }
    return undefined;
  });

  // локально уже помечен — внешний запрос не делается
  let res = await worker.fetch(visit({ cf: { asOrganization: 'M247 Europe SRL' } }), env);
  assert.equal(res.status, 204);
  assert.equal(pcCalls, 0);
  assert.ok(calls.at(-1).body.text.includes('M247 Europe SRL'));

  // внешний сервис упал — визит всё равно сохранён и отправлен, VPN не помечен
  const ip = nextIp();
  res = await worker.fetch(visit({ ip, cf: { asOrganization: 'Opaque Network LLC', asn: 12345 } }), env);
  assert.equal(res.status, 204);
  assert.equal(pcCalls, 1);
  assert.ok(!calls.at(-1).body.text.includes('VPN/хостинг:'));
  const saved = [...env.ADMINS.store.entries()]
    .filter(([key]) => key.startsWith('visit:')).map(([, raw]) => JSON.parse(raw))
    .find((v) => v.ip === ip);
  assert.equal(saved.vpn, false);
});

test('журнал: визит сохраняется в KV даже без администраторов', async (t) => {
  freezeNow(t, Date.UTC(2026, 11, 17, 9, 0, 0));
  const calls = mockTelegram(t);
  const env = makeEnv({ admins: [] });
  const ip = nextIp();
  assert.equal((await worker.fetch(visit({ ip, body: { path: '/solo' } }), env)).status, 204);
  assert.equal(calls.length, 0);
  const entries = [...env.ADMINS.store.entries()].filter(([key]) => key.startsWith('visit:'));
  assert.equal(entries.length, 1);
  assert.match(entries[0][0], /^visit:\d{15}:[a-f0-9]{8}$/);
  const saved = JSON.parse(entries[0][1]);
  assert.equal(saved.path, '/solo');
  assert.equal(saved.ip, ip);
  assert.equal(saved.dateKey, '2026-12-17');
  assert.equal(saved.geo, 'Россия, Sverdlovsk Oblast, Yekaterinburg');
});

test('веб-панель: создание доступа, вход, журнал по датам, выход', async (t) => {
  let now = Date.UTC(2026, 11, 17, 9, 0, 0);
  Date.now = () => now;
  t.after(() => { Date.now = realNow; });
  mockTelegram(t);
  const env = makeEnv();

  assert.equal((await worker.fetch(visit({
    ip: nextIp(),
    body: { path: '/old', ref: 'https://t.me/flowmosty', lang: 'ru-RU', screen: '1920x1080' },
    cf: { country: 'RU', region: 'Moscow', city: 'Moscow', asOrganization: 'Rostelecom' },
  }), env)).status, 204);

  now += 10 * 60 * 1000;
  assert.equal((await worker.fetch(visit({
    ip: nextIp(),
    body: { path: '/new', ref: '', lang: 'en-US', screen: '412x915' },
    cf: { country: 'DE', region: 'Hesse', city: 'Frankfurt', asOrganization: 'M247 Europe SRL' },
  }), env)).status, 204);

  const createdRes = await worker.fetch(adminRequest('POST', '/admin/accounts/create', {
    body: { login: 'Owner.Web', name: 'Владелец' },
  }), env);
  assert.equal(createdRes.status, 200);
  const created = await createdRes.json();
  assert.equal(created.ok, true);
  assert.equal(created.account.login, 'owner.web');
  assert.equal(created.account.name, 'Владелец');
  assert.equal(created.password.length, 18);
  assert.equal(created.accounts.length, 1);
  assert.equal(created.accounts[0].hash, undefined);
  assert.equal(created.accounts[0].salt, undefined);
  assert.ok(!env.ADMINS.store.get('accounts').includes(created.password));

  const badLogin = await worker.fetch(apiRequest('POST', '/api/login', {
    body: { login: 'owner.web', password: 'wrong-password' },
  }), env);
  assert.equal(badLogin.status, 401);

  const loginRes = await worker.fetch(apiRequest('POST', '/api/login', {
    body: { login: 'OWNER.WEB', password: created.password },
  }), env);
  assert.equal(loginRes.status, 200);
  assert.equal(loginRes.headers.get('Access-Control-Allow-Origin'), ORIGIN);
  assert.equal(loginRes.headers.get('Cache-Control'), 'no-store');
  const session = await loginRes.json();
  assert.equal(session.ok, true);
  assert.match(session.token, /^[a-f0-9]{64}$/);
  assert.equal(session.login, 'owner.web');
  assert.equal(session.name, 'Владелец');
  assert.ok(Date.parse(session.expiresAt) > now);

  const me = await worker.fetch(apiRequest('GET', '/api/me', { token: session.token }), env);
  assert.equal(me.status, 200);
  assert.deepEqual(await me.json(), { ok: true, login: 'owner.web', name: 'Владелец' });

  assert.equal((await worker.fetch(apiRequest('GET', '/api/visits'), env)).status, 401);

  now += 60 * 1000;
  const visitsRes = await worker.fetch(apiRequest('GET', '/api/visits', { token: session.token }), env);
  assert.equal(visitsRes.status, 200);
  assert.equal(visitsRes.headers.get('Access-Control-Allow-Origin'), ORIGIN);
  const data = await visitsRes.json();
  assert.equal(data.ok, true);
  assert.equal(data.tz, 'Asia/Yekaterinburg');
  assert.equal(data.visits.length, 2);
  assert.equal(data.visits[0].path, '/new');
  assert.equal(data.visits[0].vpn, true);
  assert.ok(data.visits[0].vpnReason.includes('M247 Europe SRL'));
  assert.equal(data.visits[0].dateKey, '2026-12-17');
  assert.equal(data.visits[0].dateLabel, '17.12.2026');
  assert.equal(data.visits[0].time, '14:10:00');
  assert.equal(data.visits[0].when, '17.12.2026, 14:10:00');
  assert.equal(data.visits[0].geo, 'Германия, Hesse, Frankfurt');
  assert.equal(data.visits[0].provider, 'M247 Europe SRL');
  assert.equal(data.visits[0].lang, 'en-US');
  assert.equal(data.visits[0].screen, '412x915');
  assert.equal(data.visits[1].path, '/old');
  assert.equal(data.visits[1].vpn, false);
  assert.equal(data.visits[1].time, '14:00:00');
  assert.equal(data.visits[1].ref, 'https://t.me/flowmosty');
  assert.ok(Date.parse(data.generatedAt) > now);

  const limited = await (await worker.fetch(apiRequest('GET', '/api/visits?limit=1', { token: session.token }), env)).json();
  assert.equal(limited.visits.length, 1);
  assert.equal(limited.visits[0].path, '/new');

  const storedAccounts = JSON.parse(env.ADMINS.store.get('accounts'));
  assert.ok(storedAccounts[0].lastLoginAt);

  const logout = await worker.fetch(apiRequest('POST', '/api/logout', { token: session.token }), env);
  assert.equal(logout.status, 200);
  assert.deepEqual(await logout.json(), { ok: true });
  assert.equal((await worker.fetch(apiRequest('GET', '/api/me', { token: session.token }), env)).status, 401);
});

test('админ-API: аккаунты панели — авто-логин, валидация, сброс пароля, удаление', async (t) => {
  mockTelegram(t);
  const env = makeEnv();

  assert.equal((await worker.fetch(adminRequest('GET', '/admin/accounts', { key: '' }), env)).status, 401);
  assert.equal((await worker.fetch(adminRequest('GET', '/admin/accounts', { key: 'wrong' }), env)).status, 401);

  const autoRes = await worker.fetch(adminRequest('POST', '/admin/accounts/create', { body: { name: 'Друг' } }), env);
  assert.equal(autoRes.status, 200);
  const auto = await autoRes.json();
  assert.match(auto.account.login, /^admin-[a-f0-9]{8}$/);
  assert.equal(auto.account.name, 'Друг');
  assert.equal(auto.password.length, 18);
  assert.equal(auto.accounts.length, 1);
  assert.equal(auto.accounts[0].hash, undefined);
  assert.equal(auto.accounts[0].salt, undefined);

  const bad = await worker.fetch(adminRequest('POST', '/admin/accounts/create', { body: { login: 'ab' } }), env);
  assert.equal(bad.status, 400);
  assert.equal((await bad.json()).error, 'invalid login');

  const dup = await worker.fetch(adminRequest('POST', '/admin/accounts/create', {
    body: { login: auto.account.login.toUpperCase() },
  }), env);
  assert.equal(dup.status, 409);
  assert.equal((await dup.json()).error, 'login exists');

  const login1 = await (await worker.fetch(apiRequest('POST', '/api/login', {
    body: { login: auto.account.login, password: auto.password },
  }), env)).json();
  assert.equal(login1.ok, true);
  const token1 = login1.token;

  const resetRes = await worker.fetch(adminRequest('POST', '/admin/accounts/reset', {
    body: { login: auto.account.login },
  }), env);
  assert.equal(resetRes.status, 200);
  const reset = await resetRes.json();
  assert.equal(reset.ok, true);
  assert.equal(reset.account.login, auto.account.login);
  assert.notEqual(reset.password, auto.password);
  assert.equal(reset.password.length, 18);

  assert.equal((await worker.fetch(apiRequest('GET', '/api/me', { token: token1 }), env)).status, 401);
  assert.equal((await worker.fetch(apiRequest('POST', '/api/login', {
    body: { login: auto.account.login, password: auto.password },
  }), env)).status, 401);

  const login2Res = await worker.fetch(apiRequest('POST', '/api/login', {
    body: { login: auto.account.login, password: reset.password },
  }), env);
  assert.equal(login2Res.status, 200);
  const token2 = (await login2Res.json()).token;

  const listRes = await worker.fetch(adminRequest('GET', '/admin/accounts'), env);
  assert.equal(listRes.status, 200);
  const list = await listRes.json();
  assert.equal(list.ok, true);
  assert.equal(list.accounts.length, 1);
  assert.equal(list.accounts[0].login, auto.account.login);
  assert.equal(list.accounts[0].name, 'Друг');
  assert.ok(list.accounts[0].createdAt);
  assert.ok(list.accounts[0].lastLoginAt);
  assert.equal(list.accounts[0].hash, undefined);

  const removedRes = await worker.fetch(adminRequest('POST', '/admin/accounts/remove', {
    body: { login: auto.account.login },
  }), env);
  assert.equal(removedRes.status, 200);
  const removed = await removedRes.json();
  assert.equal(removed.ok, true);
  assert.deepEqual(removed.accounts, []);
  assert.equal((await worker.fetch(apiRequest('GET', '/api/me', { token: token2 }), env)).status, 401);
  assert.equal((await worker.fetch(apiRequest('POST', '/api/login', {
    body: { login: auto.account.login, password: reset.password },
  }), env)).status, 401);

  const missingReset = await worker.fetch(adminRequest('POST', '/admin/accounts/reset', {
    body: { login: 'nobody' },
  }), env);
  assert.equal(missingReset.status, 404);
  assert.equal((await missingReset.json()).error, 'account not found');
});

test('веб-панель: CORS preflight, 404 и защита /api/*', async (t) => {
  mockTelegram(t);
  const env = makeEnv();
  const pre = await worker.fetch(makeRequest({
    method: 'OPTIONS',
    path: '/api/login',
    headers: {
      Origin: ORIGIN,
      'Access-Control-Request-Method': 'POST',
      'Access-Control-Request-Headers': 'Content-Type',
    },
  }), env);
  assert.equal(pre.status, 204);
  assert.equal(pre.headers.get('Access-Control-Allow-Origin'), ORIGIN);
  assert.equal(pre.headers.get('Access-Control-Allow-Methods'), 'GET, POST, OPTIONS');
  assert.equal(pre.headers.get('Access-Control-Allow-Headers'), 'Authorization, Content-Type');

  const bad = await worker.fetch(makeRequest({
    method: 'OPTIONS',
    path: '/api/login',
    headers: { Origin: 'https://evil.example' },
  }), env);
  assert.equal(bad.status, 403);
  assert.equal(bad.headers.get('Access-Control-Allow-Origin'), ORIGIN);

  assert.equal((await worker.fetch(apiRequest('GET', '/api/visits', { origin: 'https://evil.example' }), env)).status, 401);
  assert.equal((await worker.fetch(apiRequest('GET', '/api/me', { token: 'deadbeef' }), env)).status, 401);
  assert.equal((await worker.fetch(apiRequest('GET', '/api/unknown'), env)).status, 404);

  const badLogin = await worker.fetch(apiRequest('POST', '/api/login', {
    body: { login: 'nobody', password: 'x' },
    ip: '198.51.100.77',
  }), env);
  assert.equal(badLogin.status, 401);
  assert.deepEqual(await badLogin.json(), { ok: false, error: 'Неверный логин или пароль' });

  const malformed = await worker.fetch(apiRequest('POST', '/api/login', {
    body: { login: 123, password: { x: 1 } },
    ip: '198.51.100.78',
  }), env);
  assert.equal(malformed.status, 401);
});

test('веб-панель: после 10 неудачных попыток входа — 429', async (t) => {
  mockTelegram(t);
  const env = makeEnv();
  const created = await (await worker.fetch(adminRequest('POST', '/admin/accounts/create', {
    body: { login: 'throttle', name: '' },
  }), env)).json();
  const ip = '198.51.100.42';
  for (let i = 0; i < 10; i++) {
    const res = await worker.fetch(apiRequest('POST', '/api/login', {
      ip,
      body: { login: 'throttle', password: `wrong-${i}` },
    }), env);
    assert.equal(res.status, 401, `attempt ${i + 1}`);
  }
  const blocked = await worker.fetch(apiRequest('POST', '/api/login', {
    ip,
    body: { login: 'throttle', password: created.password },
  }), env);
  assert.equal(blocked.status, 429);
  assert.equal((await blocked.json()).error, 'Слишком много попыток входа. Попробуйте позже.');
});

test('веб-панель: сессия с истёкшим сроком не принимается', async (t) => {
  let now = Date.UTC(2026, 11, 17, 9, 0, 0);
  Date.now = () => now;
  t.after(() => { Date.now = realNow; });
  mockTelegram(t);
  const env = makeEnv();
  const created = await (await worker.fetch(adminRequest('POST', '/admin/accounts/create', {
    body: { login: 'expiring', name: '' },
  }), env)).json();
  const login = await (await worker.fetch(apiRequest('POST', '/api/login', {
    body: { login: 'expiring', password: created.password },
  }), env)).json();
  assert.equal((await worker.fetch(apiRequest('GET', '/api/me', { token: login.token }), env)).status, 200);
  now += 8 * 24 * 60 * 60 * 1000;
  assert.equal((await worker.fetch(apiRequest('GET', '/api/me', { token: login.token }), env)).status, 401);
});

// --- Веб-панель (статические проверки) ---

const panelHtml = fs.readFileSync(new URL('../panel/index.html', import.meta.url), 'utf8');
const panelJs = fs.readFileSync(new URL('../panel/panel.js', import.meta.url), 'utf8');

test('панель: все id из panel.js есть в index.html, API совпадает с маяком', () => {
  const ids = [...panelJs.matchAll(/\$\('([^']+)'\)/g)].map((m) => m[1]);
  assert.ok(ids.length > 15);
  for (const id of new Set(ids)) {
    assert.ok(panelHtml.includes(`id="${id}"`), `в index.html нет id="${id}"`);
  }
  const endpoint = beaconSource.match(/const ENDPOINT = '([^']+)'/)[1];
  const origin = new URL(endpoint).origin;
  assert.ok(panelJs.includes(`const API = '${origin}';`));
  assert.ok(panelHtml.includes('panel.js?v=2'));
  assert.ok(panelHtml.includes('qcold-theme'));
  assert.ok(panelHtml.includes('noindex'));
  assert.ok(panelJs.includes("const TOKEN_KEY = 'qcold-panel-token'"));
  assert.ok(panelJs.includes("const THEME_KEY = 'qcold-theme'"));
  assert.ok(!panelJs.includes('innerHTML'));
});
