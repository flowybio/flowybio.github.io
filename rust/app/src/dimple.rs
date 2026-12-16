//! The press dimple: base bitmap per theme, rounded-rectangle holes for cards, pointer and
//! touch tracking, RAF throttling. Mirrors the live page's canvas operations one for one.

use std::cell::RefCell;

use wasm_bindgen::prelude::*;
use wasm_bindgen::JsCast;
use web_sys::{
    CanvasGradient, CanvasRenderingContext2d, DomRect, Element, Event, EventTarget,
    HtmlCanvasElement, HtmlElement, PointerEvent, TouchEvent, Window,
};
use js_sys::Function;

use crate::color::{js_num, parse_float, rgba};
use crate::core_api;

const SIZE_FALLBACK: f64 = 200.0;
const PAD: f64 = 2.0;

#[derive(Clone)]
struct Blocker {
    l: f64,
    t: f64,
    r: f64,
    b: f64,
    rad: f64,
}

#[derive(Default)]
struct Colors {
    fill: String,
    shade: String,
    shadow: String,
    light: String,
}

struct State {
    dimple: Element,
    canvas: HtmlCanvasElement,
    ctx: CanvasRenderingContext2d,
    base: HtmlCanvasElement,
    bctx: CanvasRenderingContext2d,
    size: f64,
    half: f64,
    dpr: f64,
    colors: Colors,
    held: bool,
    touch_held: bool,
    blockers: Vec<Blocker>,
    pointer_x: f64,
    pointer_y: f64,
    frame: i32,
    last_transform: String,
}

thread_local! {
    static DIMPLE: RefCell<Option<State>> = const { RefCell::new(None) };
    static RAF: RefCell<Option<Closure<dyn FnMut(f64)>>> = const { RefCell::new(None) };
}

pub fn init() -> Result<(), JsValue> {
    let window = web_sys::window().ok_or_else(|| JsValue::from_str("no window"))?;
    let document = window
        .document()
        .ok_or_else(|| JsValue::from_str("no document"))?;
    let Some(dimple) = document.get_element_by_id("bg-press") else {
        return Ok(());
    };
    let Some(canvas) = document.get_element_by_id("bg-press-canvas") else {
        return Ok(());
    };
    let canvas: HtmlCanvasElement = canvas
        .dyn_into()
        .map_err(|_| JsValue::from_str("bg-press-canvas is not a canvas"))?;

    let size = {
        let w = canvas.client_width() as f64;
        if w > 0.0 { w } else { SIZE_FALLBACK }
    };
    let half = size / 2.0;
    let mut dpr = window.device_pixel_ratio();
    if !dpr.is_finite() || dpr <= 0.0 {
        dpr = 1.0;
    }
    dpr = dpr.min(2.0);

    let w = js_sys::Math::round(size * dpr);
    let h = js_sys::Math::round(size * dpr);
    canvas.set_width(w as u32);
    canvas.set_height(h as u32);

    let ctx = context(&canvas)?;
    let base: HtmlCanvasElement = document
        .create_element("canvas")?
        .dyn_into()
        .map_err(|_| JsValue::from_str("created canvas is not a canvas"))?;
    base.set_width(canvas.width());
    base.set_height(canvas.height());
    let bctx = context(&base)?;

    let canvas_target_owner = canvas.clone();
    DIMPLE.with(|cell| {
        *cell.borrow_mut() = Some(State {
            dimple,
            canvas,
            ctx,
            base,
            bctx,
            size,
            half,
            dpr,
            colors: Colors::default(),
            held: false,
            touch_held: false,
            blockers: Vec::new(),
            pointer_x: 0.0,
            pointer_y: 0.0,
            frame: 0,
            last_transform: String::new(),
        });
    });

    read_colors(&window, &document);

    let win_target: &EventTarget = window.as_ref();
    let doc_target: &EventTarget = document.as_ref();
    let canvas_target: &EventTarget = canvas_target_owner.as_ref();

    listen::<Event>(win_target, "themechange", |_| {
        let window = web_sys::window();
        let document = window.as_ref().and_then(|w| w.document());
        if let (Some(window), Some(document)) = (window, document) {
            read_colors(&window, &document);
        }
        with_state(|s| {
            if is_on(s) {
                render(s);
            }
        });
    })?;

    listen::<PointerEvent>(doc_target, "pointerdown", |ev| {
        if ev.pointer_type() == "touch" {
            return;
        }
        if ev.pointer_type() == "mouse" && ev.button() != 0 {
            return;
        }
        if !background(ev.target().and_then(|t| t.dyn_into::<Element>().ok()).as_ref()) {
            return;
        }
        with_state(|s| {
            cache_blockers(s);
            s.held = true;
            show(s, ev.client_x() as f64, ev.client_y() as f64);
        });
    })?;

    listen::<PointerEvent>(doc_target, "pointermove", |ev| {
        if ev.pointer_type() == "touch" {
            return;
        }
        with_state(|s| {
            if s.held {
                follow(s, ev.client_x() as f64, ev.client_y() as f64);
            }
        });
    })?;

    listen::<Event>(win_target, "pointerup", |_| release())?;
    listen::<Event>(win_target, "pointercancel", |_| release())?;

    listen_passive::<TouchEvent>(doc_target, "touchstart", |ev| {
        if !background(ev.target().and_then(|t| t.dyn_into::<Element>().ok()).as_ref()) {
            return;
        }
        with_state(|s| {
            cache_blockers(s);
            s.touch_held = true;
            if let Some(t) = ev.touches().get(0) {
                show(s, t.client_x() as f64, t.client_y() as f64);
            }
        });
    })?;

    listen_passive::<TouchEvent>(win_target, "touchmove", |ev| {
        with_state(|s| {
            if !s.touch_held {
                return;
            }
            if ev.touches().length() > 1 {
                s.touch_held = false;
                hide(s);
                return;
            }
            if let Some(t) = ev.touches().get(0) {
                follow(s, t.client_x() as f64, t.client_y() as f64);
            }
        });
    })?;

    listen::<Event>(win_target, "touchend", |_| touch_end())?;
    listen::<Event>(win_target, "touchcancel", |_| touch_end())?;

    listen_passive::<Event>(win_target, "scroll", |_| {
        with_state(|s| {
            if s.touch_held || s.held {
                follow(s, s.pointer_x, s.pointer_y);
            } else {
                hide(s);
            }
        });
    })?;

    listen::<Event>(win_target, "resize", |_| {
        with_state(|s| {
            if s.touch_held || s.held {
                cache_blockers(s);
            }
        });
    })?;

    listen::<Event>(win_target, "blur", |_| {
        with_state(|s| {
            s.held = false;
            s.touch_held = false;
            hide(s);
        });
    })?;

    let _ = canvas_target;
    Ok(())
}

fn context(canvas: &HtmlCanvasElement) -> Result<CanvasRenderingContext2d, JsValue> {
    Ok(canvas
        .get_context("2d")?
        .ok_or_else(|| JsValue::from_str("no 2d context"))?
        // INFALLIBLE: jsdom test doubles and real 2d contexts both answer the Canvas2D API.
        .unchecked_into::<CanvasRenderingContext2d>())
}

fn with_state(f: impl FnOnce(&mut State)) {
    DIMPLE.with(|cell| {
        if let Some(state) = cell.borrow_mut().as_mut() {
            f(state);
        }
    });
}

fn is_on(state: &State) -> bool {
    state
        .dimple
        .class_list()
        .contains("is-on")
}

fn release() {
    with_state(|s| {
        if !s.held {
            return;
        }
        s.held = false;
        if !s.touch_held {
            hide(s);
        }
    });
}

fn touch_end() {
    with_state(|s| {
        if !s.touch_held {
            return;
        }
        s.touch_held = false;
        hide(s);
    });
}

fn show(state: &mut State, x: f64, y: f64) {
    place_now(state, x, y);
    let _ = state.dimple.class_list().add_1("is-on");
}

fn hide(state: &mut State) {
    let _ = state.dimple.class_list().remove_1("is-on");
}

fn place_now(state: &mut State, x: f64, y: f64) {
    state.pointer_x = x;
    state.pointer_y = y;
    if state.frame != 0 {
        if let Some(window) = web_sys::window() {
            let _ = window.cancel_animation_frame(state.frame);
        }
        state.frame = 0;
    }
    render(state);
}

fn follow(state: &mut State, x: f64, y: f64) {
    state.pointer_x = x;
    state.pointer_y = y;
    if state.frame == 0
        && let Some(window) = web_sys::window()
    {
        let callback = raf_function();
        if let Ok(id) = window.request_animation_frame(&callback) {
            state.frame = id;
        }
    }
}

fn raf_function() -> Function {
    RAF.with(|cell| {
        let mut slot = cell.borrow_mut();
        if slot.is_none() {
            let callback = Closure::<dyn FnMut(f64)>::new(|_: f64| {
                with_state(|state| {
                    state.frame = 0;
                    render(state);
                });
            });
            *slot = Some(callback);
        }
        slot.as_ref()
            .expect("INFALLIBLE: RAF closure just stored")
            .as_ref()
            .unchecked_ref::<Function>()
            .clone()
    })
}

fn background(target: Option<&Element>) -> bool {
    let Some(el) = target else {
        return false;
    };
    !el
        .closest("a, button, .card, canvas, .overlay, .leveltoast")
        .ok()
        .flatten()
        .is_some()
}

fn read_colors(window: &Window, document: &web_sys::Document) {
    let Some(root) = document.document_element() else {
        return;
    };
    let Some(style) = computed_style(window, &root) else {
        return;
    };
    with_state(|state| {
        state.colors = Colors {
            fill: css_var(&style, "--press-fill", "#f7f6f3"),
            shade: css_var(&style, "--press-shade", "rgba(0,0,0,0.1)"),
            shadow: css_var(&style, "--press-shadow", "rgba(0,0,0,0.3)"),
            light: css_var(&style, "--press-light", "rgba(255,255,255,0.9)"),
        };
        build_base(state);
    });
}

fn computed_style(window: &Window, el: &Element) -> Option<JsValue> {
    window
        .get_computed_style(el)
        .ok()
        .flatten()
        .map(JsValue::from)
}

fn computed_property(style: &JsValue, name: &str) -> Option<String> {
    let getter = js_sys::Reflect::get(style, &JsValue::from_str("getPropertyValue"))
        .ok()?
        .dyn_into::<Function>()
        .ok()?;
    let value = getter.call1(style, &JsValue::from_str(name)).ok()?;
    value.as_string()
}

/// Fallback and trim exactly like `(value || fallback).trim()`.
fn css_var(style: &JsValue, name: &str, fallback: &str) -> String {
    match computed_property(style, name).map(|s| s.trim().to_string()) {
        Some(value) if !value.is_empty() => value,
        _ => fallback.to_string(),
    }
}

fn build_base(state: &mut State) {
    let ctx = &state.bctx;
    let size = state.size;
    let half = state.half;
    let _ = ctx.set_transform(state.dpr, 0.0, 0.0, state.dpr, 0.0, 0.0);
    ctx.clear_rect(0.0, 0.0, size, size);
    let cx = half;
    let cy = half;

    if let Ok(g) = ctx.create_radial_gradient(cx, cy, 0.0, cx, cy, half) {
        add_stop(&g, 0.0, &rgba(&state.colors.fill, 1.0));
        add_stop(&g, 0.34, &rgba(&state.colors.fill, 1.0));
        add_stop(&g, 0.62, &rgba(&state.colors.fill, 0.62));
        add_stop(&g, 0.84, &rgba(&state.colors.fill, 0.18));
        add_stop(&g, 1.0, &rgba(&state.colors.fill, 0.0));
        set_fill_gradient(ctx, &g);
        ctx.begin_path();
        let _ = ctx.arc(cx, cy, half, 0.0, std::f64::consts::PI * 2.0);
        ctx.fill();
    }

    let _ = ctx.set_global_composite_operation("source-atop");
    let g = ctx.create_linear_gradient(0.0, 0.0, 0.0, size * 0.58);
    add_stop(&g, 0.0, &state.colors.shadow);
    add_stop(&g, 1.0, &rgba(&state.colors.shadow, 0.0));
    set_fill_gradient(ctx, &g);
    ctx.fill_rect(0.0, 0.0, size, size);

    if let Ok(g) = ctx.create_radial_gradient(cx, cy * 0.72, 0.0, cx, cy * 0.72, half * 0.85) {
        add_stop(&g, 0.0, &state.colors.shade);
        add_stop(&g, 1.0, &rgba(&state.colors.shade, 0.0));
        set_fill_gradient(ctx, &g);
        ctx.fill_rect(0.0, 0.0, size, size);
    }

    let g = ctx.create_linear_gradient(0.0, size * 0.52, 0.0, size);
    add_stop(&g, 0.0, &rgba(&state.colors.light, 0.0));
    add_stop(&g, 1.0, &state.colors.light);
    set_fill_gradient(ctx, &g);
    ctx.fill_rect(0.0, 0.0, size, size);
    let _ = ctx.set_global_composite_operation("source-over");
}

fn add_stop(gradient: &CanvasGradient, offset: f64, color: &str) {
    if let Ok(stop) = js_sys::Reflect::get(gradient.as_ref(), &JsValue::from_str("addColorStop"))
        && let Ok(stop) = stop.dyn_into::<Function>()
    {
        let _ = stop.call2(
            gradient.as_ref(),
            &JsValue::from_f64(offset),
            &JsValue::from_str(color),
        );
    }
}

fn set_fill_gradient(ctx: &CanvasRenderingContext2d, gradient: &CanvasGradient) {
    ctx.set_fill_style_canvas_gradient(gradient);
}

fn cache_blockers(state: &mut State) {
    let Some(window) = web_sys::window() else {
        return;
    };
    let Some(document) = window.document() else {
        return;
    };
    let Ok(nodes) = document.query_selector_all(".card, .theme-toggle, footer") else {
        return;
    };
    let sx = window.page_x_offset().unwrap_or(0.0);
    let sy = window.page_y_offset().unwrap_or(0.0);
    state.blockers.clear();
    for i in 0..nodes.length() {
        let Some(node) = nodes.get(i) else {
            continue;
        };
        let Ok(el) = node.dyn_into::<Element>() else {
            continue;
        };
        let rect: DomRect = el.get_bounding_client_rect();
        let w = rect.width();
        let h = rect.height();
        let style = computed_style(&window, &el);
        let rad = style
            .as_ref()
            .and_then(|style| {
                js_sys::Reflect::get(style, &JsValue::from_str("borderTopLeftRadius"))
                    .ok()
                    .and_then(|v| v.as_string())
            })
            .or_else(|| {
                style
                    .as_ref()
                    .and_then(|style| computed_property(style, "border-top-left-radius"))
            })
            .unwrap_or_default();
        let radius = if rad.contains('%') {
            w.min(h) * parse_float(&rad) / 100.0
        } else {
            let n = parse_float(&rad);
            if n.is_nan() { 0.0 } else { n }
        };
        state.blockers.push(Blocker {
            l: rect.left() + sx,
            t: rect.top() + sy,
            r: rect.right() + sx,
            b: rect.bottom() + sy,
            rad: radius,
        });
    }
}

fn render(state: &mut State) {
    let Some(window) = web_sys::window() else {
        return;
    };
    let x = state.pointer_x;
    let y = state.pointer_y;
    let sx = window.page_x_offset().unwrap_or(0.0);
    let sy = window.page_y_offset().unwrap_or(0.0);

    let ctx = &state.ctx;
    let _ = ctx.set_transform(1.0, 0.0, 0.0, 1.0, 0.0, 0.0);
    let _ = ctx.set_global_composite_operation("source-over");
    ctx.clear_rect(0.0, 0.0, state.canvas.width() as f64, state.canvas.height() as f64);
    ctx.draw_image_with_html_canvas_element(&state.base, 0.0, 0.0)
        .ok();

    let _ = ctx.set_transform(state.dpr, 0.0, 0.0, state.dpr, 0.0, 0.0);
    let _ = ctx.set_global_composite_operation("destination-out");
    ctx.set_fill_style_str("#000");
    for b in &state.blockers {
        let bx = core_api::hole_x(b.l, sx, x, state.half, PAD);
        let by = core_api::hole_y(b.t, sy, y, state.half, PAD);
        let bw = core_api::hole_w(b.l, b.r, PAD);
        let bh = core_api::hole_h(b.t, b.b, PAD);
        if bx >= state.size || by >= state.size || bx + bw <= 0.0 || by + bh <= 0.0 {
            continue;
        }
        hole_path(ctx, bx, by, bw, bh, b.rad + PAD);
        ctx.fill();
    }
    let _ = ctx.set_global_composite_operation("source-over");

    let transform = format!(
        "translate3d({}px,{}px,0)",
        js_num(x),
        js_num(y)
    );
    if transform != state.last_transform {
        state.last_transform = transform;
        if let Some(el) = state.dimple.dyn_ref::<HtmlElement>() {
            let style = el.style();
            let _ = js_sys::Reflect::set(
                style.as_ref(),
                &JsValue::from_str("transform"),
                &JsValue::from_str(&state.last_transform),
            );
        }
    }
}

fn hole_path(ctx: &CanvasRenderingContext2d, x: f64, y: f64, w: f64, h: f64, rad: f64) {
    let mut r = rad;
    if r > w / 2.0 {
        r = w / 2.0;
    }
    if r > h / 2.0 {
        r = h / 2.0;
    }
    if r < 0.5 {
        r = 0.0;
    }
    ctx.begin_path();
    let has_round_rect = js_sys::Reflect::has(ctx.as_ref(), &JsValue::from_str("roundRect"))
        .unwrap_or(false);
    if has_round_rect {
        let _ = ctx.round_rect_with_f64(x, y, w, h, r);
        return;
    }
    ctx.move_to(x + r, y);
    let _ = ctx.arc_to(x + w, y, x + w, y + h, r);
    let _ = ctx.arc_to(x + w, y + h, x, y + h, r);
    let _ = ctx.arc_to(x, y + h, x, y, r);
    let _ = ctx.arc_to(x, y, x + w, y, r);
    ctx.close_path();
}

fn listen_passive<T>(
    target: &EventTarget,
    event: &str,
    handler: impl FnMut(T) + 'static,
) -> Result<(), JsValue>
where
    T: JsCast + wasm_bindgen::convert::FromWasmAbi + 'static,
{
    let callback = Closure::<dyn FnMut(T)>::new(handler);
    let options = web_sys::AddEventListenerOptions::new();
    options.set_passive(true);
    target.add_event_listener_with_callback_and_add_event_listener_options(
        event,
        callback.as_ref().unchecked_ref(),
        &options,
    )?;
    callback.forget();
    Ok(())
}

fn listen<T>(target: &EventTarget, event: &str, handler: impl FnMut(T) + 'static) -> Result<(), JsValue>
where
    T: JsCast + wasm_bindgen::convert::FromWasmAbi + 'static,
{
    let callback = Closure::<dyn FnMut(T)>::new(handler);
    target.add_event_listener_with_callback(event, callback.as_ref().unchecked_ref())?;
    callback.forget();
    Ok(())
}
