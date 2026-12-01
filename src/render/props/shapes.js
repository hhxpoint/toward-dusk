// Shapes the props are painted from, written into a Builder at its current transform. Sizes in metres; most stand on
// y = 0. The stone is healing / painted-valley's (dressing.js stoneGeometry: a lumpy ball with a few faces broken off,
// lying on its widest side; Patch, MIT), the rest are new.

import { PAINT, tone, mixP } from './paint.js';
import { rand, noise3 } from './mesh.js';

const TAU = Math.PI * 2;
const smooth = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** A stone about 2r across, resting on y = 0, lichen where it faces the sky (after healing's stones). */
export function stone(b, r, seed, opts = {}) {
  const rnd = rand(seed * 7 + 3);
  const cuts = [];
  const nc = opts.cuts ?? 3;
  for (let i = 0; i < nc; i++) {
    const a = rnd() * TAU;
    const up = -0.2 + 1.1 * rnd();
    const ring = Math.sqrt(Math.max(0, 1 - up * up));
    cuts.push([Math.cos(a) * ring, up, Math.sin(a) * ring, 0.62 + 0.25 * rnd()]);
  }
  const base = opts.paint || PAINT.stone;
  const lichen = opts.lichen ?? 0.75;
  const sq = opts.squash ?? 0.72;
  const floor = -0.3;
  b.push().t(0, -floor * sq * r * 0.94, 0);
  b.blob({
    r,
    squash: sq,
    lump: 0.34,
    lumpF: 1.4,
    cuts,
    floor: floor * sq,
    seed,
    detail: opts.detail ?? 2,
    paintFn: (x, y, z, nx, ny) => {
      const n1 = noise3(x * 2.1 / r + seed, y * 2.1 / r, z * 2.1 / r, 5);
      const n2 = noise3(x * 4.3 / r, y * 4.3 / r + seed, z * 4.3 / r, 9);
      let p = mixP(base, tone(base, 0.84), n2 * 0.7);
      const l = smooth(0.52, 0.66, ny * 0.45 + n1 * 0.7) * lichen;
      p = mixP(p, PAINT.lichen, l);
      return [p[0], p[1]];
    },
  });
  b.pop();
  return b;
}

/** A log lying along X, centred, resting on y = 0. opts: bark, stubs (count), moss (0..1). */
export function log(b, len, r, seed, opts = {}) {
  const rnd = rand(seed * 13 + 1);
  const bark = opts.bark || PAINT.bark;
  const seg = opts.seg || 10;
  b.push().t(0, r, 0).rz(Math.PI / 2);
  // the trunk: a lathe along local Y (now X), gently uneven
  const n = 6;
  const prof = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const rr = r * (0.94 + 0.1 * noise3(t * 3 + seed, 0, 0, 3) + (t < 0.5 ? 0.04 : 0));
    prof.push([rr, -len / 2 + t * len]);
  }
  b.use(bark);
  b.lathe(prof, seg, { phase: rnd() * TAU });
  // the cut ends: pale wood with rings, and a rim of bark
  for (const end of [-1, 1]) {
    const y = end * len / 2;
    b.push().t(0, y, 0);
    if (end < 0) b.rx(Math.PI);
    const rr = prof[end < 0 ? 0 : n][0];
    b.lathe(
      [[rr, 0], [rr * 0.9, 0.012], [rr * 0.7, 0.012], [rr * 0.45, 0.014], [rr * 0.2, 0.014], [0, 0.016]],
      seg,
      { paints: [bark, PAINT.cutWood, PAINT.ring, PAINT.cutWood, PAINT.ring, PAINT.cutWood] },
    );
    b.pop();
  }
  b.pop();
  // a stub of a broken branch or two
  const stubs = opts.stubs ?? 1;
  b.use(bark);
  for (let i = 0; i < stubs; i++) {
    const x = (rnd() - 0.5) * len * 0.6;
    const a = (rnd() - 0.5) * 1.4;
    b.push().t(x, r * 1.6, 0).rz(a).rx(rnd() - 0.5);
    b.cyl(r * 0.28, r * 0.18, r * 1.1, 6, { caps: PAINT.cutWood });
    b.pop();
  }
  // moss on top, in a soft pad
  if ((opts.moss ?? 0.6) > 0) {
    b.use(PAINT.moss);
    const nm = Math.max(1, Math.round(len / 1.6));
    for (let i = 0; i < nm; i++) {
      const x = (rnd() - 0.5) * len * 0.8;
      b.push().t(x, r * 1.86, (rnd() - 0.5) * r * 0.4).s(Math.min(0.9, len * 0.18), 0.32, 1);
      b.blob({ r: r * 0.55, squash: 0.45, lump: 0.5, seed: seed + i * 31, detail: 1 });
      b.pop();
    }
  }
  return b;
}

/** A barrel standing on y = 0. */
export function barrel(b, r, h, opts = {}) {
  const body = opts.paint || PAINT.wood;
  const hoop = PAINT.iron;
  const p = [];
  const paints = [];
  const ys = [0, 0.04, 0.1, 0.16, 0.3, 0.5, 0.7, 0.84, 0.9, 0.96, 1];
  for (const t of ys) {
    const bulge = 1 - 0.13 * Math.pow((t - 0.5) * 2, 2);
    p.push([r * bulge, t * h]);
    const isHoop = (t > 0.09 && t < 0.17) || (t > 0.83 && t < 0.91);
    paints.push(isHoop ? hoop : body);
  }
  b.lathe(p, opts.seg || 12, { paints });
  // the lid
  b.push().t(0, h - 0.015, 0);
  b.disc(r * 0.85, 0, opts.seg || 12, PAINT.woodDark[0], PAINT.woodDark[1]);
  b.pop();
  return b;
}

/** A slatted wooden crate standing on y = 0 (open top), optionally heaped with fruit. */
export function crate(b, w, h, d, seed, opts = {}) {
  const rnd = rand(seed * 5 + 11);
  const wood = opts.wood || PAINT.woodLight;
  const slat = tone(wood, 0.95);
  b.use(tone(wood, 0.8));
  // corner posts
  for (const sx of [-1, 1])
    for (const sz of [-1, 1]) {
      b.push().t(sx * (w / 2 - 0.03), 0, sz * (d / 2 - 0.03));
      b.box(0.06, h, 0.06);
      b.pop();
    }
  // slats on all four sides, with gaps
  const rows = Math.max(2, Math.round(h / 0.17));
  const sh = (h / rows) * 0.7;
  for (let i = 0; i < rows; i++) {
    const y = (i + 0.15) * (h / rows);
    const k = 0.92 + rnd() * 0.16;
    b.use(tone(slat, k));
    b.push().t(0, y, d / 2 - 0.01);
    b.box(w, sh, 0.025);
    b.pop();
    b.push().t(0, y, -d / 2 + 0.01);
    b.box(w, sh, 0.025);
    b.pop();
    b.push().t(w / 2 - 0.01, y, 0);
    b.box(0.025, sh, d - 0.04);
    b.pop();
    b.push().t(-w / 2 + 0.01, y, 0);
    b.box(0.025, sh, d - 0.04);
    b.pop();
  }
  // inside: dark, then the load heaped above the rim
  b.use(PAINT.woodDark);
  b.push().t(0, h * 0.55, 0);
  b.box(w - 0.06, 0.02, d - 0.06);
  b.pop();
  if (opts.fruit) fruitHeap(b, w - 0.08, d - 0.08, h * 0.57, opts.fruit, seed, opts.fruitR || 0.07);
  return b;
}

/** A heap of round fruit over a w x d area at height y. */
export function fruitHeap(b, w, d, y, paint, seed, r = 0.07) {
  const rnd = rand(seed * 3 + 7);
  const nx = Math.max(1, Math.floor(w / (r * 2.1)));
  const nz = Math.max(1, Math.floor(d / (r * 2.1)));
  for (let layer = 0; layer < 2; layer++) {
    const lw = layer ? nx - 1 : nx;
    const lz = layer ? nz - 1 : nz;
    for (let i = 0; i < lw; i++)
      for (let j = 0; j < lz; j++) {
        if (layer && rnd() < 0.35) continue;
        const x = (i - (lw - 1) / 2) * r * 2.1 + (rnd() - 0.5) * r * 0.3;
        const z = (j - (lz - 1) / 2) * r * 2.1 + (rnd() - 0.5) * r * 0.3;
        const p = rnd() < 0.18 ? tone(paint, 0.82) : paint;
        b.use(p);
        b.push().t(x, y + r * (0.8 + layer * 1.5), z);
        b.ellipsoid(r, r * 0.92, r, 7, 4);
        b.pop();
      }
  }
  return b;
}

/** A domed haystack (a painter's beehive of hay) with a pole through the top and two bands. */
export function haystack(b, r, h, seed, opts = {}) {
  const rnd = rand(seed * 19 + 5);
  const hay = opts.paint || PAINT.hay;
  const dark = PAINT.hayDark;
  const ts = [0, 0.06, 0.2, 0.36, 0.5, 0.64, 0.76, 0.86, 0.93, 0.98, 1];
  const prof = [];
  const paints = [];
  for (const t of ts) {
    const rr = r * (t < 0.06 ? 0.86 + t * 2 : Math.pow(Math.max(0, 1 - Math.pow(t, 2.4)), 0.62) * (1 + 0.04 * Math.sin(t * 9 + seed)));
    prof.push([Math.max(0, t >= 1 ? 0 : rr), t * h]);
    const band = (t > 0.33 && t < 0.39) || (t > 0.62 && t < 0.66);
    paints.push(band ? dark : t > 0.9 ? tone(hay, 1.05) : hay);
  }
  b.lathe(prof, opts.seg || 14, { paints, phase: rnd() * TAU });
  // tufts sticking out round the shoulders
  b.use(tone(hay, 1.06));
  const nt = 6;
  for (let i = 0; i < nt; i++) {
    const a = (i / nt) * TAU + rnd();
    const t = 0.3 + rnd() * 0.4;
    const rr = r * Math.pow(1 - Math.pow(t, 2.4), 0.62);
    b.push().t(Math.cos(a) * rr * 0.95, t * h, Math.sin(a) * rr * 0.95).ry(-a).rz(-0.6 - rnd() * 0.4);
    b.cyl(0.07, 0.0, 0.32, 4, { bottom: false, top: false });
    b.pop();
  }
  // the pole
  b.use(PAINT.woodDark);
  b.push().t(0, h * 0.8, 0).rz((rnd() - 0.5) * 0.2);
  b.cyl(0.045, 0.035, h * 0.38, 6, { caps: PAINT.woodDark });
  b.pop();
  return b;
}

/** A round bale standing on its end (axis up): rounded edges, the roll's rings on top. */
export function bale(b, r, h, opts = {}) {
  const straw = opts.paint || PAINT.straw;
  const dark = tone(PAINT.hayDark, 1.1);
  const prof = [
    [0, 0],
    [r * 0.9, 0],
    [r, h * 0.1],
    [r, h * 0.9],
    [r * 0.93, h],
    [r * 0.72, h + 0.005],
    [r * 0.55, h + 0.008],
    [r * 0.36, h + 0.01],
    [r * 0.18, h + 0.012],
    [0, h + 0.014],
  ];
  const paints = [straw, straw, straw, straw, straw, dark, straw, dark, straw, dark];
  b.lathe(prof, opts.seg || 16, { paints });
  // the binding twine
  b.use(tone(PAINT.hayDark, 0.8));
  for (const y of [0.33, 0.66]) {
    b.push().t(0, h * y, 0);
    b.torus(r * 1.005, 0.012, opts.seg || 16, 3);
    b.pop();
  }
  return b;
}

/** A rounded bush of leaves resting on y = 0 (optionally with flowers on it). */
export function bush(b, r, seed, opts = {}) {
  const rnd = rand(seed * 23 + 9);
  const leaf = opts.paint || PAINT.leaf;
  const sq = opts.squash ?? 0.82;
  const n = opts.lobes ?? 3;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * TAU + rnd();
    const d = i === 0 ? 0 : r * 0.45;
    const rr = r * (i === 0 ? 1 : 0.72 + rnd() * 0.2);
    b.push().t(Math.cos(a) * d, rr * sq * 0.82, Math.sin(a) * d);
    b.blob({
      r: rr,
      squash: sq,
      lump: 0.42,
      lumpF: 2.2,
      seed: seed + i * 7,
      detail: opts.detail ?? 2,
      floor: -0.7,
      paintFn: (x, y, z, nx, ny) => {
        const k = smooth(-0.6, 0.8, y / rr + ny * 0.3);
        const p = mixP(tone(leaf, 0.8), tone(leaf, 1.12), k);
        return [p[0], p[1], opts.sway ? opts.sway * smooth(-0.2, 1, y / rr) : undefined];
      },
    });
    b.pop();
  }
  if (opts.flowers) {
    const nf = opts.flowerCount ?? Math.round(r * r * 26);
    for (let i = 0; i < nf; i++) {
      const a = rnd() * TAU;
      const up = 0.15 + rnd() * 0.8;
      const ring = Math.sqrt(1 - up * up);
      const rr = r * 0.98;
      b.use(opts.flowers[Math.floor(rnd() * opts.flowers.length)]);
      b.push().t(Math.cos(a) * ring * rr, rr * sq * 0.82 + up * rr * sq * 0.95, Math.sin(a) * ring * rr);
      b.ellipsoid(0.055, 0.04, 0.055, 6, 3);
      b.pop();
    }
  }
  return b;
}

/** A spoked cart wheel, axle along local X, centred at the origin. */
export function wheel(b, r, opts = {}) {
  const wood = opts.paint || PAINT.woodDark;
  b.push().rz(Math.PI / 2);
  b.use(PAINT.iron);
  b.torus(r - 0.03, 0.04, opts.seg || 16, 4);
  b.use(wood);
  b.push().t(0, -0.06, 0);
  b.cyl(0.08, 0.08, 0.12, 8, { caps: PAINT.woodDark });
  b.pop();
  const n = opts.spokes || 8;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * TAU;
    b.push().ry(a).t(0, 0, 0);
    b.push().rz(0).t((r - 0.06) / 2, 0, 0);
    b.box(r - 0.1, 0.035, 0.035, { cy: true });
    b.pop();
    b.pop();
  }
  b.pop();
  return b;
}

/** A cairn: flat stones stacked, smaller toward the top, total height ~h. */
export function cairn(b, h, seed, opts = {}) {
  const rnd = rand(seed * 29 + 3);
  let y = 0;
  const n = opts.count || 5;
  for (let i = 0; i < n; i++) {
    const t = i / (n - 1);
    const r = (opts.r || 0.34) * (1 - t * 0.55) * (0.9 + rnd() * 0.2);
    const th = (h / n) * (1.05 + (rnd() - 0.5) * 0.2);
    b.push().t((rnd() - 0.5) * 0.05, y, (rnd() - 0.5) * 0.05).ry(rnd() * TAU).rz((rnd() - 0.5) * 0.12);
    b.push().s(1, th / (0.7 * r), 1);
    stone(b, r, seed * 17 + i, { paint: i % 2 ? PAINT.stone : PAINT.stoneLight, squash: 0.5, cuts: 2, detail: 1, lichen: 0.5 });
    b.pop();
    b.pop();
    y += th * 0.92;
  }
  return b;
}

/** A small flower: a cup of petals on a stalk top, as a dot of colour. */
export function flower(b, x, y, z, r, paint) {
  b.use(paint);
  b.push().t(x, y, z);
  b.ellipsoid(r, r * 0.6, r, 6, 3);
  b.pop();
  return b;
}

/** A tuft of grass / reeds: a few thin blades fanning up from (0, 0, 0). */
export function tuft(b, h, seed, opts = {}) {
  const rnd = rand(seed * 41 + 3);
  const n = opts.blades || 5;
  b.use(opts.paint || PAINT.leafLight);
  for (let i = 0; i < n; i++) {
    const a = rnd() * TAU;
    const lean = 0.15 + rnd() * 0.35;
    const hh = h * (0.6 + rnd() * 0.5);
    const tip = [Math.cos(a) * lean * hh, hh, Math.sin(a) * lean * hh];
    const mid = [tip[0] * 0.35, hh * 0.55, tip[2] * 0.35];
    b.tube([[0, 0, 0], mid, tip], [0.018, 0.012, 0.002], 3, { sway: opts.sway ? [0, opts.sway * 0.4, opts.sway] : null });
  }
  return b;
}
