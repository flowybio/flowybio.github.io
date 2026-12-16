//! The Rust port of `src/core.js`.
//!
//! Pure formulas from the page: color mixing, speed and score, day/night, physics,
//! collision, spawn geometry, dimple holes, stars, theme strings. DOM and Canvas access
//! stays in the wasm crate.

#![forbid(unsafe_code)]

/// Port of `mix` (`src/core.js:11`).
pub fn mix(a: f64, b: f64, t: f64) -> Result<f64, String> {
    Ok(a + (b - a) * t)
}

/// Port of `mixChannel` (`src/core.js:22`).
pub fn mix_channel(a: f64, b: f64, t: f64) -> Result<f64, String> {
    Ok(js_round(mix(a, b, t)?))
}

/// Port of `edgeAlpha` (`src/core.js:31`).
pub fn edge_alpha(t: f64) -> Result<f64, String> {
    Ok((std::f64::consts::PI * t).sin())
}

/// Port of `groundFor` (`src/core.js:40`).
pub fn ground_for(h: f64) -> Result<f64, String> {
    Ok(h - 26.0)
}

/// Port of `speedFor` (`src/core.js:49`).
pub fn speed_for(score: f64) -> Result<f64, String> {
    Ok(js_min(8.6, 4.4 + score * 0.006))
}

/// Port of `scoreFor` (`src/core.js:58`).
pub fn score_for(traveled: f64) -> Result<f64, String> {
    Ok((traveled / 20.0).floor())
}

/// Port of `cycleFor` (`src/core.js:67`).
pub fn cycle_for(score: f64) -> Result<f64, String> {
    Ok((score / 700.0).floor())
}

/// Port of `phaseFor` (`src/core.js:76`).
pub fn phase_for(block: f64) -> Result<f64, String> {
    Ok(block % 2.0)
}

/// Port of `phaseStep` (`src/core.js:88`).
pub fn phase_step(phase: f64, target: f64, dt: f64, reduced: bool) -> Result<f64, String> {
    if phase == target {
        return Ok(phase);
    }
    if reduced {
        return Ok(target);
    }
    let next = phase + (target - phase) * js_min(1.0, 0.04 * dt);
    if (target - next).abs() < 0.004 {
        Ok(target)
    } else {
        Ok(next)
    }
}

/// Port of `physicsStep` (`src/core.js:105`).
pub fn physics_step(vy: f64, y: f64, dt: f64, ground: f64, h: f64) -> Result<Vec<f64>, String> {
    let mut vy = vy;
    let mut y = y;
    vy += 0.62 * dt;
    y += vy * dt;
    let gy = ground - h;
    if y >= gy {
        y = gy;
        vy = 0.0;
    }
    Ok(vec![vy, y])
}

/// Port of `jumpVelocity` (`src/core.js:124`).
pub fn jump_velocity(y: f64, ground: f64, h: f64, vy: f64) -> Result<f64, String> {
    if y >= ground - h - 0.5 {
        Ok(-9.2)
    } else {
        Ok(vy)
    }
}

/// Port of `collides` (`src/core.js:141`).
#[expect(
    clippy::too_many_arguments,
    reason = "mirrors the original hitbox signature"
)]
pub fn collides(
    px: f64,
    py: f64,
    pw: f64,
    ph: f64,
    ox: f64,
    oy: f64,
    ow: f64,
    oh: f64,
) -> Result<bool, String> {
    Ok(px < ox + ow && px + pw > ox && py + ph > oy && py < oy + oh)
}

/// Port of `spawnHeight` (`src/core.js:150`).
pub fn spawn_height(r: f64) -> Result<f64, String> {
    Ok(22.0 + r * 20.0)
}

/// Port of `spawnWidth` (`src/core.js:159`).
pub fn spawn_width(r: f64) -> Result<f64, String> {
    Ok(12.0 + r * 8.0)
}

/// Port of `spawnGap` (`src/core.js:169`).
pub fn spawn_gap(speed: f64, r: f64) -> Result<f64, String> {
    Ok(speed * (36.0 + r * 22.0))
}

/// Port of `radiusPx` (`src/core.js:180`).
pub fn radius_px(rad: String, w: f64, h: f64) -> Result<f64, String> {
    if rad.contains('%') {
        Ok(js_min(w, h) * parse_float(&rad) / 100.0)
    } else {
        let n = parse_float(&rad);
        if n == 0.0 || n.is_nan() {
            Ok(0.0)
        } else {
            Ok(n)
        }
    }
}

/// Port of `holeRadius` (`src/core.js:193`).
pub fn hole_radius(rad: f64, w: f64, h: f64) -> Result<f64, String> {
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
    Ok(r)
}

/// Port of `holeX` (`src/core.js:206`).
pub fn hole_x(bl: f64, sx: f64, x: f64, half: f64, pad: f64) -> Result<f64, String> {
    Ok(bl - sx - (x - half) - pad)
}

/// Port of `holeY` (`src/core.js:219`).
pub fn hole_y(bt: f64, sy: f64, y: f64, half: f64, pad: f64) -> Result<f64, String> {
    Ok(bt - sy - (y - half) - pad)
}

/// Port of `holeW` (`src/core.js:232`).
pub fn hole_w(bl: f64, br: f64, pad: f64) -> Result<f64, String> {
    Ok(br - bl + pad * 2.0)
}

/// Port of `holeH` (`src/core.js:245`).
pub fn hole_h(bt: f64, bb: f64, pad: f64) -> Result<f64, String> {
    Ok(bb - bt + pad * 2.0)
}

/// Port of `starX` (`src/core.js:258`).
pub fn star_x(i: f64, w: f64) -> Result<f64, String> {
    Ok(((i * 73.0) % 97.0) / 97.0 * (w - 50.0) + 24.0)
}

/// Port of `starY` (`src/core.js:271`).
pub fn star_y(i: f64, h: f64) -> Result<f64, String> {
    Ok(((i * 41.0) % 43.0) / 43.0 * (h * 0.5) + 10.0)
}

/// Port of `starTwinkle` (`src/core.js:284`).
pub fn star_twinkle(i: f64, now: f64, still: bool) -> Result<f64, String> {
    if still {
        Ok(0.55)
    } else {
        Ok(0.55 + 0.45 * (now * 1.3 + i * 1.7).sin())
    }
}

/// Port of `starAlpha` (`src/core.js:297`).
pub fn star_alpha(t: f64, tw: f64) -> Result<f64, String> {
    Ok(t * (0.2 + 0.4 * tw))
}

/// Port of `starRadius` (`src/core.js:310`).
pub fn star_radius(i: f64) -> Result<f64, String> {
    if i % 4.0 == 0.0 { Ok(1.3) } else { Ok(0.9) }
}

/// Port of `toggleTheme` (`src/core.js:323`).
pub fn toggle_theme(is_dark: bool) -> Result<bool, String> {
    Ok(!is_dark)
}

/// Port of `themeLabel` (`src/core.js:332`).
pub fn theme_label(is_dark: bool) -> Result<String, String> {
    Ok(if is_dark {
        "Включить светлую тему"
    } else {
        "Включить тёмную тему"
    }
    .to_string())
}

/// Port of `metaColor` (`src/core.js:341`).
pub fn meta_color(is_dark: bool) -> Result<String, String> {
    Ok(if is_dark { "#17191c" } else { "#f4f3f0" }.to_string())
}

/// Port of `toastText` (`src/core.js:350`).
pub fn toast_text(block: f64) -> Result<String, String> {
    let word = if block % 2.0 == 1.0 {
        "ночь"
    } else {
        "день"
    };
    Ok(format!("{} · {}", number_to_string(block * 700.0), word))
}

fn js_min(a: f64, b: f64) -> f64 {
    if a.is_nan() || b.is_nan() {
        f64::NAN
    } else if a < b {
        a
    } else if b < a {
        b
    } else if a == 0.0 && (a.is_sign_negative() || b.is_sign_negative()) {
        -0.0
    } else {
        a
    }
}

fn js_round(x: f64) -> f64 {
    if x.is_nan() || x.is_infinite() || x == 0.0 {
        return x;
    }
    if (-0.5..0.0).contains(&x) {
        return -0.0;
    }
    (x + 0.5).floor()
}

/// `parseFloat` for the radii the page actually uses (`24px`, `50%`, `0`).
fn parse_float(text: &str) -> f64 {
    let trimmed = text.trim_start();
    let mut ends: Vec<usize> = trimmed.char_indices().map(|(i, _)| i).collect();
    ends.push(trimmed.len());
    for end in ends.into_iter().rev() {
        if let Ok(value) = trimmed[..end].parse::<f64>() {
            return value;
        }
    }
    f64::NAN
}

/// JS number-to-string for the integer threshold values in the toast.
fn number_to_string(x: f64) -> String {
    if x == 0.0 {
        return "0".to_string();
    }
    if x.is_nan() {
        return "NaN".to_string();
    }
    if x == f64::INFINITY {
        return "Infinity".to_string();
    }
    if x == f64::NEG_INFINITY {
        return "-Infinity".to_string();
    }
    format!("{x}")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn round_matches_js_halves() {
        assert_eq!(js_round(2.5), 3.0);
        assert_eq!(js_round(-2.5), -2.0);
        assert!(js_round(-0.5).is_sign_negative());
        assert!(js_round(f64::NAN).is_nan());
    }

    #[test]
    fn speed_cap_is_exact_at_700() {
        assert_eq!(speed_for(700.0).unwrap(), 8.6);
        assert!((speed_for(699.0).unwrap() - 8.594).abs() < 1e-12);
    }

    #[test]
    fn physics_lands_on_floor() {
        let out = physics_step(0.0, 999.0, 1.0, 300.0, 24.0).unwrap();
        assert_eq!(out[1], 276.0);
        assert_eq!(out[0], 0.0);
    }

    #[test]
    fn radius_parses_px_and_percent() {
        assert_eq!(radius_px("24px".into(), 100.0, 50.0).unwrap(), 24.0);
        assert_eq!(radius_px("50%".into(), 100.0, 50.0).unwrap(), 25.0);
        assert_eq!(radius_px("abc".into(), 100.0, 50.0).unwrap(), 0.0);
    }

    #[test]
    fn toast_text_matches_page() {
        assert_eq!(toast_text(1.0).unwrap(), "700 · ночь");
        assert_eq!(toast_text(2.0).unwrap(), "1400 · день");
    }
}
