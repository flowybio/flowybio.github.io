//! Qcold bio page behavior: theme, press dimple and dino game, compiled to WebAssembly.

#![forbid(unsafe_code)]

mod color;
mod core_api;
mod dimple;
mod game;
mod theme;

use wasm_bindgen::prelude::*;

#[wasm_bindgen(start)]
pub fn start() -> Result<(), JsValue> {
    theme::init()?;
    dimple::init()?;
    game::init()?;
    Ok(())
}
