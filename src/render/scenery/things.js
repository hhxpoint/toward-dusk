// The small things that make a roadside a place: fences, dry-stone walls, sheep, windmills, a water wheel, a
// footbridge, scarecrows and stooks, ladders and baskets, stumps and woodpiles, a jetty and rowing boats, cairns and
// a shrine, a ring of standing stones, a great old tree with a swing, a fountain, laundry, a cat asleep on a wall.
// Everything is written in world coordinates (b.identity()) or in a local frame placed with b.place(); heights come
// from the terrain at build time (the final land, pads and channels included).

import { K, rng } from './geom.js';
import { C, FLOWERS, LAUNDRY, shadeBy, mixC } from './palette.js';

const TAU = Math.PI * 2;

// ------------------------------------------------------------------------------------------------ fences & walls
/** A post-and-rail fence along a polyline of world points [[x, z], ...]; heights from `hAt(x, z)`. */
export function fence(b, pts, hAt, seed, o = {}) {
  const r = rng(Math.floor(seed * 1e6) + 1);
  const wood = o.paint || (r() < 0.5 ? C.woodGrey : C.wood);
  const step = o.step || 2.4;
  const H = o.h || 1.1;
  const posts = [];
  for (let i = 0; i + 1 < pts.length; i++) {
    const [ax, az] = pts[i];
    const [bx, bz] = pts[i + 1];
    const len = Math.hypot(bx - ax, bz - az);
    const n = Math.max(1, Math.round(len / step));
    for (let k = i === 0 ? 0 : 1; k <= n; k++) {
      const t = k / n;
      posts.push([ax + (bx - ax) * t, az + (bz - az) * t]);
    }
  }
  b.identity().still();
  const tops = [];
  for (const [x, z] of posts) {
    const y = hAt(x, z);
    const lean = (r() - 0.5) * 0.08;
    const h = H + (r() - 0.5) * 0.12;
    b.seedOf(r()).ground(y).paint(wood, K.TIMBER, 0);
    b.beam(x, y - 0.3, z, x + lean, y + h, z + lean * 0.5, 0.12, 0.12, true);
    tops.push([x, y, z]);
  }
  // two rails (three on a high fence), a little sag
  const rails = o.rails || 2;
  b.paint(shadeBy(wood, 1.06), K.TIMBER, 0).ground(-1e4);
  for (let i = 0; i + 1 < tops.length; i++) {
    const [ax, ay, az] = tops[i];
    const [bx, by, bz] = tops[i + 1];
    if (Math.hypot(bx - ax, bz - az) > step * 1.6) continue;
    for (let k = 0; k < rails; k++) {
      const hh = H * (0.42 + (0.48 * (k + 1)) / rails);
      b.beam(ax, ay + hh, az, bx, by + hh - 0.03, bz, 0.07, 0.11, false);
    }
  }
}

/** A dry-stone wall along a polyline, following the ground: rough coursed stone, a row of coping stones on top. */
export function dryWall(b, pts, hAt, seed, o = {}) {
  const r = rng(Math.floor(seed * 1e6) + 2);
  const H = o.h || 1.0;
  const w0 = 0.62;
  const w1 = 0.38;
  const paint = o.paint || C.stone;
  b.identity().still().seedOf(seed);
  // sample the line every ~1 m
  const line = [];
  for (let i = 0; i + 1 < pts.length; i++) {
    const [ax, az] = pts[i];
    const [bx, bz] = pts[i + 1];
    const len = Math.hypot(bx - ax, bz - az);
    const n = Math.max(1, Math.round(len / 1.0));
    for (let k = i === 0 ? 0 : 1; k <= n; k++) {
      const t = k / n;
      line.push([ax + (bx - ax) * t, az + (bz - az) * t]);
    }
  }
  let arc = 0;
  const rows = [];
  for (let i = 0; i < line.length; i++) {
    const [x, z] = line[i];
    const p = line[Math.max(0, i - 1)];
    const q = line[Math.min(line.length - 1, i + 1)];
    let tx = q[0] - p[0];
    let tz = q[1] - p[1];
    const tl = Math.hypot(tx, tz) || 1;
    tx /= tl;
    tz /= tl;
    if (i > 0) arc += Math.hypot(x - line[i - 1][0], z - line[i - 1][1]);
    const h = H * (0.92 + 0.16 * Math.sin(arc * 0.7 + seed * 9)) + (r() - 0.5) * 0.05;
    rows.push({ x, z, y: hAt(x, z), nx: -tz, nz: tx, arc, h });
  }
  b.paint(paint, K.DRYSTONE, 0).ground(-1e4);
  // the two faces and the top as one strip each: battered sides, narrower at the top
  const faces = [
    [-1, w0 / 2, w1 / 2],
    [1, w0 / 2, w1 / 2],
  ];
  for (const [side, bw, tw] of faces) {
    for (let i = 0; i + 1 < rows.length; i++) {
      const A = rows[i];
      const B = rows[i + 1];
      const P = [
        [A.x + A.nx * bw * side, A.y - 0.3, A.z + A.nz * bw * side],
        [B.x + B.nx * bw * side, B.y - 0.3, B.z + B.nz * bw * side],
        [B.x + B.nx * tw * side, B.y + B.h, B.z + B.nz * tw * side],
        [A.x + A.nx * tw * side, A.y + A.h, A.z + A.nz * tw * side],
      ];
      const U = [
        [0, A.arc, -0.3],
        [0, B.arc, -0.3],
        [0.86, B.arc, B.h],
        [0.86, A.arc, A.h],
      ];
      if (side < 0) b.face(P, U);
      else b.face([P[1], P[0], P[3], P[2]], [U[1], U[0], U[3], U[2]]);
    }
  }
  // coping: a row of stones set on edge along the top
  b.paint(shadeBy(paint, 1.05), K.STONE, 0);
  for (let i = 0; i < rows.length; i++) {
    const A = rows[i];
    if (i % 1 !== 0) continue;
    const yaw = Math.atan2(A.nz, -A.nx);
    b.push();
    b.place(A.x, A.y + A.h - 0.02, A.z, yaw);
    b.seedOf(r());
    const sx = 0.45 + r() * 0.12;
    b.blob(0, 0.08, 0, 0.12, 0.16 + r() * 0.05, sx * 0.55, 0);
    b.pop();
  }
  b.identity();
}

/** A limewashed courtyard wall between two points, with a tiled coping and maybe a gate in it. */
export function yardWall(b, ax, az, bx, bz, y, h, o) {
  const len = Math.hypot(bx - ax, bz - az);
  const yaw = Math.atan2(bx - ax, bz - az) - Math.PI / 2;
  b.place((ax + bx) / 2, y, (az + bz) / 2, yaw).still().ground(-1e4).seedOf(o.seed);
  const t = 0.4;
  const gate = o.gate ? Math.min(1.3, len * 0.4) : 0;
  const segs = gate ? [[-len / 2, o.gateAt - gate / 2], [o.gateAt + gate / 2, len / 2]] : [[-len / 2, len / 2]];
  for (const [x0, x1] of segs) {
    if (x1 - x0 < 0.1) continue;
    b.paint(o.wall, K.WALL, Math.min(1, (x1 - x0) / 2 / 25.5));
    b.box(x0, -1.2, -t / 2, x1, h, t / 2, 4 | 8);
    b.paint(o.roof, K.ROOF, 0);
    // a little tiled coping, pitched both ways
    b.face([[x0 - 0.05, h, t / 2 + 0.1], [x1 + 0.05, h, t / 2 + 0.1], [x1 + 0.05, h + 0.16, 0], [x0 - 0.05, h + 0.16, 0]], [[0, x0, 0], [0, x1, 0], [1, x1, 0.3], [1, x0, 0.3]]);
    b.face([[x1 + 0.05, h, -t / 2 - 0.1], [x0 - 0.05, h, -t / 2 - 0.1], [x0 - 0.05, h + 0.16, 0], [x1 + 0.05, h + 0.16, 0]], [[0, -x1, 0], [0, -x0, 0], [1, -x0, 0.3], [1, -x1, 0.3]]);
  }
  if (gate) {
    // a wooden gate standing a little open
    b.paint(o.gatePaint || C.wood, K.WOOD, 1);
    b.push().translate(o.gateAt - gate / 2, 0, 0).rotY(0.35);
    b.box(0, 0.05, -0.03, gate, h - 0.25, 0.03, 0);
    b.pop();
  }
  return { top: h + 0.16, yaw, len };
}

// ------------------------------------------------------------------------------------------------ animals
/** A sheep (or a lamb): woolly body, dark face, ears, legs; grazing (its head goes down and comes up). */
export function sheep(b, x, y, z, yaw, seed, o = {}) {
  const r = rng(Math.floor(seed * 1e6) + 4);
  const k = o.scale || 1;
  const wool = o.wool || (r() < 0.12 ? C.woolGrey : C.wool);
  const face = r() < 0.7 ? C.face : C.faceLight;
  b.place(x, y, z, yaw).seedOf(seed).ground(y).still();
  b.scale(k);
  // legs
  b.paint(face, K.PLAIN, 0);
  for (const [lx, lz] of [[0.2, 0.42], [-0.2, 0.42], [0.2, -0.38], [-0.2, -0.38]]) b.cyl(lx, -0.02, lz, 0.055, 0.05, 0.5, 5, 0);
  // the body: a round fleece with lumps on top
  b.paint(wool, K.WOOL, 0).ground(-1e4);
  const lump = (px, py, pz) => 1 + 0.06 * Math.sin(px * 7 + seed * 20) * Math.sin(pz * 5 + py * 6);
  b.blob(0, 0.78, 0, 0.44, 0.38, 0.66, 1, lump);
  b.blob(0.06, 1.0, 0.18, 0.28, 0.2, 0.32, 0);
  b.blob(-0.08, 1.0, -0.2, 0.3, 0.2, 0.3, 0);
  b.blob(0, 0.86, -0.62, 0.16, 0.14, 0.12, 0);
  // the head, grazing: it turns about the neck
  const graze = o.graze ?? r() < 0.75;
  if (graze) b.motion(0, 0.62, -(0.35 + r() * 0.3), r() * TAU, 0, 0.95, 0.5, 1, 0);
  else b.motion(0, 0.12, 0.6 + r() * 0.4, r() * TAU, 0, 0.95, 0.5, 0, 1, true);
  b.paint(wool, K.WOOL, 0);
  b.blob(0, 1.0, 0.66, 0.2, 0.18, 0.2, 0);
  b.paint(face, K.PLAIN, 0);
  b.push().translate(0, 0.92, 0.84).rotX(0.5);
  b.blob(0, 0, 0, 0.13, 0.15, 0.2, 1);
  b.pop();
  // ears
  for (const sx of [-1, 1]) {
    b.push().translate(sx * 0.16, 1.03, 0.74).rotZ(sx * 0.9);
    b.blob(0, 0, 0, 0.04, 0.12, 0.06, 0);
    b.pop();
  }
  b.still();
}

/** A cat asleep, curled up, its side rising and falling a little. */
export function cat(b, x, y, z, yaw, seed) {
  const r = rng(Math.floor(seed * 1e6) + 6);
  const coat = r.pick([C.catGinger, C.catGrey, C.catBlack, C.catWhite, C.catGinger]);
  b.place(x, y, z, yaw).seedOf(seed).ground(-1e4).still();
  b.motion(0, 0.035, 1.6, r() * TAU, 0, 0.02, 0, 1, 0);
  b.paint(coat, K.WOOL, 0);
  b.blob(0, 0.11, 0, 0.17, 0.12, 0.22, 1);
  b.still();
  b.blob(0.03, 0.13, 0.19, 0.1, 0.09, 0.1, 1);
  for (const sx of [-1, 1]) {
    b.push().translate(0.03 + sx * 0.06, 0.21, 0.2).rotZ(-sx * 0.3);
    b.cyl(0, 0, 0, 0.035, 0.0, 0.07, 4, 0);
    b.pop();
  }
  // the tail curled round the front
  for (let i = 0; i < 6; i++) {
    const a = 0.4 + (i / 5) * 2.2;
    b.blob(Math.cos(a) * 0.2, 0.05, Math.sin(a) * 0.24 - 0.02, 0.04, 0.04, 0.05, 0);
  }
  if (coat === C.catWhite || coat === C.catGinger) {
    b.paint(shadeBy(coat, 0.7), K.WOOL, 0);
    b.blob(-0.05, 0.19, -0.05, 0.09, 0.05, 0.1, 0);
  }
}

// ------------------------------------------------------------------------------------------------ mills
/** Four sails on a horizontal axle turning (local frame: hub at the origin, axle along +z). */
function sails(b, R, seed, spin, sailC) {
  const r = rng(Math.floor(seed * 1e6) + 8);
  b.motion(spin, 0, 0, r() * TAU, 0, 0, 0, 0, 1);
  b.paint(C.woodDark, K.TIMBER, 0);
  b.cyl(0, 0, 0, 0.22, 0.22, 0.5, 8, 2);
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * TAU;
    b.push().rotZ(a);
    b.paint(C.woodDark, K.TIMBER, 0);
    b.box(-0.07, 0.2, 0.3, 0.07, R, 0.42, 0);
    // the lattice frame and its cloth
    b.paint(C.woodLight, K.TIMBER, 0);
    for (let k = 0; k <= 5; k++) {
      const y = 0.9 + ((R - 1.0) * k) / 5;
      b.box(-0.02, y - 0.025, 0.33, R * 0.24, y + 0.025, 0.37, 0);
    }
    b.box(R * 0.22, 0.9, 0.33, R * 0.25, R, 0.37, 0);
    b.paint(sailC, K.CLOTH, 0);
    b.sheet(0.05, 0.95, R * 0.22, R - 0.05, 0.35, 1, 2);
    b.pop();
  }
  b.still();
}

/** A tower windmill: a round limewashed tower, a cap, four sails turning slowly. Returns nothing. */
export function windmill(b, x, y, z, yaw, seed, o = {}) {
  const r = rng(Math.floor(seed * 1e6) + 9);
  const H = o.h || 8.5 + r() * 2;
  b.place(x, y, z, yaw).seedOf(seed).ground(-1e4).still();
  b.paint(o.wall || C.trim, K.WALL, 0.2);
  b.lathe([[2.5, -1.2], [2.45, 0.2], [2.1, H * 0.5], [1.75, H]], 14);
  // a door and two little windows
  b.push().translate(0, 0, 2.43).rotX(-0.04);
  b.paint(C.door || [0.32, 0.22, 0.14], K.DOOR, 0);
  b.face([[-0.5, 0, 0.02], [0.5, 0, 0.02], [0.5, 2.0, 0.02], [-0.5, 2.0, 0.02]], [[0, 0, 0], [0, 1, 0], [0, 1, 1], [0, 0, 1]]);
  b.pop();
  for (const h of [H * 0.48, H * 0.78]) {
    const rad = 2.5 - (2.5 - 1.75) * (h / H) - 0.02;
    b.push().translate(0, 0, rad);
    b.paint([0.1, 0.12, 0.16], K.GLASS, 1);
    b.face([[-0.3, h - 0.4, 0.04], [0.3, h - 0.4, 0.04], [0.3, h + 0.4, 0.04], [-0.3, h + 0.4, 0.04]], [[0, 0, 0], [0, 1, 0], [0, 1, 1], [0, 0, 1]]);
    b.pop();
  }
  // the cap: a boat-shaped wooden hood
  b.paint(o.cap || [0.42, 0.3, 0.2], K.SHINGLE, 0);
  b.push().translate(0, H - 0.05, 0);
  b.lathe([[2.0, 0], [1.9, 0.9], [1.3, 1.9], [0.5, 2.5], [0.05, 2.65]], 12);
  b.pop();
  // the sails on the front, turning
  b.push().translate(0, H + 0.9, 2.05).rotX(-0.12);
  sails(b, o.sail || 7.2, seed, o.spin ?? -(0.5 + r() * 0.3), o.sailC || [0.92, 0.88, 0.78]);
  b.pop();
}

/** A water wheel on its axle, turning with the brook (local: axle along x, centre at the origin). */
export function waterWheel(b, R, wide, seed, spin) {
  b.motion(spin, 0, 0, seed * TAU, 0, 0, 0, 1, 0);
  b.paint(C.woodDark, K.TIMBER, 0);
  b.log(-wide / 2 - 0.4, wide / 2 + 0.4, 0, 0, 0.14, 8, 3);
  const n = 14;
  for (const sx of [-wide / 2, wide / 2]) {
    // rims and spokes
    b.paint(C.wood, K.TIMBER, 0);
    for (let i = 0; i < n; i++) {
      const a0 = (i / n) * TAU;
      const a1 = ((i + 1) / n) * TAU;
      b.beam(sx, Math.sin(a0) * R, Math.cos(a0) * R, sx, Math.sin(a1) * R, Math.cos(a1) * R, 0.1, 0.16, false);
    }
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * TAU + 0.2;
      b.beam(sx, 0, 0, sx, Math.sin(a) * R, Math.cos(a) * R, 0.08, 0.1, false);
    }
  }
  // paddles across between the rims
  b.paint(shadeBy(C.wood, 0.9), K.WOOD, 0);
  for (let i = 0; i < n; i++) {
    const a = ((i + 0.5) / n) * TAU;
    b.push().rotX(a);
    b.box(-wide / 2, R - 0.55, -0.04, wide / 2, R + 0.05, 0.04, 0);
    b.pop();
  }
  b.still();
}

// ------------------------------------------------------------------------------------------------ bridges & jetties
/** A little arched footbridge from world point a to b (over a brook), planks and a rail on each side. */
export function footbridge(b, ax, ay, az, bx, by, bz, seed) {
  const r = rng(Math.floor(seed * 1e6) + 12);
  const len = Math.hypot(bx - ax, bz - az);
  const yaw = Math.atan2(bx - ax, bz - az);
  const y0 = Math.min(ay, by);
  b.place(ax, y0, az, yaw).seedOf(seed).ground(-1e4).still();
  const n = Math.max(6, Math.round(len / 0.32));
  const rise = 0.55 + len * 0.04;
  const yAt = (t) => (ay - y0) * (1 - t) + (by - y0) * t + Math.sin(t * Math.PI) * rise;
  const w = 1.3;
  for (let i = 0; i < n; i++) {
    const t0 = i / n;
    const t1 = (i + 1) / n;
    const tm = (t0 + t1) / 2;
    b.paint(shadeBy(C.woodLight, 0.88 + r() * 0.2), K.WOOD, 0);
    b.push().translate(0, yAt(tm), tm * len).rotX(-Math.atan2(yAt(t1) - yAt(t0), len / n));
    b.box(-w / 2, -0.07, -len / n / 2 + 0.015, w / 2, 0.0, len / n / 2 - 0.015, 0);
    b.pop();
  }
  // stringers under, posts and rails
  b.paint(C.wood, K.TIMBER, 0);
  for (const sx of [-1, 1]) {
    for (let i = 0; i < n; i += 1) {
      const t0 = i / n;
      const t1 = (i + 1) / n;
      b.beam(sx * (w / 2 - 0.1), yAt(t0) - 0.16, t0 * len, sx * (w / 2 - 0.1), yAt(t1) - 0.16, t1 * len, 0.1, 0.16, false);
    }
    const posts = 4;
    let prev = null;
    for (let k = 0; k <= posts; k++) {
      const t = k / posts;
      const y = yAt(t);
      b.beam(sx * w / 2, y - 0.1, t * len, sx * w / 2, y + 0.9, t * len, 0.09, 0.09, true);
      const top = [sx * w / 2, y + 0.88, t * len];
      if (prev) b.beam(prev[0], prev[1], prev[2], top[0], top[1], top[2], 0.07, 0.08, false);
      prev = top;
    }
  }
}

/** A plank jetty from world point a (the shore or the boardwalk) out to b, on posts; deckY its deck height. */
export function jetty(b, ax, az, bx, bz, deckY, bedAt, seed) {
  const r = rng(Math.floor(seed * 1e6) + 13);
  const len = Math.hypot(bx - ax, bz - az);
  const yaw = Math.atan2(bx - ax, bz - az);
  b.place(ax, deckY, az, yaw).seedOf(seed).ground(-1e4).still();
  const w = 1.5;
  const n = Math.round(len / 0.3);
  for (let i = 0; i < n; i++) {
    const z0 = (i / n) * len;
    const z1 = ((i + 1) / n) * len;
    b.paint(shadeBy(C.woodGrey, 0.86 + r() * 0.24), K.WOOD, 0);
    b.box(-w / 2 + (r() - 0.5) * 0.06, -0.06, z0 + 0.012, w / 2 + (r() - 0.5) * 0.06, 0.0, z1 - 0.012, 0);
  }
  b.paint(C.woodGrey, K.TIMBER, 0);
  const posts = Math.max(2, Math.round(len / 2.2));
  for (let k = 0; k <= posts; k++) {
    const t = k / posts;
    for (const sx of [-1, 1]) {
      const wp = b.world(sx * (w / 2 - 0.05), 0, t * len, [0, 0, 0]);
      const bed = bedAt(wp[0], wp[2]);
      const top = k === posts ? 0.7 : -0.04;
      b.cyl(sx * (w / 2 - 0.05), Math.min(bed - deckY - 0.3, -0.8), t * len, 0.11, 0.1, top, 6, 2);
    }
  }
  b.beam(-w / 2 + 0.05, -0.18, 0, -w / 2 + 0.05, -0.18, len, 0.1, 0.18, false);
  b.beam(w / 2 - 0.05, -0.18, 0, w / 2 - 0.05, -0.18, len, 0.1, 0.18, false);
  return { yaw, len };
}

/** A rowing boat, moored: it rocks a little on the water. Local: bow along +z, waterline at y = 0. */
export function boat(b, x, y, z, yaw, seed) {
  const r = rng(Math.floor(seed * 1e6) + 14);
  const L = 3.4 + r() * 0.6;
  const W = 1.3;
  const hull = r.pick([C.boatHull, C.boatRed, [0.32, 0.52, 0.36], C.boatWhite]);
  b.place(x, y, z, yaw).seedOf(seed).ground(-1e4).still();
  b.motion(0, 0.045, 0.9 + r() * 0.4, r() * TAU, 0, -0.2, 0, 0, 1);
  // the hull: stations along its length, a pointed bow and a square stern
  const st = 7;
  const ring = (t) => {
    const z0 = (t - 0.5) * L;
    const bow = Math.max(0, (t - 0.55) / 0.45);
    const half = (W / 2) * Math.sqrt(Math.max(0, 1 - bow * bow)) * (t < 0.08 ? 0.82 : 1);
    const sheer = 0.38 + 0.18 * bow * bow;
    const keel = -0.28 + 0.12 * bow;
    return { z: z0, half, sheer, keel };
  };
  const rings = [];
  for (let i = 0; i <= st; i++) rings.push(ring(i / st));
  // each ring is a U: gunwale, bilge, keel, bilge, gunwale
  const prof = (R, k) => {
    const a = (k / 4) * Math.PI;
    return [Math.cos(a) * R.half, R.keel + (R.sheer - R.keel) * (1 - Math.sin(a)) * 1.0, R.z];
  };
  for (let i = 0; i < st; i++) {
    const A = rings[i];
    const B = rings[i + 1];
    for (let k = 0; k < 4; k++) {
      const p0 = prof(A, k);
      const p1 = prof(A, k + 1);
      const q0 = prof(B, k);
      const q1 = prof(B, k + 1);
      b.paint(k === 0 || k === 3 ? hull : shadeBy(hull, 0.85), K.WOOD, 0);
      // outside
      b.face([p0, q0, q1, p1].map((p) => [p[0], p[1], p[2]]));
      // inside (paler boards)
      b.paint(C.woodLight, K.WOOD, 0);
      b.face([p1, q1, q0, p0].map((p) => [p[0] * 0.94, p[1] + 0.03, p[2]]));
    }
  }
  // a stripe along the gunwale, the transom, two thwarts and a pair of oars
  b.paint(C.boatWhite, K.PLAIN, 0);
  for (const sx of [-1, 1]) {
    for (let i = 0; i < st; i++) {
      const A = rings[i];
      const B = rings[i + 1];
      b.beam(sx * A.half, A.sheer, A.z, sx * B.half, B.sheer, B.z, 0.06, 0.07, false);
    }
  }
  b.paint(shadeBy(hull, 0.9), K.WOOD, 0);
  const T = rings[0];
  b.face([[T.half, T.sheer, T.z], [-T.half, T.sheer, T.z], [-T.half * 0.6, T.keel + 0.05, T.z], [T.half * 0.6, T.keel + 0.05, T.z]]);
  b.paint(C.woodLight, K.WOOD, 0);
  for (const t of [0.3, 0.6]) {
    const R = ring(t);
    b.box(-R.half * 0.92, R.sheer - 0.18, R.z - 0.12, R.half * 0.92, R.sheer - 0.12, R.z + 0.12, 0);
  }
  b.paint(C.woodPale, K.TIMBER, 0);
  b.beam(-0.3, 0.05, -L * 0.3, 0.25, 0.12, L * 0.32, 0.06, 0.06, true);
  b.beam(0.3, 0.05, -L * 0.28, -0.15, 0.14, L * 0.3, 0.06, 0.06, true);
  b.still();
}

// ------------------------------------------------------------------------------------------------ fields
/** A scarecrow: a post and a cross-bar, an old coat, a sack head under a straw hat; it rocks in the wind. */
export function scarecrow(b, x, y, z, yaw, seed) {
  const r = rng(Math.floor(seed * 1e6) + 15);
  b.place(x, y, z, yaw).seedOf(seed).ground(y).still();
  b.paint(C.woodGrey, K.TIMBER, 0);
  b.beam(0, -0.3, 0, 0, 2.2, 0, 0.1, 0.1, true);
  b.motion(0, -0.06, 1.3, r() * TAU, 0, 0.4, 0, 1, 0);
  b.paint(C.woodGrey, K.TIMBER, 0).ground(-1e4);
  b.beam(-0.85, 1.6, 0.02, 0.85, 1.62, 0.02, 0.08, 0.08, true);
  const coat = r.pick([C.blue, C.red, C.green, C.ochre, [0.4, 0.34, 0.3]]);
  b.paint(coat, K.CLOTH, 0);
  b.box(-0.32, 0.95, -0.14, 0.32, 1.72, 0.16, 0);
  b.box(-0.82, 1.48, -0.1, -0.3, 1.72, 0.14, 0);
  b.box(0.3, 1.48, -0.1, 0.82, 1.72, 0.14, 0);
  b.paint(C.straw, K.STRAW, 0);
  for (const sx of [-1, 1]) b.blob(sx * 0.9, 1.58, 0.02, 0.12, 0.1, 0.1, 0);
  b.blob(0, 0.9, 0.0, 0.2, 0.12, 0.16, 0);
  b.paint(C.sacking, K.CLOTH, 0);
  b.blob(0, 2.0, 0.02, 0.2, 0.23, 0.2, 1);
  b.paint(C.straw, K.STRAW, 0);
  b.push().translate(0, 2.16, 0.02).rotZ((r() - 0.5) * 0.3);
  b.cyl(0, 0, 0, 0.45, 0.42, 0.04, 10, 2);
  b.cyl(0, 0.04, 0, 0.22, 0.16, 0.26, 8, 2);
  b.pop();
  b.still();
}

/** A stook: sheaves of wheat stood together, heads up, tied at the waist. */
export function stook(b, x, y, z, seed, detail = 1) {
  const r = rng(Math.floor(seed * 1e6) + 16);
  b.place(x, y, z, r() * TAU).seedOf(seed).ground(y).still();
  // the bundle: a skirt of stalk ends, tied at the waist, the ears fanned out on top; its rim ragged with sheaves
  b.paint(mixC(C.straw, C.hay, r() * 0.4), K.STRAW, 0);
  const seg = 10;
  const prof = [[0.5, -0.1], [0.46, 0.25], [0.3, 0.62], [0.22, 0.78], [0.34, 1.02], [0.3, 1.18], [0.04, 1.32]];
  // ragged sheaves: every other column stands out a little (an even count, so the seam closes)
  b.lathe(prof, seg, r() * TAU, (i, j) => (i % 2 || j === 0 || j === prof.length - 1 ? 1 : 1.13));
  if (detail > 0.8) {
    // two sheaves leaning on it
    for (let i = 0; i < 2; i++) {
      const a = r() * TAU;
      b.push().translate(Math.cos(a) * 0.42, 0, Math.sin(a) * 0.42).rotY(-a + Math.PI / 2).rotX(-0.32);
      b.paint(mixC(C.straw, C.hay, r() * 0.5), K.STRAW, 0);
      b.lathe([[0.14, -0.1], [0.1, 0.55], [0.16, 0.95], [0.03, 1.12]], 5);
      b.pop();
    }
  }
}

/** A round stack of hay with a little thatched cap. */
export function haystack(b, x, y, z, seed) {
  const r = rng(Math.floor(seed * 1e6) + 17);
  const R = 1.4 + r() * 0.6;
  b.place(x, y, z, r() * TAU).seedOf(seed).ground(y).still();
  b.paint(C.hay, K.STRAW, 0);
  b.lathe([[R * 0.9, -0.2], [R, R * 0.5], [R * 0.92, R * 1.1], [R * 0.6, R * 1.6], [R * 0.15, R * 1.95], [0.02, R * 2.0]], 12);
}

/** A three-legged orchard ladder standing by itself. */
export function ladder(b, x, y, z, yaw, seed) {
  const r = rng(Math.floor(seed * 1e6) + 18);
  const H = 2.6 + r() * 0.8;
  b.place(x, y, z, yaw).seedOf(seed).ground(y).still();
  b.paint(C.woodPale, K.TIMBER, 0);
  const top = [0, H, 0.35];
  b.beam(-0.32, -0.1, -0.05, top[0] - 0.06, top[1], top[2], 0.07, 0.07, true);
  b.beam(0.32, -0.1, -0.05, top[0] + 0.06, top[1], top[2], 0.07, 0.07, true);
  b.beam(0, -0.1, 1.3, top[0], top[1] - 0.05, top[2] + 0.03, 0.07, 0.07, true);
  for (let k = 1; k <= 6; k++) {
    const t = k / 7;
    const w = 0.32 * (1 - t) + 0.06 * t;
    const yy = -0.1 + (H + 0.1) * t;
    const zz = -0.05 + 0.4 * t;
    b.beam(-w, yy, zz, w, yy, zz, 0.05, 0.05, false);
  }
}

/** A basket (or a crate) of fruit. */
export function fruitBasket(b, x, y, z, yaw, seed, crate = false) {
  const r = rng(Math.floor(seed * 1e6) + 19);
  b.place(x, y, z, yaw).seedOf(seed).ground(y).still();
  const fruit = r.pick([C.fruitRed, C.fruitRed, C.fruitGold, C.fruitGreen]);
  if (crate) {
    b.paint(C.woodPale, K.WOOD, 0);
    b.box(-0.3, 0, -0.22, 0.3, 0.34, 0.22, 4);
  } else {
    b.paint(C.straw, K.STRAW, 0);
    b.lathe([[0.18, 0], [0.26, 0.08], [0.3, 0.3], [0.28, 0.32]], 9);
  }
  b.paint(fruit, K.FLOWER, 0);
  for (let i = 0; i < 7; i++) {
    const a = r() * TAU;
    const d = Math.sqrt(r()) * 0.17;
    b.blob(Math.cos(a) * d, 0.32 + r() * 0.05, Math.sin(a) * d, 0.065, 0.06, 0.065, 0);
  }
}

// ------------------------------------------------------------------------------------------------ woods
/** A cut stump with its rings, maybe an axe left in one. */
export function stump(b, x, y, z, seed, axe = false) {
  const r = rng(Math.floor(seed * 1e6) + 20);
  const R = 0.28 + r() * 0.25;
  const h = 0.35 + r() * 0.3;
  b.place(x, y, z, r() * TAU).seedOf(seed).ground(y).still();
  b.paint(C.bark, K.TIMBER, 0);
  b.cyl(0, -0.2, 0, R * 1.25, R, h, 9, 0);
  // roots
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * TAU + r();
    b.beam(0, 0.1, 0, Math.cos(a) * R * 2.0, -0.12, Math.sin(a) * R * 2.0, 0.14 * R * 3, 0.1, false);
  }
  b.paint(C.cutWood, K.ENDGRAIN, 1);
  b.disc(0, h + 0.002, 0, R, 9);
  if (axe) {
    b.paint(C.iron, K.METAL, 0);
    b.push().translate(0.05, h, 0).rotZ(0.25);
    b.box(-0.02, -0.05, -0.1, 0.02, 0.1, 0.1, 0);
    b.paint(C.woodPale, K.TIMBER, 0);
    b.beam(0, 0.05, 0, 0.05, 0.75, 0.04, 0.045, 0.045, true);
    b.pop();
  }
}

/** A woodpile: split logs stacked between two posts, ends showing their rings. */
export function woodpile(b, x, y, z, yaw, seed) {
  const r = rng(Math.floor(seed * 1e6) + 21);
  const len = 2.4 + r() * 1.4;
  b.place(x, y, z, yaw).seedOf(seed).ground(y).still();
  b.paint(C.woodGrey, K.TIMBER, 0);
  for (const sx of [-1, 1]) b.beam(sx * len / 2, -0.2, 0, sx * len / 2, 1.3, 0, 0.1, 0.1, true);
  const rows = 5;
  for (let k = 0; k < rows; k++) {
    const n = Math.floor(len / 0.24);
    for (let i = 0; i < n; i++) {
      const lx = -len / 2 + 0.14 + i * 0.24 + (k % 2) * 0.1;
      if (lx > len / 2 - 0.1) continue;
      const ly = 0.12 + k * 0.21;
      const rr = 0.1 + r() * 0.03;
      b.paint(C.bark, K.TIMBER, 0);
      b.push().translate(lx, ly, 0).rotX(Math.PI / 2);
      b.cyl(0, -0.4, 0, rr, rr, 0.4, 6, 0);
      b.paint(C.cutWood, K.ENDGRAIN, 1);
      b.disc(0, 0.4, 0, rr, 6);
      b.pop();
    }
  }
}

/** A fallen trunk lying in the grass: bark, the sawn ends showing their rings, a stub of a branch, moss on top. */
export function fallenLog(b, x, y, z, yaw, seed) {
  const r = rng(Math.floor(seed * 1e6) + 28);
  const len = 2.6 + r() * 1.8;
  const R = 0.24 + r() * 0.14;
  b.place(x, y + R * 0.72, z, yaw).seedOf(seed).ground(y).still();
  b.rotY((r() - 0.5) * 0.2);
  b.paint(C.bark, K.TIMBER, 0);
  b.log(-len / 2, len / 2, 0, 0, R, 9, 0);
  b.paint(C.cutWood, K.ENDGRAIN, 1);
  for (const sx of [-1, 1]) {
    b.push().translate((sx * len) / 2, 0, 0).rotZ((-sx * Math.PI) / 2);
    b.disc(0, 0, 0, R, 9);
    b.pop();
  }
  b.paint(C.bark, K.TIMBER, 0);
  b.rod(len * 0.18, R * 0.4, 0.05, len * 0.3, R + 0.5, 0.35, R * 0.35, R * 0.18, 5, 2);
  b.paint(C.moss, K.LEAF, 0.45);
  for (let i = 0; i < 4; i++) b.blob((r() - 0.5) * len * 0.7, R * 0.82, (r() - 0.5) * R * 0.6, 0.3 + r() * 0.3, 0.07, 0.18, 0);
}

// ------------------------------------------------------------------------------------------------ stone
/** A rough stone, lying in the grass (healing's stone: a lumpy ball with flat faces broken off). */
export function stone(b, x, y, z, size, seed, o = {}) {
  const r = rng(Math.floor(seed * 1e6) + 22);
  const cuts = [];
  for (let i = 0; i < 3; i++) {
    const a = r() * TAU;
    const up = -0.2 + 1.1 * r();
    const ring = Math.sqrt(Math.max(0, 1 - up * up));
    cuts.push([Math.cos(a) * ring, up, Math.sin(a) * ring, 0.62 + 0.25 * r()]);
  }
  const ph = r() * 10;
  const jit = (px, py, pz) => {
    let k = 0.82 + 0.18 * Math.sin(px * 2.1 + ph) * Math.sin(pz * 2.3 + py * 1.7 + ph);
    for (const [nx, ny, nz, d] of cuts) {
      const over = (px * nx + py * ny + pz * nz) * k - d;
      if (over > 0) k -= over * 0.9;
    }
    return k;
  };
  b.place(x, y + size * (o.sink ?? 0.1), z, r() * TAU).seedOf(seed).ground(o.ground ?? y).still();
  b.paint(o.paint || C.stone, K.STONE, 0);
  b.blob(0, 0, 0, size, size * (o.tall ?? 0.68), size * (0.85 + r() * 0.3), o.detail ?? 1, jit);
}

/** A cairn: flat stones piled up, smaller toward the top. */
export function cairn(b, x, y, z, seed) {
  const r = rng(Math.floor(seed * 1e6) + 23);
  const n = 5 + r.int(0, 3);
  let yy = y;
  let s = 0.55 + r() * 0.15;
  for (let i = 0; i < n; i++) {
    stone(b, x + (r() - 0.5) * 0.12, yy, z + (r() - 0.5) * 0.12, s, r(), { tall: 0.5, sink: 0.4, ground: i === 0 ? y : -1e4, paint: mixC(C.stone, C.stoneLight, r()) });
    yy += s * 0.58;
    s *= 0.8;
  }
}

/** A standing stone (a monolith): cut square, tapering, leaning a little. */
export function monolith(b, x, y, z, w, h, yaw, lean, seed) {
  b.place(x, y, z, yaw).seedOf(seed).ground(y).still();
  b.rotX(lean);
  b.paint(mixC(C.stone, C.stoneLight, 0.4), K.STONE, 0);
  const r = rng(Math.floor(seed * 1e6) + 24);
  const n = 4;
  const P = [];
  for (let k = 0; k <= n; k++) {
    const t = k / n;
    const taper = 1 - 0.3 * t;
    const jx = (r() - 0.5) * 0.12;
    const jz = (r() - 0.5) * 0.1;
    P.push([(w / 2) * taper, h * t - 0.4 * (1 - t), (w * 0.39) * taper, jx, jz]);
  }
  for (let k = 0; k < n; k++) {
    const A = P[k];
    const B = P[k + 1];
    const sides = [
      [[-A[0] + A[3], A[1], A[2] + A[4]], [A[0] + A[3], A[1], A[2] + A[4]], [B[0] + B[3], B[1], B[2] + B[4]], [-B[0] + B[3], B[1], B[2] + B[4]]],
      [[A[0] + A[3], A[1], -A[2] + A[4]], [-A[0] + A[3], A[1], -A[2] + A[4]], [-B[0] + B[3], B[1], -B[2] + B[4]], [B[0] + B[3], B[1], -B[2] + B[4]]],
      [[A[0] + A[3], A[1], A[2] + A[4]], [A[0] + A[3], A[1], -A[2] + A[4]], [B[0] + B[3], B[1], -B[2] + B[4]], [B[0] + B[3], B[1], B[2] + B[4]]],
      [[-A[0] + A[3], A[1], -A[2] + A[4]], [-A[0] + A[3], A[1], A[2] + A[4]], [-B[0] + B[3], B[1], B[2] + B[4]], [-B[0] + B[3], B[1], -B[2] + B[4]]],
    ];
    for (const S of sides) b.face(S, S.map((p) => [p[1] / h, p[0] + p[2], p[1]]));
  }
  const T = P[n];
  b.face([[-T[0] + T[3], T[1] + 0.06, T[2] + T[4]], [T[0] + T[3], T[1] - 0.04, T[2] + T[4]], [T[0] + T[3], T[1] - 0.02, -T[2] + T[4]], [-T[0] + T[3], T[1] + 0.05, -T[2] + T[4]]]);
}

/** A small wayside shrine: a stone niche under a pitched slab roof, a figure and a candle lit at dusk. */
export function shrine(b, x, y, z, yaw, seed) {
  const r = rng(Math.floor(seed * 1e6) + 25);
  b.place(x, y, z, yaw).seedOf(seed).ground(y).still();
  b.paint(C.stoneLight, K.DRYSTONE, 0);
  b.box(-0.6, -0.4, -0.45, 0.6, 1.0, 0.45, 4);
  b.box(-0.55, 1.0, -0.4, -0.35, 1.75, 0.4, 4);
  b.box(0.35, 1.0, -0.4, 0.55, 1.75, 0.4, 4);
  b.box(-0.55, 1.0, -0.4, 0.55, 1.75, -0.22, 4);
  b.paint([0.08, 0.08, 0.1], K.PLAIN, 0);
  b.face([[-0.35, 1.0, -0.2], [0.35, 1.0, -0.2], [0.35, 1.75, -0.2], [-0.35, 1.75, -0.2]]);
  // a slab roof
  b.paint(C.stone, K.STONE, 0);
  b.face([[-0.75, 1.72, 0.6], [0.75, 1.72, 0.6], [0.75, 2.1, 0], [-0.75, 2.1, 0]]);
  b.face([[0.75, 1.72, -0.6], [-0.75, 1.72, -0.6], [-0.75, 2.1, 0], [0.75, 2.1, 0]]);
  b.face([[0.75, 1.72, 0.6], [0.75, 1.72, -0.6], [0.75, 2.1, 0]]);
  b.face([[-0.75, 1.72, -0.6], [-0.75, 1.72, 0.6], [-0.75, 2.1, 0]]);
  // a little figure and a candle
  b.paint(C.trim, K.STONE, 0);
  b.cyl(0, 1.0, -0.05, 0.12, 0.08, 1.45, 7, 0);
  b.blob(0, 1.52, -0.05, 0.08, 0.09, 0.08, 0);
  b.paint(C.flame, K.GLOW, 1);
  b.cyl(0.2, 1.0, 0.15, 0.035, 0.035, 1.16, 6, 2);
  b.blob(0.2, 1.21, 0.15, 0.025, 0.045, 0.025, 0);
  // a posy of wild flowers at the foot
  b.paint(r.pick(FLOWERS), K.FLOWER, 0);
  b.blob(-0.3, 1.06, 0.3, 0.1, 0.07, 0.1, 0);
}

/** A bench. */
export function bench(b, x, y, z, yaw, seed) {
  b.place(x, y, z, yaw).seedOf(seed).ground(y).still();
  b.paint(C.wood, K.WOOD, 0);
  b.box(-0.9, 0.42, -0.2, 0.9, 0.48, 0.2, 0);
  b.box(-0.9, 0.55, -0.24, 0.9, 0.85, -0.19, 0);
  b.paint(C.woodDark, K.TIMBER, 0);
  for (const sx of [-0.75, 0.75]) {
    b.box(sx - 0.05, -0.1, -0.16, sx + 0.05, 0.42, -0.08, 4);
    b.box(sx - 0.05, -0.1, 0.1, sx + 0.05, 0.42, 0.18, 4);
    b.box(sx - 0.04, 0.42, -0.24, sx + 0.04, 0.88, -0.17, 4);
  }
}

/** A barrel. */
export function barrel(b, x, y, z, seed) {
  b.place(x, y, z, seed * TAU).seedOf(seed).ground(y).still();
  b.paint(C.wood, K.WOOD, 1);
  b.lathe([[0.27, 0], [0.32, 0.25], [0.33, 0.45], [0.32, 0.65], [0.27, 0.9]], 10);
  b.paint(C.iron, K.METAL, 0);
  for (const h of [0.12, 0.78]) b.cyl(0, h, 0, 0.305, 0.305, h + 0.05, 10, 0);
  b.paint(C.woodDark, K.ENDGRAIN, 0);
  b.disc(0, 0.88, 0, 0.27, 10);
}

/** Laundry on a line between two world points (post at each end): sheets and shirts sway in the wind. */
export function laundry(b, ax, ay, az, bx, by, bz, seed) {
  const r = rng(Math.floor(seed * 1e6) + 26);
  const len = Math.hypot(bx - ax, bz - az);
  const yaw = Math.atan2(bx - ax, bz - az) - Math.PI / 2;
  const H = 2.0;
  b.place(ax, ay, az, yaw).seedOf(seed).ground(ay).still();
  b.paint(C.woodGrey, K.TIMBER, 0);
  const dy = by - ay;
  b.beam(0, -0.3, 0, 0, H + 0.1, 0, 0.09, 0.09, true);
  b.beam(len, dy - 0.3, 0, len, dy + H + 0.1, 0, 0.09, 0.09, true);
  b.ground(-1e4);
  b.paint(C.rope, K.TIMBER, 0);
  const sag = (t) => H - Math.sin(t * Math.PI) * 0.22 + dy * t;
  const n = 8;
  for (let i = 0; i < n; i++) b.beam((len * i) / n, sag(i / n), 0, (len * (i + 1)) / n, sag((i + 1) / n), 0, 0.02, 0.02, false);
  let x = 0.35;
  while (x < len - 0.6) {
    const w = r.range(0.45, 1.15);
    if (x + w > len - 0.2) break;
    const t = (x + w / 2) / len;
    const top = sag(t) - 0.02;
    const h = w > 0.9 ? r.range(0.9, 1.3) : r.range(0.45, 0.8);
    const col = r.pick(LAUNDRY);
    b.motion(0, -0.22, 1.6 + r() * 0.8, r() * TAU, x + w / 2, top, 0, 1, 0);
    b.paint(col, K.CLOTH, r() < 0.25 ? 1 : 0);
    b.sheet(x, top - h, x + w, top, 0, 2, 2, (u, v) => Math.sin(u * Math.PI) * 0.05 * (1 - v));
    // pegs
    b.still();
    b.paint(C.woodPale, K.PLAIN, 0);
    b.box(x + 0.03, top - 0.06, -0.02, x + 0.07, top + 0.05, 0.02, 0);
    b.box(x + w - 0.07, top - 0.06, -0.02, x + w - 0.03, top + 0.05, 0.02, 0);
    x += w + r.range(0.08, 0.35);
  }
  b.still();
}

/** A fountain on a little square: a round stone basin, a column with a bowl, water spouting (returns the pool). */
export function fountain(b, x, y, z, seed) {
  b.place(x, y, z, seed * TAU).seedOf(seed).ground(-1e4).still();
  const R = 1.7;
  b.paint(C.stoneLight, K.STONE, 0);
  b.lathe([[R + 0.05, -0.3], [R + 0.05, 0.5], [R + 0.2, 0.56], [R + 0.2, 0.64], [R - 0.18, 0.64], [R - 0.18, 0.2]], 18);
  b.cyl(0, 0.0, 0, 0.26, 0.2, 1.3, 9, 0);
  b.lathe([[0.18, 1.25], [0.55, 1.4], [0.62, 1.55], [0.5, 1.56], [0.1, 1.45]], 12);
  b.cyl(0, 1.5, 0, 0.1, 0.07, 1.95, 7, 2);
  b.paint(C.moss, K.STONE, 0);
  b.disc(0, 1.53, 0, 0.5, 10);
  // the spouts' little arcs of water (falling)
  b.paint([0.82, 0.9, 0.96], K.FLOWER, 0);
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * TAU + 0.4;
    for (let k = 0; k < 4; k++) {
      const t = k / 4;
      const rr = 0.62 + t * 0.5;
      b.blob(Math.cos(a) * rr, 1.5 - t * t * 1.05, Math.sin(a) * rr, 0.035, 0.07, 0.035, 0);
    }
  }
  return { x, y: y + 0.52, z, r: R - 0.18 };
}

// ------------------------------------------------------------------------------------------------ the great tree
/** A great old tree: a broad gnarled trunk on roots, a wide crown of clumps, a rope swing hanging from a bough. */
export function greatTree(b, x, y, z, seed, o = {}) {
  const r = rng(Math.floor(seed * 1e6) + 27);
  b.place(x, y, z, r() * TAU).seedOf(seed).ground(y).still();
  const H = 6.5 + r() * 1.5;
  // trunk and roots
  b.paint(C.bark, K.TIMBER, 0);
  b.lathe([[1.5, -0.4], [1.05, 0.4], [0.82, 1.4], [0.72, 3.0], [0.62, H * 0.62], [0.42, H * 0.8]], 11);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * TAU + r() * 0.5;
    b.beam(Math.cos(a) * 0.6, 0.5, Math.sin(a) * 0.6, Math.cos(a) * 2.2, -0.2, Math.sin(a) * 2.2, 0.38, 0.26, false);
  }
  // boughs
  const boughs = [];
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * TAU + r() * 0.6;
    const len = 3.6 + r() * 2.2;
    const y0 = H * (0.55 + r() * 0.2);
    const end = [Math.cos(a) * len, y0 + 1.6 + r() * 1.6, Math.sin(a) * len];
    b.rod(0, y0, 0, end[0], end[1], end[2], 0.34, 0.14, 6, 0);
    boughs.push(end);
  }
  // the crown: big clumps round the boughs' ends and over the top
  b.ground(-1e4);
  const clumps = [];
  for (const e of boughs) clumps.push([e[0], e[1] + 0.6, e[2], 2.3 + r() * 0.8]);
  clumps.push([0, H + 2.2, 0, 3.4]);
  for (let i = 0; i < 7; i++) {
    const a = r() * TAU;
    const d = 1.5 + r() * 3.2;
    clumps.push([Math.cos(a) * d, H + 0.6 + r() * 2.5, Math.sin(a) * d, 1.6 + r() * 1.0]);
  }
  for (const [cx, cy, cz, rr] of clumps) {
    b.seedOf(r());
    b.paint(o.leaf || C.leaf, K.LEAF, 0);
    const ph = r() * 10;
    b.blob(cx, cy, cz, rr, rr * 0.78, rr, 2, (px, py, pz) => 1 + 0.1 * Math.sin(px * 3.1 + ph) * Math.sin(pz * 2.7 + py * 3.3));
  }
  // the swing, on two ropes from the longest bough
  if (o.swing) {
    const e = boughs.reduce((a, c) => (Math.hypot(c[0], c[2]) > Math.hypot(a[0], a[2]) ? c : a));
    const sx = e[0] * 0.62;
    const sz = e[2] * 0.62;
    const sy = H * 0.65 + (e[1] - H * 0.65) * 0.62;
    const yaw = Math.atan2(e[0], e[2]);
    b.push().translate(sx, 0, sz).rotY(yaw + Math.PI / 2);
    b.motion(0, 0.16, 1.15, r() * TAU, 0, sy, 0, 1, 0);
    b.paint(C.rope, K.TIMBER, 0);
    b.beam(-0.3, sy, 0, -0.3, 0.75, 0, 0.03, 0.03, false);
    b.beam(0.3, sy, 0, 0.3, 0.75, 0, 0.03, 0.03, false);
    b.paint(C.woodLight, K.WOOD, 0);
    b.box(-0.4, 0.68, -0.14, 0.4, 0.75, 0.14, 0);
    b.still();
    b.pop();
  }
}

// ------------------------------------------------------------------------------------------------ trees
// The trees of the roadside, made as the great tree is: a lathed trunk, a few boughs and a crown of leaf clumps the
// shader paints in four greens by how each clump stands to the light. A `far` tree keeps the same outline with a
// third of the geometry (they stand 25 m and more from the road). o: { kind, H (trunk height), R (crown radius) }.

const LEAVES = {
  broad: [0.56, 0.57, 0.47],
  pine: [0.36, 0.42, 0.46],
  poplar: [0.48, 0.52, 0.44],
  fruit: [0.54, 0.58, 0.42],
  willow: [0.62, 0.64, 0.4],
  birch: [0.62, 0.66, 0.4],
};

/** The crown's shade on the land (vegetation/shade.js): radius, height of its centre, height of the whole. */
export function treeShadeOf(kind, H, R) {
  switch (kind) {
    case 'pine':
      return { r: R * 0.92, cy: H * 0.6, h: H };
    case 'poplar':
      return { r: R, cy: H * 0.62, h: H };
    case 'fruit':
      return { r: R, cy: H + R * 0.5, h: H + R * 1.3 };
    case 'willow':
      return { r: R * 1.05, cy: H + R * 0.25, h: H + R * 0.9 };
    case 'birch':
      return { r: R * 0.95, cy: H + R * 0.3, h: H + R * 1.2 };
    default:
      return { r: R * 1.05, cy: H + R * 0.55, h: H + R * 1.5 };
  }
}

function leafClumps(b, r, clumps, leaf) {
  for (const [cx, cy, cz, rr, det] of clumps) {
    b.seedOf(r()).paint(leaf, K.LEAF, 0);
    const ph = r() * 10;
    // lumps of the same size on any crown, whatever its radius
    const k = 0.1 / Math.max(0.6, rr);
    b.blob(cx, cy, cz, rr, rr * 0.8, rr, det, (px, py, pz) => 1 + k * Math.sin(px * 3.1 + ph) * Math.sin(pz * 2.7 + py * 3.3));
  }
}

function broadTree(b, r, H, R, far, leaf) {
  const g = 0.13 + R * 0.04;
  b.paint(C.bark, K.TIMBER, 0);
  if (far) b.lathe([[g * 1.4, -0.3], [g, H * 0.5], [g * 0.5, H * 0.9]], 5);
  else {
    b.lathe([[g * 2.1, -0.35], [g * 1.15, 0.3], [g * 0.95, 1.2], [g * 0.85, H * 0.6], [g * 0.5, H * 0.9]], 7);
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * TAU + r() * 1.2;
      b.beam(Math.cos(a) * g * 0.5, 0.35, Math.sin(a) * g * 0.5, Math.cos(a) * g * 2.8, -0.15, Math.sin(a) * g * 2.8, g * 1.0, g * 0.65, false);
    }
  }
  if (!far)
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * TAU + r() * 0.9;
      const len = R * (0.45 + r() * 0.25);
      const y0 = H * (0.55 + r() * 0.15);
      b.rod(0, y0, 0, Math.cos(a) * len, y0 + R * (0.3 + r() * 0.2), Math.sin(a) * len, g * 0.6, g * 0.22, 5, 0);
    }
  b.ground(-1e4);
  // the crown in three tiers: the top, the shoulders and a skirt that hangs over the trunk
  const clumps = [[0, H + R * 0.78, 0, R * 0.76, far ? 1 : R > 2.0 ? 2 : 1]];
  const shoulders = far ? 3 : 5;
  for (let i = 0; i < shoulders; i++) {
    const a = (i / shoulders) * TAU + r() * 0.7;
    const d = R * (0.5 + r() * 0.12);
    clumps.push([Math.cos(a) * d, H + R * (0.36 + r() * 0.22), Math.sin(a) * d, R * (0.52 + r() * 0.14), 1]);
  }
  if (!far) {
    const skirt = 4;
    const a0 = r() * TAU;
    for (let i = 0; i < skirt; i++) {
      const a = a0 + (i / skirt) * TAU + r() * 0.5;
      const d = R * (0.68 + r() * 0.12);
      clumps.push([Math.cos(a) * d, H + R * (0.02 + r() * 0.16), Math.sin(a) * d, R * (0.4 + r() * 0.12), 1]);
    }
  }
  leafClumps(b, r, clumps, leaf);
}

function pineTree(b, r, H, R, far, leaf) {
  const g = 0.16 + R * 0.05;
  b.paint([0.3, 0.2, 0.14], K.TIMBER, 0);
  b.lathe(far ? [[g * 1.3, -0.3], [g * 0.6, H * 0.9]] : [[g * 1.7, -0.3], [g, 0.5], [g * 0.8, H * 0.5], [g * 0.3, H * 0.97]], far ? 5 : 7);
  b.ground(-1e4);
  const tiers = far ? 4 : 7;
  const y0 = H * 0.22;
  const gap = (H - y0) / (tiers - 1);
  for (let i = 0; i < tiers; i++) {
    const t = i / (tiers - 1);
    const y = y0 + (H - y0) * t;
    const rr = R * (1 - 0.74 * t) * (0.92 + r() * 0.16);
    const ph = r() * TAU;
    b.seedOf(r()).paint(leaf, K.LEAF, 0);
    // a whorl of boughs: the rim runs out in points, each whorl reaching up into the one above it
    b.blob((r() - 0.5) * R * 0.12, y, (r() - 0.5) * R * 0.12, rr, Math.max(rr * 0.42, gap * 0.8), rr, 1, (px, py, pz) => 1 + 0.16 * Math.sin(Math.atan2(pz, px) * 6 + ph));
  }
}

function poplarTree(b, r, H, R, far, leaf) {
  const g = 0.14 + R * 0.05;
  b.paint(C.bark, K.TIMBER, 0);
  b.lathe(far ? [[g * 1.2, -0.3], [g * 0.5, H * 0.8]] : [[g * 1.6, -0.3], [g, 0.5], [g * 0.75, H * 0.45], [g * 0.35, H * 0.85]], far ? 5 : 6);
  b.ground(-1e4);
  const n = far ? 3 : 5;
  for (let i = 0; i < n; i++) {
    const t = i / (n - 1);
    const y = H * (0.3 + 0.62 * t);
    const full = Math.sin(Math.PI * (0.18 + 0.72 * t));
    const rr = R * (0.55 + 0.5 * full);
    const ph = r() * 10;
    b.seedOf(r()).paint(leaf, K.LEAF, 0);
    b.blob((r() - 0.5) * R * 0.3, y, (r() - 0.5) * R * 0.3, rr, H * (far ? 0.24 : 0.15), rr, 1, (px, py, pz) => 1 + 0.1 * Math.sin(px * 3.1 + ph) * Math.sin(pz * 2.7 + py * 3.3));
  }
}

function fruitTree(b, r, H, R, far, leaf) {
  const g = 0.11 + R * 0.035;
  b.paint(C.bark, K.TIMBER, 0);
  b.lathe(far ? [[g * 1.2, -0.3], [g * 0.7, H * 0.9]] : [[g * 1.7, -0.3], [g, 0.3], [g * 0.8, H * 0.9]], far ? 5 : 6);
  if (!far)
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * TAU + r() * 1.2;
      b.rod(0, H * 0.78, 0, Math.cos(a) * R * 0.55, H + R * 0.2, Math.sin(a) * R * 0.55, g * 0.5, g * 0.22, 4, 0);
    }
  b.ground(-1e4);
  const clumps = [[0, H + R * 0.5, 0, R, 1]];
  const ring = far ? 2 : 4;
  for (let i = 0; i < ring; i++) {
    const a = (i / ring) * TAU + r() * 0.8;
    clumps.push([Math.cos(a) * R * 0.55, H + R * (0.2 + r() * 0.25), Math.sin(a) * R * 0.55, R * (0.6 + r() * 0.15), 1]);
  }
  leafClumps(b, r, clumps, leaf);
  if (far) return;
  // the fruit, hanging on the outside of the crown, and a few that have dropped in the grass at its foot
  const n = 12 + Math.floor(r() * 8);
  const red = r() < 0.55;
  b.paint(red ? C.fruitRed : C.fruitGold, K.PLAIN, 0);
  for (let i = 0; i < n; i++) {
    const a = r() * TAU;
    const e = r() * 1.1 - 0.25;
    const d = R * (0.78 + r() * 0.3);
    const s = 0.09 + r() * 0.035;
    b.blob(Math.cos(a) * Math.cos(e) * d, H + R * 0.45 + Math.sin(e) * R * 0.55, Math.sin(a) * Math.cos(e) * d, s, s, s, 0);
  }
  for (let i = 0, m = 2 + Math.floor(r() * 3); i < m; i++) {
    const a = r() * TAU;
    const d = R * (0.5 + r() * 0.55);
    b.blob(Math.cos(a) * d, 0.06, Math.sin(a) * d, 0.1, 0.09, 0.1, 0);
  }
}

function willowTree(b, r, H, R, far, leaf) {
  const g = 0.2 + R * 0.05;
  b.paint(C.bark, K.TIMBER, 0);
  b.lathe(far ? [[g * 1.4, -0.3], [g * 0.7, H * 0.9]] : [[g * 2.1, -0.35], [g * 1.25, 0.3], [g, 1.2], [g * 0.9, H * 0.7], [g * 0.6, H * 0.95]], far ? 5 : 7);
  const boughs = [];
  const nb = far ? 0 : 5;
  for (let i = 0; i < nb; i++) {
    const a = (i / nb) * TAU + r() * 0.8;
    const len = R * (0.7 + r() * 0.3);
    const e = [Math.cos(a) * len, H + R * (0.35 + r() * 0.25), Math.sin(a) * len];
    b.rod(0, H * 0.75, 0, e[0], e[1], e[2], g * 0.55, g * 0.2, 5, 0);
    boughs.push(e);
  }
  b.ground(-1e4);
  const clumps = [[0, H + R * 0.45, 0, R * 0.8, 1]];
  if (far) {
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * TAU + r();
      clumps.push([Math.cos(a) * R * 0.7, H + R * 0.05, Math.sin(a) * R * 0.7, R * 0.55, 1]);
    }
  } else {
    for (const e of boughs) clumps.push([e[0], e[1] - R * 0.1, e[2], R * 0.5, 1]);
    // the hanging curtains: tall thin lobes round the crown, each ending a little above the grass
    const n = 9;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * TAU + r() * 0.5;
      const d = R * (0.72 + r() * 0.28);
      const top = H + R * 0.4;
      const bottom = Math.max(0.9 + r() * 0.6, top - R * (0.9 + r() * 0.5));
      const w = 0.3 + r() * 0.12;
      b.seedOf(r()).paint(leaf, K.LEAF, 0);
      b.blob(Math.cos(a) * d, (top + bottom) / 2, Math.sin(a) * d, w, (top - bottom) / 2, w, 1);
    }
  }
  leafClumps(b, r, clumps, leaf);
}

function birchTree(b, r, H, R, far, leaf) {
  const g = 0.1 + R * 0.03;
  b.paint([0.86, 0.84, 0.78], K.TIMBER, 0);
  b.lathe(far ? [[g * 1.2, -0.3], [g * 0.5, H * 0.95]] : [[g * 1.5, -0.3], [g, 0.4], [g * 0.8, H * 0.55], [g * 0.35, H * 0.97]], far ? 5 : 6);
  if (!far)
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * TAU + r() * 0.9;
      const y0 = H * (0.5 + r() * 0.2);
      b.rod(0, y0, 0, Math.cos(a) * R * 0.6, y0 + R * 0.55, Math.sin(a) * R * 0.6, g * 0.45, g * 0.16, 4, 0);
    }
  b.ground(-1e4);
  // a loose, airy oval: small clumps on a spiral up the white trunk, the last one at its tip
  const n = far ? 4 : 7;
  const clumps = [];
  for (let i = 0; i < n; i++) {
    const t = i / (n - 1);
    const a = i * 2.39996 + r() * 0.5;
    const d = i === n - 1 ? 0 : R * (0.58 - 0.32 * t) * (0.7 + r() * 0.5);
    clumps.push([Math.cos(a) * d, H * (0.6 + 0.42 * t) + R * 0.25, Math.sin(a) * d, R * (0.52 - 0.14 * t) * (0.85 + r() * 0.3), 1]);
  }
  leafClumps(b, r, clumps, leaf);
}

/** A tree at (x, y, z): kind broad | pine | poplar | fruit | willow | birch. o: { kind, H, R, far } */
export function tree(b, x, y, z, seed, o = {}) {
  const kind = o.kind || 'broad';
  const far = !!o.far;
  const H = o.H ?? 3;
  const R = o.R ?? 2.4;
  const r = rng(Math.floor(seed * 1e6) + 91);
  const leaf = LEAVES[kind] || C.leaf;
  b.place(x, y, z, r() * TAU).seedOf(seed).ground(y).still();
  if (kind === 'pine') pineTree(b, r, H, R, far, leaf);
  else if (kind === 'poplar') poplarTree(b, r, H, R, far, leaf);
  else if (kind === 'fruit') fruitTree(b, r, H, R, far, leaf);
  else if (kind === 'willow') willowTree(b, r, H, R, far, leaf);
  else if (kind === 'birch') birchTree(b, r, H, R, far, leaf);
  else broadTree(b, r, H, R, far, leaf);
}
