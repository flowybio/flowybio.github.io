# Telegram-бот «визит на сайт» и веб-панель админов

При каждом открытии `https://flowybio.github.io` (один раз на загрузку страницы; повтор с того же
IP в течение 5 секунд игнорируется) Cloudflare Worker:

- пишет визит в журнал (Cloudflare KV);
- рассылает сообщение в Telegram **всем администраторам** из списка.

В сообщении и журнале:

- время визита (часовой пояс `OWNER_TZ`, по умолчанию `Asia/Yekaterinburg`);
- регион: страна, регион и город по данным Cloudflare;
- IP, ASN и провайдер;
- браузер, ОС и тип устройства (телефон/планшет/компьютер);
- путь на сайте и referrer (откуда перешёл), язык и размер экрана;
- признак **VPN / прокси / хостинга** (провайдер/ASN, несовпадение часового пояса, опционально
  proxycheck.io) и причина. Часовой пояс браузера сохраняется в поле `browserTz`.

**Зачем Worker.** GitHub Pages — статика: браузер не знает IP и регион посетителя. Запрос идёт на
Cloudflare Worker, тот видит IP, гео, User-Agent и `request.cf` и отправляет сообщения в Telegram
Bot API, а журнал отдаёт веб-панели. Токен бота хранится только в Cloudflare и не попадает в JS.

## Файлы

| Файл | Назначение |
| --- | --- |
| `worker.js` | Cloudflare Worker: визиты, журнал, VPN-детектор, Telegram-вебхук, админ-API, API панели |
| `beacon.js` | маяк для сайта (один POST на `/hit` после загрузки страницы) |
| `admin_cli.py` | консольная панель создателя (stdlib, без GUI и X11): доступы в веб-панель и Telegram-админы |
| `admin_gui.py` | необязательный tkinter-GUI создателя (нужен X11/Termux:X11), те же действия |
| `admin_config.json` | локальный конфиг CLI/GUI (`worker_url`, `admin_key`), в git не попадает |
| `panel/index.html`, `panel/panel.js` | веб-панель админов: вход по логину/паролю и журнал визитов |
| `worker.test.mjs` | тесты Worker, маяка и статические проверки панели: `node --test bot/worker.test.mjs` |
| `wrangler.toml` | конфиг для деплоя через wrangler (KV-привязка `ADMINS`) |

## Как устроено

### Telegram-администраторы

- Список хранится в Cloudflare KV (`ADMINS`, ключ `admins`): `{id, name, addedAt}`. Визит уходит
  каждому администратору; если один заблокировал бота, остальные всё равно получают сообщение.
- `pending` — люди, которые написали боту, но не добавлены в администраторы. Видны в GUI, оттуда
  добавляются одним кликом.
- Вебхук `POST /telegram` (секрет в заголовке `X-Telegram-Bot-Api-Secret-Token`):
  - администратору на `/start` бот отвечает «✅ Вы администратор…»;
  - незнакомцу бот вежливо отказывает жирным текстом (`⛔ <b>@ник, это приватный бот. Доступ
    только для администраторов сайта.</b>`) и записывает его в «Ожидающие». Оскорбительных
    автоответов нет.

### Журнал визитов

- Каждый визит сохраняется в KV под ключом `visit:<reversed-ts>:<id>`; ключи сортируются так, что
  **новые визиты идут первыми**. Панель дополнительно сортирует по `ts` и группирует по датам
  (`dateLabel`, `dateKey`).
- Хранятся поля: `id`, `ts`, `iso`, `dateKey`, `dateLabel`, `time`, `when`, `tz`, `ip`, `geo`,
  `country`, `provider`, `asn`, `org`, `browser`, `path`, `ref`, `lang`, `screen`, `browserTz`,
  `vpn`, `vpnReason`.
- `/api/visits?limit=N` отдаёт до 500 последних визитов (по умолчанию 200).
- Бесплатный лимит Cloudflare KV — 1000 записей в день; старые визиты не удаляются, но в панель
  попадают 500 последних.

### VPN-детектор

Cloudflare не отдаёт готовый флаг VPN, поэтому детектор составной и проверяет по порядку:

1. **Название провайдера** (`request.cf.asOrganization`): VPN-бренды (NordVPN/PacketHub,
   ExpressVPN, Proton VPN, Mullvad/31173 Services, Surfshark, HideMy.name, Browsec и др.),
   хостинги/облака (DigitalOcean, Hetzner, OVH, M247/Datacamp, AEZA, Cloudflare WARP и др.),
   слова `vpn|proxy|hosting|vps|vds|datacenter|colocation|cdn…`.
2. **Номер автономной системы** (`request.cf.asn`): таблица известных ASN — VPN-провайдеры
   (39351 Mullvad, 136787 PacketHub/NordVPN, 209103 Proton VPN, 60068/212238 Datacamp,
   9009 M247 и т.д.), хостинги/облака, Tor-выходы (60729 Artikel10), Cloudflare WARP /
   iCloud Private Relay (13335, 20940). Ловит VPN с «нейтральным» названием провайдера.
3. **Часовой пояс браузера vs IP**: маяк `beacon.js?v=3` шлёт IANA-часовой пояс из браузера
   (`tz`); если смещение от UTC отличается от часового пояса IP (`request.cf.timezone`) на
   60+ минут (например, браузер `Europe/Moscow` UTC+3, а IP `Europe/Berlin` UTC+1) — это
   признак VPN/прокси. Часовой пояс браузера сохраняется в визите как `browserTz`.
4. **Внешняя проверка (необязательно)**: если в секретах Worker задан `PROXYCHECK_KEY` и
   локальные проверки не сработали, Worker спрашивает `proxycheck.io` (`vpn=1`, тип VPN/Tor/
   хостинг, имя оператора). Результат кэшируется в памяти изолята на 6 часов; ошибки и таймаут
   (1,8 с) игнорируются. Бесплатный план proxycheck.io — 1000 проверок в день; при включённом
   ключе IP посетителя уходит на proxycheck.io.

При срабатывании визит получает `vpn: true` и `vpnReason`, в Telegram добавляется строка
«⚠️ VPN/хостинг: похоже — …», в панели — плашка **⚠ VPN** и жёлтый блок предупреждения. Это
предупреждение, а не приговор: несовпадение часового пояса бывает у путешественников или при
неверных настройках устройства, а обычный провайдер с «vpn» в названии тоже может попасть под
фильтр.

### Аккаунты веб-панели

- Аккаунты хранятся в KV (`accounts`): `login`, `name`, `salt`, `hash` (SHA-256 от `salt:password`),
  `createdAt`, `lastLoginAt`. Пароль в открытом виде не хранится.
- Логин и пароль генерирует GUI создателя (пароль 18 символов, показывается один раз).
- Сессия — случайный токен (64 hex) в KV `sess:<token>`, срок 7 дней; выход, сброс пароля и
  удаление аккаунта отзывают его сессии.
- Вход ограничен: 10 неудачных попыток за 5 минут с одного IP → `429`.
- CORS `/api/*` разрешён только для `ALLOWED_ORIGIN` (по умолчанию `https://flowybio.github.io`).

## API

### Админ-API (только GUI создателя)

Защищён заголовком `X-Admin-Key: <ADMIN_KEY>` или `Authorization: Bearer <ADMIN_KEY>`.

| Метод | Путь | Тело | Что делает |
| --- | --- | --- | --- |
| GET | `/admin/list` | — | `{ok, admins, pending}` |
| POST | `/admin/add` | `{"id":"123456789","name":"@nick"}` | добавить/обновить Telegram-админа |
| POST | `/admin/remove` | `{"id":"123456789"}` | удалить Telegram-админа |
| GET | `/admin/accounts` | — | список доступов в веб-панель (без хэшей) |
| POST | `/admin/accounts/create` | `{"login":"...","name":"..."}` (поля необязательны) | создать доступ, вернуть логин и пароль |
| POST | `/admin/accounts/reset` | `{"login":"..."}` | новый пароль, старые сессии отзываются |
| POST | `/admin/accounts/remove` | `{"login":"..."}` | удалить доступ и его сессии |
| POST | `/admin/set-webhook` | — | зарегистрировать вебхук бота на этот Worker |
| GET | `/admin/telegram-me` | — | проверить токен бота (`getMe`) |

### API веб-панели

CORS только для `ALLOWED_ORIGIN`; авторизация — `Authorization: Bearer <токен сессии>`.

| Метод | Путь | Тело | Что делает |
| --- | --- | --- | --- |
| POST | `/api/login` | `{"login":"...","password":"..."}` | вход, возвращает `{token, login, name, expiresAt}` |
| POST | `/api/logout` | — | завершить сессию |
| GET | `/api/me` | — | `{ok, login, name}` |
| GET | `/api/visits?limit=N` | — | `{ok, visits, tz, generatedAt}` — визиты, новые первыми |

### Маяк

| Метод | Путь | Что делает |
| --- | --- | --- |
| POST | `/hit` | принять визит (`Origin` обязателен), вернуть `204` |
| GET | `/health` | `ok` |

## Cloudflare: что нужно для работы

Бесплатный аккаунт Cloudflare (карта не нужна). В `wrangler.toml` уже прописаны привязка KV
`ADMINS` и переменные `OWNER_TZ`, `ALLOWED_ORIGIN`.

1. Создать Worker (например, `flowmostbio-bot`) и задеплоить `bot/worker.js`.
2. Создать KV namespace и привязать его к Worker с именем **`ADMINS`**.
3. Добавить секреты (Settings → Variables and Secrets):
   - `BOT_TOKEN` — токен от `@BotFather` (Secret);
   - `ADMIN_KEY` — длинный случайный ключ для админ-API и GUI (Secret);
   - `WEBHOOK_SECRET` — случайный ключ для проверки вебхука Telegram (Secret);
   - `PROXYCHECK_KEY` — необязательно: ключ proxycheck.io (Secret), включает внешнюю
     проверку IP, если локальные признаки VPN не сработали.
4. Переменные (необязательные): `OWNER_TZ` = `Asia/Yekaterinburg`,
   `ALLOWED_ORIGIN` = `https://flowybio.github.io`.
5. Вызвать `POST /admin/set-webhook` с заголовком `X-Admin-Key: <ADMIN_KEY>`.
6. В `bot/beacon.js` указать `ENDPOINT = 'https://<worker>.<subdomain>.workers.dev/hit'`, в
   `panel/panel.js` — `API = 'https://<worker>.<subdomain>.workers.dev'`.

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

## Консольная панель создателя (без GUI и X11)

Основной инструмент создателя — `bot/admin_cli.py`. Нужен только Python 3 (стандартная
библиотека), работает прямо в Termux или любом терминале, без tkinter и X11:

```sh
python bot/admin_cli.py
```

Открывается меню: создать доступ в веб-панель, список доступов, сбросить пароль, удалить доступ,
список/добавить/удалить Telegram-админов, посмотреть «Ожидают». При создании/сбросе пароля логин
и пароль печатаются в терминале; пароль дополнительно копируется в буфер обмена Termux
(`termux-clipboard-set`).

Можно и одной командой:

```sh
python bot/admin_cli.py account create                 # авто-логин admin-xxxxxxxx
python bot/admin_cli.py account create mom --name Мама
python bot/admin_cli.py account list
python bot/admin_cli.py account reset mom              # новый пароль, старые сессии завершаются
python bot/admin_cli.py account remove mom
python bot/admin_cli.py admin list
python bot/admin_cli.py admin add 123456789 @nick
python bot/admin_cli.py admin remove 123456789
python bot/admin_cli.py pending
python bot/admin_cli.py panel                          # ссылка на веб-панель
```

Адрес воркера и ключ берутся из `bot/admin_config.json` рядом со скриптом (в git не коммитится);
можно переопределить через `--url` / `--key` или переменные `QCOLD_BOT_URL` / `QCOLD_BOT_KEY`.

### GUI (необязательно)

`bot/admin_gui.py` (tkinter) умеет то же самое в окне (вкладки «Telegram-админы» и «Веб-панель»),
но требует графическое окружение: на Termux — приложение Termux:X11 и `pkg install python-tkinter`,
на компьютере — Python с Tk. Если не хочется возиться с X11 — он не нужен, пользуйся `admin_cli.py`.

## Веб-панель админов

Адрес: `https://flowybio.github.io/panel/`

- Вход по логину и паролю, который выдал создатель через GUI. Токен сессии хранится в
  `localStorage` браузера; кнопка «Выйти» его удаляет.
- Оформление повторяет сайт: те же цвета, стеклянные карточки, шрифты и переключатель темы
  (общий ключ `qcold-theme`).
- Сводка: всего визитов, за сегодня, с VPN.
- Журнал сгруппирован по датам (от новых к старым), у каждого дня — число визитов. Внутри визита:
  время, регион, VPN-плашка и предупреждение (если есть), IP, провайдер, браузер/устройство,
  страница, откуда пришёл, язык и экран.
- Поиск по IP, региону, провайдеру, браузеру, странице, referrer и т.д.; фильтр «Только с VPN».
- Автообновление раз в минуту (когда вкладка открыта), кнопка «Обновить».

## Проверка

- `https://<worker>/health` → `ok`.
- Тестовый визит:

```sh
curl -i -X POST 'https://<worker>/hit' \
  -H 'Origin: https://flowybio.github.io' \
  -H 'Content-Type: text/plain' \
  -d '{"path":"/","ref":""}'
```

Должен вернуться `204`, прийти сообщение в Telegram и появиться запись в панели. Повтор в течение
5 секунд с того же IP вернёт `204` без второго сообщения. Запрос с чужим `Origin` получит `403`.

- Тесты: `node --test bot/worker.test.mjs` (48 тестов: Worker, журнал, VPN-детектор, аккаунты,
  вход, панель) и `python -m py_compile bot/admin_cli.py bot/admin_gui.py`.

## Замечания

- «Кто зашёл» — без имени: сайт не авторизует людей. В журнале есть IP, провайдер, регион,
  устройство, браузер, время, страница и откуда перешёл.
- VPN-плашка — составная эвристика (провайдер, ASN, часовой пояс браузера, опционально
  proxycheck.io), а не гарантия; для 100% точности нужны платные базы и проверка на устройстве.
- Проверка `Origin` и 5-секундный лимит защищают от чужих страниц и случайных повторов, но это
  не криптозащита: адрес воркера виден в `beacon.js`, однако без токена бота он умеет только
  просить отправить уведомление с разрешённого Origin.
- Если сайт открыли из Telegram, referrer обычно пустой → в журнале «прямой заход».
