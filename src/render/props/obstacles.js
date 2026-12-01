// The obstacles, dressed per place. Each is written into the stretch's builder at the obstacle's road frame: local x
// across the road (+ right) centred between its lanes, local z along it (+Z toward the approaching runner), y up from
// the road surface. What is drawn matches the collision geometry in core/spawner.js GEOM:
//   jump   a low thing he must hop:     top 0.6 - 0.74 m, across exactly its lanes (the whole road if all three)
//   slide  a bar he must duck under:    underside at 1.12 m across its lanes, held at its ends between the lanes
//   block  a big thing, impassable:     about 1.9 m tall, one piece per lane it closes
// The variant (e.variant, one per row) picks among a place's dressings; e.id varies the small things.

import { CFG } from '../../core/config.js';
import { GEOM } from '../../core/spawner.js';
import { PAINT, tone, mixP } from './paint.js';
import { rand } from './mesh.js';
import { stone, log, barrel, crate, fruitHeap, haystack, bale, bush, wheel, cairn, tuft } from './shapes.js';

const TAU = Math.PI * 2;
const HW = GEOM.obstacleHalfW; // 0.74
const UNDER = GEOM.slide.bottom; // 1.12
const ROAD = CFG.pathHalf - 0.15; // a full-width thing reaches this far out (the road's shoulder)

/** Geometry of an obstacle in its own frame. */
function spanOf(e) {
  const n = e.lane1 - e.lane0 + 1;
  const W = (n - 1) * CFG.laneW + HW * 2;
  const full = n === 3;
  const lanes = [];
  for (let l = e.lane0; l <= e.lane1; l++) lanes.push((l - (e.lane0 + e.lane1) / 2) * CFG.laneW);
  // a slide's supports stand just outside its lanes (between lanes, or on the shoulders when it spans the road)
  const post = full ? ROAD + 0.05 : W / 2 + 0.1;
  return { n, W, full, lanes, half: full ? ROAD : W / 2, D: Math.max(0.4, e.s1 - e.s), post };
}

// ---------------------------------------------------------------------------------------------------- jump

/** A dry-stone wall: courses of flat stones with cap stones on edge, turf and flowers at its foot. */
function stoneWall(b, sp, rnd, seed, detail, opts = {}) {
  const half = sp.half;
  const top = opts.top ?? 0.68;
  const depth = Math.min(sp.D, 0.72);
  const pal = opts.paints || [PAINT.stone, PAINT.stoneLight, PAINT.stoneWarm, tone(PAINT.stone, 0.9)];
  const courses = 3;
  let y = 0;
  for (let c = 0; c < courses; c++) {
    const h = (top - 0.12) / courses;
    let x = -half + rnd() * 0.12;
    while (x < half - 0.05) {
      const w = Math.min(half - x, 0.32 + rnd() * 0.3);
      const cx = x + w / 2;
      b.push().t(cx, y, (rnd() - 0.5) * 0.04).ry((rnd() - 0.5) * 0.25);
      b.push().s(w / 0.5, (h * 1.05) / (0.5 * 0.55 * 0.94), depth / 0.5);
      stone(b, 0.25, seed + c * 31 + Math.floor(x * 17), {
        paint: pal[Math.floor(rnd() * pal.length)],
        squash: 0.55,
        cuts: 2,
        detail: detail > 0.8 ? 1 : 0,
        lichen: 0.5,
      });
      b.pop();
      b.pop();
      x += w * 0.94;
    }
    y += h * 0.98;
  }
  // cap stones set on edge
  b.use(PAINT.stoneDark);
  let x = -half + 0.08;
  while (x < half - 0.08) {
    const w = 0.12 + rnd() * 0.06;
    b.push().t(x, y - 0.02, 0).rz((rnd() - 0.5) * 0.35);
    b.box(w, top - y + 0.02, depth * 0.7, { py: tone(PAINT.stoneLight, 0.95) });
    b.pop();
    x += w + 0.02;
  }
  // a turf of grass at the foot and a few flowers in the chinks
  const nt = Math.round(half * 2 * detail);
  for (let i = 0; i < nt; i++) {
    const tx = -half + rnd() * half * 2;
    b.push().t(tx, 0, (rnd() < 0.5 ? -1 : 1) * (depth / 2 + 0.02));
    tuft(b, 0.2 + rnd() * 0.16, seed + i, { blades: 4, paint: PAINT.leafLight, sway: 0.4 });
    b.pop();
  }
  const flowers = [PAINT.flowerYellow, PAINT.roseWhite, PAINT.blossom];
  for (let i = 0; i < Math.round(half * 1.5); i++) {
    b.use(flowers[i % flowers.length]);
    b.push().t(-half + rnd() * half * 2, 0.15 + rnd() * (top - 0.25), depth / 2 + 0.02);
    b.ellipsoid(0.035, 0.03, 0.02, 5, 3);
    b.pop();
  }
}

/** A fallen trunk across the lanes, lying on two chocks of stone so it reads as a clear hurdle. */
function fallenLog(b, sp, rnd, seed, opts = {}) {
  const r = opts.r ?? 0.33;
  const len = sp.half * 2 + (sp.full ? 0.4 : 0.1);
  b.push().t((rnd() - 0.5) * 0.1, 0, 0).ry((rnd() - 0.5) * (sp.full ? 0.05 : 0.08));
  log(b, len, r, seed, { bark: opts.bark || PAINT.bark, stubs: Math.max(1, Math.round(len / 2.2)), moss: opts.moss ?? 0.6, seg: 12 });
  // fungus brackets on the shady side, a few fern fronds at the ends
  if (opts.fungus) {
    b.use(PAINT.cutWood);
    for (let i = 0; i < 3; i++) {
      b.push().t((rnd() - 0.5) * len * 0.7, r * (0.6 + rnd() * 0.5), -r * 0.92);
      b.ellipsoid(0.08, 0.025, 0.06, 7, 3);
      b.pop();
    }
    b.use(PAINT.roseWhite);
    for (let i = 0; i < 4; i++) {
      b.push().t((rnd() - 0.5) * len * 0.8, 0, r + 0.08 + rnd() * 0.06);
      b.cyl(0.012, 0.012, 0.09, 4, { top: false, bottom: false });
      b.t(0, 0.09, 0);
      b.use(i % 2 ? PAINT.flowerRed : PAINT.roseWhite);
      b.ellipsoid(0.05, 0.03, 0.05, 6, 3);
      b.use(PAINT.roseWhite);
      b.pop();
    }
  }
  b.pop();
  for (const ex of [-1, 1]) {
    b.push().t(ex * (len / 2 + 0.1), 0, 0.1);
    tuft(b, 0.32, seed + ex, { blades: 6, paint: PAINT.leaf, sway: 0.5 });
    b.pop();
  }
}

/** Fruit crates in a row, heaped with fruit. */
function crateRow(b, sp, rnd, seed, fruitList, opts = {}) {
  const w = 0.62;
  const n = Math.max(1, Math.round((sp.half * 2) / (w + 0.04)));
  const step = (sp.half * 2) / n;
  for (let i = 0; i < n; i++) {
    const x = -sp.half + step * (i + 0.5);
    b.push().t(x + (rnd() - 0.5) * 0.04, 0, (rnd() - 0.5) * 0.08).ry((rnd() - 0.5) * 0.12);
    const fruit = fruitList ? fruitList[Math.floor(rnd() * fruitList.length)] : null;
    crate(b, step - 0.05, opts.h ?? 0.5, Math.min(sp.D, 0.55), seed + i * 7, { fruit, fruitR: 0.075, wood: opts.wood });
    b.pop();
  }
}

/** A woven hurdle fence (wattle between stakes). */
function hurdle(b, sp, rnd, seed) {
  const half = sp.half;
  const h = 0.7;
  const nStake = Math.max(3, Math.round(half / 0.45) + 1);
  b.use(PAINT.woodDark);
  const xs = [];
  for (let i = 0; i < nStake; i++) {
    const x = -half + (i / (nStake - 1)) * half * 2;
    xs.push(x);
    b.push().t(x, 0, 0).rz((rnd() - 0.5) * 0.06);
    b.cyl(0.035, 0.03, h + 0.04, 5, { caps: PAINT.cutWood });
    b.pop();
  }
  // withies woven in and out of the stakes
  const rows = 7;
  for (let r = 0; r < rows; r++) {
    const y = 0.1 + (r / (rows - 1)) * (h - 0.16);
    const pts = [];
    for (let i = 0; i <= (nStake - 1) * 2; i++) {
      const x = -half + (i / ((nStake - 1) * 2)) * half * 2;
      const z = (i % 2 ? 1 : -1) * ((r % 2) ? 1 : -1) * 0.035;
      pts.push([x, y + (rnd() - 0.5) * 0.015, z]);
    }
    b.use(tone(r % 3 === 0 ? PAINT.woodLight : PAINT.wood, 0.95 + rnd() * 0.15));
    b.tube(pts, 0.024, 4);
  }
  void seed;
}

/** Rounded rocks in a row, with reeds and stones, as on a brook's bank. */
function rockRow(b, sp, rnd, seed, opts = {}) {
  const top = opts.top ?? 0.66;
  let x = -sp.half + 0.1;
  let i = 0;
  while (x < sp.half - 0.1) {
    const r = Math.min(0.5, 0.3 + rnd() * 0.2);
    const cx = Math.min(x + r * 0.8, sp.half - r * 0.6);
    const h = top * (0.85 + rnd() * 0.15);
    b.push().t(cx, 0, (rnd() - 0.5) * 0.15).ry(rnd() * TAU);
    b.push().s(1, h / (r * 0.72 * 1.65), Math.min(1, sp.D / (r * 2)) * 1.1);
    stone(b, r, seed + i * 13, { paint: opts.paint || (i % 2 ? PAINT.stone : PAINT.stoneLight), lichen: opts.lichen ?? 0.8, detail: 1 });
    b.pop();
    b.pop();
    x = cx + r * 0.85;
    i++;
  }
  if (opts.reeds) {
    for (let k = 0; k < Math.round(sp.half * 1.4); k++) {
      b.push().t(-sp.half + rnd() * sp.half * 2, 0, (rnd() < 0.5 ? -1 : 1) * 0.42);
      tuft(b, 0.5 + rnd() * 0.25, seed + k * 3, { blades: 5, paint: PAINT.reed, sway: 0.8 });
      b.pop();
    }
  }
}

/** Long planter boxes spilling flowers (village). */
function flowerBoxes(b, sp, rnd, seed) {
  const n = Math.max(1, Math.round((sp.half * 2) / 1.6));
  const step = (sp.half * 2) / n;
  const blooms = [
    [PAINT.rose, PAINT.flowerYellow],
    [PAINT.flowerRed, PAINT.roseWhite],
    [PAINT.blossom, PAINT.flowerBlue],
  ];
  for (let i = 0; i < n; i++) {
    const x = -sp.half + step * (i + 0.5);
    const w = step - 0.08;
    b.push().t(x, 0, 0);
    // the box: planks with a painted rim
    const box = i % 2 ? PAINT.cartBlue : PAINT.cartGreen;
    b.use(box);
    b.box(w, 0.42, 0.5, { py: PAINT.earthDark });
    b.use(PAINT.paintWhite);
    b.push().t(0, 0.4, 0);
    b.box(w + 0.04, 0.05, 0.54);
    b.pop();
    // feet
    b.use(PAINT.woodDark);
    for (const fx of [-1, 1]) {
      b.push().t(fx * (w / 2 - 0.08), -0.02, 0);
      b.box(0.12, 0.05, 0.54);
      b.pop();
    }
    // the planting: low leafy mounds dotted with flowers, under the trip height
    const bl = blooms[(i + seed) % blooms.length];
    const m = Math.max(2, Math.round(w / 0.42));
    for (let k = 0; k < m; k++) {
      b.push().t(-w / 2 + (k + 0.5) * (w / m), 0.4, (rnd() - 0.5) * 0.08);
      b.push().s(1, 0.7, 0.85);
      bush(b, 0.22, seed + i * 5 + k, { paint: PAINT.leafLight, lobes: 2, detail: 1, flowers: bl, flowerCount: 6 });
      b.pop();
      b.pop();
    }
    b.pop();
  }
}

/** Barrels lying on their side, chocked, end-on toward the runner (village / lake). */
function barrelsLying(b, sp, rnd, seed) {
  const r = 0.33;
  const n = Math.max(1, Math.round((sp.half * 2) / (r * 2 + 0.12)));
  const step = (sp.half * 2) / n;
  for (let i = 0; i < n; i++) {
    const x = -sp.half + step * (i + 0.5);
    b.push().t(x, r, 0).rx(Math.PI / 2).t(0, -0.42, 0);
    barrel(b, r, 0.84, { paint: i % 3 === 1 ? PAINT.woodLight : PAINT.wood, seg: 12 });
    b.pop();
    // wedges under it
    b.use(PAINT.woodDark);
    for (const zz of [-0.28, 0.28]) {
      b.push().t(x + r * 0.7, 0, zz);
      b.box(0.1, 0.08, 0.1);
      b.pop();
    }
  }
  void seed;
  void rnd;
}

/** Gnarled roots arching out of the ground across the lanes (woods). */
function roots(b, sp, rnd, seed) {
  const n = Math.max(2, Math.round(sp.half * 1.3));
  b.use(PAINT.bark);
  for (let i = 0; i < n; i++) {
    const x0 = -sp.half + (i / n) * sp.half * 2 + rnd() * 0.2;
    const x1 = x0 + 0.7 + rnd() * 0.6;
    const zA = (rnd() - 0.5) * 0.4;
    const zB = (rnd() - 0.5) * 0.4;
    const h = 0.56 + rnd() * 0.16;
    const pts = [];
    for (let k = 0; k <= 6; k++) {
      const t = k / 6;
      pts.push([x0 + (Math.min(x1, sp.half) - x0) * t, Math.sin(t * Math.PI) * h - 0.04, zA + (zB - zA) * t + Math.sin(t * 5 + i) * 0.05]);
    }
    const rr = [0.13, 0.12, 0.1, 0.095, 0.1, 0.11, 0.12];
    b.tube(pts, rr, 7);
  }
  // the old stump they come from, at the side
  b.use(PAINT.barkGrey);
  b.push().t(sp.half + 0.1, 0, -0.2);
  b.cyl(0.32, 0.26, 0.46, 9, { caps: PAINT.cutWood });
  b.pop();
  b.use(PAINT.moss);
  b.push().t(sp.half + 0.1, 0.47, -0.2).s(1, 0.4, 1);
  b.blob({ r: 0.2, squash: 0.6, lump: 0.4, seed, detail: 1 });
  b.pop();
}

/** Round bales lying on their sides, the roll's face toward the runner (wheat). */
function baleRow(b, sp, rnd, seed) {
  const r = 0.36;
  const n = Math.max(1, Math.round((sp.half * 2) / 0.95));
  const step = (sp.half * 2) / n;
  for (let i = 0; i < n; i++) {
    const x = -sp.half + step * (i + 0.5);
    const len = Math.min(step - 0.06, 0.9);
    b.push().t(x, r, 0).rz(Math.PI / 2).t(0, -len / 2, 0).ry(rnd() * TAU);
    bale(b, r, len, { seg: 14, paint: rnd() < 0.3 ? tone(PAINT.straw, 0.94) : PAINT.straw });
    b.pop();
  }
  void seed;
}

/** Thick coils of rope on low stools, with a pair of net floats (lake). */
function ropeCoils(b, sp, rnd, seed) {
  const n = Math.max(1, Math.round((sp.half * 2) / 0.9));
  const step = (sp.half * 2) / n;
  for (let i = 0; i < n; i++) {
    const x = -sp.half + step * (i + 0.5);
    // a low crate it sits on
    b.push().t(x, 0, 0);
    b.use(PAINT.woodGrey);
    b.box(Math.min(step - 0.1, 0.8), 0.28, 0.6, { py: tone(PAINT.woodGrey, 1.1) });
    // coils, stacked and a little loose
    const R = Math.min(step * 0.42, 0.36);
    b.use(PAINT.rope);
    for (let k = 0; k < 5; k++) {
      b.push().t((rnd() - 0.5) * 0.03, 0.32 + k * 0.075, (rnd() - 0.5) * 0.03);
      b.torus(R - k * 0.025, 0.04, 14, 4);
      b.pop();
    }
    if (i % 2 === 0) {
      b.use(PAINT.float);
      b.push().t(R * 0.9, 0.55, 0.3);
      b.ellipsoid(0.1, 0.13, 0.1, 8, 5);
      b.pop();
    }
    b.pop();
  }
  void seed;
}

/** A row of little cairns with loose stones between (ridge). */
function cairnRow(b, sp, rnd, seed) {
  const n = Math.max(1, Math.round((sp.half * 2) / 0.85));
  const step = (sp.half * 2) / n;
  for (let i = 0; i < n; i++) {
    const x = -sp.half + step * (i + 0.5);
    b.push().t(x, 0, (rnd() - 0.5) * 0.1).ry(rnd() * TAU);
    cairn(b, 0.7, seed + i * 11, { count: 4 + (i % 2), r: Math.min(0.36, step * 0.42) });
    b.pop();
    if (i < n - 1) {
      b.push().t(x + step / 2, 0, (rnd() - 0.5) * 0.2);
      stone(b, 0.16 + rnd() * 0.06, seed + i * 3 + 1, { detail: 0, lichen: 0.4 });
      b.pop();
    }
  }
}

// ---------------------------------------------------------------------------------------------------- slide

/** A rustic post (a trunk with a fork at its top, or a squared one) from the ground to h. */
function post(b, x, h, rnd, paint = PAINT.bark, r = 0.08) {
  b.use(paint);
  b.push().t(x, 0, 0).rz((rnd() - 0.5) * 0.04);
  b.cyl(r * 1.15, r, h, 7, { caps: PAINT.cutWood, bottom: false });
  b.pop();
}

/**
 * Leaf masses along a branch polyline: soft clumps (painted lighter on top, sway in the wind) with a few loose leaf
 * cards at their edges for a ragged silhouette, and optional fruit hanging under them. Nothing comes below the
 * duck line (opts.floor, default UNDER) when the branch is a slide's.
 */
function foliage(b, pts, rnd, seed, opts = {}) {
  const leafP = opts.paint || PAINT.leaf;
  const floor = opts.floor ?? UNDER;
  const size = opts.size ?? 0.26;
  const every = opts.every ?? size * 1.25;
  let k = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i];
    const c = pts[i + 1];
    const segLen = Math.hypot(c[0] - a[0], c[1] - a[1], c[2] - a[2]);
    const n = Math.max(1, Math.round(segLen / every));
    for (let j = 0; j < n; j++) {
      const t = (j + 0.5 + (rnd() - 0.5) * 0.4) / n;
      const r = size * (0.75 + rnd() * 0.5);
      const x = a[0] + (c[0] - a[0]) * t;
      const z = a[2] + (c[2] - a[2]) * t + (rnd() - 0.5) * 0.12;
      const y = Math.max(floor + r * 0.72, a[1] + (c[1] - a[1]) * t + r * (0.25 + rnd() * 0.3));
      const ph = rnd() * TAU;
      b.misc[1] = ph;
      b.push().t(x, y, z);
      b.blob({
        r,
        squash: 0.72,
        lump: 0.45,
        lumpF: 2.2,
        seed: seed + k++ * 7,
        detail: 1,
        paintFn: (px, py, pz, nx, ny) => {
          const p = mixP(tone(leafP, 0.78), tone(leafP, 1.22), Math.min(1, Math.max(0, 0.5 + ny * 0.5 + py / r * 0.2)));
          return [p[0], p[1], 0.55];
        },
      });
      // a few leaves sticking out of it
      for (let q = 0; q < (opts.cards ?? 3); q++) {
        const ang = rnd() * TAU;
        b.use(rnd() < 0.5 ? tone(leafP, 1.15) : leafP);
        b.push().t(Math.cos(ang) * r * 0.8, (rnd() - 0.3) * r * 0.6, Math.sin(ang) * r * 0.8).ry(-ang + Math.PI / 2).rx(-0.2 + rnd() * 0.4);
        b.leaf(0.16 + rnd() * 0.08, 0.09, 0.3, 0.8);
        b.pop();
      }
      b.pop();
    }
    if (opts.fruit) {
      for (let q = 0; q < (opts.fruitPer ?? 2); q++) {
        const t = rnd();
        const x = a[0] + (c[0] - a[0]) * t;
        const y = a[1] + (c[1] - a[1]) * t;
        const z = a[2] + (c[2] - a[2]) * t;
        const r = 0.085;
        // fruit hangs below the bough but never below the duck line
        const fy = Math.max(floor + r + 0.02, y - 0.08 - rnd() * 0.08);
        b.use(opts.fruit[Math.floor(rnd() * opts.fruit.length)]);
        b.push().t(x, fy, z + (rnd() < 0.5 ? -1 : 1) * (0.12 + rnd() * 0.1));
        b.ellipsoid(r, r * 0.95, r, 8, 5);
        b.use(PAINT.woodDark);
        b.tube([[0, r * 0.8, 0], [0.01, r + 0.06, 0]], 0.008, 3);
        b.pop();
      }
    }
  }
  b.misc[1] = 0;
}

/** A crooked branch across from post to post at height y (its underside at UNDER). */
function crookedBar(b, x0, x1, y, r, rnd, paint = PAINT.bark) {
  const pts = [];
  const n = Math.max(3, Math.round((x1 - x0) / 0.6));
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    pts.push([x0 + (x1 - x0) * t, y + Math.sin(t * Math.PI) * 0.05 + (i > 0 && i < n ? (rnd() - 0.3) * 0.04 : 0), (rnd() - 0.5) * 0.05]);
  }
  b.use(paint);
  b.tube(pts, r, 7);
  return pts;
}

/** Meadow: a branch arch — two forked posts and a leafy branch across, a few wild roses in it. */
function branchArch(b, sp, rnd, seed) {
  const r = 0.085;
  const y = UNDER + r;
  const P = sp.post;
  for (const sx of [-1, 1]) post(b, sx * P, y + 0.28, rnd, PAINT.bark, 0.07);
  const pts = crookedBar(b, -P - 0.15, P + 0.15, y, r, rnd);
  b.use(PAINT.bark);
  // a second, thinner branch twined over it
  const pts2 = pts.map((p, i) => [p[0], p[1] + 0.12 + Math.sin(i * 1.7) * 0.04, p[2] + 0.04]);
  b.tube(pts2, 0.04, 5);
  foliage(b, pts2, rnd, seed, { paint: PAINT.leaf, size: 0.24 });
  // wild roses
  for (let i = 0; i < Math.round(P * 3); i++) {
    const p = pts2[Math.floor(rnd() * pts2.length)];
    b.use(rnd() < 0.5 ? PAINT.rose : PAINT.roseWhite);
    b.push().t(p[0] + (rnd() - 0.5) * 0.3, p[1] + 0.05 + rnd() * 0.08, p[2] + 0.06);
    b.ellipsoid(0.05, 0.04, 0.05, 6, 3);
    b.pop();
  }
}

/** Meadow: a flowering trellis arch: two lattice posts and a painted lintel, roses all over. */
function trellisArch(b, sp, rnd, seed) {
  const P = sp.post;
  const lintel = UNDER;
  const top = UNDER + 0.62;
  const white = PAINT.paintWhite;
  b.use(white);
  for (const sx of [-1, 1]) {
    for (const dz of [-0.16, 0.16]) {
      b.push().t(sx * P, 0, dz);
      b.box(0.06, top, 0.06);
      b.pop();
    }
    // lattice between the pair of uprights
    for (let k = 0; k < 6; k++) {
      b.push().t(sx * P, 0.2 + k * 0.28, 0);
      b.box(0.035, 0.035, 0.34);
      b.pop();
    }
  }
  // the lintel board and an arch of hoops over it
  b.push().t(0, lintel, 0);
  b.box(P * 2 + 0.24, 0.12, 0.38, { ny: tone(white, 0.9) });
  b.pop();
  for (const dz of [-0.16, 0.16]) {
    const pts = [];
    for (let i = 0; i <= 10; i++) {
      const t = i / 10;
      pts.push([-P + 2 * P * t, lintel + 0.12 + Math.sin(t * Math.PI) * 0.42, dz]);
    }
    b.use(white);
    b.tube(pts, 0.03, 5);
    // roses climb all over the arch
    foliage(b, pts, rnd, seed, { paint: PAINT.leafDark, size: 0.13, every: 0.24, cards: 1 });
    for (let i = 0; i < pts.length; i++) {
      if (rnd() < 0.35) continue;
      b.use(i % 3 ? PAINT.rose : PAINT.blossom);
      b.push().t(pts[i][0] + (rnd() - 0.5) * 0.12, pts[i][1] + (rnd() - 0.3) * 0.1, dz + (dz > 0 ? 0.05 : -0.05));
      b.ellipsoid(0.065, 0.055, 0.06, 6, 3);
      b.pop();
    }
  }
  // roses climbing the posts
  for (const sx of [-1, 1]) {
    const pts = [];
    for (let i = 0; i <= 5; i++) pts.push([sx * (P + 0.02), 0.15 + i * 0.3, 0.17 * (i % 2 ? 1 : -1)]);
    foliage(b, pts, rnd, seed + 3, { paint: PAINT.leafDark, size: 0.12, every: 0.2, cards: 1, floor: 0 });
    for (let i = 1; i < pts.length; i++) {
      b.use(PAINT.rose);
      b.push().t(pts[i][0], pts[i][1], pts[i][2] * 1.2);
      b.ellipsoid(0.06, 0.05, 0.06, 6, 3);
      b.pop();
    }
  }
}

/** Orchard: a low bough laden with fruit, propped on forked crutches as orchard men prop them. */
function laden(b, sp, rnd, seed) {
  const P = sp.post;
  const r = 0.1;
  const y = UNDER + r + 0.02;
  for (const sx of [-1, 1]) {
    post(b, sx * P, y + 0.04, rnd, PAINT.woodGrey, 0.05);
    // the fork of the crutch
    b.use(PAINT.woodGrey);
    for (const a of [-0.45, 0.45]) {
      b.push().t(sx * P, y - 0.02, 0).rz(a);
      b.cyl(0.035, 0.03, 0.2, 5, { bottom: false });
      b.pop();
    }
  }
  const pts = crookedBar(b, -P - 0.5, P + 0.5, y, r, rnd, PAINT.barkGrey);
  // twigs going up and out, heavy with leaves and fruit
  const fruit = [[PAINT.apple, PAINT.appleGold], [PAINT.pear, PAINT.appleGold], [PAINT.orange, PAINT.appleGold]][seed % 3];
  b.use(PAINT.barkGrey);
  const tw = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const p = pts[i];
    const q = [p[0] + 0.3, p[1] + 0.25 + rnd() * 0.2, p[2] + (rnd() - 0.5) * 0.3];
    b.tube([p, q], [0.045, 0.02], 4);
    tw.push(p, q);
  }
  foliage(b, pts, rnd, seed, { paint: PAINT.leaf, size: 0.3, fruit, fruitPer: 4 });
  foliage(b, tw, rnd, seed + 1, { paint: PAINT.leafLight, size: 0.2, fruit, fruitPer: 1 });
}

/** Brook: a curtain of willow strands from a leaning willow's bough. */
function willow(b, sp, rnd, seed) {
  const P = sp.post;
  const y = UNDER + 0.55;
  // the trunk leaning in from one side, and a prop at the other
  const side = seed % 2 ? 1 : -1;
  b.use(PAINT.barkGrey);
  const tb = [side * (P + 0.5), 0, -0.25];
  const tt = [side * P, y + 0.15, 0];
  b.tube([tb, [side * (P + 0.3), y * 0.55, -0.15], tt], [0.2, 0.16, 0.12], 8);
  post(b, -side * P, y, rnd, PAINT.barkGrey, 0.06);
  const pts = [];
  for (let i = 0; i <= 8; i++) {
    const t = i / 8;
    pts.push([side * P - side * 2 * P * t, y + 0.12 * Math.sin(t * Math.PI) - 0.04 * t, (rnd() - 0.5) * 0.08]);
  }
  b.use(PAINT.barkGrey);
  b.tube(pts, [0.11, 0.1, 0.09, 0.085, 0.08, 0.075, 0.07, 0.065, 0.06], 6);
  // the strands: thin hanging tubes of leaves down to the duck line
  const n = Math.round(P * 2 * 5.5);
  for (let i = 0; i < n; i++) {
    const t = (i + rnd() * 0.8) / n;
    const x = side * P - side * 2 * P * t;
    const y0 = y + 0.12 * Math.sin(t * Math.PI) - 0.04 * t - 0.05;
    const z = (rnd() - 0.5) * 0.3;
    const len = y0 - UNDER - 0.03 - rnd() * 0.12;
    const segs = 4;
    const sp2 = [];
    const sw = [];
    for (let k = 0; k <= segs; k++) {
      const u = k / segs;
      sp2.push([x + Math.sin(u * 2 + i) * 0.03, y0 - u * len, z + u * 0.04]);
      sw.push(0.4 + u * 1.6);
    }
    b.misc[1] = rnd() * TAU;
    b.use(rnd() < 0.4 ? tone(PAINT.willow, 1.12) : PAINT.willow);
    b.tube(sp2, [0.035, 0.05, 0.055, 0.05, 0.03], 4, { sway: sw });
  }
  b.misc[1] = 0;
  foliage(b, pts, rnd, seed, { paint: PAINT.willow, size: 0.2, cards: 2 });
}

/** Village: a washing line with sheets and shirts down to the duck line, fluttering. */
function laundry(b, sp, rnd, seed) {
  const P = sp.post;
  const lineY = UNDER + 0.95;
  for (const sx of [-1, 1]) {
    post(b, sx * P, lineY + 0.12, rnd, PAINT.woodDark, 0.05);
    b.use(PAINT.woodDark);
    b.push().t(sx * P, lineY + 0.04, 0);
    b.box(0.08, 0.05, 0.4);
    b.pop();
  }
  // the line, sagging a little
  const sag = (x) => -0.08 * (1 - Math.pow(x / P, 2));
  const pts = [];
  for (let i = 0; i <= 10; i++) {
    const x = -P + (2 * P * i) / 10;
    pts.push([x, lineY + sag(x), 0]);
  }
  b.use(PAINT.rope);
  b.tube(pts, 0.012, 3);
  // the washing
  const cloth = [PAINT.linen, PAINT.linenBlue, PAINT.clothRed, PAINT.clothOchre, PAINT.clothSky, PAINT.linen, PAINT.clothGreen];
  let x = -P + 0.15;
  let k = seed % 5;
  while (x < P - 0.3) {
    const kind = (k + Math.floor(rnd() * 2)) % 3; // 0 sheet, 1 shirt, 2 towel
    const w = kind === 0 ? 0.9 + rnd() * 0.3 : kind === 1 ? 0.62 : 0.42;
    if (x + w > P - 0.1) break;
    const cx = x + w / 2;
    const top = lineY + sag(cx);
    const h = top - UNDER - 0.04 - (kind === 2 ? 0.15 : 0);
    const p = cloth[(k * 3 + seed) % cloth.length];
    b.use(p);
    b.misc[1] = rnd() * TAU;
    b.push().t(cx, top, 0);
    if (kind === 1) {
      // a shirt: shoulders and sleeves, the hem at the duck line
      b.sheet(w, h, 6, 5, {
        bow: 0.05,
        sway: 1,
        shape: (u, v) => (v < 0.4 ? true : u > 0.18 && u < 0.82),
      });
    } else b.sheet(w, h, 5, 5, { bow: 0.07, sway: kind === 0 ? 1.1 : 1 });
    b.pop();
    // pegs
    b.use(PAINT.woodLight);
    for (const px of [-w / 2 + 0.06, w / 2 - 0.06]) {
      b.push().t(cx + px, top - 0.05, 0.01);
      b.box(0.025, 0.09, 0.03);
      b.pop();
    }
    x += w + 0.06 + rnd() * 0.1;
    k++;
  }
  b.misc[1] = 0;
}

/** Woods: a trunk lying across in the forks of two snags (or low branches between two trunks). */
function lowTrunk(b, sp, rnd, seed, leafy) {
  const P = sp.post;
  const r = leafy ? 0.09 : 0.2;
  const y = UNDER + r;
  for (const sx of [-1, 1]) {
    b.use(PAINT.bark);
    b.push().t(sx * (P + (leafy ? 0.12 : 0.1)), 0, 0);
    b.cyl(leafy ? 0.22 : 0.17, leafy ? 0.16 : 0.13, y + (leafy ? 1.2 : 0.35), 8, { caps: PAINT.cutWood, bottom: false });
    b.pop();
  }
  if (leafy) {
    const pts = crookedBar(b, -P - 0.1, P + 0.1, y, r, rnd);
    const pts2 = crookedBar(b, -P, P, y + 0.4, 0.06, rnd);
    foliage(b, pts, rnd, seed, { paint: PAINT.leafDark, size: 0.3 });
    foliage(b, pts2, rnd, seed + 1, { paint: PAINT.leaf, size: 0.26 });
  } else {
    b.push().t(0, y - r, 0).ry((rnd() - 0.5) * 0.06);
    log(b, P * 2 + 0.7, r, seed, { stubs: 2, moss: 0.8, seg: 10 });
    b.pop();
    void 0;
  }
}

/** Wheat: a farm gate bar — two gateposts and a long painted pole across, a stone for a counterweight. */
function gateBar(b, sp, rnd, seed) {
  const P = sp.post;
  const r = 0.07;
  const y = UNDER + r;
  for (const sx of [-1, 1]) {
    b.use(PAINT.woodDark);
    b.push().t(sx * (P + 0.05), 0, 0);
    b.box(0.16, y + 0.32, 0.16, { py: PAINT.woodGrey });
    b.pop();
  }
  // the pole: painted in bands so it reads from afar
  const len = P * 2 + 0.6;
  const bands = Math.max(4, Math.round(len / 0.5));
  for (let i = 0; i < bands; i++) {
    b.use(i % 2 ? PAINT.paintRed : PAINT.paintWhite);
    b.push().t(-len / 2 + (i + 0.5) * (len / bands), y, 0).rz(Math.PI / 2).t(0, -len / bands / 2, 0);
    b.cyl(r, r, len / bands, 8, { top: false, bottom: false });
    b.pop();
  }
  b.use(PAINT.woodGrey);
  for (const sx of [-1, 1]) {
    b.push().t(sx * (len / 2), y, 0).rz(Math.PI / 2);
    b.disc(r, 0, 8);
    b.pop();
  }
  // a second, plain rail above, and a sheaf tied to the post
  b.use(PAINT.woodLight);
  b.push().t(0, y + 0.42, 0).rz(Math.PI / 2).t(0, -P, 0);
  b.cyl(0.04, 0.04, P * 2, 6, { caps: PAINT.cutWood });
  b.pop();
  b.use(PAINT.wheat);
  b.push().t(-P - 0.05, y + 0.1, 0.12);
  b.cyl(0.05, 0.14, 0.5, 7, { caps: PAINT.hayDark });
  b.pop();
  b.push().t(P + 0.4, 0, 0);
  stone(b, 0.22, seed, { detail: 1 });
  b.pop();
}

/** Lake: a fishing net hung to dry on a frame, its weighted foot-rope and floats at the duck line. */
function netFrame(b, sp, rnd, seed) {
  const P = sp.post;
  const topY = UNDER + 0.95;
  for (const sx of [-1, 1]) post(b, sx * P, topY + 0.12, rnd, PAINT.woodGrey, 0.06);
  b.use(PAINT.woodGrey);
  b.push().t(-P - 0.1, topY, 0).rz(-Math.PI / 2);
  b.cyl(0.05, 0.05, P * 2 + 0.2, 6, { caps: PAINT.cutWood });
  b.pop();
  // the net: a sheet cut into a mesh of cells (every other cell open), sagging in festoons
  b.use(PAINT.net);
  const W = P * 2 - 0.1;
  const h = topY - UNDER - 0.05;
  b.misc[1] = seed;
  b.push().t(0, topY - 0.02, 0);
  b.sheet(W, h, Math.round(W * 7), 7, {
    bow: 0.06,
    sway: 0.6,
    shape: (u, v) => {
      const i = Math.floor(u * W * 7);
      const j = Math.floor(v * 7);
      return (i + j) % 2 === 0 || v > 0.86;
    },
  });
  b.pop();
  // floats along the foot
  b.use(PAINT.float);
  const nf = Math.round(W / 0.45);
  for (let i = 0; i < nf; i++) {
    b.push().t(-W / 2 + (i + 0.5) * (W / nf), UNDER + 0.07, 0.02);
    b.ellipsoid(0.07, 0.06, 0.07, 7, 4);
    b.pop();
  }
  b.misc[1] = 0;
}

/** Ridge: a rock arch — two piled pillars and a long slab across. */
function rockArch(b, sp, rnd, seed) {
  const P = sp.post;
  for (const sx of [-1, 1]) {
    let y = 0;
    for (let k = 0; k < 3; k++) {
      const r = 0.32 - k * 0.03;
      const h = UNDER / 3;
      b.push().t(sx * (P + 0.2), y, (rnd() - 0.5) * 0.05).ry(rnd() * TAU);
      b.push().s(1, (h * 1.15) / (r * 0.5 * 0.94 * 1.3), 1);
      stone(b, r, seed + k * 7 + (sx > 0 ? 3 : 0), { squash: 0.5, cuts: 2, detail: 1, paint: k % 2 ? PAINT.stone : PAINT.stoneLight });
      b.pop();
      b.pop();
      y += h;
    }
  }
  // the lintel: a long, rough slab, its underside at the duck line
  const len = P * 2 + 0.9;
  b.push().t(0, UNDER, 0);
  b.push().s(len / 1.0, 0.36 / (0.5 * 0.94 * 0.55 + 0.5 * 0.55), 0.5);
  stone(b, 0.5, seed + 99, { squash: 0.55, cuts: 2, detail: 2, paint: PAINT.stoneWarm, lichen: 0.9 });
  b.pop();
  b.pop();
  // tufts of grass on top
  for (let i = 0; i < 4; i++) {
    b.push().t(-len / 2 + rnd() * len, UNDER + 0.36, 0);
    tuft(b, 0.2, seed + i, { blades: 4, paint: PAINT.leafLight, sway: 0.5 });
    b.pop();
  }
}

// ---------------------------------------------------------------------------------------------------- block

function boulder(b, x, D, rnd, seed, opts = {}) {
  const h = opts.h ?? 1.9;
  const r = 0.86;
  b.push().t(x, 0, 0).ry(rnd() * TAU);
  // a stone of radius r is about 1.65 r tall at squash 0.72: stretch to the block's height
  b.push().s(HW / r * 1.02, h / (r * 1.62), Math.min(1.35, D / (r * 1.9)));
  stone(b, r, seed, { paint: opts.paint || PAINT.stone, lichen: opts.lichen ?? 0.85, detail: 2, squash: 0.8 });
  b.pop();
  b.pop();
  if (opts.moss) {
    b.use(PAINT.moss);
    b.push().t(x + (rnd() - 0.5) * 0.3, h - 0.1, 0).s(1, 0.35, 1);
    b.blob({ r: 0.4, squash: 0.6, lump: 0.4, seed, detail: 1 });
    b.pop();
  }
  // a fern or tufts at its foot
  for (const sx of [-1, 1]) {
    b.push().t(x + sx * HW * 0.9, 0, D * 0.35);
    tuft(b, 0.35, seed + sx, { blades: 5, paint: opts.tuft || PAINT.leaf, sway: 0.5 });
    b.pop();
  }
}

function hayStack(b, x, D, rnd, seed) {
  b.push().t(x, 0, 0);
  b.push().s(1, 1, Math.min(1.3, D / 1.5));
  haystack(b, HW * 1.02, 1.95, seed, { seg: 14 });
  b.pop();
  b.pop();
  void rnd;
}

/** A farm cart, shafts down toward the runner, loaded to 1.9 m (sacks, hay, fruit crates, barrels). */
function cart(b, x, D, rnd, seed, load) {
  const len = Math.max(1.2, D - 0.1);
  const w = HW * 2 - 0.1;
  const bed = 0.62;
  const body = [PAINT.cartBlue, PAINT.cartRed, PAINT.cartGreen][seed % 3];
  b.push().t(x, 0, 0);
  // wheels at the sides
  for (const sx of [-1, 1]) {
    b.push().t(sx * (w / 2 + 0.02), 0.44, 0);
    wheel(b, 0.44, { spokes: 8, seg: 16 });
    b.pop();
  }
  // the bed and its sides
  b.use(PAINT.woodDark);
  b.push().t(0, bed - 0.07, 0);
  b.box(w - 0.12, 0.08, len);
  b.pop();
  b.use(body);
  for (const sx of [-1, 1]) {
    b.push().t(sx * (w / 2 - 0.08), bed, 0);
    b.box(0.06, 0.36, len, { py: PAINT.woodLight });
    b.pop();
  }
  for (const sz of [-1, 1]) {
    b.push().t(0, bed, sz * (len / 2 - 0.03));
    b.box(w - 0.1, 0.36, 0.06, { py: PAINT.woodLight });
    b.pop();
  }
  // the shafts, resting on the road toward him
  b.use(PAINT.wood);
  for (const sx of [-1, 1]) {
    b.push().t(sx * 0.34, bed - 0.04, len / 2).rx(Math.PI / 2 - 0.42);
    b.cyl(0.035, 0.03, 1.0, 5, { caps: PAINT.cutWood });
    b.pop();
  }
  // the load
  const top = 1.9;
  if (load === 'hay') {
    b.push().t(0, bed + 0.1, 0);
    b.push().s(1, 1, len / (w * 1.0));
    b.use(PAINT.hay);
    b.blob({
      r: w * 0.55,
      squash: (top - bed - 0.1) / (w * 0.55),
      lump: 0.2,
      lumpF: 2.4,
      floor: -0.05,
      seed,
      detail: 2,
      paintFn: (px, py) => {
        const p = mixP(PAINT.hayDark, PAINT.hay, Math.min(1, Math.max(0, py / 0.6 + 0.3)));
        return [p[0], p[1]];
      },
    });
    b.pop();
    b.pop();
    b.use(PAINT.rope);
    for (const zz of [-len / 4, len / 4]) {
      b.push().t(0, bed + 0.1, zz).rx(Math.PI / 2);
      b.torus(w * 0.5, 0.015, 12, 3, Math.PI);
      b.pop();
    }
  } else if (load === 'barrels') {
    // milk churns and barrels standing up, a sack on top
    const xs = [-w / 4, w / 4];
    let k = 0;
    for (let zz = -len / 2 + 0.3; zz <= len / 2 - 0.3; zz += 0.6)
      for (const bx of xs) {
        b.push().t(bx, bed, zz);
        barrel(b, 0.27, 0.78, { paint: k++ % 2 ? PAINT.wood : PAINT.woodLight, seg: 10 });
        b.pop();
      }
    b.use(PAINT.sacking);
    b.push().t(0, bed + 0.78, 0).s(1, 1, Math.min(1.4, len / 0.9));
    b.blob({ r: 0.42, squash: (top - bed - 0.78) / 0.42 / 0.9, lump: 0.25, seed, detail: 1, floor: -0.2 });
    b.pop();
  } else {
    // crates of fruit, stacked two high, and sacks
    const fruit = [PAINT.apple, PAINT.appleGold, PAINT.orange, PAINT.pear];
    const ch = (top - bed) / 2;
    let k = 0;
    for (let level = 0; level < 2; level++)
      for (let zz = -len / 2 + 0.3; zz <= len / 2 - 0.29; zz += 0.58) {
        if (level === 1 && rnd() < 0.25) continue;
        b.push().t((rnd() - 0.5) * 0.06, bed + level * ch - 0.02, zz).ry((rnd() - 0.5) * 0.1);
        crate(b, w - 0.2, ch - 0.1, 0.54, seed + k, { fruit: fruit[(seed + k++) % fruit.length], wood: PAINT.woodLight });
        b.pop();
      }
  }
  b.pop();
}

/** Baskets and crates of fruit stacked in a pyramid. */
function basketStack(b, x, D, rnd, seed) {
  const fruit = [PAINT.apple, PAINT.appleGold, PAINT.pear, PAINT.orange];
  const w = HW * 2 - 0.08;
  b.push().t(x, 0, 0);
  const rows = [[2, 0], [2, 0.66], [1, 1.32]];
  let k = 0;
  for (const [n, y] of rows) {
    const cw = w / n;
    for (let i = 0; i < n; i++) {
      for (const zz of D > 1.4 ? [-0.32, 0.32] : [0]) {
        b.push().t(-w / 2 + cw * (i + 0.5), y, zz).ry((rnd() - 0.5) * 0.15);
        if ((k + seed) % 3 === 2) {
          // a round basket
          b.use(PAINT.woodLight);
          b.lathe([[0, 0], [cw * 0.38, 0], [cw * 0.46, 0.5], [cw * 0.48, 0.56], [cw * 0.44, 0.58]], 12, {
            paints: [PAINT.woodLight, PAINT.woodLight, PAINT.wood, PAINT.woodLight, PAINT.woodLight],
          });
          b.use(PAINT.woodDark);
          b.push().t(0, 0.54, 0);
          b.disc(cw * 0.44, 0, 12);
          b.pop();
          fruitHeap(b, cw * 0.62, cw * 0.62, 0.5, fruit[k % fruit.length], seed + k, 0.07);
        } else {
          crate(b, cw - 0.04, 0.5, D > 1.4 ? 0.6 : 0.62, seed + k, { fruit: fruit[k % fruit.length], fruitR: 0.07 });
        }
        b.pop();
        k++;
      }
    }
  }
  b.pop();
}

/** A stack of barrels: three lying in a cradle and two on top, a crate (village). */
function barrelStack(b, x, D, rnd, seed) {
  const r = 0.36;
  b.push().t(x, 0, 0);
  const len = Math.min(D, 1.1);
  const put = (bx, by) => {
    b.push().t(bx, by + r, 0).rx(Math.PI / 2).t(0, -len / 2, 0);
    barrel(b, r, len, { paint: rnd() < 0.5 ? PAINT.wood : PAINT.woodLight, seg: 12 });
    b.pop();
  };
  put(-0.37, 0);
  put(0.37, 0);
  put(0, 0.62);
  b.push().t(0, 1.33, 0).ry(0.2);
  crate(b, 0.5, 0.5, 0.45, seed, { fruit: PAINT.appleGold });
  b.pop();
  b.pop();
}

/** A village well: a round stone curb, two posts, a little roof, a bucket. Tall and round, clearly solid. */
function well(b, x, D, rnd, seed) {
  b.push().t(x, 0, 0);
  const R = HW * 0.95;
  // the curb, stone by stone
  for (let ring = 0; ring < 4; ring++) {
    const n = 9;
    for (let i = 0; i < n; i++) {
      const a = ((i + (ring % 2) * 0.5) / n) * TAU;
      b.push().t(Math.cos(a) * R * 0.88, ring * 0.21, Math.sin(a) * R * 0.88).ry(-a);
      b.push().s(1.1, 0.75, 0.75);
      stone(b, 0.17, seed + ring * 13 + i, { detail: 0, squash: 0.62, cuts: 2, lichen: 0.3, paint: i % 3 ? PAINT.stoneLight : PAINT.stoneWarm });
      b.pop();
      b.pop();
    }
  }
  b.use(PAINT.void);
  b.push().t(0, 0.7, 0);
  b.disc(R * 0.8, 0, 12);
  b.pop();
  // posts and the roof
  b.use(PAINT.woodDark);
  for (const sx of [-1, 1]) {
    b.push().t(sx * R * 0.86, 0.6, 0);
    b.box(0.09, 1.25, 0.09);
    b.pop();
  }
  b.push().t(-R * 0.86, 1.55, 0).rz(-Math.PI / 2);
  b.cyl(0.05, 0.05, R * 1.72, 7, { caps: PAINT.cutWood });
  b.pop();
  // a rope down and a bucket on the curb
  b.use(PAINT.rope);
  b.push().t(0.05, 1.0, 0);
  b.cyl(0.012, 0.012, 0.55, 3, { top: false, bottom: false });
  b.pop();
  b.push().t(R * 0.55, 0.84, R * 0.45);
  b.use(PAINT.wood);
  b.cyl(0.11, 0.13, 0.2, 9, { caps: PAINT.woodDark });
  b.pop();
  // the roof: two slopes of red tiles
  for (const sx of [-1, 1]) {
    b.use(PAINT.terracotta);
    b.push().t(sx * 0.38, 1.88, 0).rz(-sx * 0.58);
    b.box(0.9, 0.06, Math.max(1.2, D * 0.9), { ny: PAINT.woodDark });
    b.pop();
  }
  b.use(tone(PAINT.terracotta, 0.85));
  b.push().t(0, 2.12, 0).rx(Math.PI / 2).t(0, -Math.max(1.2, D * 0.9) / 2, 0);
  b.cyl(0.06, 0.06, Math.max(1.2, D * 0.9), 6, { caps: PAINT.terracotta });
  b.pop();
  b.pop();
}

/** A hand cart tipped up on its shafts, with sacks (village). */
function handCart(b, x, D, rnd, seed) {
  cart(b, x, Math.min(D, 1.8), rnd, seed + 1, 'barrels');
}

/** A tall broken snag of a trunk (woods). */
function snag(b, x, D, rnd, seed) {
  b.push().t(x, 0, 0);
  const r = HW * 0.8;
  const prof = [];
  const n = 7;
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    prof.push([r * (1.25 - 0.35 * t + (i === 0 ? 0.25 : 0)), t * 1.75]);
  }
  b.use(PAINT.bark);
  b.lathe(prof, 12, { phase: rnd() * TAU });
  // the broken top: jagged splinters of pale wood
  b.use(PAINT.cutWood);
  b.push().t(0, 1.75, 0);
  b.disc(r * 0.9, 0, 12);
  b.pop();
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * TAU + rnd() * 0.3;
    const h = 0.12 + rnd() * 0.3;
    b.push().t(Math.cos(a) * r * 0.7, 1.72, Math.sin(a) * r * 0.7).ry(-a).rz((rnd() - 0.5) * 0.3);
    b.use(rnd() < 0.5 ? PAINT.cutWood : PAINT.bark);
    b.cyl(0.11, 0.0, h, 4, { bottom: false, top: false });
    b.pop();
  }
  // moss and bracket fungus up its side, roots spread at the foot
  b.use(PAINT.moss);
  b.push().t(0, 0.2, 0).s(1.06, 1, 1.06);
  b.lathe([[r * 1.55, 0], [r * 1.25, 0.25], [r * 1.12, 0.7], [r * 1.0, 0.95]], 12, { phase: 0.3 });
  b.pop();
  b.use(PAINT.cutWood);
  for (let i = 0; i < 3; i++) {
    const a = rnd() * TAU;
    b.push().t(Math.cos(a) * r * 1.02, 0.9 + i * 0.22, Math.sin(a) * r * 1.02);
    b.ellipsoid(0.13, 0.035, 0.13, 7, 3);
    b.pop();
  }
  b.use(PAINT.bark);
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * TAU + 0.4;
    b.tube([[Math.cos(a) * r, 0.35, Math.sin(a) * r], [Math.cos(a) * r * 1.5, 0.05, Math.sin(a) * r * 1.5], [Math.cos(a) * r * 1.8, -0.05, Math.sin(a) * r * 1.8]], [0.16, 0.1, 0.05], 6);
  }
  b.pop();
  void D;
  void seed;
}

/** An upturned boat on two trestles (lake). */
function upturnedBoat(b, x, D, rnd, seed) {
  b.push().t(x, 0, 0);
  const len = Math.max(1.4, D + 0.5);
  const w = HW * 2 - 0.05;
  // trestles
  b.use(PAINT.woodGrey);
  for (const zz of [-len * 0.3, len * 0.3]) {
    for (const sx of [-1, 1]) {
      b.push().t(sx * w * 0.38, 0, zz).rz(sx * 0.12);
      b.box(0.07, 1.1, 0.07);
      b.pop();
    }
    b.push().t(0, 1.05, zz);
    b.box(w * 0.9, 0.08, 0.1);
    b.pop();
  }
  // the hull, keel up: a lathe of the hull section along z, scaled to the boat's length
  const hullH = 0.82;
  b.push().t(0, 1.1, 0);
  const n = 10;
  const prof = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    // section: wide at the gunwale (y = 0), narrowing to the keel at hullH
    prof.push([(w / 2) * Math.pow(1 - t, 0.55), t * hullH]);
  }
  const paints = prof.map((_, i) => (i === 0 ? PAINT.boatStripe : i === 1 ? PAINT.boatRed : PAINT.boatHull));
  b.push().s(1, 1, len / w);
  b.lathe(prof, 16, { paints });
  b.pop();
  // the keel
  b.use(PAINT.woodDark);
  b.push().t(0, hullH - 0.02, 0);
  b.box(0.06, 0.08, len * 0.96);
  b.pop();
  b.pop();
  // oars leaning against it
  b.use(PAINT.woodLight);
  b.push().t(w * 0.55, 0, len * 0.2).rz(0.35);
  b.cyl(0.025, 0.025, 1.7, 5, { caps: PAINT.woodLight });
  b.t(0, 1.6, 0);
  b.box(0.12, 0.35, 0.03);
  b.pop();
  void rnd;
  void seed;
}

/** A cluster of mooring posts lashed together with rope (lake). */
function postCluster(b, x, D, rnd, seed) {
  b.push().t(x, 0, 0);
  const pts = [[-0.38, -0.15, 1.95], [0.36, -0.2, 1.85], [0.0, 0.28, 2.05], [-0.1, -0.45, 1.6], [0.42, 0.32, 1.7]];
  for (const [px, pz, h] of pts) {
    b.use(rnd() < 0.5 ? PAINT.woodGrey : tone(PAINT.woodGrey, 0.85));
    b.push().t(px, 0, pz * Math.min(1.5, D));
    b.cyl(0.19, 0.17, h, 9, { caps: PAINT.cutWood, bottom: false });
    b.pop();
  }
  b.use(PAINT.rope);
  for (const y of [0.7, 1.45]) {
    b.push().t(0, y, 0);
    b.torus(0.58, 0.03, 14, 3);
    b.pop();
  }
  b.use(PAINT.float);
  b.push().t(0.56, 1.1, 0.35);
  b.ellipsoid(0.12, 0.15, 0.12, 8, 5);
  b.pop();
  b.pop();
  void seed;
}

// ---------------------------------------------------------------------------------------------------- per place

const S = 0; // sentinel for readability below

const DRESS = {
  meadow: {
    jump: [stoneWall, (b, sp, r, s) => fallenLog(b, sp, r, s, {})],
    slide: [branchArch, trellisArch],
    block: [hayStack, (b, x, D, r, s) => boulder(b, x, D, r, s, {}), (b, x, D, r, s) => cart(b, x, D, r, s, 'hay')],
  },
  orchard: {
    jump: [(b, sp, r, s) => crateRow(b, sp, r, s, [PAINT.apple, PAINT.appleGold, PAINT.pear, PAINT.orange]), hurdle],
    slide: [laden],
    block: [(b, x, D, r, s) => cart(b, x, D, r, s, 'fruit'), basketStack],
  },
  brook: {
    jump: [(b, sp, r, s) => rockRow(b, sp, r, s, { reeds: true })],
    slide: [willow],
    block: [(b, x, D, r, s) => boulder(b, x, D, r, s, { moss: true, tuft: PAINT.reed })],
  },
  village: {
    jump: [flowerBoxes, barrelsLying],
    slide: [laundry],
    block: [handCart, barrelStack, well],
  },
  woods: {
    jump: [(b, sp, r, s) => fallenLog(b, sp, r, s, { bark: PAINT.bark, moss: 1, fungus: true }), roots],
    slide: [(b, sp, r, s) => lowTrunk(b, sp, r, s, false), (b, sp, r, s) => lowTrunk(b, sp, r, s, true)],
    block: [snag, (b, x, D, r, s) => boulder(b, x, D, r, s, { moss: true, paint: PAINT.stoneDark })],
  },
  wheat: {
    jump: [baleRow],
    slide: [gateBar],
    block: [hayStack, (b, x, D, r, s) => cart(b, x, D, r, s, 'hay')],
  },
  lake: {
    jump: [(b, sp, r, s) => crateRow(b, sp, r, s, null, { wood: PAINT.woodGrey, h: 0.62 }), ropeCoils],
    slide: [netFrame],
    block: [upturnedBoat, postCluster],
  },
  ridge: {
    jump: [cairnRow],
    slide: [rockArch],
    block: [
      (b, x, D, r, s) => boulder(b, x, D, r, s, { paint: PAINT.stoneLight }),
      (b, x, D, r, s) => boulder(b, x, D, r, s, { paint: PAINT.stoneWarm, lichen: 0.6 }),
    ],
  },
};
void S;

/** Write obstacle e into the builder at its current transform (its road frame). */
export function writeObstacle(b, e, detail = 1) {
  const sp = spanOf(e);
  const z = DRESS[e.zone] || DRESS.meadow;
  const rnd = rand(e.id * 2654435761 + 17);
  const seed = (e.id * 7 + e.variant * 131) & 0xffff;
  const v = e.variant | 0;
  if (e.kind === 'jump') {
    z.jump[v % z.jump.length](b, sp, rnd, seed, detail);
  } else if (e.kind === 'slide') {
    z.slide[v % z.slide.length](b, sp, rnd, seed, detail);
  } else if (e.kind === 'block') {
    // one piece per lane closed (a different piece now and then, so a double block is not two twins)
    for (let i = 0; i < sp.lanes.length; i++) {
      const k = (v + (i && (e.id + i) % 3 === 0 ? 1 : 0)) % z.block.length;
      z.block[k](b, sp.lanes[i], sp.D, rnd, seed + i * 977);
    }
  }
}

export const _test = { spanOf, DRESS };
