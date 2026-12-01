// Gaps in the road and the ways across them. The road ribbon is already cut at [e.s, e.s1] (road.js); here:
//  - planSegment: a land feature digs the ground under the cut (a ditch that runs on into the meadow, a deep crack on
//    the ridge, a hole under the boardwalk; a brook channel unless the scenery has already planned one)
//  - buildSegment: the cut's earthen or rocky faces, its floor, grass hanging over the lip, and the bridge lane:
//    two planks over a ditch, stepping stones in a brook, a strip of boardwalk left standing, a stone slab over a crack.
// Collision (runner.js): falling in needs s inside (e.s + 0.32, e.s1 - 0.32); the bridge lane is |x - lane| < 0.62.

import { CFG } from '../../core/config.js';
import { laneX } from '../../core/spawner.js';
import { brookFeature } from '../world/terrain.js';
import { PAINT, tone, mixP } from './paint.js';
import { stone, tuft } from './shapes.js';
import { rand } from './mesh.js';

const HALF = CFG.pathHalf + 0.3; // the road surface runs this far out (road.js EDGE)
const own = new Set(); // gap entity ids whose brook channel props planned itself (so it draws the water too)

const smooth = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

function styleOf(e) {
  if (e.style === 'planks' || e.zone === 'lake') return 'planks';
  if (e.zone === 'ridge') return 'crack';
  if (e.style === 'brook' || e.zone === 'brook') return 'brook';
  return 'ditch';
}

const DIG = {
  ditch: { depth: 1.0, bank: 1.3, reach: 13 },
  crack: { depth: 3.2, bank: 0.7, reach: 8 },
  planks: { depth: 2.1, bank: 0.6, reach: 5.2 },
};

/** The land feature that opens the ground under a gap (or null). */
export function gapFeature(seg, e, terrain) {
  const style = styleOf(e);
  if (style === 'brook') {
    // the scenery owns brooks: if it already planned this one, leave it be
    for (const ft of terrain.features) if (ft.entity === e.id) return null;
    own.add(e.id);
    return brookFeature(seg, e, { reach: 70 });
  }
  const P = DIG[style];
  const f = {};
  const sc = (e.s + e.s1) / 2;
  seg.frame(sc, 0, f);
  const half = (e.s1 - e.s) / 2;
  const cx = f.px;
  const cz = f.pz;
  const tx = f.tx;
  const tz = f.tz;
  const nx = f.nx;
  const nz = f.nz;
  const roadY = f.py;
  const bed = roadY - P.depth;
  const reachA = half + P.bank;
  const r = Math.max(reachA, P.reach) + 2;
  return {
    kind: 'propsGap',
    segId: seg.id,
    entity: e.id,
    minX: cx - r,
    minZ: cz - r,
    maxX: cx + r,
    maxZ: cz + r,
    apply(x, z, out) {
      const dx = x - cx;
      const dz = z - cz;
      const a = Math.abs(dx * tx + dz * tz);
      const l = Math.abs(dx * nx + dz * nz);
      if (a > reachA || l > P.reach) return;
      const k = (1 - smooth(half - 0.15, reachA, a)) * (1 - smooth(P.reach * 0.55, P.reach, l));
      if (k <= 0) return;
      const y = out.y + (bed - out.y) * k;
      if (y < out.y) out.y = y;
      out.growth *= 1 - k;
      out.flowers *= 1 - Math.min(1, k * 1.5);
      out.wet = Math.max(out.wet, style === 'ditch' ? k * 0.6 : 0);
      if (k > 0.25) out.blocked = true;
    },
  };
}

/** A strip of quads across the road at s (x from -w to w), from dy0 down to dy1 (relative to the road), facing dir. */
function wall(b, seg, s, O, w, rows, paintAt, dir, jag) {
  const f = {};
  const cols = 10;
  const base = b.begin((cols + 1) * (rows + 1));
  for (let i = 0; i <= cols; i++) {
    const x = -w + (2 * w * i) / cols;
    seg.frame(s, x, f);
    const nx = -f.tx * dir;
    const nz = -f.tz * dir;
    for (let j = 0; j <= rows; j++) {
      const t = j / rows;
      const p = paintAt(t, x);
      const dy = p[2];
      const jj = jag ? jag(x, t) : 0;
      b.vert(f.px - O[0] + f.tx * jj * dir, f.py + dy - O[1], f.pz - O[2] + f.tz * jj * dir, nx, 0.15, nz, p[0], p[1]);
    }
  }
  for (let i = 0; i < cols; i++)
    for (let j = 0; j < rows; j++) {
      const a = base + i * (rows + 1) + j;
      const c = a + rows + 1;
      b.quadIdx(a, c, c + 1, a + 1);
    }
}

/** A horizontal grid over the gap at dy below the road. */
function floor(b, seg, s0, s1, O, w, dy, paint) {
  const f = {};
  const cols = 8;
  const rows = 2;
  const base = b.begin((cols + 1) * (rows + 1));
  for (let j = 0; j <= rows; j++) {
    const s = s0 + ((s1 - s0) * j) / rows;
    for (let i = 0; i <= cols; i++) {
      seg.frame(s, -w + (2 * w * i) / cols, f);
      b.vert(f.px - O[0], f.py + dy - O[1], f.pz - O[2], 0, 1, 0, paint[0], paint[1]);
    }
  }
  for (let j = 0; j < rows; j++)
    for (let i = 0; i < cols; i++) {
      const a = base + j * (cols + 1) + i;
      b.quadIdx(a, a + cols + 1, a + cols + 2, a + 1);
    }
}

/** Write the gap's dressing and its bridge into the builder (transform: none; positions are mesh-local). */
export function writeGap(b, seg, e, O, ctx, detail = 1) {
  const style = styleOf(e);
  const rnd = rand(e.id * 977 + 13);
  const f = {};
  const D = e.s1 - e.s;
  b.push().identity();
  seg.frame(e.s, 0, f);
  b.groundY = -1e4;
  const roadY = f.py;
  const earth = PAINT.earth;
  const turf = [[0.1, 0.2, 0.05], [0.03, 0.08, 0.05]];

  if (style === 'ditch' || style === 'brook') {
    const depth = style === 'ditch' ? 0.82 : 0.55;
    // the earth faces: a dark turf lip, earth, darker and wetter toward the bottom
    const paintAt = (t) => {
      const lip = t < 0.12;
      const p = lip ? turf : mixP(earth, PAINT.earthDark, smooth(0.2, 1, t));
      return [p[0], p[1], -t * depth];
    };
    const jag = (x, t) => (t < 0.05 ? 0 : Math.sin(x * 3.1 + e.id) * 0.04 * t);
    wall(b, seg, e.s1, O, HALF + 0.5, 4, paintAt, 1, jag);
    wall(b, seg, e.s, O, HALF + 0.5, 4, paintAt, -1, jag);
    if (style === 'ditch') {
      // a muddy floor with a thin trickle shining in it
      floor(b, seg, e.s, e.s1, O, HALF + 0.5, -depth + 0.01, PAINT.mud);
      const wtr = [[0.3, 0.42, 0.48], [0.1, 0.15, 0.22]];
      floor(b, seg, e.s + D * 0.36, e.s1 - D * 0.36, O, HALF + 0.5, -depth + 0.03, wtr);
    } else if (own.has(e.id)) {
      // no brook from the scenery: paint the water ourselves (a flat sky-blue run of water)
      const wtr = [[0.42, 0.6, 0.72], [0.16, 0.26, 0.38]];
      floor(b, seg, e.s - 0.2, e.s1 + 0.2, O, HALF + 0.5, -depth - 0.02, wtr);
    }
    // grass hanging over both lips, and a few stones on the banks
    const nt = Math.round(9 * detail);
    for (const [s, dir] of [[e.s1, 1], [e.s, -1]]) {
      for (let i = 0; i < nt; i++) {
        const x = -HALF - 0.3 + rnd() * (HALF * 2 + 0.6);
        if (e.bridge >= -1 && Math.abs(x - laneX(e.bridge)) < 0.75) continue;
        if (Math.abs(x) < HALF - 0.4 && rnd() < 0.55) continue;
        seg.frame(s + dir * 0.06, x, f);
        b.push().at(f.px - O[0], f.py - O[1] - 0.02, f.pz - O[2], f.yaw + (dir < 0 ? Math.PI : 0));
        tuft(b, 0.22 + rnd() * 0.2, e.id * 7 + i, { blades: 4, paint: PAINT.leafLight });
        b.pop();
      }
    }
    if (style === 'brook') {
      for (let i = 0; i < 5; i++) {
        const side = i % 2 ? e.s1 + 0.15 : e.s - 0.15;
        const x = (rnd() < 0.5 ? -1 : 1) * (HALF + 0.2 + rnd() * 0.9);
        seg.frame(side, x, f);
        b.push().at(f.px - O[0], f.py - O[1] - 0.12, f.pz - O[2], rnd() * 6.28);
        stone(b, 0.22 + rnd() * 0.18, e.id + i * 13, { detail: 1 });
        b.pop();
      }
    }
  } else if (style === 'crack') {
    // a crack in the rock: grey faces falling away into the dark
    const depth = 2.8;
    const paintAt = (t) => {
      const p = mixP(PAINT.rockFace, PAINT.void, smooth(0.05, 0.85, t));
      return [p[0], p[1], -t * depth];
    };
    const jag = (x, t) => Math.sin(x * 2.3 + e.id * 1.7) * 0.12 * (0.3 + t) + Math.sin(x * 7.1 + e.id) * 0.05;
    wall(b, seg, e.s1, O, HALF + 0.4, 5, paintAt, 1, jag);
    wall(b, seg, e.s, O, HALF + 0.4, 5, paintAt, -1, jag);
    floor(b, seg, e.s - 0.3, e.s1 + 0.3, O, HALF + 0.4, -depth, PAINT.void);
    // broken rock at the lips
    for (const [s, dir] of [[e.s1, 1], [e.s, -1]]) {
      for (let i = 0; i < Math.round(7 * detail); i++) {
        const x = -HALF + rnd() * HALF * 2;
        if (e.bridge >= -1 && Math.abs(x - laneX(e.bridge)) < 0.8) continue;
        seg.frame(s + dir * 0.12, x, f);
        b.push().at(f.px - O[0], f.py - O[1] - 0.1, f.pz - O[2], rnd() * 6.28);
        stone(b, 0.12 + rnd() * 0.12, e.id * 3 + i, { detail: 1, paint: PAINT.stoneDark, lichen: 0.2 });
        b.pop();
      }
    }
  } else {
    // missing planks in the boardwalk: the two beams carry on underneath, the cut ends are splintered
    const beamPaint = tone(PAINT.woodGrey, 0.72);
    b.use(beamPaint);
    for (const bx of [-HALF + 0.45, HALF - 0.45]) {
      seg.frame((e.s + e.s1) / 2, bx, f);
      b.push().at(f.px - O[0], f.py - O[1] - 0.32, f.pz - O[2], f.yaw);
      b.box(0.16, 0.2, D + 1.2);
      b.pop();
      for (const s of [e.s - 0.25, e.s1 + 0.25]) {
        seg.frame(s, bx, f);
        b.push().at(f.px - O[0], f.py - O[1] - 2.4, f.pz - O[2], f.yaw);
        b.cyl(0.11, 0.1, 2.38, 7, { caps: PAINT.woodGrey });
        b.pop();
      }
    }
    // the planks' cut edges, and a few broken stubs sticking out
    b.use(PAINT.woodGrey);
    for (const [s, dir] of [[e.s, 1], [e.s1, -1]]) {
      for (let k = 0; k < 6; k++) {
        const x = -HALF + 0.3 + (k + rnd() * 0.6) * ((HALF * 2 - 0.6) / 6);
        if (e.bridge >= -1 && Math.abs(x - laneX(e.bridge)) < 0.8) continue;
        const len = 0.06 + rnd() * 0.22;
        seg.frame(s + dir * len * 0.5, x, f);
        b.push().at(f.px - O[0], f.py - O[1] - 0.04, f.pz - O[2], f.yaw + (rnd() - 0.5) * 0.15);
        b.box(0.34 + rnd() * 0.2, 0.06, len);
        b.pop();
      }
    }
  }

  // ---- the bridge lane
  if (e.bridge >= -1) {
    const lx = laneX(e.bridge);
    if (style === 'ditch') {
      // two planks laid side by side over the ditch, bowing a little
      for (const off of [-0.29, 0.29]) {
        const wood = tone(PAINT.woodLight, 0.92 + rnd() * 0.16);
        b.use(wood);
        const n = 4;
        const len = D + 0.9;
        for (let k = 0; k < n; k++) {
          const t0 = k / n;
          const t1 = (k + 1) / n;
          const sm = e.s - 0.45 + len * (t0 + t1) / 2;
          const sag = -0.05 * Math.sin(((t0 + t1) / 2) * Math.PI);
          seg.frame(sm, lx + off, f);
          b.push().at(f.px - O[0], f.py - O[1] + 0.025 + sag, f.pz - O[2], f.yaw);
          b.box(0.54, 0.07, len / n + 0.01);
          b.pop();
        }
      }
    } else if (style === 'brook') {
      // stepping stones, flat-topped, just under the road's level
      const n = Math.max(2, Math.round(D / 0.8));
      for (let k = 0; k < n; k++) {
        const s = e.s + ((k + 0.5) / n) * D;
        seg.frame(s, lx + (rnd() - 0.5) * 0.12, f);
        b.push().at(f.px - O[0], f.py - O[1] - 0.75, f.pz - O[2], rnd() * 6.28);
        b.push().s(1, 1.6, 1);
        stone(b, 0.5, e.id * 5 + k, { squash: 0.55, cuts: 2, paint: PAINT.stoneLight, lichen: 0.35 });
        b.pop();
        b.pop();
      }
    } else if (style === 'crack') {
      // a slab of stone laid across
      seg.frame((e.s + e.s1) / 2, lx, f);
      b.use(PAINT.stoneLight);
      b.push().at(f.px - O[0], f.py - O[1] - 0.2, f.pz - O[2], f.yaw + (rnd() - 0.5) * 0.06);
      b.box(1.28, 0.24, D + 1.1, { py: PAINT.stoneLight, pz: PAINT.stone, nz: PAINT.stone });
      b.pop();
    } else {
      // a strip of the boardwalk left standing: cross planks on a centre beam
      const n = Math.max(3, Math.round(D / 0.42));
      for (let k = 0; k < n; k++) {
        const s = e.s + ((k + 0.5) / n) * D;
        seg.frame(s, lx, f);
        b.use(tone(PAINT.woodGrey, 0.94 + rnd() * 0.14));
        b.push().at(f.px - O[0], f.py - O[1] - 0.045, f.pz - O[2], f.yaw);
        b.box(1.3, 0.065, D / n - 0.05);
        b.pop();
      }
      seg.frame((e.s + e.s1) / 2, lx, f);
      b.use(tone(PAINT.woodGrey, 0.7));
      b.push().at(f.px - O[0], f.py - O[1] - 0.26, f.pz - O[2], f.yaw);
      b.box(0.18, 0.2, D + 0.8);
      b.pop();
    }
  }
  b.pop();
  void roadY;
}
