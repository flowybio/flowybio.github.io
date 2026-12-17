import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import worker from './worker.js';

const ORIGIN = 'https://flowybio.github.io';
const TOKEN = '123456:TEST_TOKEN';
const baseEnv = { BOT_TOKEN: TOKEN, CHAT_ID: '777', OWNER_TZ: 'Asia/Yekaterinburg' };
const realFetch = globalThis.fetch;
const realNow = Date.now;
let ipSeq = 0;

const nextIp = () => `203.0.113.${++ipSeq}`;

function makeRequest({ method = 'POST', path = '/hit', headers = {}, body, cf = {} } = {}) {
  const req = new Request('https://bot.example' + path, {
    method,
    headers: new Headers(headers),
    body: method === 'GET' || method === 'HEAD' ? undefined : body,
  });
  Object.defineProperty(req, 'cf', { value: cf, configurable: true });
  return req;
}

function mockTelegram(t, { status = 200 } = {}) {
  const calls = [];
  globalThis.fetch = async (url, init) => {
    calls.push({ url: String(url), init });
    return new Response(JSON.stringify({ ok: status < 400 }), {
      status,
      headers: { 'Content-Type': 'application/json' },
    });
  };
  t.after(() => { globalThis.fetch = realFetch; });
  return calls;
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

function lastText(calls) {
  return JSON.parse(calls[calls.length - 1].init.body).text;
}

test('визит с разрешённого Origin уходит в Telegram одним сообщением', async (t) => {
  freezeNow(t, Date.UTC(2026, 11, 17, 10, 30, 0));
  const calls = mockTelegram(t);
  const ip = nextIp();
  const req = visit({
    ip,
    headers: {
      'User-Agent': 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
    },
    body: { path: '/', ref: '', lang: 'ru-RU', screen: '412x915' },
  });

  const res = await worker.fetch(req, baseEnv);
  assert.equal(res.status, 204);
  assert.equal(res.headers.get('Access-Control-Allow-Origin'), ORIGIN);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, `https://api.telegram.org/bot${TOKEN}/sendMessage`);
  assert.equal(calls[0].init.method, 'POST');

  const sent = JSON.parse(calls[0].init.body);
  assert.equal(sent.chat_id, '777');
  assert.equal(sent.parse_mode, 'HTML');
  assert.deepEqual(sent.link_preview_options, { is_disabled: true });
  assert.equal(
    sent.text,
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

  const res = await worker.fetch(req, baseEnv);
  assert.equal(res.status, 204);
  const text = lastText(calls);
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
  const ok = await worker.fetch(makeRequest({
    method: 'OPTIONS',
    headers: { Origin: ORIGIN, 'Access-Control-Request-Method': 'POST' },
  }), baseEnv);
  assert.equal(ok.status, 204);
  assert.equal(ok.headers.get('Access-Control-Allow-Origin'), ORIGIN);
  assert.equal(ok.headers.get('Access-Control-Allow-Methods'), 'POST, OPTIONS');

  const bad = await worker.fetch(makeRequest({
    method: 'OPTIONS',
    headers: { Origin: 'https://evil.example' },
  }), baseEnv);
  assert.equal(bad.status, 403);
  assert.equal(bad.headers.get('Access-Control-Allow-Origin'), ORIGIN);
});

test('чужой Origin и запрос без Origin отклоняются без Telegram', async (t) => {
  const calls = mockTelegram(t);
  for (const headers of [{ Origin: 'https://evil.example' }, {}]) {
    const res = await worker.fetch(makeRequest({
      headers: { ...headers, 'CF-Connecting-IP': nextIp() },
      body: '{}',
    }), baseEnv);
    assert.equal(res.status, 403);
  }
  assert.equal(calls.length, 0);
});

test('маршруты и методы', async (t) => {
  const calls = mockTelegram(t);
  const health = await worker.fetch(makeRequest({ method: 'GET', path: '/health' }), baseEnv);
  assert.equal(health.status, 200);
  assert.equal(await health.text(), 'ok');

  const notFound = await worker.fetch(makeRequest({ method: 'GET', path: '/other' }), baseEnv);
  assert.equal(notFound.status, 404);

  const wrongMethod = await worker.fetch(makeRequest({ method: 'GET' }), baseEnv);
  assert.equal(wrongMethod.status, 405);
  assert.equal(calls.length, 0);
});

test('без секретов возвращает 500 и не шлёт запрос', async (t) => {
  const calls = mockTelegram(t);
  const req = visit();
  const res = await worker.fetch(req, { CHAT_ID: '777' });
  assert.equal(res.status, 500);
  assert.equal(await res.text(), 'not configured');
  assert.equal(calls.length, 0);
});

test('слишком большое тело отклоняется', async (t) => {
  const calls = mockTelegram(t);
  const req = visit({ body: { path: '/', ref: 'x'.repeat(3000) } });
  const res = await worker.fetch(req, baseEnv);
  assert.equal(res.status, 413);
  assert.equal(calls.length, 0);
});

test('быстрый повтор с того же IP не создаёт второе сообщение', async (t) => {
  let now = Date.UTC(2026, 11, 17, 12, 0, 0);
  Date.now = () => now;
  t.after(() => { Date.now = realNow; });
  const calls = mockTelegram(t);
  const ip = nextIp();

  assert.equal((await worker.fetch(visit({ ip }), baseEnv)).status, 204);
  now += 1000;
  assert.equal((await worker.fetch(visit({ ip }), baseEnv)).status, 204);
  assert.equal(calls.length, 1);

  now += 6000;
  assert.equal((await worker.fetch(visit({ ip }), baseEnv)).status, 204);
  assert.equal(calls.length, 2);
});

test('ошибка Telegram возвращает 502', async (t) => {
  mockTelegram(t, { status: 500 });
  const res = await worker.fetch(visit(), baseEnv);
  assert.equal(res.status, 502);
  assert.equal(await res.text(), 'telegram error');
});

test('ошибка сети при обращении к Telegram возвращает 502', async (t) => {
  globalThis.fetch = async () => { throw new Error('network down'); };
  t.after(() => { globalThis.fetch = realFetch; });
  const res = await worker.fetch(visit(), baseEnv);
  assert.equal(res.status, 502);
  assert.equal(await res.text(), 'telegram error');
});

test('разбор User-Agent: браузер, ОС, устройство', async (t) => {
  const calls = mockTelegram(t);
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
    assert.equal((await worker.fetch(req, baseEnv)).status, 204);
    assert.ok(lastText(calls).includes(`🧭 <b>Браузер:</b> ${expected}`), `${ua} -> ${expected}`);
  }
});

test('регион без данных Cloudflare и дубли города/области', async (t) => {
  const calls = mockTelegram(t);
  assert.equal((await worker.fetch(visit({ cf: { country: '', region: '', city: '', asOrganization: '' } }), baseEnv)).status, 204);
  assert.ok(lastText(calls).includes('🌍 <b>Регион:</b> неизвестно'));

  assert.equal((await worker.fetch(visit({ cf: { country: 'RU', region: 'Moscow', city: 'Moscow', asOrganization: '' } }), baseEnv)).status, 204);
  assert.ok(lastText(calls).includes('🌍 <b>Регион:</b> Россия, Moscow\n'));
});

test('некорректный JSON не ломает визит', async (t) => {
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
  assert.equal((await worker.fetch(req, baseEnv)).status, 204);
  assert.ok(lastText(calls).includes('📄 <b>Страница:</b> / · прямой заход'));
});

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
  const { calls, listeners } = runBeacon(beaconSource);
  assert.equal(calls.length, 0);
  assert.equal(listeners.length, 0);
});

test('beacon: отправляет один POST с нужными полями', () => {
  const src = beaconSource.replace("const ENDPOINT = '';", "const ENDPOINT = 'https://bot.example/hit';");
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
  const src = beaconSource.replace("const ENDPOINT = '';", "const ENDPOINT = 'https://bot.example/hit';");
  const { calls, listeners } = runBeacon(src, { referrer: ORIGIN + '/old', prerendering: true });
  assert.equal(calls.length, 0);
  assert.equal(listeners.length, 1);
  assert.equal(listeners[0].type, 'prerenderingchange');
  listeners[0].fn();
  assert.equal(calls.length, 1);
  assert.equal(JSON.parse(calls[0].init.body).ref, '');
});
