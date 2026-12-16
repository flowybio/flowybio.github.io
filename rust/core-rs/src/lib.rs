//! JS bindings for `src/core.js`: generated from the signatures in `port.rs` by rust-anything.
//! Regenerate with `rust-anything refresh` after changing them.

use napi_derive::napi;

pub mod port;
pub mod wire;

#[allow(unused_imports)]
use serde_json::Value;

/// mimalloc: faster than the system allocator per call, and batches on all cores do not
/// serialize on it.
#[cfg(feature = "global-allocator")]
#[global_allocator]
static GLOBAL: mimalloc::MiMalloc = mimalloc::MiMalloc;

pub mod utf16;

fn panic_message(payload: &(dyn std::any::Any + Send)) -> String {
    payload
        .downcast_ref::<&str>()
        .map(|s| (*s).to_string())
        .or_else(|| payload.downcast_ref::<String>().cloned())
        .unwrap_or_else(|| "unknown panic".into())
}

#[allow(dead_code)]
fn run<T>(f: impl FnOnce() -> Result<T, String>) -> napi::Result<T> {
    match std::panic::catch_unwind(std::panic::AssertUnwindSafe(f)) {
        Ok(result) => result.map_err(napi::Error::from_reason),
        Err(payload) => Err(napi::Error::from_reason(format!(
            "Rust panic: {}",
            panic_message(&*payload)
        ))),
    }
}

/// `mix`.
#[napi(js_name = "mix")]
pub fn mix(a: f64, b: f64, t: f64) -> napi::Result<f64> {
    crate::run(move || {
        let out = port::mix(a, b, t)?;
        Ok(out)
    })
}

/// `mixChannel`.
#[napi(js_name = "mixChannel")]
pub fn mix_channel(a: f64, b: f64, t: f64) -> napi::Result<f64> {
    crate::run(move || {
        let out = port::mix_channel(a, b, t)?;
        Ok(out)
    })
}

/// `edgeAlpha`.
#[napi(js_name = "edgeAlpha")]
pub fn edge_alpha(t: f64) -> napi::Result<f64> {
    crate::run(move || {
        let out = port::edge_alpha(t)?;
        Ok(out)
    })
}

/// `groundFor`.
#[napi(js_name = "groundFor")]
pub fn ground_for(h: f64) -> napi::Result<f64> {
    crate::run(move || {
        let out = port::ground_for(h)?;
        Ok(out)
    })
}

/// `speedFor`.
#[napi(js_name = "speedFor")]
pub fn speed_for(score: f64) -> napi::Result<f64> {
    crate::run(move || {
        let out = port::speed_for(score)?;
        Ok(out)
    })
}

/// `scoreFor`.
#[napi(js_name = "scoreFor")]
pub fn score_for(traveled: f64) -> napi::Result<f64> {
    crate::run(move || {
        let out = port::score_for(traveled)?;
        Ok(out)
    })
}

/// `cycleFor`.
#[napi(js_name = "cycleFor")]
pub fn cycle_for(score: f64) -> napi::Result<f64> {
    crate::run(move || {
        let out = port::cycle_for(score)?;
        Ok(out)
    })
}

/// `phaseFor`.
#[napi(js_name = "phaseFor")]
pub fn phase_for(block: f64) -> napi::Result<f64> {
    crate::run(move || {
        let out = port::phase_for(block)?;
        Ok(out)
    })
}

/// `phaseStep`.
#[napi(js_name = "phaseStep")]
pub fn phase_step(phase: f64, target: f64, dt: f64, reduced: bool) -> napi::Result<f64> {
    crate::run(move || {
        let out = port::phase_step(phase, target, dt, reduced)?;
        Ok(out)
    })
}

/// `physicsStep`.
#[napi(js_name = "physicsStep")]
pub fn physics_step(vy: f64, y: f64, dt: f64, ground: f64, h: f64) -> napi::Result<Vec<f64>> {
    crate::run(move || {
        let out = port::physics_step(vy, y, dt, ground, h)?;
        Ok(out)
    })
}

/// `jumpVelocity`.
#[napi(js_name = "jumpVelocity")]
pub fn jump_velocity(y: f64, ground: f64, h: f64, vy: f64) -> napi::Result<f64> {
    crate::run(move || {
        let out = port::jump_velocity(y, ground, h, vy)?;
        Ok(out)
    })
}

/// `collides`.
#[napi(js_name = "collides")]
pub fn collides(
    px: f64,
    py: f64,
    pw: f64,
    ph: f64,
    ox: f64,
    oy: f64,
    ow: f64,
    oh: f64,
) -> napi::Result<bool> {
    crate::run(move || {
        let out = port::collides(px, py, pw, ph, ox, oy, ow, oh)?;
        Ok(out)
    })
}

/// `spawnHeight`.
#[napi(js_name = "spawnHeight")]
pub fn spawn_height(r: f64) -> napi::Result<f64> {
    crate::run(move || {
        let out = port::spawn_height(r)?;
        Ok(out)
    })
}

/// `spawnWidth`.
#[napi(js_name = "spawnWidth")]
pub fn spawn_width(r: f64) -> napi::Result<f64> {
    crate::run(move || {
        let out = port::spawn_width(r)?;
        Ok(out)
    })
}

/// `spawnGap`.
#[napi(js_name = "spawnGap")]
pub fn spawn_gap(speed: f64, r: f64) -> napi::Result<f64> {
    crate::run(move || {
        let out = port::spawn_gap(speed, r)?;
        Ok(out)
    })
}

/// `radiusPx`.
#[napi(js_name = "radiusPx")]
pub fn radius_px(rad: String, w: f64, h: f64) -> napi::Result<f64> {
    crate::run(move || {
        let out = port::radius_px(rad, w, h)?;
        Ok(out)
    })
}

/// `holeRadius`.
#[napi(js_name = "holeRadius")]
pub fn hole_radius(rad: f64, w: f64, h: f64) -> napi::Result<f64> {
    crate::run(move || {
        let out = port::hole_radius(rad, w, h)?;
        Ok(out)
    })
}

/// `holeX`.
#[napi(js_name = "holeX")]
pub fn hole_x(bl: f64, sx: f64, x: f64, half: f64, pad: f64) -> napi::Result<f64> {
    crate::run(move || {
        let out = port::hole_x(bl, sx, x, half, pad)?;
        Ok(out)
    })
}

/// `holeY`.
#[napi(js_name = "holeY")]
pub fn hole_y(bt: f64, sy: f64, y: f64, half: f64, pad: f64) -> napi::Result<f64> {
    crate::run(move || {
        let out = port::hole_y(bt, sy, y, half, pad)?;
        Ok(out)
    })
}

/// `holeW`.
#[napi(js_name = "holeW")]
pub fn hole_w(bl: f64, br: f64, pad: f64) -> napi::Result<f64> {
    crate::run(move || {
        let out = port::hole_w(bl, br, pad)?;
        Ok(out)
    })
}

/// `holeH`.
#[napi(js_name = "holeH")]
pub fn hole_h(bt: f64, bb: f64, pad: f64) -> napi::Result<f64> {
    crate::run(move || {
        let out = port::hole_h(bt, bb, pad)?;
        Ok(out)
    })
}

/// `starX`.
#[napi(js_name = "starX")]
pub fn star_x(i: f64, w: f64) -> napi::Result<f64> {
    crate::run(move || {
        let out = port::star_x(i, w)?;
        Ok(out)
    })
}

/// `starY`.
#[napi(js_name = "starY")]
pub fn star_y(i: f64, h: f64) -> napi::Result<f64> {
    crate::run(move || {
        let out = port::star_y(i, h)?;
        Ok(out)
    })
}

/// `starTwinkle`.
#[napi(js_name = "starTwinkle")]
pub fn star_twinkle(i: f64, now: f64, still: bool) -> napi::Result<f64> {
    crate::run(move || {
        let out = port::star_twinkle(i, now, still)?;
        Ok(out)
    })
}

/// `starAlpha`.
#[napi(js_name = "starAlpha")]
pub fn star_alpha(t: f64, tw: f64) -> napi::Result<f64> {
    crate::run(move || {
        let out = port::star_alpha(t, tw)?;
        Ok(out)
    })
}

/// `starRadius`.
#[napi(js_name = "starRadius")]
pub fn star_radius(i: f64) -> napi::Result<f64> {
    crate::run(move || {
        let out = port::star_radius(i)?;
        Ok(out)
    })
}

/// `toggleTheme`.
#[napi(js_name = "toggleTheme")]
pub fn toggle_theme(is_dark: bool) -> napi::Result<bool> {
    crate::run(move || {
        let out = port::toggle_theme(is_dark)?;
        Ok(out)
    })
}

/// `themeLabel`.
#[napi(js_name = "themeLabel")]
pub fn theme_label(is_dark: bool) -> napi::Result<String> {
    crate::run(move || {
        let out = port::theme_label(is_dark)?;
        Ok(out)
    })
}

/// `metaColor`.
#[napi(js_name = "metaColor")]
pub fn meta_color(is_dark: bool) -> napi::Result<String> {
    crate::run(move || {
        let out = port::meta_color(is_dark)?;
        Ok(out)
    })
}

/// `toastText`.
#[napi(js_name = "toastText")]
pub fn toast_text(block: f64) -> napi::Result<String> {
    crate::run(move || {
        let out = port::toast_text(block)?;
        Ok(out)
    })
}

// ---- the binary wire ------------------------------------------------------------------------

type WireBuffers = (
    napi::bindgen_prelude::Uint8Array,
    napi::bindgen_prelude::Uint8Array,
    napi::bindgen_prelude::Uint32Array,
);

thread_local! {
    static WIRE: std::cell::RefCell<Option<WireBuffers>> = const { std::cell::RefCell::new(None) };
    static PENDING: std::cell::RefCell<Vec<u8>> = const { std::cell::RefCell::new(Vec::new()) };
    static SCRATCH: std::cell::RefCell<Vec<u8>> = const { std::cell::RefCell::new(Vec::new()) };
}

/// Registers the argument, result and argument-length buffers `index.cjs` uses.
#[napi(js_name = "rustAnythingWireInit")]
pub fn rust_anything_wire_init(
    input: napi::bindgen_prelude::Uint8Array,
    output: napi::bindgen_prelude::Uint8Array,
    mut len: napi::bindgen_prelude::Uint32Array,
) {
    WIRE.with(|w| {
        let mut w = w.borrow_mut();
        if let Some((_, _, old)) = w.as_mut() {
            // SAFETY: the call is synchronous; JS does not touch `wLen` until it returns.
            let old = unsafe { old.as_mut() };
            if let Some(owner) = old.get_mut(1) {
                *owner = 0;
            }
        }
        // SAFETY: the call is synchronous; JS does not touch `wLen` until it returns.
        if let Some(owner) = unsafe { len.as_mut() }.get_mut(1) {
            *owner = 1;
        }
        *w = Some((input, output, len));
    });
}

/// Copies a result that did not fit into the (now larger) result buffer.
#[napi(js_name = "rustAnythingWireFlush")]
pub fn rust_anything_wire_flush() -> f64 {
    let bytes = PENDING.with(|p| std::mem::take(&mut *p.borrow_mut()));
    WIRE.with(|w| {
        let mut w = w.borrow_mut();
        let Some((_, output, _)) = w.as_mut() else {
            return -1.0;
        };
        // SAFETY: the call is synchronous; JS does not touch `output` until it returns.
        let out = unsafe { output.as_mut() };
        let n = bytes.len().min(out.len());
        out[..n].copy_from_slice(&bytes[..n]);
        n as f64
    })
}

/// Reads the argument bytes (`wLen[0]` of them), runs `f`, and writes its result; a negative
/// return is the size of a result that did not fit, kept for `rustAnythingWireFlush`.
fn wire_io(
    f: impl FnOnce(&mut wire::Reader, &mut wire::Writer) -> Result<(), String>,
) -> napi::Result<f64> {
    WIRE.with(|cell| {
        let mut guard = cell.borrow_mut();
        let Some((input, output, len)) = guard.as_mut() else {
            return Err(napi::Error::from_reason(
                "rust-anything: the wire buffers are not registered",
            ));
        };
        let len = (len.first().copied().unwrap_or(0) as usize).min(input.len());
        let mut w = wire::Writer(SCRATCH.with(|s| std::mem::take(&mut *s.borrow_mut())));
        w.0.clear();
        let result = run(|| f(&mut wire::Reader::new(&input[..len]), &mut w));
        let keep = |w: wire::Writer| SCRATCH.with(|s| *s.borrow_mut() = w.0);
        match result {
            // A result of another shape than the TS type: JS runs the call through JSON.
            Err(e) if e.reason.starts_with(wire::MISMATCH) => {
                keep(w);
                return Ok(f64::NAN);
            }
            Err(e) => {
                keep(w);
                let mut m = wire::Writer::default();
                m.string16(&e.reason);
                // SAFETY: the call is synchronous; JS does not touch `output` until it returns.
                let out = unsafe { output.as_mut() };
                if m.0.len() > out.len() {
                    return Err(e);
                }
                out[..m.0.len()].copy_from_slice(&m.0);
                return Ok(f64::INFINITY);
            }
            Ok(()) => {}
        }
        // SAFETY: the call is synchronous; JS does not touch `output` until it returns.
        let out = unsafe { output.as_mut() };
        let n = w.0.len();
        if n > out.len() {
            PENDING.with(|p| *p.borrow_mut() = w.0);
            return Ok(-(n as f64));
        }
        out[..n].copy_from_slice(&w.0);
        keep(w);
        Ok(n as f64)
    })
}

/// `mix` over the binary wire.
#[napi(js_name = "mixWire")]
pub fn mix_wire() -> napi::Result<f64> {
    wire_io(|r, w| {
        let a: f64 = r.f64()?;
        let b: f64 = r.f64()?;
        let t: f64 = r.f64()?;
        let out = &port::mix(a, b, t)?;
        w.f64(*out);
        Ok(())
    })
}

/// `mixChannel` over the binary wire.
#[napi(js_name = "mixChannelWire")]
pub fn mix_channel_wire() -> napi::Result<f64> {
    wire_io(|r, w| {
        let a: f64 = r.f64()?;
        let b: f64 = r.f64()?;
        let t: f64 = r.f64()?;
        let out = &port::mix_channel(a, b, t)?;
        w.f64(*out);
        Ok(())
    })
}

/// `edgeAlpha` over the binary wire.
#[napi(js_name = "edgeAlphaWire")]
pub fn edge_alpha_wire() -> napi::Result<f64> {
    wire_io(|r, w| {
        let t: f64 = r.f64()?;
        let out = &port::edge_alpha(t)?;
        w.f64(*out);
        Ok(())
    })
}

/// `groundFor` over the binary wire.
#[napi(js_name = "groundForWire")]
pub fn ground_for_wire() -> napi::Result<f64> {
    wire_io(|r, w| {
        let h: f64 = r.f64()?;
        let out = &port::ground_for(h)?;
        w.f64(*out);
        Ok(())
    })
}

/// `speedFor` over the binary wire.
#[napi(js_name = "speedForWire")]
pub fn speed_for_wire() -> napi::Result<f64> {
    wire_io(|r, w| {
        let score: f64 = r.f64()?;
        let out = &port::speed_for(score)?;
        w.f64(*out);
        Ok(())
    })
}

/// `scoreFor` over the binary wire.
#[napi(js_name = "scoreForWire")]
pub fn score_for_wire() -> napi::Result<f64> {
    wire_io(|r, w| {
        let traveled: f64 = r.f64()?;
        let out = &port::score_for(traveled)?;
        w.f64(*out);
        Ok(())
    })
}

/// `cycleFor` over the binary wire.
#[napi(js_name = "cycleForWire")]
pub fn cycle_for_wire() -> napi::Result<f64> {
    wire_io(|r, w| {
        let score: f64 = r.f64()?;
        let out = &port::cycle_for(score)?;
        w.f64(*out);
        Ok(())
    })
}

/// `phaseFor` over the binary wire.
#[napi(js_name = "phaseForWire")]
pub fn phase_for_wire() -> napi::Result<f64> {
    wire_io(|r, w| {
        let block: f64 = r.f64()?;
        let out = &port::phase_for(block)?;
        w.f64(*out);
        Ok(())
    })
}

/// `phaseStep` over the binary wire.
#[napi(js_name = "phaseStepWire")]
pub fn phase_step_wire() -> napi::Result<f64> {
    wire_io(|r, w| {
        let phase: f64 = r.f64()?;
        let target: f64 = r.f64()?;
        let dt: f64 = r.f64()?;
        let reduced: bool = r.bool()?;
        let out = &port::phase_step(phase, target, dt, reduced)?;
        w.f64(*out);
        Ok(())
    })
}

/// `physicsStep` over the binary wire.
#[napi(js_name = "physicsStepWire")]
pub fn physics_step_wire() -> napi::Result<f64> {
    wire_io(|r, w| {
        let vy: f64 = r.f64()?;
        let y: f64 = r.f64()?;
        let dt: f64 = r.f64()?;
        let ground: f64 = r.f64()?;
        let h: f64 = r.f64()?;
        let out = &port::physics_step(vy, y, dt, ground, h)?;
        w.tag(1);
        w.count(out.len());
        for x0 in out.iter() {
            w.f64(*x0);
        }
        Ok(())
    })
}

/// `jumpVelocity` over the binary wire.
#[napi(js_name = "jumpVelocityWire")]
pub fn jump_velocity_wire() -> napi::Result<f64> {
    wire_io(|r, w| {
        let y: f64 = r.f64()?;
        let ground: f64 = r.f64()?;
        let h: f64 = r.f64()?;
        let vy: f64 = r.f64()?;
        let out = &port::jump_velocity(y, ground, h, vy)?;
        w.f64(*out);
        Ok(())
    })
}

/// `collides` over the binary wire.
#[napi(js_name = "collidesWire")]
pub fn collides_wire() -> napi::Result<f64> {
    wire_io(|r, w| {
        let px: f64 = r.f64()?;
        let py: f64 = r.f64()?;
        let pw: f64 = r.f64()?;
        let ph: f64 = r.f64()?;
        let ox: f64 = r.f64()?;
        let oy: f64 = r.f64()?;
        let ow: f64 = r.f64()?;
        let oh: f64 = r.f64()?;
        let out = &port::collides(px, py, pw, ph, ox, oy, ow, oh)?;
        w.bool(*out);
        Ok(())
    })
}

/// `spawnHeight` over the binary wire.
#[napi(js_name = "spawnHeightWire")]
pub fn spawn_height_wire() -> napi::Result<f64> {
    wire_io(|r, w| {
        let r_: f64 = r.f64()?;
        let out = &port::spawn_height(r_)?;
        w.f64(*out);
        Ok(())
    })
}

/// `spawnWidth` over the binary wire.
#[napi(js_name = "spawnWidthWire")]
pub fn spawn_width_wire() -> napi::Result<f64> {
    wire_io(|r, w| {
        let r_: f64 = r.f64()?;
        let out = &port::spawn_width(r_)?;
        w.f64(*out);
        Ok(())
    })
}

/// `spawnGap` over the binary wire.
#[napi(js_name = "spawnGapWire")]
pub fn spawn_gap_wire() -> napi::Result<f64> {
    wire_io(|r, w| {
        let speed: f64 = r.f64()?;
        let r_: f64 = r.f64()?;
        let out = &port::spawn_gap(speed, r_)?;
        w.f64(*out);
        Ok(())
    })
}

/// `radiusPx` over the binary wire.
#[napi(js_name = "radiusPxWire")]
pub fn radius_px_wire() -> napi::Result<f64> {
    wire_io(|r, w| {
        let rad: String = r.string16()?;
        let w_: f64 = r.f64()?;
        let h: f64 = r.f64()?;
        let out = &port::radius_px(rad, w_, h)?;
        w.f64(*out);
        Ok(())
    })
}

/// `holeRadius` over the binary wire.
#[napi(js_name = "holeRadiusWire")]
pub fn hole_radius_wire() -> napi::Result<f64> {
    wire_io(|r, w| {
        let rad: f64 = r.f64()?;
        let w_: f64 = r.f64()?;
        let h: f64 = r.f64()?;
        let out = &port::hole_radius(rad, w_, h)?;
        w.f64(*out);
        Ok(())
    })
}

/// `holeX` over the binary wire.
#[napi(js_name = "holeXWire")]
pub fn hole_x_wire() -> napi::Result<f64> {
    wire_io(|r, w| {
        let bl: f64 = r.f64()?;
        let sx: f64 = r.f64()?;
        let x: f64 = r.f64()?;
        let half: f64 = r.f64()?;
        let pad: f64 = r.f64()?;
        let out = &port::hole_x(bl, sx, x, half, pad)?;
        w.f64(*out);
        Ok(())
    })
}

/// `holeY` over the binary wire.
#[napi(js_name = "holeYWire")]
pub fn hole_y_wire() -> napi::Result<f64> {
    wire_io(|r, w| {
        let bt: f64 = r.f64()?;
        let sy: f64 = r.f64()?;
        let y: f64 = r.f64()?;
        let half: f64 = r.f64()?;
        let pad: f64 = r.f64()?;
        let out = &port::hole_y(bt, sy, y, half, pad)?;
        w.f64(*out);
        Ok(())
    })
}

/// `holeW` over the binary wire.
#[napi(js_name = "holeWWire")]
pub fn hole_w_wire() -> napi::Result<f64> {
    wire_io(|r, w| {
        let bl: f64 = r.f64()?;
        let br: f64 = r.f64()?;
        let pad: f64 = r.f64()?;
        let out = &port::hole_w(bl, br, pad)?;
        w.f64(*out);
        Ok(())
    })
}

/// `holeH` over the binary wire.
#[napi(js_name = "holeHWire")]
pub fn hole_h_wire() -> napi::Result<f64> {
    wire_io(|r, w| {
        let bt: f64 = r.f64()?;
        let bb: f64 = r.f64()?;
        let pad: f64 = r.f64()?;
        let out = &port::hole_h(bt, bb, pad)?;
        w.f64(*out);
        Ok(())
    })
}

/// `starX` over the binary wire.
#[napi(js_name = "starXWire")]
pub fn star_x_wire() -> napi::Result<f64> {
    wire_io(|r, w| {
        let i: f64 = r.f64()?;
        let w_: f64 = r.f64()?;
        let out = &port::star_x(i, w_)?;
        w.f64(*out);
        Ok(())
    })
}

/// `starY` over the binary wire.
#[napi(js_name = "starYWire")]
pub fn star_y_wire() -> napi::Result<f64> {
    wire_io(|r, w| {
        let i: f64 = r.f64()?;
        let h: f64 = r.f64()?;
        let out = &port::star_y(i, h)?;
        w.f64(*out);
        Ok(())
    })
}

/// `starTwinkle` over the binary wire.
#[napi(js_name = "starTwinkleWire")]
pub fn star_twinkle_wire() -> napi::Result<f64> {
    wire_io(|r, w| {
        let i: f64 = r.f64()?;
        let now: f64 = r.f64()?;
        let still: bool = r.bool()?;
        let out = &port::star_twinkle(i, now, still)?;
        w.f64(*out);
        Ok(())
    })
}

/// `starAlpha` over the binary wire.
#[napi(js_name = "starAlphaWire")]
pub fn star_alpha_wire() -> napi::Result<f64> {
    wire_io(|r, w| {
        let t: f64 = r.f64()?;
        let tw: f64 = r.f64()?;
        let out = &port::star_alpha(t, tw)?;
        w.f64(*out);
        Ok(())
    })
}

/// `starRadius` over the binary wire.
#[napi(js_name = "starRadiusWire")]
pub fn star_radius_wire() -> napi::Result<f64> {
    wire_io(|r, w| {
        let i: f64 = r.f64()?;
        let out = &port::star_radius(i)?;
        w.f64(*out);
        Ok(())
    })
}

/// `toggleTheme` over the binary wire.
#[napi(js_name = "toggleThemeWire")]
pub fn toggle_theme_wire() -> napi::Result<f64> {
    wire_io(|r, w| {
        let is_dark: bool = r.bool()?;
        let out = &port::toggle_theme(is_dark)?;
        w.bool(*out);
        Ok(())
    })
}

/// `themeLabel` over the binary wire.
#[napi(js_name = "themeLabelWire")]
pub fn theme_label_wire() -> napi::Result<f64> {
    wire_io(|r, w| {
        let is_dark: bool = r.bool()?;
        let out = &port::theme_label(is_dark)?;
        w.string16(out);
        Ok(())
    })
}

/// `metaColor` over the binary wire.
#[napi(js_name = "metaColorWire")]
pub fn meta_color_wire() -> napi::Result<f64> {
    wire_io(|r, w| {
        let is_dark: bool = r.bool()?;
        let out = &port::meta_color(is_dark)?;
        w.string16(out);
        Ok(())
    })
}

/// `toastText` over the binary wire.
#[napi(js_name = "toastTextWire")]
pub fn toast_text_wire() -> napi::Result<f64> {
    wire_io(|r, w| {
        let block: f64 = r.f64()?;
        let out = &port::toast_text(block)?;
        w.string16(out);
        Ok(())
    })
}
