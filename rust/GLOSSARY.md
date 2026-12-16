# Glossary

- **Core** — pure formulas in `rust/core-rs/src/port.rs`, gated by rust-anything.
- **Dimple** — the theme-opposite press spot rendered on `#bg-press-canvas`.
- **Blocker** — a `.card`, `.theme-toggle` or `footer` rectangle erased from the dimple bitmap.
- **Hole** — rounded-rectangle blocker cutout with 2 px padding.
- **Phase** — day/night interpolation, 0 = day, 1 = night.
- **Cycle** — 700-point block; odd blocks are night.
- **Stage** — the framed panel holding the `NoMetaPlse.t.me` picture.
- **Loader** — the generated module that fetches the hashed wasm and starts Rust.
