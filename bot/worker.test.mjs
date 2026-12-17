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

function makeEnv({ admins = [OWNER], pending = [], ADMINS, ...overrides } = {}) {
  const store = new Map([
    ['admins', JSON.stringify(admins)],
    ['pending', JSON.stringify(pending)],
  ]);
  const kv = ADMINS !== undefined ? ADMINS : {
    store,
    async get(key) { return store.has(key) ? store.get(key) : null; },
    async put(key, value) { store.set(key, String(value)); },
  };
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
