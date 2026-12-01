// Signposts and junction ends.
//  - At every junction (entity kind 'sign', at s = L + junctionHalf + 1.2, straight ahead across the square): a wooden
//    fingerpost. At a fork two arms point left and right with the places' names painted on them (ZONES[id].name, from
//    one small canvas atlas); at a left/right turn one arm points the way, with the name of the place it leads to.
//  - The side(s) of the junction where no road goes on get a dead end in the manner of the place: a hedge with a
//    stile, a dry-stone wall, a post-and-rail fence with bushes, a brook bank with reeds, a boardwalk railing.
//    Clearly not a way through.
//  - planSegment: a land feature levels and claims the ground those stand on (nothing else grows or stands there).

import { CFG } from '../../core/config.js';
import { ZONES, ZONE_IDS } from '../../core/zones.js';
import { PAINT, ZONE_COLOR, tone } from './paint.js';
import { rand } from './mesh.js';
import { stone, bush, tuft } from './shapes.js';

const TAU = Math.PI * 2;
const JH = CFG.junctionHalf;
// the dead ends, in junction coordinates (ds along the road from the junction centre, lat to its right)
const FAR = { ds0: JH + 2.0, ds1: JH + 3.2, lat: JH + 3.6 }; // straight ahead, behind the signpost
const SIDE = { lat0: JH + 1.5, lat1: JH + 2.7, ds0: -JH - 3.5, ds1: JH + 3.2 }; // the side that does not go on
const SIGN_DS = JH + 1.2;

const smooth = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

// ---------------------------------------------------------------------------------------------------- atlas

const CELL_W = 256;
const CELL_H = 128;
const COLS = 2;

/** The place names, painted once into a canvas (ink in the alpha channel; the shader mixes the paint). */
export function createSignAtlas(ctx) {
  const THREE = ctx.THREE;
  const rows = Math.ceil(ZONE_IDS.length / COLS);
  const W = CELL_W * COLS;
  const H = 512; // power of two (mipmaps); rows * CELL_H <= H
  const canvas = ctx.platform.createCanvas(W, H);
  const g = canvas.getContext('2d');
  g.clearRect(0, 0, W, H);
  g.fillStyle = '#ffffff';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  const font = '"KaiTi","STKaiti","Kaiti SC","BiauKai","Noto Serif SC","Source Han Serif SC","Songti SC","SimSun",serif';
  const cells = {};
  ZONE_IDS.forEach((id, i) => {
    const cx = (i % COLS) * CELL_W;
    const cy = Math.floor(i / COLS) * CELL_H;
    const name = ZONES[id].name;
    // two characters, spaced like a hand-painted board
    let size = 92;
    g.font = `700 ${size}px ${font}`;
    const spaced = name.split('').join(' ');
    let w = g.measureText(spaced).width;
    if (w > CELL_W * 0.86) {
      size = Math.floor((size * CELL_W * 0.86) / w);
      g.font = `700 ${size}px ${font}`;
      w = g.measureText(spaced).width;
    }
    g.fillText(spaced, cx + CELL_W / 2, cy + CELL_H / 2 + 4);
    // the uv rect of the cell (flipY: v = 1 at the canvas top)
    cells[id] = [cx / W, 1 - (cy + CELL_H) / H, (cx + CELL_W) / W, 1 - cy / H];
  });
  void rows;
  const texture = new THREE.CanvasTexture(canvas);
  texture.generateMipmaps = true;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  return { texture, cells, canvas };
}

// ---------------------------------------------------------------------------------------------------- the land

/** Land features under the dead ends and the signpost: levelled to the road, claimed (no trees, no houses). */
export function junctionFeatures(seg, ents) {
  const sign = ents && ents.find((e) => e.kind === 'sign');
  if (!sign) return [];
  const f = {};
  seg.frame(seg.L, 0, f);
  const cx = f.px;
  const cz = f.pz;
  const roadY = f.py;
  const tx = f.tx;
  const tz = f.tz;
  const nx = f.nx;
  const nz = f.nz;
  const rects = [[SIGN_DS - 0.8, FAR.ds1 + 0.4, -FAR.lat - 0.6, FAR.lat + 0.6]];
  if (seg.endType === 'L') rects.push([SIDE.ds0, SIDE.ds1, SIDE.lat0 - 0.3, SIDE.lat1 + 0.6]);
  if (seg.endType === 'R') rects.push([SIDE.ds0, SIDE.ds1, -SIDE.lat1 - 0.6, -SIDE.lat0 + 0.3]);
  const pad = 2.5;
  let minX = Infinity;
  let minZ = Infinity;
  let maxX = -Infinity;
  let maxZ = -Infinity;
  for (const r of rects)
    for (const ds of [r[0] - pad, r[1] + pad])
      for (const lat of [r[2] - pad, r[3] + pad]) {
        const x = cx + tx * ds + nx * lat;
        const z = cz + tz * ds + nz * lat;
        minX = Math.min(minX, x);
        maxX = Math.max(maxX, x);
        minZ = Math.min(minZ, z);
        maxZ = Math.max(maxZ, z);
      }
  return [
    {
      kind: 'propsJunction',
      segId: seg.id,
      minX,
      minZ,
      maxX,
      maxZ,
      apply(x, z, out) {
        const dx = x - cx;
        const dz = z - cz;
        const ds = dx * tx + dz * tz;
        const lat = dx * nx + dz * nz;
        let k = 0;
        for (const r of rects) {
          const a = Math.min(ds - r[0], r[1] - ds);
          const b = Math.min(lat - r[2], r[3] - lat);
          const m = Math.min(a, b);
          k = Math.max(k, smooth(-pad, 0, m));
        }
        if (k <= 0) return;
        out.y += (roadY - 0.02 - out.y) * k;
        if (k > 0.6) out.blocked = true;
        out.flowers *= 1 - k;
        out.growth *= 1 - 0.55 * k;
      },
    },
  ];
}

// ---------------------------------------------------------------------------------------------------- the signpost

/** One arm of the fingerpost: a board pointing dir (-1 left, +1 right) at height y, with a name (or none). */
function arm(b, dir, y, len, zoneId, atlas, tipPaint, rnd) {
  const h = 0.44;
  const th = 0.06;
  const tip = 0.32;
  const x0 = dir > 0 ? 0.06 : -0.06 - len;
  const x1 = x0 + len;
  b.push().t(0, y, 0.09).rz(dir * (rnd() - 0.5) * 0.04);
  // the board, with the name painted on its face
  const cell = zoneId ? atlas.cells[zoneId] : null;
  if (cell) {
    // a little margin so the letters sit inside the board
    b.uv = (x, yy) => [cell[0] + ((x - x0) / (x1 - x0)) * (cell[2] - cell[0]), cell[1] + ((yy + h / 2) / h) * (cell[3] - cell[1])];
  }
  b.use(PAINT.board);
  b.prism([[x0, -h / 2], [x1, -h / 2], [x1, h / 2], [x0, h / 2]], th, { front: PAINT.board });
  b.uv = null;
  // a painted frame line round the board's face
  b.use(tone(PAINT.woodDark, 1.1));
  for (const yy of [-h / 2 + 0.03, h / 2 - 0.03]) {
    b.push().t((x0 + x1) / 2, yy - 0.012, th / 2 + 0.004);
    b.box(len - 0.06, 0.024, 0.008);
    b.pop();
  }
  // the pointed end, painted in the colour of the place it points to
  const xe = dir > 0 ? x1 : x0;
  const pts = dir > 0 ? [[xe - 0.002, -h / 2], [xe + tip, 0], [xe - 0.002, h / 2]] : [[xe + 0.002, h / 2], [xe - tip, 0], [xe + 0.002, -h / 2]];
  b.use(tipPaint);
  b.prism(pts, th, { front: tipPaint });
  // the inner end, a little chamfer, and a peg through the post
  b.use(PAINT.woodDark);
  b.push().t(0, -0.03, -0.06).rx(Math.PI / 2);
  b.cyl(0.03, 0.03, 0.12, 6, { caps: PAINT.woodDark });
  b.pop();
  b.pop();
}

/** The fingerpost. Transform: its foot on the ground, +Z toward the approaching runner. */
function fingerpost(b, seg, e, atlas, rnd) {
  const H = 2.75;
  // the post, squared timber, weathered, with a little pitched cap
  b.use(PAINT.wood);
  b.push().rz((rnd() - 0.5) * 0.03);
  b.box(0.15, H, 0.15, { py: PAINT.woodDark, pz: tone(PAINT.wood, 1.08) });
  b.use(PAINT.woodDark);
  b.push().t(0, H, 0);
  b.cyl(0.14, 0.0, 0.14, 4, { flat: true, phase: Math.PI / 4, caps: PAINT.woodDark });
  b.pop();
  if (seg.endType === 'T' && e.labels) {
    const L = e.labels.left;
    const R = e.labels.right;
    arm(b, -1, 2.18, 1.5, L, atlas, (ZONE_COLOR[L] || ZONE_COLOR.meadow), rnd);
    arm(b, 1, 1.66, 1.5, R, atlas, (ZONE_COLOR[R] || ZONE_COLOR.meadow), rnd);
  } else {
    const dir = seg.endType === 'L' ? -1 : 1;
    const child = seg.children && seg.children[dir];
    const to = child && child.zone !== seg.zone ? child.zone : null;
    arm(b, dir, 2.0, 1.5, to, atlas, ZONE_COLOR[to || seg.zone] || ZONE_COLOR.meadow, rnd);
    // a second, smaller arrow below, so the way reads from far off even without a name
    b.push().t(0, -0.5, 0);
    arm(b, dir, 2.0, 0.9, null, atlas, tone(ZONE_COLOR[to || seg.zone] || ZONE_COLOR.meadow, 0.95), rnd);
    b.pop();
  }
  b.pop();
  // stones round its foot and grass
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * TAU + rnd();
    b.push().t(Math.cos(a) * 0.2, 0, Math.sin(a) * 0.2);
    stone(b, 0.1 + rnd() * 0.05, (e.id * 7 + i) & 0xffff, { detail: 0, lichen: 0.4 });
    b.pop();
  }
  b.push().t(0.12, 0, 0.14);
  tuft(b, 0.3, e.id, { blades: 6, paint: PAINT.leafLight, sway: 0.5 });
  b.pop();
}

/** Write the signpost for sign entity e. Positions are mesh-local (minus O). */
export function writeSign(b, seg, e, O, atlas, ctx) {
  const f = {};
  seg.frame(e.s, e.x, f);
  const rnd = rand(e.id * 131 + 5);
  const gy = ctx.terrain.heightAt(f.px, f.pz);
  b.push();
  b.at(f.px - O[0], Math.min(gy, f.py) - O[1] - 0.04, f.pz - O[2], f.yaw + (rnd() - 0.5) * 0.06);
  b.groundY = Math.min(gy, f.py);
  fingerpost(b, seg, e, atlas, rnd);
  b.pop();
}

// ---------------------------------------------------------------------------------------------------- dead ends

/** A hedge: a row of clipped bushes, dark and dense, ~1.55 m. */
function hedgeRun(b, len, rnd, seed, opts = {}) {
  const n = Math.max(2, Math.round(len / 0.9));
  const step = len / n;
  for (let i = 0; i < n; i++) {
    const x = -len / 2 + step * (i + 0.5);
    b.push().t(x, 0, (rnd() - 0.5) * 0.15);
    b.push().s(1.1, (opts.h ?? 1.55) / 1.25, 0.9);
    bush(b, 0.72, seed + i * 17, { paint: opts.paint || PAINT.hedge, lobes: 3, detail: 1, squash: 0.95, flowers: opts.flowers, flowerCount: opts.flowers ? 5 : 0 });
    b.pop();
    b.pop();
  }
}

/** A wooden stile in a hedge: two steps and a post either side (meadow). */
function stile(b, rnd) {
  b.use(PAINT.woodLight);
  for (const sx of [-0.45, 0.45]) {
    b.push().t(sx, 0, 0.5);
    b.box(0.1, 1.15, 0.1, { py: PAINT.woodDark });
    b.pop();
  }
  b.use(PAINT.woodGrey);
  b.push().t(0, 0.38, 0.62);
  b.box(0.9, 0.06, 0.24);
  b.pop();
  b.push().t(0, 0.78, 0.5);
  b.box(1.0, 0.07, 0.1);
  b.pop();
  void rnd;
}

/** A dry-stone wall, ~1.25 m, with cap stones on edge. */
function wallRun(b, len, rnd, seed, opts = {}) {
  const h = opts.h ?? 1.25;
  const courses = 4;
  const pal = opts.paints || [PAINT.stone, PAINT.stoneLight, PAINT.stoneWarm];
  let y = 0;
  const ch = (h - 0.15) / courses;
  for (let c = 0; c < courses; c++) {
    let x = -len / 2 + rnd() * 0.15;
    while (x < len / 2 - 0.05) {
      const w = Math.min(len / 2 - x, 0.38 + rnd() * 0.32);
      b.push().t(x + w / 2, y, (rnd() - 0.5) * 0.04).ry((rnd() - 0.5) * 0.2);
      b.push().s(w / 0.5, (ch * 1.08) / (0.5 * 0.55 * 0.94), 0.62 / 0.5);
      stone(b, 0.25, (seed + c * 31 + Math.floor(x * 13)) & 0xffff, { paint: pal[Math.floor(rnd() * pal.length)], squash: 0.55, cuts: 2, detail: 0, lichen: 0.6 });
      b.pop();
      b.pop();
      x += w * 0.95;
    }
    y += ch * 0.98;
  }
  b.use(PAINT.stoneDark);
  let x = -len / 2 + 0.06;
  while (x < len / 2 - 0.06) {
    const w = 0.13 + rnd() * 0.06;
    b.push().t(x, y - 0.02, 0).rz((rnd() - 0.5) * 0.3);
    b.box(w, h - y + 0.04, 0.44, { py: PAINT.stoneLight });
    b.pop();
    x += w + 0.025;
  }
}

/** A post-and-rail fence with bushes along it. */
function fenceRun(b, len, rnd, seed, opts = {}) {
  const n = Math.max(2, Math.round(len / 1.8));
  const step = len / n;
  const wood = opts.wood || PAINT.woodGrey;
  b.use(wood);
  for (let i = 0; i <= n; i++) {
    b.push().t(-len / 2 + i * step, 0, 0).rz((rnd() - 0.5) * 0.05);
    b.box(0.12, 1.3, 0.12, { py: PAINT.woodDark });
    b.pop();
  }
  for (const y of [0.45, 0.85, 1.2]) {
    b.push().t(0, y, 0.08);
    b.box(len, 0.09, 0.05);
    b.pop();
  }
  // bushes in front of it, not too tidy
  const nb = Math.round(len / 1.5);
  for (let i = 0; i < nb; i++) {
    b.push().t(-len / 2 + (i + 0.3 + rnd() * 0.4) * (len / nb), 0, 0.45 + rnd() * 0.25);
    bush(b, 0.45 + rnd() * 0.22, seed + i * 7, { paint: opts.bush || PAINT.leaf, lobes: 3, detail: 1, flowers: opts.flowers, flowerCount: opts.flowers ? 6 : 0 });
    b.pop();
  }
}

/** A brook bank: big stones, dense tall reeds and a low rail on stakes. */
function bankRun(b, len, rnd, seed) {
  let x = -len / 2;
  let i = 0;
  while (x < len / 2) {
    const r = 0.35 + rnd() * 0.3;
    b.push().t(x + r, -0.05, (rnd() - 0.5) * 0.4).ry(rnd() * TAU);
    stone(b, r, (seed + i * 11) & 0xffff, { detail: 1, paint: i % 2 ? PAINT.stone : PAINT.stoneLight, lichen: 0.9 });
    b.pop();
    x += r * 1.7;
    i++;
  }
  const nr = Math.round(len * 2.2);
  for (let k = 0; k < nr; k++) {
    b.push().t(-len / 2 + rnd() * len, 0, -0.35 - rnd() * 0.5);
    tuft(b, 1.2 + rnd() * 0.5, seed + k * 3, { blades: 6, paint: k % 3 ? PAINT.reed : PAINT.willow, sway: 1 });
    b.pop();
  }
  // bulrush heads
  b.use(PAINT.earthDark);
  for (let k = 0; k < Math.round(len); k++) {
    b.push().t(-len / 2 + rnd() * len, 1.25 + rnd() * 0.3, -0.5 - rnd() * 0.3);
    b.cyl(0.035, 0.035, 0.18, 5, { caps: PAINT.earthDark });
    b.pop();
  }
  b.use(PAINT.woodGrey);
  const n = Math.max(2, Math.round(len / 2));
  for (let k = 0; k <= n; k++) {
    b.push().t(-len / 2 + (k * len) / n, 0, 0.35);
    b.box(0.1, 1.05, 0.1);
    b.pop();
  }
  b.push().t(0, 0.95, 0.35);
  b.box(len, 0.08, 0.06);
  b.pop();
}

/** A boardwalk railing with a life ring and reeds beyond (lake). */
function railRun(b, len, rnd, seed) {
  b.use(PAINT.woodGrey);
  const n = Math.max(2, Math.round(len / 1.4));
  for (let k = 0; k <= n; k++) {
    b.push().t(-len / 2 + (k * len) / n, -0.6, 0);
    b.cyl(0.08, 0.08, 1.85, 7, { caps: PAINT.cutWood, bottom: false });
    b.pop();
  }
  for (const y of [0.6, 1.15]) {
    b.push().t(0, y, 0.07);
    b.box(len, 0.1, 0.06, { py: tone(PAINT.woodGrey, 1.1) });
    b.pop();
  }
  // diagonal braces
  for (let k = 0; k < n; k++) {
    const xa = -len / 2 + (k * len) / n;
    const xb = xa + len / n;
    b.tube([[xa, 0.62, 0.1], [xb, 1.13, 0.1]], 0.035, 4);
  }
  b.use(PAINT.paintWhite);
  b.push().t(0, 0.88, 0.14).rx(Math.PI / 2);
  b.torus(0.24, 0.07, 14, 5);
  b.pop();
  b.use(PAINT.paintRed);
  for (let q = 0; q < 4; q++) {
    b.push().t(0, 0.88, 0.14).rx(Math.PI / 2).ry((q * TAU) / 4);
    b.torus(0.24, 0.074, 3, 5, 0.35);
    b.pop();
  }
  const nr = Math.round(len * 1.5);
  for (let k = 0; k < nr; k++) {
    b.push().t(-len / 2 + rnd() * len, -0.3, -0.5 - rnd() * 0.8);
    tuft(b, 1.3 + rnd() * 0.4, seed + k, { blades: 6, paint: PAINT.reed, sway: 1 });
    b.pop();
  }
}

const ENDS = {
  meadow: (b, len, rnd, seed, mid) => {
    hedgeRun(b, len, rnd, seed, { flowers: [PAINT.roseWhite, PAINT.blossom] });
    if (mid) stile(b, rnd);
  },
  woods: (b, len, rnd, seed) => {
    hedgeRun(b, len, rnd, seed, { paint: PAINT.leafDark, h: 1.75 });
  },
  orchard: (b, len, rnd, seed) => fenceRun(b, len, rnd, seed, { wood: PAINT.woodGrey, bush: PAINT.leaf, flowers: [PAINT.blossom] }),
  wheat: (b, len, rnd, seed) => fenceRun(b, len, rnd, seed, { wood: PAINT.wood, bush: PAINT.leafLight, flowers: [PAINT.flowerRed, PAINT.flowerBlue] }),
  village: (b, len, rnd, seed) => wallRun(b, len, rnd, seed, { paints: [PAINT.stoneWarm, PAINT.stoneLight, PAINT.plaster] }),
  ridge: (b, len, rnd, seed) => wallRun(b, len, rnd, seed, { h: 1.3 }),
  brook: (b, len, rnd, seed) => bankRun(b, len, rnd, seed),
  lake: (b, len, rnd, seed) => railRun(b, len, rnd, seed),
};

/**
 * The dead end(s) of a junction: straight ahead always (beyond the signpost), and the side that does not go on at
 * a left or right turn. Written in pieces of ~3 m so each sits on the land under it.
 */
export function writeDeadEnd(b, seg, O, ctx, detail = 1) {
  const zone = ENDS[seg.zone] ? seg.zone : 'meadow';
  const write = ENDS[zone];
  const rnd = rand(seg.id * 7919 + 3);
  const f = {};
  seg.frame(seg.L, 0, f);
  const C = [f.px, f.py, f.pz];
  const t = [f.tx, f.tz];
  const n = [f.nx, f.nz];
  const runs = [];
  // straight ahead: across the far side; +Z faces back toward the junction
  runs.push({ ds: (FAR.ds0 + FAR.ds1) / 2, lat: 0, ux: n[0], uz: n[1], len: FAR.lat * 2, fx: -t[0], fz: -t[1] });
  if (seg.endType !== 'T') {
    const side = seg.endType === 'L' ? 1 : -1; // the closed side
    const lat = side * (SIDE.lat0 + SIDE.lat1) / 2;
    runs.push({ ds: (SIDE.ds0 + SIDE.ds1) / 2 - 0.6, lat, ux: t[0], uz: t[1], len: SIDE.ds1 - SIDE.ds0 - 1.2, fx: -side * n[0], fz: -side * n[1] });
  }
  for (let r = 0; r < runs.length; r++) {
    const R = runs[r];
    const pieces = Math.max(1, Math.round(R.len / 3.2));
    const pl = R.len / pieces;
    const yaw = Math.atan2(R.fx, R.fz);
    for (let i = 0; i < pieces; i++) {
      const u = -R.len / 2 + pl * (i + 0.5);
      const x = C[0] + t[0] * R.ds + n[0] * R.lat + R.ux * u;
      const z = C[2] + t[1] * R.ds + n[1] * R.lat + R.uz * u;
      const gy = Math.min(ctx.terrain.heightAt(x, z), C[1]);
      b.push();
      b.at(x - O[0], gy - O[1] - 0.03, z - O[2], yaw);
      b.groundY = gy;
      write(b, pl + 0.15, rnd, (seg.id * 31 + r * 7 + i * 13) & 0xffff, r === 0 && i === Math.floor(pieces / 2) && pieces % 2 === 1, detail);
      b.pop();
    }
  }
}
