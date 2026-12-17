# Telegram-бот «визит на сайт»

При каждом открытии `https://flowybio.github.io` (один раз на загрузку страницы; повтор с того же
IP в течение 5 секунд игнорируется) Cloudflare Worker рассылает в Telegram сообщение **всем
администраторам** из списка:

- время визита (часовой пояс `OWNER_TZ`, по умолчанию `Asia/Yekaterinburg`);
- регион: страна, регион и город по данным Cloudflare;
- IP и провайдер;
- браузер, ОС и тип устройства (телефон/планшет/компьютер);
- путь на сайте и referrer (откуда перешёл), язык и размер экрана.

**Почему нужен Worker.** GitHub Pages — статика: браузер не знает IP и регион посетителя.
Запрос идёт на Cloudflare Worker, тот видит IP, гео и User-Agent из запроса и отправляет
сообщения в Telegram Bot API. Токен бота хранится только в Cloudflare и не попадает в JS сайта.

## Файлы

| Файл | Назначение |
| --- | --- |
| `worker.js` | Cloudflare Worker: визиты, админ-API, вебхук Telegram |
| `beacon.js` | маяк для сайта; пока `ENDPOINT = ''`, ничего не отправляет |
| `admin_gui.py` | Python GUI (tkinter) для добавления/удаления администраторов |
| `admin_config.json` | локальный конфиг GUI (`worker_url`, `admin_key`), в git не попадает |
| `worker.test.mjs` | тесты Worker и маяка: `node --test bot/worker.test.mjs` |
| `wrangler.toml` | конфиг для деплоя через wrangler |

## Как устроено

- **Администраторы** хранятся в Cloudflare KV (привязка `ADMINS`, ключ `admins`): список
  `{id, name, addedAt}`. Визит уходит каждому администратору; если один заблокировал бота,
  остальные всё равно получают сообщение.
- **Ожидающие** (`pending`) — люди, которые написали боту, но не добавлены в администраторы.
  Они видны в GUI, оттуда их можно добавить одним кликом.
- **Вебхук** `POST /telegram` (секрет в заголовке `X-Telegram-Bot-Api-Secret-Token`):
  - администратору на `/start` бот отвечает «✅ Вы администратор…»;
  - незнакомцу бот вежливо отказывает жирным текстом (`⛔ <b>@ник, это приватный бот.
    Доступ только для администраторов сайта.</b>`) и записывает его в «Ожидающие».
- **Админ-API** `/admin/*` защищён ключом `ADMIN_KEY` (заголовок `X-Admin-Key` или
  `Authorization: Bearer ...`):

| Метод | Путь | Тело | Что делает |
| --- | --- | --- | --- |
| GET | `/admin/list` | — | `{ok, admins, pending}` |
| POST | `/admin/add` | `{"id":"123456789","name":"@nick"}` | добавить/обновить админа (имя необязательно; иначе берётся из `getChat`) |
| POST | `/admin/remove` | `{"id":"123456789"}` | удалить админа |
| POST | `/admin/set-webhook` | — | зарегистрировать вебхук бота на этот Worker |
| GET | `/admin/telegram-me` | — | проверить токен бота (`getMe`) |

## Cloudflare: что нужно для работы

Бесплатный аккаунт Cloudflare (карта не нужна; лимит 100 000 запросов в день, KV — 100 000
чтений и 1 000 записей в день).

1. Создать Worker (например, `flowmostbio-bot`) и вставить `bot/worker.js`.
2. Создать KV namespace и привязать его к Worker с именем **`ADMINS`**.
3. Добавить секреты (Settings → Variables and Secrets):
   - `BOT_TOKEN` — токен от `@BotFather` (Secret);
   - `ADMIN_KEY` — длинный случайный ключ для админ-API и GUI (Secret);
   - `WEBHOOK_SECRET` — случайный ключ для проверки вебхука Telegram (Secret).
4. Добавить переменные (необязательные):
   - `OWNER_TZ` = `Asia/Yekaterinburg`;
   - `ALLOWED_ORIGIN` = `https://flowybio.github.io`.
5. Вызвать `POST /admin/set-webhook` с заголовком `X-Admin-Key: <ADMIN_KEY>` — бот начнёт
   принимать сообщения.
6. В `bot/beacon.js` указать `ENDPOINT = 'https://<worker>.<subdomain>.workers.dev/hit'` и
   поднять версию в `index.html` (`bot/beacon.js?v=1` → `?v=2`).

Через wrangler:

```sh
cd bot
npx wrangler kv namespace create ADMINS
# прописать id в wrangler.toml (binding = "ADMINS")
npx wrangler deploy
npx wrangler secret put BOT_TOKEN
npx wrangler secret put ADMIN_KEY
npx wrangler secret put WEBHOOK_SECRET
```

## GUI: добавить администратора

```sh
python bot/admin_gui.py
```

На компьютере обычно достаточно стандартного Python 3 (с tkinter). На Termux: `pkg install
python python-tkinter` и запуск в графическом окружении (Termux:X11 / VNC).

- В окне уже подставлены адрес воркера и ключ из `bot/admin_config.json` (если файл лежит рядом
  со скриптом). Если запускаешь на другом устройстве — скопируй туда и `admin_config.json`.
- **Бот → Добавить администратора** (или поле «Telegram ID» внизу): ввести числовой ID
  пользователя Telegram, при желании имя, нажать «Добавить». После этого ему приходят все визиты.
- Человек должен хотя бы раз нажать `/start` в боте — иначе Telegram не даст боту написать ему
  первым. Все, кто писал боту, видны в блоке «Ожидают»: двойной клик подставляет ID и имя в форму.
- **Удалить выбранного** убирает админа из рассылки. Кнопка «Обновить» (или F5) перечитывает
  списки из воркера.

## Проверка

- `https://<worker>/health` → `ok`.
- Тестовый визит:

```sh
curl -i -X POST 'https://<worker>/hit' \
  -H 'Origin: https://flowybio.github.io' \
  -H 'Content-Type: text/plain' \
  -d '{"path":"/","ref":""}'
```

Должен вернуться `204` и прийти сообщение в Telegram. Повтор в течение 5 секунд с того же IP
вернёт `204` без второго сообщения. Запрос с чужим `Origin` получит `403`.

## Замечания

- «Кто зашёл» — без имени: сайт не авторизует людей. В сообщении есть IP, провайдер, регион,
  устройство, браузер, время, страница и откуда перешёл.
- Проверка `Origin` и 5-секундный лимит защищают от чужих страниц и случайных повторов, но это
  не криптозащита: адрес воркера виден в `beacon.js`, однако без токена бота он умеет только
  просить отправить уведомление с разрешённого Origin.
- Если сайт открыли из Telegram, referrer обычно пустой → в сообщении «прямой заход».
