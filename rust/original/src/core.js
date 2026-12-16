// Pure formulas extracted from the live page's inline scripts.
// Behavior is kept word for word; only DOM/canvas access stays outside.

/**
 * Linear interpolation.
 * @param {number} a
 * @param {number} b
 * @param {number} t
 * @returns {number}
 */
export function mix(a, b, t) {
  return a + (b - a) * t;
}

/**
 * One color channel, rounded the way Math.round does.
 * @param {number} a
 * @param {number} b
 * @param {number} t
 * @returns {number}
 */
export function mixChannel(a, b, t) {
  return Math.round(mix(a, b, t));
}

/**
 * Day/night outline strength. Zero at both ends, one in the middle.
 * @param {number} t
 * @returns {number}
 */
export function edgeAlpha(t) {
  return Math.sin(Math.PI * t);
}

/**
 * Ground line for a canvas height.
 * @param {number} h
 * @returns {number}
 */
export function groundFor(h) {
  return h - 26;
}

/**
 * Horizontal speed for a score. Reaches its 8.6 cap exactly at 700.
 * @param {number} score
 * @returns {number}
 */
export function speedFor(score) {
  return Math.min(8.6, 4.4 + score * 0.006);
}

/**
 * Score for distance travelled.
 * @param {number} traveled
 * @returns {number}
 */
export function scoreFor(traveled) {
  return Math.floor(traveled / 20);
}

/**
 * 700-point block index.
 * @param {number} score
 * @returns {number}
 */
export function cycleFor(score) {
  return Math.floor(score / 700);
}

/**
 * Day (0) or night (1) for a block.
 * @param {number} block
 * @returns {number}
 */
export function phaseFor(block) {
  return block % 2;
}

/**
 * One frame of the day/night interpolation.
 * @param {number} phase
 * @param {number} target
 * @param {number} dt
 * @param {boolean} reduced
 * @returns {number}
 */
export function phaseStep(phase, target, dt, reduced) {
  if (phase === target) return phase;
  if (reduced) return target;
  var next = phase + (target - phase) * Math.min(1, 0.04 * dt);
  if (Math.abs(target - next) < 0.004) return target;
  return next;
}

/**
 * Gravity and floor clamp for one frame.
 * @param {number} vy
 * @param {number} y
 * @param {number} dt
 * @param {number} ground
 * @param {number} h
 * @returns {number[]} [vy, y]
 */
export function physicsStep(vy, y, dt, ground, h) {
  vy += 0.62 * dt;
  y += vy * dt;
  var gy = ground - h;
  if (y >= gy) {
    y = gy;
    vy = 0;
  }
  return [vy, y];
}

/**
 * Jump velocity when the cube is on the ground.
 * @param {number} y
 * @param {number} ground
 * @param {number} h
 * @param {number} vy
 * @returns {number}
 */
export function jumpVelocity(y, ground, h, vy) {
  if (y >= ground - h - 0.5) return -9.2;
  return vy;
}

/**
 * Full-body hitbox test.
 * @param {number} px
 * @param {number} py
 * @param {number} pw
 * @param {number} ph
 * @param {number} ox
 * @param {number} oy
 * @param {number} ow
 * @param {number} oh
 * @returns {boolean}
 */
export function collides(px, py, pw, ph, ox, oy, ow, oh) {
  return px < ox + ow && px + pw > ox && py + ph > oy && py < oy + oh;
}

/**
 * Obstacle height from one random draw.
 * @param {number} r
 * @returns {number}
 */
export function spawnHeight(r) {
  return 22 + r * 20;
}

/**
 * Obstacle width from one random draw.
 * @param {number} r
 * @returns {number}
 */
export function spawnWidth(r) {
  return 12 + r * 8;
}

/**
 * Distance until the next obstacle from one random draw.
 * @param {number} speed
 * @param {number} r
 * @returns {number}
 */
export function spawnGap(speed, r) {
  return speed * (36 + r * 22);
}

/**
 * Border radius in pixels, accepting px and percent strings like the page.
 * @param {string} rad
 * @param {number} w
 * @param {number} h
 * @returns {number}
 */
export function radiusPx(rad, w, h) {
  return rad.indexOf('%') >= 0
    ? Math.min(w, h) * parseFloat(rad) / 100
    : (parseFloat(rad) || 0);
}

/**
 * Hole radius clamped to half of each side.
 * @param {number} rad
 * @param {number} w
 * @param {number} h
 * @returns {number}
 */
export function holeRadius(rad, w, h) {
  var r = rad;
  if (r > w / 2) r = w / 2;
  if (r > h / 2) r = h / 2;
  if (r < 0.5) r = 0;
  return r;
}

/**
 * Hole left edge in dimple-canvas coordinates.
 * @param {number} bl
 * @param {number} sx
 * @param {number} x
 * @param {number} half
 * @param {number} pad
 * @returns {number}
 */
export function holeX(bl, sx, x, half, pad) {
  return bl - sx - (x - half) - pad;
}

/**
 * Hole top edge in dimple-canvas coordinates.
 * @param {number} bt
 * @param {number} sy
 * @param {number} y
 * @param {number} half
 * @param {number} pad
 * @returns {number}
 */
export function holeY(bt, sy, y, half, pad) {
  return bt - sy - (y - half) - pad;
}

/**
 * Hole width including padding.
 * @param {number} bl
 * @param {number} br
 * @param {number} pad
 * @returns {number}
 */
export function holeW(bl, br, pad) {
  return br - bl + pad * 2;
}

/**
 * Hole height including padding.
 * @param {number} bt
 * @param {number} bb
 * @param {number} pad
 * @returns {number}
 */
export function holeH(bt, bb, pad) {
  return bb - bt + pad * 2;
}

/**
 * Star x position.
 * @param {number} i
 * @param {number} w
 * @returns {number}
 */
export function starX(i, w) {
  return ((i * 73) % 97) / 97 * (w - 50) + 24;
}

/**
 * Star y position.
 * @param {number} i
 * @param {number} h
 * @returns {number}
 */
export function starY(i, h) {
  return ((i * 41) % 43) / 43 * (h * 0.5) + 10;
}

/**
 * Star twinkle factor.
 * @param {number} i
 * @param {number} now
 * @param {boolean} still
 * @returns {number}
 */
export function starTwinkle(i, now, still) {
  return still ? 0.55 : 0.55 + 0.45 * Math.sin(now * 1.3 + i * 1.7);
}

/**
 * Star alpha for the current night phase.
 * @param {number} t
 * @param {number} tw
 * @returns {number}
 */
export function starAlpha(t, tw) {
  return t * (0.2 + 0.4 * tw);
}

/**
 * Star radius.
 * @param {number} i
 * @returns {number}
 */
export function starRadius(i) {
  return i % 4 === 0 ? 1.3 : 0.9;
}

/**
 * Theme after the toggle.
 * @param {boolean} isDark
 * @returns {boolean}
 */
export function toggleTheme(isDark) {
  return !isDark;
}

/**
 * Toggle button label in Russian.
 * @param {boolean} isDark
 * @returns {string}
 */
export function themeLabel(isDark) {
  return isDark ? 'Включить светлую тему' : 'Включить тёмную тему';
}

/**
 * theme-color meta value.
 * @param {boolean} isDark
 * @returns {string}
 */
export function metaColor(isDark) {
  return isDark ? '#17191c' : '#f4f3f0';
}

/**
 * Level toast text.
 * @param {number} block
 * @returns {string}
 */
export function toastText(block) {
  return (block * 700) + ' · ' + (block % 2 === 1 ? 'ночь' : 'день');
}
