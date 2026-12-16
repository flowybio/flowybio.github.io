//! The gated pure core. `port.rs` is the same file `rust-anything gate` proved against
//! `rust/original/src/core.js`; every function here is infallible, so the wasm app calls it
//! without error plumbing.

#[allow(dead_code, reason = "the wasm edge uses a subset of the gated core")]
#[path = "../../core-rs/src/port.rs"]
mod core;

fn infallible<T>(result: Result<T, String>) -> T {
    // INFALLIBLE: these formulas only return Ok; the Result is the bridge's shape.
    result.expect("INFALLIBLE: pure core formula")
}

pub fn mix(a: f64, b: f64, t: f64) -> f64 {
    infallible(core::mix(a, b, t))
}

pub fn mix_channel(a: f64, b: f64, t: f64) -> f64 {
    infallible(core::mix_channel(a, b, t))
}

pub fn edge_alpha(t: f64) -> f64 {
    infallible(core::edge_alpha(t))
}

pub fn ground_for(h: f64) -> f64 {
    infallible(core::ground_for(h))
}

pub fn speed_for(score: f64) -> f64 {
    infallible(core::speed_for(score))
}

pub fn score_for(traveled: f64) -> f64 {
    infallible(core::score_for(traveled))
}

pub fn cycle_for(score: f64) -> f64 {
    infallible(core::cycle_for(score))
}

pub fn phase_for(block: f64) -> f64 {
    infallible(core::phase_for(block))
}

pub fn phase_step(phase: f64, target: f64, dt: f64, reduced: bool) -> f64 {
    infallible(core::phase_step(phase, target, dt, reduced))
}

pub fn physics_step(vy: f64, y: f64, dt: f64, ground: f64, h: f64) -> Vec<f64> {
    infallible(core::physics_step(vy, y, dt, ground, h))
}

pub fn jump_velocity(y: f64, ground: f64, h: f64, vy: f64) -> f64 {
    infallible(core::jump_velocity(y, ground, h, vy))
}

#[expect(clippy::too_many_arguments, reason = "mirrors the original hitbox")]
pub fn collides(
    px: f64,
    py: f64,
    pw: f64,
    ph: f64,
    ox: f64,
    oy: f64,
    ow: f64,
    oh: f64,
) -> bool {
    infallible(core::collides(px, py, pw, ph, ox, oy, ow, oh))
}

pub fn spawn_height(r: f64) -> f64 {
    infallible(core::spawn_height(r))
}

pub fn spawn_width(r: f64) -> f64 {
    infallible(core::spawn_width(r))
}

pub fn spawn_gap(speed: f64, r: f64) -> f64 {
    infallible(core::spawn_gap(speed, r))
}


pub fn hole_x(bl: f64, sx: f64, x: f64, half: f64, pad: f64) -> f64 {
    infallible(core::hole_x(bl, sx, x, half, pad))
}

pub fn hole_y(bt: f64, sy: f64, y: f64, half: f64, pad: f64) -> f64 {
    infallible(core::hole_y(bt, sy, y, half, pad))
}

pub fn hole_w(bl: f64, br: f64, pad: f64) -> f64 {
    infallible(core::hole_w(bl, br, pad))
}

pub fn hole_h(bt: f64, bb: f64, pad: f64) -> f64 {
    infallible(core::hole_h(bt, bb, pad))
}

pub fn star_x(i: f64, w: f64) -> f64 {
    infallible(core::star_x(i, w))
}

pub fn star_y(i: f64, h: f64) -> f64 {
    infallible(core::star_y(i, h))
}

pub fn star_twinkle(i: f64, now: f64, still: bool) -> f64 {
    infallible(core::star_twinkle(i, now, still))
}

pub fn star_alpha(t: f64, tw: f64) -> f64 {
    infallible(core::star_alpha(t, tw))
}

pub fn star_radius(i: f64) -> f64 {
    infallible(core::star_radius(i))
}

pub fn toggle_theme(is_dark: bool) -> bool {
    infallible(core::toggle_theme(is_dark))
}

pub fn theme_label(is_dark: bool) -> String {
    infallible(core::theme_label(is_dark))
}

pub fn meta_color(is_dark: bool) -> String {
    infallible(core::meta_color(is_dark))
}

pub fn toast_text(block: f64) -> String {
    infallible(core::toast_text(block))
}
