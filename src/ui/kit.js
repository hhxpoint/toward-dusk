// Small shared pieces for the screens: presence (fade) values, easing, numbers drawn from digit sprites.

/** Move a presence value 0..1 toward on/off linearly: fade in over tIn seconds, out over tOut. */
export function approach(v, on, dt, tIn, tOut) {
  if (on) return v >= 1 ? 1 : Math.min(1, v + dt / Math.max(0.001, tIn));
  return v <= 0 ? 0 : Math.max(0, v - dt / Math.max(0.001, tOut));
}

export const smooth = (t) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));
export const easeOut = (t) => (t <= 0 ? 0 : t >= 1 ? 1 : 1 - (1 - t) * (1 - t) * (1 - t));
export const easeInOut = (t) => (t <= 0 ? 0 : t >= 1 ? 1 : -(Math.cos(Math.PI * t) - 1) / 2);
export const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
export const lerp = (a, b, t) => a + (b - a) * t;

/** Exponential approach with a half-life (frame-rate independent). */
export function damp(cur, target, hl, dt) {
  return target + (cur - target) * Math.pow(2, -dt / Math.max(1e-4, hl));
}

/** Mix two sRGB triplets into `out`. */
export function mixRGB(a, b, t, out) {
  out[0] = a[0] + (b[0] - a[0]) * t;
  out[1] = a[1] + (b[1] - a[1]) * t;
  out[2] = a[2] + (b[2] - a[2]) * t;
  return out;
}

/** Number of decimal digits of a non-negative integer. */
export function digitCount(n) {
  let len = 1;
  for (let t = n; t >= 10; t = Math.floor(t / 10)) len++;
  return len;
}

/**
 * Draw a non-negative integer from a digit set ({ d: [10 sprites], adv }) with tabular spacing, so a running count
 * never shuffles the words beside it. Returns the width drawn (CSS px). align: 0 left, 0.5 centre, 1 right.
 */
export function drawInt(B, set, value, x, y, k, align = 0) {
  if (!set) return 0;
  const n = Math.max(0, Math.floor(value));
  const len = digitCount(n);
  const adv = set.adv * k;
  const w = len * adv;
  let xx = x - align * w;
  let div = 1;
  for (let i = 1; i < len; i++) div *= 10;
  for (let i = 0; i < len; i++) {
    const d = Math.floor(n / div) % 10;
    const sp = set.d[d];
    if (sp) B.text(sp, xx + (adv - sp.adv * k) / 2, y, k, 0);
    xx += adv;
    div /= 10;
  }
  return w;
}

/** Width an integer would take with drawInt. */
export function intWidth(set, value, k) {
  if (!set) return 0;
  return digitCount(Math.max(0, Math.floor(value))) * set.adv * k;
}
