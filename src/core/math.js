// Small numeric helpers shared by the simulation and the renderer. No allocations.

export const TAU = Math.PI * 2;

export const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
export const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const invLerp = (a, b, v) => (b === a ? 0 : (v - a) / (b - a));
export const remap = (v, a0, a1, b0, b1) => lerp(b0, b1, clamp01(invLerp(a0, a1, v)));

export function smoothstep(e0, e1, x) {
  const t = clamp01((x - e0) / (e1 - e0));
  return t * t * (3 - 2 * t);
}

export function smootherstep(e0, e1, x) {
  const t = clamp01((x - e0) / (e1 - e0));
  return t * t * t * (t * (t * 6 - 15) + 10);
}

/** Frame-rate independent exponential approach: move `cur` toward `target` with half-life `hl` seconds. */
export function damp(cur, target, hl, dt) {
  if (hl <= 0) return target;
  return target + (cur - target) * Math.pow(2, -dt / hl);
}

/** Critically damped spring step (value + velocity), stable for any dt. Returns new value; writes velocity into out[0]. */
export function spring(cur, vel, target, omega, dt, out) {
  const x = omega * dt;
  const exp = 1 / (1 + x + 0.48 * x * x + 0.235 * x * x * x);
  const change = cur - target;
  const temp = (vel + omega * change) * dt;
  out[0] = (vel - omega * temp) * exp;
  return target + (change + temp) * exp;
}

/** Shortest signed angle difference b - a, in (-PI, PI]. */
export function angleDiff(a, b) {
  let d = (b - a) % TAU;
  if (d > Math.PI) d -= TAU;
  else if (d <= -Math.PI) d += TAU;
  return d;
}

export const easeOutCubic = (t) => 1 - Math.pow(1 - clamp01(t), 3);
export const easeInOutSine = (t) => -(Math.cos(Math.PI * clamp01(t)) - 1) / 2;
export const easeOutBack = (t, s = 1.4) => {
  const x = clamp01(t) - 1;
  return 1 + x * x * ((s + 1) * x + s);
};
export const easeInCubic = (t) => clamp01(t) ** 3;
export const easeOutQuad = (t) => 1 - (1 - clamp01(t)) * (1 - clamp01(t));

/** Hash an integer to [0,1). Deterministic, cheap, used for per-item variation without an RNG stream. */
export function hash01(n) {
  let x = n | 0;
  x = Math.imul(x ^ (x >>> 16), 0x7feb352d);
  x = Math.imul(x ^ (x >>> 15), 0x846ca68b);
  x ^= x >>> 16;
  return (x >>> 0) / 4294967296;
}

export function hash2(a, b) {
  return hash01((a | 0) * 73856093 ^ (b | 0) * 19349663);
}
