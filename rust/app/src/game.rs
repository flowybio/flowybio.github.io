//! The dino game: state machine, physics, spawning, day/night and the exact draw order of the
//! live page.

use std::cell::RefCell;

use wasm_bindgen::prelude::*;
use wasm_bindgen::JsCast;
use web_sys::{
    CanvasRenderingContext2d, Document, Element, Event, EventTarget, HtmlCanvasElement,
    HtmlElement, KeyboardEvent, MediaQueryList, MouseEvent, PointerEvent, ResizeObserver, Window,
};
use js_sys::Function;

use crate::color::{css, js_num, mix_color};
use crate::core_api;

const DAY_SKY_TOP: [f64; 4] = [250.0, 248.0, 243.0, 1.0];
const DAY_SKY_BOTTOM: [f64; 4] = [236.0, 233.0, 226.0, 1.0];
const DAY_INK: [f64; 4] = [43.0, 46.0, 51.0, 1.0];
const DAY_OBS: [f64; 4] = [106.0, 110.0, 116.0, 1.0];
const DAY_LINE: [f64; 4] = [38.0, 40.0, 43.0, 0.14];
const DAY_DOT: [f64; 4] = [255.0, 255.0, 255.0, 0.9];

const NIGHT_SKY_TOP: [f64; 4] = [19.0, 21.0, 24.0, 1.0];
const NIGHT_SKY_BOTTOM: [f64; 4] = [25.0, 28.0, 32.0, 1.0];
const NIGHT_INK: [f64; 4] = [242.0, 241.0, 237.0, 1.0];
const NIGHT_OBS: [f64; 4] = [143.0, 146.0, 152.0, 1.0];
const NIGHT_LINE: [f64; 4] = [255.0, 255.0, 255.0, 0.16];
const NIGHT_DOT: [f64; 4] = [26.0, 28.0, 31.0, 0.9];

#[derive(Clone, Copy, PartialEq)]
enum Mode {
    Idle,
    Running,
    Over,
}

struct Player {
    x: f64,
    y: f64,
    w: f64,
    h: f64,
    vy: f64,
}

struct Obstacle {
    x: f64,
    w: f64,
    h: f64,
}

struct Game {
    window: Window,
    document: Document,
    canvas: HtmlCanvasElement,
    ctx: CanvasRenderingContext2d,
    score_el: Element,
    best_el: Element,
    overlay: HtmlElement,
    overlay_title: Element,
    overlay_sub: Element,
    overlay_btn: Element,
    toast: Element,
    width: f64,
    height: f64,
    mode: Mode,
    cycle: f64,
    phase: f64,
    target_phase: f64,
    toast_timer: i32,
    best: f64,
    reduce_motion: Option<MediaQueryList>,
    player: Player,
    obstacles: Vec<Obstacle>,
    speed: f64,
    spawn_in: f64,
    traveled: f64,
    score: f64,
    last: f64,
    tap: Option<(i32, f64, f64)>,
}

thread_local! {
    static GAME: RefCell<Option<Game>> = const { RefCell::new(None) };
    static LOOP: RefCell<Option<Closure<dyn FnMut(f64)>>> = const { RefCell::new(None) };
    static TOAST: RefCell<Option<Closure<dyn FnMut()>>> = const { RefCell::new(None) };
}

pub fn init() -> Result<(), JsValue> {
    let window = web_sys::window().ok_or_else(|| JsValue::from_str("no window"))?;
    let document = window
        .document()
        .ok_or_else(|| JsValue::from_str("no document"))?;
    let Some(canvas) = document.get_element_by_id("game") else {
        return Ok(());
    };
    let canvas: HtmlCanvasElement = canvas
        .dyn_into()
        .map_err(|_| JsValue::from_str("game is not a canvas"))?;
    let ctx = canvas
        .get_context("2d")?
        .ok_or_else(|| JsValue::from_str("no 2d context"))?
        // INFALLIBLE: jsdom test doubles and real 2d contexts both answer the Canvas2D API.
        .unchecked_into::<CanvasRenderingContext2d>();

    let Some(score_el) = document.get_element_by_id("score") else {
        return Ok(());
    };
    let Some(best_el) = document.get_element_by_id("best") else {
        return Ok(());
    };
    let Some(overlay) = document.get_element_by_id("overlay") else {
        return Ok(());
    };
    let Some(overlay_title) = document.get_element_by_id("overlay-title") else {
        return Ok(());
    };
    let Some(overlay_sub) = document.get_element_by_id("overlay-sub") else {
        return Ok(());
    };
    let Some(overlay_btn) = document.get_element_by_id("overlay-btn") else {
        return Ok(());
    };
    let Some(toast) = document.get_element_by_id("leveltoast") else {
        return Ok(());
    };
    let overlay: HtmlElement = overlay
        .dyn_into()
        .map_err(|_| JsValue::from_str("overlay is not an element"))?;

    let best = read_best(&window);
    set_text(&best_el, &js_num(best));

    let reduce_motion = window.match_media("(prefers-reduced-motion: reduce)")?;
    let player = Player {
        x: 32.0,
        y: 0.0,
        w: 24.0,
        h: 24.0,
        vy: 0.0,
    };

    GAME.with(|cell| {
        *cell.borrow_mut() = Some(Game {
            window: window.clone(),
            document: document.clone(),
            canvas: canvas.clone(),
            ctx,
            score_el,
            best_el,
            overlay,
            overlay_title,
            overlay_sub,
            overlay_btn: overlay_btn.clone(),
            toast,
            width: 0.0,
            height: 0.0,
            mode: Mode::Idle,
            cycle: 0.0,
            phase: 0.0,
            target_phase: 0.0,
            toast_timer: 0,
            best,
            reduce_motion,
            player,
            obstacles: Vec::new(),
            speed: 4.4,
            spawn_in: 0.0,
            traveled: 0.0,
            score: 0.0,
            last: 0.0,
            tap: None,
        });
    });

    let canvas_target: &EventTarget = canvas.as_ref();
    let btn_target: &EventTarget = overlay_btn.as_ref();
    let document_target: &EventTarget = document.as_ref();
    let window_target: &EventTarget = window.as_ref();

    listen::<MouseEvent>(btn_target, "click", |_| {
        with_state(start);
    })?;

    listen::<PointerEvent>(canvas_target, "pointerdown", |ev| {
        if ev.button() != 0 {
            return;
        }
        with_state(|game| {
            game.tap = Some((ev.pointer_id(), ev.client_x() as f64, ev.client_y() as f64));
            if ev.pointer_type() != "touch" {
                focus_canvas(&game.canvas);
            }
        });
    })?;

    listen::<PointerEvent>(canvas_target, "pointerup", |ev| {
        let tap = with_state_take_tap();
        let Some((id, x, y)) = tap else {
            return;
        };
        if id != ev.pointer_id() {
            with_state(|game| game.tap = Some((id, x, y)));
            return;
        }
        let dx = ev.client_x() as f64 - x;
        let dy = ev.client_y() as f64 - y;
        if dx * dx + dy * dy > 64.0 {
            return;
        }
        with_state(act);
    })?;

    listen::<PointerEvent>(canvas_target, "pointercancel", |_| {
        with_state(|game| game.tap = None);
    })?;

    listen::<KeyboardEvent>(canvas_target, "keydown", |ev| {
        if ev.repeat() {
            return;
        }
        if ev.code() == "Space" || ev.code() == "ArrowUp" || ev.code() == "Enter" {
            ev.prevent_default();
            with_state(act);
        }
    })?;

    listen::<Event>(document_target, "visibilitychange", |_| {
        with_state(|game| {
            if !game.document.hidden() {
                game.last = 0.0;
            }
        });
    })?;

    listen::<Event>(window_target, "resize", |_| {
        with_state(resize);
    })?;

    if let Ok(observer) = ResizeObserver::new(
        Closure::<dyn FnMut(js_sys::Array, ResizeObserver)>::new(|_, _| {
            with_state(resize);
        })
        .into_js_value()
        .unchecked_ref(),
    ) {
        observer.observe(canvas.as_ref());
        std::mem::forget(observer);
    }

    with_state(resize);
    Ok(())
}

fn with_state(f: impl FnOnce(&mut Game)) {
    GAME.with(|cell| {
        if let Some(game) = cell.borrow_mut().as_mut() {
            f(game);
        }
    });
}

fn with_state_take_tap() -> Option<(i32, f64, f64)> {
    GAME.with(|cell| cell.borrow_mut().as_mut().and_then(|game| game.tap.take()))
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

fn focus_canvas(canvas: &HtmlCanvasElement) {
    if let Ok(focus) =
        js_sys::Reflect::get(canvas.as_ref(), &JsValue::from_str("focus"))
            .and_then(|value| value.dyn_into::<Function>())
    {
        let options = js_sys::Object::new();
        let _ = js_sys::Reflect::set(
            options.as_ref(),
            &JsValue::from_str("preventScroll"),
            &JsValue::TRUE,
        );
        let _ = focus.call1(canvas.as_ref(), options.as_ref());
    }
}

fn resize(game: &mut Game) {
    let old_gy = ground(game);
    let rect = game.canvas.get_bounding_client_rect();
    let mut dpr = game.window.device_pixel_ratio();
    if !dpr.is_finite() || dpr <= 0.0 {
        dpr = 1.0;
    }
    dpr = dpr.min(2.0);
    game.width = rect.width();
    game.height = rect.height();
    game.canvas
        .set_width(js_sys::Math::round(game.width * dpr) as u32);
    game.canvas
        .set_height(js_sys::Math::round(game.height * dpr) as u32);
    let _ = game.ctx.set_transform(dpr, 0.0, 0.0, dpr, 0.0, 0.0);

    let dg = ground(game) - old_gy;
    if game.mode == Mode::Idle {
        reset(game);
    } else {
        game.player.y += dg;
        if game.mode == Mode::Over {
            game.player.y = game.player.y.min(ground(game) - game.player.h);
        }
        if game.player.vy == 0.0 {
            game.player.y = ground(game) - game.player.h;
        }
    }
    draw(game);
}

fn reset(game: &mut Game) {
    clear_toast(game);
    game.cycle = 0.0;
    game.phase = 0.0;
    game.target_phase = 0.0;
    game.obstacles.clear();
    game.speed = 4.4;
    game.spawn_in = 90.0;
    game.traveled = 0.0;
    game.score = 0.0;
    game.player.vy = 0.0;
    game.player.y = ground(game) - game.player.h;
    set_text(&game.score_el, "0");
}

fn start(game: &mut Game) {
    if game.mode == Mode::Running {
        return;
    }
    reset(game);
    game.mode = Mode::Running;
    game.overlay.set_hidden(true);
    focus_canvas(&game.canvas);
    game.last = performance_now(&game.window);
    schedule_loop();
}

fn schedule_loop() {
    LOOP.with(|cell| {
        let mut slot = cell.borrow_mut();
        if slot.is_none() {
            *slot = Some(Closure::<dyn FnMut(f64)>::new(|t: f64| {
                loop_tick(t);
            }));
        }
        let callback = slot
            .as_ref()
            .expect("INFALLIBLE: loop closure just stored")
            .as_ref()
            .unchecked_ref::<Function>();
        if let Some(window) = web_sys::window() {
            let _ = window.request_animation_frame(callback);
        }
    });
}

fn loop_tick(t: f64) {
    with_state(|game| {
        if game.mode != Mode::Running {
            return;
        }
        if game.last == 0.0 || t <= game.last {
            game.last = t;
            schedule_loop();
            return;
        }
        let dt = ((t - game.last) / 16.67).min(2.5);
        game.last = t;
        update(game, dt);
        draw(game);
        if game.mode == Mode::Running {
            schedule_loop();
        }
    });
}

fn update(game: &mut Game, dt: f64) {
    game.speed = core_api::speed_for(game.score);
    game.traveled += game.speed * dt;
    let next = core_api::score_for(game.traveled);
    if next != game.score {
        game.score = next;
        set_text(&game.score_el, &js_num(game.score));
        let block = core_api::cycle_for(game.score);
        if block != game.cycle {
            game.cycle = block;
            game.target_phase = core_api::phase_for(block);
            let text = core_api::toast_text(block);
            show_toast(game, &text);
        }
    }

    if game.phase != game.target_phase {
        let reduced = game
            .reduce_motion
            .as_ref()
            .map(|m| m.matches())
            .unwrap_or(false);
        game.phase = core_api::phase_step(game.phase, game.target_phase, dt, reduced);
    }

    let physics = core_api::physics_step(
        game.player.vy,
        game.player.y,
        dt,
        ground(game),
        game.player.h,
    );
    game.player.vy = physics[0];
    game.player.y = physics[1];

    game.spawn_in -= game.speed * dt;
    if game.spawn_in <= 0.0 {
        let h = core_api::spawn_height(js_sys::Math::random());
        let w = core_api::spawn_width(js_sys::Math::random());
        game.obstacles.push(Obstacle {
            x: game.width + 24.0,
            w,
            h,
        });
        game.spawn_in = core_api::spawn_gap(game.speed, js_sys::Math::random());
    }

    for obstacle in &mut game.obstacles {
        obstacle.x -= game.speed * dt;
    }
    game.obstacles.retain(|o| o.x + o.w > -12.0);

    let px = game.player.x;
    let py = game.player.y;
    let pw = game.player.w;
    let ph = game.player.h;
    for obstacle in &game.obstacles {
        let oy = ground(game) - obstacle.h;
        if core_api::collides(px, py, pw, ph, obstacle.x, oy, obstacle.w, obstacle.h) {
            game_over(game);
            return;
        }
    }
}

fn game_over(game: &mut Game) {
    game.mode = Mode::Over;
    game.phase = game.target_phase;
    clear_toast(game);
    if game.score > game.best {
        game.best = game.score;
        store_best(&game.window, game.best);
    }
    set_text(&game.best_el, &js_num(game.best));
    set_text(&game.overlay_title, "Стоп");
    set_text(
        &game.overlay_sub,
        &format!("Счёт {} · рекорд {}", js_num(game.score), js_num(game.best)),
    );
    set_text(&game.overlay_btn, "Ещё раз");
    game.overlay.set_hidden(false);
    draw(game);
}

fn jump(game: &mut Game) {
    game.player.vy = core_api::jump_velocity(
        game.player.y,
        ground(game),
        game.player.h,
        game.player.vy,
    );
}

fn act(game: &mut Game) {
    if game.mode == Mode::Running {
        jump(game);
    } else {
        start(game);
    }
}

fn ground(game: &Game) -> f64 {
    core_api::ground_for(game.height)
}

fn performance_now(window: &Window) -> f64 {
    window.performance().map(|p| p.now()).unwrap_or(0.0)
}

fn set_text(element: &Element, text: &str) {
    let _ = element.set_text_content(Some(text));
}

fn read_best(window: &Window) -> f64 {
    let Ok(Some(storage)) = window.local_storage() else {
        return 0.0;
    };
    let Ok(Some(value)) = storage.get_item("qcold-best") else {
        return 0.0;
    };
    let number = value.trim().parse::<f64>().unwrap_or(f64::NAN);
    if number.is_nan() || number == 0.0 {
        0.0
    } else {
        number.max(0.0).floor()
    }
}

fn store_best(window: &Window, best: f64) {
    if let Ok(Some(storage)) = window.local_storage() {
        let _ = storage.set_item("qcold-best", &js_num(best));
    }
}

fn clear_toast(game: &mut Game) {
    if game.toast_timer != 0 {
        if let Some(window) = web_sys::window() {
            window.clear_timeout_with_handle(game.toast_timer);
        }
        game.toast_timer = 0;
    }
    let _ = game.toast.class_list().remove_1("is-visible");
}

fn show_toast(game: &mut Game, text: &str) {
    if game.toast_timer != 0 {
        if let Some(window) = web_sys::window() {
            window.clear_timeout_with_handle(game.toast_timer);
        }
        game.toast_timer = 0;
    }
    set_text(&game.toast, text);
    let _ = game.toast.class_list().add_1("is-visible");
    let callback = TOAST.with(|cell| {
        let mut slot = cell.borrow_mut();
        if slot.is_none() {
            *slot = Some(Closure::<dyn FnMut()>::new(|| {
                with_state(|game| {
                    game.toast_timer = 0;
                    let _ = game.toast.class_list().remove_1("is-visible");
                });
            }));
        }
        slot.as_ref()
            .expect("INFALLIBLE: toast closure just stored")
            .as_ref()
            .unchecked_ref::<Function>()
            .clone()
    });
    if let Some(window) = web_sys::window()
        && let Ok(id) = window
            .set_timeout_with_callback_and_timeout_and_arguments_0(&callback, 2400)
    {
        game.toast_timer = id;
    }
}

fn draw(game: &mut Game) {
    let gy = ground(game);
    let t = game.phase;
    let now = performance_now(&game.window) / 1000.0;
    let ctx = &game.ctx;
    let width = game.width;
    let height = game.height;

    let top = mix_color(DAY_SKY_TOP, NIGHT_SKY_TOP, t);
    let bottom = mix_color(DAY_SKY_BOTTOM, NIGHT_SKY_BOTTOM, t);
    let sky = ctx.create_linear_gradient(0.0, 0.0, 0.0, height);
    let _ = sky.add_color_stop(0.0, &css(top));
    let _ = sky.add_color_stop(1.0, &css(bottom));
    ctx.set_fill_style_canvas_gradient(&sky);
    ctx.fill_rect(0.0, 0.0, width, height);

    if t > 0.01 {
        draw_stars(game, t, now);
    }

    let cx = width - 40.0;
    let cy = 40.0;
    if t < 0.99 {
        draw_sun(game, cx, cy, 13.0, 1.0 - t, now);
    }
    if t > 0.01 {
        draw_moon(game, cx, cy, 13.0, t, now);
    }

    ctx.set_stroke_style_str(&css(mix_color(DAY_LINE, NIGHT_LINE, t)));
    ctx.set_line_width(1.0);
    ctx.begin_path();
    ctx.move_to(22.0, gy + 0.5);
    ctx.line_to(width - 22.0, gy + 0.5);
    ctx.stroke();

    let edge_alpha = core_api::edge_alpha(t);
    let edge_style = if edge_alpha > 0.02 {
        let edge = if t < 0.5 { DAY_INK } else { NIGHT_INK };
        Some(format!(
            "rgba({},{},{},{})",
            edge[0] as i32,
            edge[1] as i32,
            edge[2] as i32,
            crate::color::js_fixed3(edge_alpha)
        ))
    } else {
        None
    };

    ctx.set_fill_style_str(&css(mix_color(DAY_OBS, NIGHT_OBS, t)));
    for obstacle in &game.obstacles {
        rr(ctx, obstacle.x, gy - obstacle.h, obstacle.w, obstacle.h, 4.0);
        ctx.fill();
        if let Some(edge) = edge_style.as_ref() {
            ctx.set_stroke_style_str(edge);
            ctx.set_line_width(2.0);
            ctx.stroke();
        }
    }

    ctx.set_fill_style_str(&css(mix_color(DAY_INK, NIGHT_INK, t)));
    rr(
        ctx,
        game.player.x,
        game.player.y,
        game.player.w,
        game.player.h,
        7.0,
    );
    ctx.fill();
    if let Some(edge) = edge_style.as_ref() {
        ctx.set_stroke_style_str(edge);
        ctx.set_line_width(2.0);
        ctx.stroke();
    }

    ctx.set_fill_style_str(&css(mix_color(DAY_DOT, NIGHT_DOT, t)));
    ctx.begin_path();
    let _ = ctx.arc(
        game.player.x + game.player.w - 7.0,
        game.player.y + 7.0,
        1.7,
        0.0,
        std::f64::consts::PI * 2.0,
    );
    ctx.fill();
}

fn draw_stars(game: &Game, t: f64, now: f64) {
    let ctx = &game.ctx;
    ctx.set_fill_style_str("#f2f1ed");
    let still = game
        .reduce_motion
        .as_ref()
        .map(|m| m.matches())
        .unwrap_or(false);
    for i in 0..14 {
        let i = i as f64;
        let sx = core_api::star_x(i, game.width);
        let sy = core_api::star_y(i, game.height);
        let tw = core_api::star_twinkle(i, now, still);
        ctx.set_global_alpha(core_api::star_alpha(t, tw));
        ctx.begin_path();
        let _ = ctx.arc(
            sx,
            sy,
            core_api::star_radius(i),
            0.0,
            std::f64::consts::PI * 2.0,
        );
        ctx.fill();
    }
    ctx.set_global_alpha(1.0);
}

fn draw_sun(game: &Game, x: f64, y: f64, r: f64, alpha: f64, now: f64) {
    let ctx = &game.ctx;
    let still = game
        .reduce_motion
        .as_ref()
        .map(|m| m.matches())
        .unwrap_or(false);
    ctx.save();
    ctx.set_global_alpha(alpha);
    let _ = ctx.translate(x, y);
    if !still {
        let _ = ctx.rotate(now * 0.25);
    }

    if let Ok(halo) = ctx.create_radial_gradient(0.0, 0.0, r * 0.4, 0.0, 0.0, r * 1.8) {
        let _ = halo.add_color_stop(0.0, "rgba(233, 203, 148, 0.32)");
        let _ = halo.add_color_stop(1.0, "rgba(233, 203, 148, 0)");
        ctx.set_fill_style_canvas_gradient(&halo);
        ctx.begin_path();
        let _ = ctx.arc(0.0, 0.0, r * 1.8, 0.0, std::f64::consts::PI * 2.0);
        ctx.fill();
    }

    ctx.set_stroke_style_str("rgba(214, 180, 120, 0.85)");
    ctx.set_line_width(1.8);
    ctx.set_line_cap("round");
    for i in 0..8 {
        let a = i as f64 * std::f64::consts::PI / 4.0;
        ctx.begin_path();
        ctx.move_to(a.cos() * (r + 4.0), a.sin() * (r + 4.0));
        ctx.line_to(a.cos() * (r + 10.0), a.sin() * (r + 10.0));
        ctx.stroke();
    }

    if let Ok(disc) = ctx.create_radial_gradient(-r * 0.3, -r * 0.3, r * 0.2, 0.0, 0.0, r) {
        let _ = disc.add_color_stop(0.0, "#f6e3bb");
        let _ = disc.add_color_stop(1.0, "#e7c994");
        ctx.set_fill_style_canvas_gradient(&disc);
        ctx.begin_path();
        let _ = ctx.arc(0.0, 0.0, r, 0.0, std::f64::consts::PI * 2.0);
        ctx.fill();
    }

    ctx.restore();
}

fn draw_moon(game: &Game, x: f64, y: f64, r: f64, alpha: f64, now: f64) {
    let ctx = &game.ctx;
    let still = game
        .reduce_motion
        .as_ref()
        .map(|m| m.matches())
        .unwrap_or(false);
    ctx.save();
    ctx.set_global_alpha(alpha);
    let _ = ctx.translate(x, y);

    if let Ok(halo) = ctx.create_radial_gradient(0.0, 0.0, r * 0.3, 0.0, 0.0, r * 2.0) {
        let _ = halo.add_color_stop(0.0, "rgba(242, 241, 237, 0.16)");
        let _ = halo.add_color_stop(1.0, "rgba(242, 241, 237, 0)");
        ctx.set_fill_style_canvas_gradient(&halo);
        ctx.begin_path();
        let _ = ctx.arc(0.0, 0.0, r * 2.0, 0.0, std::f64::consts::PI * 2.0);
        ctx.fill();
    }

    ctx.set_fill_style_str("#f2f1ed");
    ctx.begin_path();
    let _ = ctx.arc(0.0, 0.0, r, 0.0, std::f64::consts::PI * 2.0);
    ctx.fill();

    if !still {
        let _ = ctx.rotate(now * 0.06);
    }
    ctx.set_fill_style_str("rgba(23, 25, 28, 0.10)");
    ctx.begin_path();
    let _ = ctx.arc(-r * 0.32, -r * 0.18, r * 0.24, 0.0, std::f64::consts::PI * 2.0);
    ctx.fill();
    ctx.begin_path();
    let _ = ctx.arc(r * 0.28, r * 0.22, r * 0.16, 0.0, std::f64::consts::PI * 2.0);
    ctx.fill();
    ctx.begin_path();
    let _ = ctx.arc(r * 0.15, -r * 0.4, r * 0.1, 0.0, std::f64::consts::PI * 2.0);
    ctx.fill();

    ctx.restore();
}

fn rr(ctx: &CanvasRenderingContext2d, x: f64, y: f64, w: f64, h: f64, r: f64) {
    ctx.begin_path();
    let has_round_rect =
        js_sys::Reflect::has(ctx.as_ref(), &JsValue::from_str("roundRect")).unwrap_or(false);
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
