# Port map

Goal: move theme, dimple and dino-game behavior from inline JS to one Rust/WASM module without
changing the visual. HTML and CSS stay as they are. Decisions: `DECISIONS.md`.

| Unit | State | Paths | Proof |
| --- | --- | --- | --- |
| U1 pure core formulas | done | `rust/original/src/core.js`, `rust/core-rs/` | 4,138 recorded cases, gate 100% |
| U2 theme | done | `rust/app/src/theme.rs` | jsdom checks + meta/localStorage |
| U3 dimple | done | `rust/app/src/dimple.rs` | jsdom checks + Canvas ops |
| U4 game | done | `rust/app/src/game.rs` | jsdom checks + Canvas ops |
| U5 site integration | done | `index.html`, `wasm/` | 52/52 checks on wasm |
| U6 deploy | done | GitHub Pages | live suite with cache buster |
| U7 visit bot + panel | done | `bot/worker.js`, `bot/beacon.js`, `bot/admin_cli.py`, `bot/admin_gui.py`, `panel/index.html`, `panel/panel.js`, `bot/worker.test.mjs`, `bot/README.md` | 48 Node tests + Python API/CLI tests; Worker deployed: KV `ADMINS` (admins/pending/accounts/visits), webhook; beacon v=3 (провайдер+ASN+часовой пояс, опц. proxycheck.io), panel v=2 live; CLI live-checked (create/reset/remove) |

Parity: HEAD's inline JS and the wasm page produce identical Canvas 2D op logs
(31 dimple, 20 base, 2,369 game operations) and identical DOM state.

Build: `bash rust/build.sh` (Rust 1.100.1, wasm-bindgen 0.2.130). Output: hashed wasm,
`wasm/loader.js`, updated query in `index.html`.

Out of scope: HTML/CSS redesign, new game features, legacy browsers without WebAssembly.
