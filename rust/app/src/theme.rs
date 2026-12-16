//! Theme toggle: same storage key, aria label, meta color and `themechange` event.

use wasm_bindgen::prelude::*;
use wasm_bindgen::JsCast;
use web_sys::{CustomEvent, Element, EventTarget};

use crate::core_api;

pub fn init() -> Result<(), JsValue> {
    let window = web_sys::window().ok_or_else(|| JsValue::from_str("no window"))?;
    let document = window
        .document()
        .ok_or_else(|| JsValue::from_str("no document"))?;
    let root = document
        .document_element()
        .ok_or_else(|| JsValue::from_str("no document element"))?;
    let Some(button) = document.get_element_by_id("theme-toggle") else {
        return Ok(());
    };
    let meta = document.query_selector("meta[name=\"theme-color\"]")?;

    apply_initial(&root, &button, meta.as_ref())?;

    let win = window.clone();
    let doc_root = root.clone();
    let btn = button.clone();
    let meta_el = meta.clone();
    let click = Closure::<dyn FnMut()>::new(move || {
        let dark = doc_root.get_attribute("data-theme").as_deref() != Some("light");
        let next = if core_api::toggle_theme(dark) {
            "dark"
        } else {
            "light"
        };
        doc_root.set_attribute("data-theme", next).ok();
        let _ = store_theme(&win, next);
        let _ = apply_label(&btn, next);
        if let Some(meta) = meta_el.as_ref() {
            let _ = meta.set_attribute("content", &core_api::meta_color(next == "dark"));
        }
        if let Ok(event) = CustomEvent::new("themechange") {
            let _ = win.dispatch_event(&event);
        }
    });
    let target: &EventTarget = button.as_ref();
    target.add_event_listener_with_callback("click", click.as_ref().unchecked_ref())?;
    click.forget();
    Ok(())
}

fn apply_initial(
    root: &Element,
    button: &Element,
    meta: Option<&Element>,
) -> Result<(), JsValue> {
    let dark = root.get_attribute("data-theme").as_deref() != Some("light");
    button.set_attribute("aria-label", &core_api::theme_label(dark))?;
    if let Some(meta) = meta {
        meta.set_attribute("content", &core_api::meta_color(dark))?;
    }
    Ok(())
}

fn apply_label(button: &Element, theme: &str) -> Result<(), JsValue> {
    button.set_attribute("aria-label", &core_api::theme_label(theme == "dark"))
}

fn store_theme(window: &web_sys::Window, theme: &str) -> Result<(), JsValue> {
    if let Some(storage) = window.local_storage()? {
        storage.set_item("qcold-theme", theme)?;
    }
    Ok(())
}
