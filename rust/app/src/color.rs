//! Color formatting shared by the dimple and the game.

use crate::core_api;

/// `rgba(r,g,b,a)` from a CSS color. Hex and `rgb()`/`rgba()` inputs are converted; anything
/// else is returned unchanged, like the page's helper.
pub fn rgba(color: &str, a: f64) -> String {
    let c = color.trim();
    if let Some(hex) = c.strip_prefix('#') {
        let h = match hex.len() {
            3 => {
                let mut out = String::with_capacity(6);
                for ch in hex.chars() {
                    out.push(ch);
                    out.push(ch);
                }
                out
            }
            _ => hex.to_string(),
        };
        if h.len() == 6
            && let Ok(n) = u32::from_str_radix(&h, 16)
        {
            return format!(
                "rgba({},{},{},{})",
                (n >> 16) & 255,
                (n >> 8) & 255,
                n & 255,
                js_num(a)
            );
        }
    }
    if let Some(inner) = c
        .strip_prefix("rgba(")
        .or_else(|| c.strip_prefix("rgb("))
        .and_then(|rest| rest.strip_suffix(')'))
    {
        let parts: Vec<&str> = inner.split(',').collect();
        if parts.len() >= 3 {
            let r = parse_float(parts[0]);
            let g = parse_float(parts[1]);
            let b = parse_float(parts[2]);
            return format!("rgba({},{},{},{})", js_num(r), js_num(g), js_num(b), js_num(a));
        }
    }
    c.to_string()
}

/// `rgba(...)` string for a color vector with `toFixed(3)` alpha.
pub fn css(c: [f64; 4]) -> String {
    format!(
        "rgba({},{},{},{})",
        js_num(c[0]),
        js_num(c[1]),
        js_num(c[2]),
        js_fixed3(c[3])
    )
}

/// Blend two four-channel colors.
pub fn mix_color(a: [f64; 4], b: [f64; 4], t: f64) -> [f64; 4] {
    [
        core_api::mix_channel(a[0], b[0], t),
        core_api::mix_channel(a[1], b[1], t),
        core_api::mix_channel(a[2], b[2], t),
        core_api::mix(a[3], b[3], t),
    ]
}

/// JS number to string. Integers are the hot case; everything else goes through JS.
pub fn js_num(x: f64) -> String {
    if x == 0.0 {
        return "0".to_string();
    }
    if x.is_finite() && x.fract() == 0.0 && x.abs() < 9e15 {
        return format!("{}", x as i64);
    }
    js_sys::Number::from(x)
        .to_string_with_radix(10)
        .map(String::from)
        .unwrap_or_else(|_| "0".to_string())
}

/// JS `number.toFixed(3)`.
pub fn js_fixed3(x: f64) -> String {
    js_sys::Number::from(x)
        .to_fixed(3)
        .map(String::from)
        .unwrap_or_else(|_| "0.000".to_string())
}

/// `parseFloat` for the color components and radii the page receives.
pub fn parse_float(text: &str) -> f64 {
    let trimmed = text.trim();
    let mut ends: Vec<usize> = trimmed.char_indices().map(|(i, _)| i).collect();
    ends.push(trimmed.len());
    for end in ends.into_iter().rev() {
        if let Ok(value) = trimmed[..end].parse::<f64>() {
            return value;
        }
    }
    f64::NAN
}
