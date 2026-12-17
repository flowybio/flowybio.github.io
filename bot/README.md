# Telegram-бот «визит на сайт»

При каждом открытии `https://flowybio.github.io` (один раз на загрузку страницы; повтор с того же
IP в течение 5 секунд игнорируется) Cloudflare Worker присылает в Telegram сообщение:

- время визита (часовой пояс `OWNER_TZ`, по умолчанию `Asia/Yekaterinburg`);
- регион: страна, регион и город по данным Cloudflare;
- IP и провайдер;
- браузер, ОС и тип устройства (телефон/планшет/компьютер);
- путь на сайте и referrer (откуда перешёл), язык и размер экрана.

**Почему нужен Worker.** GitHub Pages — статика: браузер не знает IP и регион посетителя.
Запрос идёт на Cloudflare Worker, тот видит IP, гео и User-Agent из запроса и отправляет
сообщение в Telegram Bot API. Токен бота хранится только в Cloudflare и не попадает в JS сайта.

## Файлы

| Файл | Назначение |
| --- | --- |
| `worker.js` | код Cloudflare Worker (`POST /hit`, `GET /health`) |
| `beacon.js` | маяк для сайта; пока `ENDPOINT = ''`, ничего не отправляет |
| `worker.test.mjs` | тесты: `node --test bot/worker.test.mjs` |
| `wrangler.toml` | конфиг для деплоя через wrangler |

## Шаг 1. Бот и токен

1. Открой в Telegram `@BotFather` → `/newbot` → имя и username (должен заканчиваться на `bot`).
   Скопируй токен вида `123456789:AA...`.
2. Напиши своему боту `/start` — без этого он не имеет права первым писать тебе.
3. Узнай `chat_id`: открой в браузере `https://api.telegram.org/bot<ТОКЕН>/getUpdates` и найди
   `"chat":{"id":...}` (число; у групп оно отрицательное). Либо напиши `@userinfobot`.

## Шаг 2. Cloudflare Worker

Нужен бесплатный аккаунт Cloudflare (карта не нужна; лимит 100 000 запросов в день).

Через сайт:

1. `dash.cloudflare.com` → Workers & Pages → Create → Create Worker → имя `flowmostbio-bot` → Deploy.
2. Edit code → удали шаблон → вставь всё из `bot/worker.js` → Deploy.
3. Settings → Variables and Secrets → Add:
   - `BOT_TOKEN` — тип Secret, токен из шага 1;
   - `CHAT_ID` — твой chat id (Text или Secret);
   - `OWNER_TZ` — Text, `Asia/Yekaterinburg` (необязательно, это значение по умолчанию);
   - `ALLOWED_ORIGIN` — Text, `https://flowybio.github.io` (необязательно).
   → Deploy.
4. Скопируй адрес воркера: `https://flowmostbio-bot.<твой-поддомен>.workers.dev`.

Через wrangler (если установлен node):

```sh
cd bot
npx wrangler deploy
npx wrangler secret put BOT_TOKEN
npx wrangler secret put CHAT_ID
```

## Шаг 3. Проверка

- `https://flowmostbio-bot.<...>.workers.dev/health` → `ok`.
- Тестовый визит:

```sh
curl -i -X POST 'https://flowmostbio-bot.<...>.workers.dev/hit' \
  -H 'Origin: https://flowybio.github.io' \
  -H 'Content-Type: text/plain' \
  -d '{"path":"/","ref":""}'
```

Должен вернуться `204` и прийти сообщение в Telegram. Повтор в течение 5 секунд с того же IP
вернёт `204` без второго сообщения. Запрос с чужим `Origin` получит `403`.

## Шаг 4. Включить маяк на сайте

В `bot/beacon.js` замени `const ENDPOINT = '';` на
`const ENDPOINT = 'https://flowmostbio-bot.<...>.workers.dev/hit';`, в `index.html` подними
версию `bot/beacon.js?v=1` → `?v=2` и запушь. После этого каждый заход на сайт будет
присылать уведомление.

## Замечания

- «Кто зашёл» — без имени: сайт не авторизует людей. В сообщении есть IP, провайдер, регион,
  устройство, браузер, время, страница и откуда перешёл.
- Проверка `Origin` и 5-секундный лимит защищают от чужих страниц и случайных повторов, но это
  не криптозащита: адрес воркера виден в `beacon.js`, однако без токена бота он умеет только
  просить отправить уведомление с разрешённого Origin.
- Если сайт открыли из Telegram, referrer обычно пустой → в сообщении «прямой заход».
