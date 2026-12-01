// The roadside stone lantern (石灯笼): healing / painted-valley's five-part lantern (lanterns.js, Patch, MIT/CC0) —
// base, post, firebox, roof, finial — refined: a stepped plinth, an octagonal post with a collar, a flared platform,
// a firebox of four corner pillars round a paper window on every side (a lattice of two bars), a concave roof whose
// corners curl up, a lotus and a jewel on top. Moss sits where rain and leaves settle.
//
// Unlit, the windows are a cool dark; lit, they glow from the lantern's slot in the shared uGlow array, which is
// what the catch / flicker / dim animations drive (props/index.js).

import { PAINT, tone, mixP } from './paint.js';
import { noise3 } from './mesh.js';

const R2 = Math.SQRT2;
export const LANTERN_FIREBOX_Y = 1.17; // centre of the windows above the base

function sq(b, hw0, hw1, y0, h, caps) {
  b.push().t(0, y0, 0);
  b.cyl(hw0 * R2, hw1 * R2, h, 4, { flat: true, phase: Math.PI / 4, caps });
  b.pop();
}

/** The concave roof with curled corners, eaves at y0 (underside) to the apex at y1. */
function roof(b, hw, y0, y1, lift, seed, detail) {
  const rows = detail > 0.8 ? 6 : 4;
  const cols = detail > 0.8 ? 8 : 6;
  const stone = tone(PAINT.stone, 0.94);
  const lich = PAINT.lichen;
  const yE = y0 + 0.055; // top of the eave edge
  const liftAt = (u, v) => lift * Math.pow(1 - v, 2.2) * Math.pow(Math.abs(u * 2 - 1), 5);
  for (let side = 0; side < 4; side++) {
    const th = (side * Math.PI) / 2;
    const c = Math.cos(th);
    const s = Math.sin(th);
    // point on the roof surface for this side: v 0 eave .. 1 apex, u 0..1 along the side
    const P = (u, v) => {
      const half = hw + (0.07 - hw) * Math.pow(v, 0.72);
      const y = yE + (y1 - yE) * Math.pow(v, 1.45) + liftAt(u, v);
      const a = half;
      const t = (u * 2 - 1) * half;
      // side's outward axis is local +X rotated by th
      return [c * a - s * t, y, s * a + c * t];
    };
    const n = (cols + 1) * (rows + 1);
    const base = b.begin(n);
    for (let j = 0; j <= rows; j++)
      for (let i = 0; i <= cols; i++) {
        const u = i / cols;
        const v = j / rows;
        const p = P(u, v);
        const pu = P(Math.min(1, u + 0.01), v);
        const pu0 = P(Math.max(0, u - 0.01), v);
        const pv = P(u, Math.min(1, v + 0.01));
        const pv0 = P(u, Math.max(0, v - 0.01));
        const ax = pu[0] - pu0[0], ay = pu[1] - pu0[1], az = pu[2] - pu0[2];
        const bx = pv[0] - pv0[0], by = pv[1] - pv0[1], bz = pv[2] - pv0[2];
        let nx = ay * bz - az * by;
        let ny = az * bx - ax * bz;
        let nz = ax * by - ay * bx;
        if (ny < 0) {
          nx = -nx;
          ny = -ny;
          nz = -nz;
        }
        // moss settles in the hollow of the slope, in patches
        const m = noise3(p[0] * 7 + seed, p[1] * 7, p[2] * 7, 17) * 0.8 + (1 - v) * 0.25;
        const k = Math.min(1, Math.max(0, (m - 0.55) * 4));
        const pp = mixP(stone, lich, k * 0.85);
        b.vert(p[0], p[1], p[2], nx, ny, nz, pp[0], pp[1]);
      }
    for (let j = 0; j < rows; j++)
      for (let i = 0; i < cols; i++) {
        const a = base + j * (cols + 1) + i;
        const d = a + cols + 1;
        b.quadIdx(a, a + 1, d + 1, d);
      }
    // the eave's edge (a band following the curl) and the underside
    const ebase = b.begin((cols + 1) * 3);
    for (let i = 0; i <= cols; i++) {
      const u = i / cols;
      const top = P(u, 0);
      const out = [c, 0, s];
      b.vert(top[0], top[1], top[2], out[0], 0, out[2], stone[0], stone[1]);
      b.vert(top[0], top[1] - 0.055, top[2], out[0], 0, out[2], stone[0], stone[1]);
      // underside, pulled in toward the firebox
      const ux = top[0] * 0.62;
      const uz = top[2] * 0.62;
      b.vert(ux, y0 + liftAt(u, 0) * 0.3, uz, 0, -1, 0, PAINT.stoneDark[0], PAINT.stoneDark[1]);
    }
    for (let i = 0; i < cols; i++) {
      const a = ebase + i * 3;
      const d = a + 3;
      b.quadIdx(a, d, d + 1, a + 1);
      b.quadIdx(a + 1, d + 1, d + 2, a + 2);
    }
  }
}

/**
 * Write a lantern into the builder at its current transform (base at y = 0, local +Z facing the approaching runner).
 * slot: its glow slot (0-based). Returns nothing; the firebox centre is at (0, LANTERN_FIREBOX_Y, 0).
 */
export function writeLantern(b, slot, seed, detail = 1) {
  const st = PAINT.stone;
  const lich = PAINT.lichen;
  const mossTop = mixP(st, lich, 0.55);
  b.push();
  // plinth, in two steps
  b.use(tone(PAINT.stoneDark, 1.12));
  sq(b, 0.42, 0.38, 0, 0.15, mossTop);
  b.use(tone(st, 0.92));
  sq(b, 0.31, 0.28, 0.15, 0.07, tone(st, 0.95));
  // the post: octagonal, a little tapered, a collar halfway
  b.use(st);
  b.push().t(0, 0.22, 0);
  b.cyl(0.125, 0.108, 0.62, 8, { flat: true, phase: Math.PI / 8, caps: st });
  b.pop();
  b.push().t(0, 0.49, 0);
  b.use(tone(st, 0.9));
  b.cyl(0.14, 0.14, 0.045, 8, { flat: true, phase: Math.PI / 8, caps: st });
  b.pop();
  // the platform under the firebox, flared
  b.use(tone(st, 0.97));
  sq(b, 0.15, 0.3, 0.84, 0.11, st);
  sq(b, 0.31, 0.3, 0.95, 0.05, mossTop);
  // the firebox: the window box (glowing paper when lit), four corner pillars, a lattice, the lintel
  b.push();
  b.misc[2] = slot + 1;
  b.misc[3] = 1;
  b.use(PAINT.window);
  b.t(0, 1.0, 0);
  b.box(0.36, 0.34, 0.36, { skip: ['py', 'ny'] });
  b.pop();
  b.use(st);
  for (const sx of [-1, 1])
    for (const sz of [-1, 1]) {
      b.push().t(sx * 0.2, 1.0, sz * 0.2);
      b.box(0.085, 0.34, 0.085);
      b.pop();
    }
  // lattice: two thin bars across each window
  b.use(tone(st, 0.85));
  for (let side = 0; side < 4; side++) {
    b.push().ry((side * Math.PI) / 2);
    for (const bx of [-0.055, 0.055]) {
      b.push().t(bx, 1.0, 0.188);
      b.box(0.022, 0.34, 0.02);
      b.pop();
    }
    b.push().t(0, 1.155, 0.188);
    b.box(0.32, 0.02, 0.02);
    b.pop();
    b.pop();
  }
  b.use(tone(st, 0.96));
  sq(b, 0.27, 0.27, 1.34, 0.05, st);
  // the roof, its corners curled up
  roof(b, 0.44, 1.39, 1.63, 0.075, seed, detail);
  // lotus and jewel
  b.use(tone(st, 0.98));
  b.lathe([[0.0, 1.61], [0.09, 1.615], [0.115, 1.65], [0.09, 1.675], [0.05, 1.68]], detail > 0.8 ? 12 : 8);
  b.use(PAINT.stoneLight);
  b.lathe([[0.0, 1.665], [0.06, 1.69], [0.08, 1.735], [0.066, 1.775], [0.035, 1.81], [0.012, 1.835], [0.0, 1.845]], detail > 0.8 ? 12 : 8);
  b.pop();
}
