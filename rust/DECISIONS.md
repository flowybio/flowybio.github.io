# Decisions

## ADR-001: Keep HTML and CSS, move all behavior to Rust/WASM
Status: accepted (2026-12-16)
Context: The page is one static `index.html` with 25 KB of inline JavaScript: theme, dimple and
the dino game. The visual is already accepted and must not change. A full Rust frontend would
rebuild the DOM and put that visual at risk.
Decision: `index.html` markup and CSS stay byte-identical except for the script tags. One
Rust crate compiled to `wasm32-unknown-unknown` owns theme, dimple and game behavior.
Consequences: Visual parity is checked against the current page; the JS logic is deleted at
cut-over. The page keeps a tiny non-logic bootstrap for theme-before-paint and the wasm loader.

## ADR-002: Bridge is wasm-bindgen, target web
Status: accepted (2026-12-16)
Context: Browser DOM and Canvas 2D are reached through `web-sys`; the runtime needs generated
JS glue. There is no practical pure-wasm DOM access.
Decision: Build with `wasm-bindgen --target web`. Generated glue is committed under `wasm/`.
The only handwritten JS is a one-line theme bootstrap and a loader that calls `init()`.
Consequences: No npm build step on the page. A browser without WebAssembly is unsupported.

## ADR-003: Equivalence bar
Status: accepted (2026-12-16)
Context: The user requires the same functions and the same visual.
Decision: The existing 52 jsdom checks must pass against the wasm build, and Canvas 2D operation
logs for theme, dimple and game drawing must match the current implementation. Float comparisons
for trigonometric star twinkle allow 1e-12. No intentional visual changes.
Consequences: The old inline scripts stay in git history as reference; string-only checks that
inspect JS source are replaced by checks of the Rust source.

## ADR-004: One cut-over, old commit for rollback
Status: accepted (2026-12-16)
Context: The site is live on GitHub Pages and deploys from `main`.
Decision: Deploy once, after all parity checks pass. The pre-port commit is the rollback.
Consequences: No partially ported page in production.

## ADR-005: rust-anything for the pure core; DOM layer by hand
Status: accepted (2026-12-16)
Context: `rust-anything` records behavior through napi in Node. DOM and Canvas objects cannot
cross that bridge. The speed-relevant, testable part is the pure math: color mixing, speed,
score, phases, physics, collision, spawn geometry, dimple geometry, star field.
Decision: Extract those formulas into `rust/original/src/core.js` with JSDoc types, bridge them
with rust-anything (napi), record, port `src/port.rs`, diff and gate. The wasm crate reuses the
gated Rust functions; DOM event wiring and Canvas calls are written directly with `web-sys`.
Consequences: Every speed-relevant formula has recorded cases. DOM behavior is proven by the
jsdom suite and Canvas operation logs.

## ADR-006: Time and randomness enter the core as arguments
Status: accepted (2026-12-16)
Context: Recorded cases cannot replay `Math.random()` or `performance.now()` unless pinned, and
pinned values must not ship.
Decision: Pure core functions take `now`, `dt`, and random draws as ordinary `f64` arguments.
The wasm game supplies `performance.now()` and `Math.random()` at the edge.
Consequences: The core has no clock or RNG dependency; recordings are deterministic.

## ADR-007: Hashed wasm asset, stable loader
Status: accepted (2026-12-16)
Context: GitHub Pages caches assets for about 10 minutes; a stale wasm next to new HTML would
break the page.
Decision: The build writes `wasm/flowmostbio-<sha8>.wasm`, a generated `wasm/loader.js` that
initializes that exact file, and updates the `loader.js?v=<sha8>` query in `index.html`.
Consequences: Each deploy loads its matching wasm; old assets can stay cached harmlessly.

## ADR-008: No player-visible change from perf work
Status: accepted (2026-12-16)
Context: The user asked for speed, not a redesign.
Decision: Optimizations may remove allocations and JS boundary calls, but frame output, timing
curves, colors and text stay as recorded. Any visual or timing change needs a separate decision.
Consequences: Benchmarks report the measured difference; they do not justify drifting behavior.

## ADR-009: jsdom tests run the same wasm binary
Status: accepted (2026-12-16)
Context: jsdom does not execute module scripts, and the production glue is a module.
Decision: Tests build a second `--target no-modules` glue from the same raw wasm and evaluate it
inside the jsdom window; the `.wasm` bytes are byte-identical to the deployed asset.
Consequences: The 52 checks and the Canvas op-log parity run against the shipped binary, while
production keeps the module loader.

## ADR-010: Уведомления о визитах через отдельный Cloudflare Worker
Status: accepted (2026-12-17)
Context: GitHub Pages отдаёт статику и не видит IP/регион посетителя; токен Telegram-бота
нельзя класть в клиентский JS.
Decision: добавить отдельный технический скрипт `bot/beacon.js` (одна строка `<script defer>`
в `index.html`, без влияния на DOM/CSS/игру) и Cloudflare Worker `bot/worker.js`, который по
`POST /hit` с разрешённого Origin шлёт сообщение в Telegram. Токен и chat_id — секреты воркера.
Пока `ENDPOINT` в `beacon.js` пуст, скрипт ничего не делает.
Consequences: визуал и wasm не меняются; для включения нужны аккаунт Cloudflare и токен бота
(инструкция — `bot/README.md`). HTML и CSS по-прежнему не переписываются, кроме тега скрипта.

## ADR-011: Несколько администраторов, вебхук и Python-GUI на админ-API
Status: accepted (2026-12-17)
Context: владельцу нужны уведомления о визитах нескольким людям, управление списком через
Python GUI и реакция бота на посторонних, нажавших /start.
Decision: список администраторов и «ожидающих» хранится в Cloudflare KV (привязка `ADMINS`);
Worker рассылает визит каждому администратору, отдаёт админ-API `/admin/*` по ключу `ADMIN_KEY`
и принимает вебхук `/telegram` с секретом `WEBHOOK_SECRET`. `bot/admin_gui.py` (tkinter,
стандартная библиотека) работает только с админ-API. Незнакомцу на `/start` бот отвечает
нейтральным жирным отказом и добавляет его в «Ожидающие». Оскорбительные автоответы не
реализуются.
Consequences: токен бота и ключи остаются в Cloudflare; для добавления админа человек должен
хотя бы раз нажать /start в боте. Визуал и wasm сайта не меняются.

## ADR-012: Веб-панель админов, журнал визитов и VPN-плашка
Status: accepted (2026-12-17)
Context: владельцу нужен журнал визитов с сортировкой по датам, входом для админов по
логину/паролю (выдаёт только GUI создателя) и предупреждением о VPN.
Decision: Worker пишет каждый визит в KV (`visit:<reversed-ts>:<id>` — новые первыми),
отдаёт `/api/login`, `/api/logout`, `/api/me`, `/api/visits` по сессиям (`sess:<token>`,
SHA-256 от соли и пароля, срок 7 дней) и помечает провайдера эвристикой по `cf.asOrganization`
(`vpn`, `vpnReason`). Статическая панель `panel/index.html` + `panel/panel.js` на GitHub Pages
повторяет тему сайта (`qcold-theme`), группирует визиты по датам, ищет/фильтрует и показывает
плашку «⚠ VPN». Аккаунты панели создаёт/сбрасывает/удаляет только GUI через `/admin/accounts/*`.
Consequences: визуал главной страницы не меняется; `/api/*` доступен с Origin сайта; VPN —
предупреждение по имени провайдера, а не факт; бесплатный лимит KV — 1000 записей визитов/день.

## ADR-013: Консольная панель создателя вместо обязательного GUI
Status: accepted (2026-12-17)
Context: визуальный tkinter-GUI на Termux требует Termux:X11 и установки APK; владельцу нужен
способ создавать доступы в веб-панель прямо из терминала.
Decision: добавить `bot/admin_cli.py` (только stdlib: argparse, urllib, json) — интерактивное
меню и подкоманды `account create|list|reset|remove`, `admin list|add|remove`, `pending`, `panel`.
Тот же админ-API `/admin/*`, пароль копируется в буфер Termux через `termux-clipboard-set`.
`admin_gui.py` остаётся необязательным.
Consequences: для управления ботом и доступами не нужны tkinter и X11; Worker не меняется.

## ADR-014: Улучшенный определитель VPN (ASN, часовой пояс, опционально proxycheck.io)
Status: accepted (2026-12-17)
Context: прежняя эвристика смотрела только на `cf.asOrganization` и пропускала VPN с
«нейтральным» названием провайдера (например, 31173 Services AB — это Mullvad), Tor-выходы и
VPN, у которых провайдер выглядит обычным.
Decision: `detectVpn` проверяет слои по порядку: (1) расширенные regex по `asOrganization`
(бренды, хостинги, Tor) + `(AS…)` в причине; (2) таблица известных ASN (`cf.asn`): VPN-провайдеры,
хостинги/облака, Tor, Cloudflare WARP / iCloud Private Relay; (3) несовпадение часового пояса
браузера (маяк v=3 шлёт IANA `tz`) с `cf.timezone` на 60+ минут; (4) при заданном секрете
`PROXYCHECK_KEY` и отсутствии локального срабатывания — запрос к proxycheck.io (таймаут 1,8 с,
кэш в памяти изолята 6 ч, ошибки игнорируются). В визит добавляется `browserTz`.
Consequences: точность выше без обязательных внешних зависимостей; несовпадение часового пояса
даёт предупреждение, а не бан (возможны ложные срабатывания); при `PROXYCHECK_KEY` IP уходит в
proxycheck.io (бесплатно 1000 проверок/день); версии: `beacon.js?v=3`, `panel.js?v=2`.
