// Buildings beside the road: village houses, the chapel, a woodcutter's hut, a boathouse, a water mill's house.
// The painting is healing / painted-valley's village.js (limewash, tiles drawn from the roof's own coordinates,
// stains, a drawn line at each corner, the eaves' shadow), carried by the vertex attributes of geom.js; this file
// adds what a house seen from five metres needs and a far one never did: eaves with a thickness, framed windows with
// sills and shutters, flower boxes, doors in stone surrounds, chimneys with caps.
//
// Local frame of a building: origin at the middle of its footprint on its pad, +z toward the road (its front),
// x along the road. W across the front, D deep, eaves at H.

import { K, rng } from './geom.js';
import { C, FLOWERS, shadeBy } from './palette.js';

const FOOT = -1.4; // walls go this far into the ground, so a house on a slope has no gap under it

/** One wall from (x0,z0) to (x1,z1) (left to right seen from outside), foot to eaves; painted as limewash. */
function wall(b, x0, z0, x1, z1, H, paint) {
  const len = Math.hypot(x1 - x0, z1 - z0);
  const hl = len / 2;
  b.paint(paint, K.WALL, Math.min(1, hl / 25.5));
  b.face(
    [
      [x0, FOOT, z0],
      [x1, FOOT, z1],
      [x1, H, z1],
      [x0, H, z0],
    ],
    [
      [FOOT / H, -hl, FOOT],
      [FOOT / H, hl, FOOT],
      [1, hl, H],
      [1, -hl, H],
    ],
  );
}

/** Work in a wall's own frame: origin at the wall's foot in its middle, x along it, z out of it. */
function onWall(b, which, W, D, fn) {
  b.push();
  if (which === 'front') b.translate(0, 0, D / 2);
  else if (which === 'back') b.translate(0, 0, -D / 2).rotY(Math.PI);
  else if (which === 'right') b.translate(W / 2, 0, 0).rotY(Math.PI / 2);
  else b.translate(-W / 2, 0, 0).rotY(-Math.PI / 2);
  fn();
  b.pop();
}

/** A window in a wall's frame at (x, y) (its middle), w x h: frame, glass, sill, maybe shutters and a flower box. */
export function windowAt(b, x, y, w, h, o) {
  const { trim, shutter, box, lit, seed, detail = 1 } = o;
  const x0 = x - w / 2;
  const x1 = x + w / 2;
  const y0 = y - h / 2;
  const y1 = y + h / 2;
  // the glass sits a little in from the frame
  b.paint([0.1, 0.12, 0.16], K.GLASS, lit ? 1 : 0).seedOf(seed);
  b.face(
    [
      [x0, y0, 0.03],
      [x1, y0, 0.03],
      [x1, y1, 0.03],
      [x0, y1, 0.03],
    ],
    [
      [0, 0, 0],
      [0, 1, 0],
      [0, 1, 1],
      [0, 0, 1],
    ],
  );
  // the frame: jambs, head, and a sill that stands out and throws a line of shadow
  b.paint(trim, K.PLAIN, 0);
  const t = 0.08;
  b.box(x0 - t, y0, 0, x0, y1, 0.09, 16 | 4);
  b.box(x1, y0, 0, x1 + t, y1, 0.09, 16 | 4);
  b.box(x0 - t, y1, 0, x1 + t, y1 + 0.1, 0.1, 16);
  b.paint(shadeBy(trim, 0.92), K.PLAIN, 0);
  b.box(x0 - 0.14, y0 - 0.09, 0, x1 + 0.14, y0, 0.17, 16);
  if (shutter) {
    // open shutters, flat against the wall, boards upright
    b.paint(shutter, K.WOOD, 1).seedOf(seed * 3.1);
    const sw = w / 2 + 0.04;
    b.box(x0 - t - sw - 0.02, y0, 0.01, x0 - t - 0.02, y1, 0.055, 16);
    b.box(x1 + t + 0.02, y0, 0.01, x1 + t + 0.02 + sw, y1, 0.055, 16);
  }
  if (box) {
    // a flower box on brackets under the sill, spilling over
    b.paint(box.paint, K.WOOD, 0);
    b.box(x0 - 0.05, y0 - 0.33, 0.04, x1 + 0.05, y0 - 0.12, 0.3, 16);
    if (detail > 0.5) {
      const r = rng(Math.floor(seed * 1e6) + 7);
      const n = Math.max(3, Math.round(w / 0.22));
      for (let i = 0; i < n; i++) {
        const fx = x0 + ((i + 0.5) / n) * w;
        b.paint([0.16, 0.36, 0.1], K.LEAF, 0.5);
        b.blob(fx, y0 - 0.1, 0.17, 0.13, 0.1, 0.1, 0);
        b.paint(box.flowers[i % box.flowers.length], K.FLOWER, 0);
        b.blob(fx + (r() - 0.5) * 0.08, y0 - 0.04 + r() * 0.05, 0.2 + r() * 0.06, 0.07, 0.06, 0.06, 0);
      }
    }
  }
}

/** A door in a wall's frame, its middle at x: planked door in a dressed-stone surround, a step. */
function doorAt(b, x, o) {
  const w = 1.0;
  const h = 2.15;
  const x0 = x - w / 2;
  const x1 = x + w / 2;
  b.paint(o.door, K.DOOR, 0).seedOf(o.seed);
  b.face(
    [
      [x0, 0, 0.04],
      [x1, 0, 0.04],
      [x1, h, 0.04],
      [x0, h, 0.04],
    ],
    [
      [0, 0, 0],
      [0, 1, 0],
      [0, 1, 1],
      [0, 0, 1],
    ],
  );
  b.paint(o.stone, K.BRICK, 0);
  b.box(x0 - 0.2, 0, 0, x0, h + 0.05, 0.11, 16 | 4);
  b.box(x1, 0, 0, x1 + 0.2, h + 0.05, 0.11, 16 | 4);
  b.box(x0 - 0.26, h + 0.05, 0, x1 + 0.26, h + 0.3, 0.13, 16);
  b.paint(C.stoneLight, K.STONE, 0);
  b.box(x0 - 0.3, -0.3, 0, x1 + 0.3, 0.12, 0.55, 16);
  if (o.lamp) {
    // a little lamp by the door, lit at dusk
    b.paint(C.iron, K.METAL, 0);
    b.box(x1 + 0.36, h - 0.05, 0.02, x1 + 0.42, h + 0.12, 0.22, 16);
    b.paint(C.flame, K.GLOW, 0.8);
    b.box(x1 + 0.3, h - 0.32, 0.14, x1 + 0.5, h - 0.04, 0.34, 0);
    b.paint(C.iron, K.METAL, 0);
    b.box(x1 + 0.28, h - 0.04, 0.12, x1 + 0.52, h + 0.0, 0.36, 0);
  }
  if (o.canopy) {
    // a small tiled hood over the door
    b.paint(o.roof, K.ROOF, 0);
    b.push().translate(x, h + 0.42, 0);
    b.face(
      [
        [-0.85, 0.0, 0.75],
        [0.85, 0.0, 0.75],
        [0.85, 0.32, 0.0],
        [-0.85, 0.32, 0.0],
      ],
      [
        [0, -0.85, 0],
        [0, 0.85, 0],
        [1, 0.85, 0.82],
        [1, -0.85, 0.82],
      ],
    );
    b.paint(C.woodDark, K.WOOD, 0);
    b.face([[-0.85, -0.06, 0.75], [0.85, -0.06, 0.75], [0.85, 0, 0.75], [-0.85, 0, 0.75]]);
    b.pop();
  }
  if (o.pots) {
    b.paint(C.terracotta, K.PLAIN, 0);
    for (const sx of [-1, 1]) {
      if (o.pots < 2 && sx < 0) continue;
      b.push().translate(x + sx * (w / 2 + 0.55), 0, 0.42);
      b.cyl(0, 0, 0, 0.17, 0.22, 0.36, 7, 0);
      b.paint([0.15, 0.34, 0.1], K.LEAF, 0.5);
      b.blob(0, 0.5, 0, 0.28, 0.24, 0.28, 0);
      b.paint(o.flowers || C.fRed, K.FLOWER, 0);
      b.blob(0.06, 0.66, 0.08, 0.1, 0.08, 0.1, 0);
      b.blob(-0.1, 0.6, -0.04, 0.09, 0.07, 0.09, 0);
      b.paint(C.terracotta, K.PLAIN, 0);
      b.pop();
    }
  }
}

/**
 * A pitched roof in the roof's own frame: ridge along x (half length L), slopes down to the eaves at z = +-S, eaves
 * at H, ridge R above them. oe: overhang at the eaves, og: at the gable ends. With its thickness, fascia and a
 * ridge of capping tiles.
 */
function gableRoof(b, L, S, H, R, oe, og, roof) {
  const th = 0.16;
  const yE = H - (R * oe) / S;
  const yR = H + R;
  const slopeLen = Math.hypot(S + oe, R + (R * oe) / S);
  const x0 = -L - og;
  const x1 = L + og;
  const tv = th * (slopeLen / (S + oe)); // the slab's thickness, measured upright
  for (const side of [1, -1]) {
    const zE = side * (S + oe);
    // top: tiles, up 0 at the eaves to 1 at the ridge, v along the slope
    b.paint(roof, K.ROOF, 0);
    const P = side > 0 ? [[x0, yE, zE], [x1, yE, zE], [x1, yR, 0], [x0, yR, 0]] : [[x1, yE, zE], [x0, yE, zE], [x0, yR, 0], [x1, yR, 0]];
    const U =
      side > 0
        ? [[0, x0, 0], [0, x1, 0], [1, x1, slopeLen], [1, x0, slopeLen]]
        : [[0, -x1, 0], [0, -x0, 0], [1, -x0, slopeLen], [1, -x1, slopeLen]];
    b.face(P, U);
    // the underside (soffit), in its own shadow
    b.paint(shadeBy(C.woodDark, 0.8), K.WOOD, 1);
    const Q = P.map((p) => [p[0], p[1] - tv, p[2]]);
    b.face([Q[1], Q[0], Q[3], Q[2]]);
    // the fascia along the eaves
    b.paint(shadeBy(C.woodDark, 1.1), K.WOOD, 0);
    b.face(side > 0 ? [Q[0], Q[1], P[1], P[0]] : [Q[0], Q[1], P[1], P[0]]);
    // the verges at both ends
    b.face(side > 0 ? [Q[3], Q[0], P[0], P[3]] : [Q[3], Q[0], P[0], P[3]]);
    b.face(side > 0 ? [Q[1], Q[2], P[2], P[1]] : [Q[1], Q[2], P[2], P[1]]);
  }
  // capping tiles along the ridge
  b.paint(shadeBy(roof, 0.86), K.ROOF, 0);
  b.push().translate(0, yR + 0.02, 0);
  b.rotZ(-Math.PI / 2);
  b.cyl(0, x0 - 0.04, 0, 0.13, 0.13, x1 + 0.04, 6, 3, 0);
  b.pop();
}

/** The gable ends' triangles of wall, in the roof's frame (x = +-L). */
function gableEnds(b, L, S, H, R, paint) {
  b.paint(paint, K.GABLE, 0);
  b.face([[L, H, S], [L, H, -S], [L, H + R, 0]], [[0, -S, H], [0, S, H], [1, 0, H + R]]);
  b.face([[-L, H, -S], [-L, H, S], [-L, H + R, 0]], [[0, -S, H], [0, S, H], [1, 0, H + R]]);
}

/** A hipped roof: four slopes to a short ridge along x. */
function hipRoof(b, L, S, H, R, o, roof) {
  const x = L + o;
  const z = S + o;
  const y = H - (R * o) / S;
  const ridge = Math.max(0, L - S);
  const yR = H + R;
  const slope = Math.hypot(z, yR - y);
  b.paint(roof, K.ROOF, 0);
  b.face([[-x, y, z], [x, y, z], [ridge, yR, 0], [-ridge, yR, 0]], [[0, -x, 0], [0, x, 0], [1, ridge, slope], [1, -ridge, slope]]);
  b.face([[x, y, -z], [-x, y, -z], [-ridge, yR, 0], [ridge, yR, 0]], [[0, -x, 0], [0, x, 0], [1, ridge, slope], [1, -ridge, slope]]);
  b.face([[x, y, z], [x, y, -z], [ridge, yR, 0]], [[0, -z, 0], [0, z, 0], [1, 0, slope]]);
  b.face([[-x, y, -z], [-x, y, z], [-ridge, yR, 0]], [[0, -z, 0], [0, z, 0], [1, 0, slope]]);
  b.paint(shadeBy(C.woodDark, 1.1), K.WOOD, 0);
  const d = 0.16;
  b.face([[-x, y - d, z], [x, y - d, z], [x, y, z], [-x, y, z]]);
  b.face([[x, y - d, -z], [-x, y - d, -z], [-x, y, -z], [x, y, -z]]);
  b.face([[x, y - d, z], [x, y - d, -z], [x, y, -z], [x, y, z]]);
  b.face([[-x, y - d, -z], [-x, y - d, z], [-x, y, z], [-x, y, -z]]);
  if (ridge > 0.05) {
    b.paint(shadeBy(roof, 0.86), K.ROOF, 0);
    b.push().translate(0, yR + 0.02, 0).rotZ(-Math.PI / 2);
    b.cyl(0, -ridge - 0.1, 0, 0.12, 0.12, ridge + 0.1, 6, 3, 0);
    b.pop();
  }
}

/** A chimney standing out of a roof at (x, z) in the house frame, from y0 (inside the roof) to y1. */
function chimney(b, x, z, y0, y1, paint) {
  b.paint(paint, K.BRICK, 0);
  b.box(x - 0.32, y0, z - 0.32, x + 0.32, y1, z + 0.32, 4 | 8);
  b.paint(C.stoneLight, K.STONE, 0);
  b.box(x - 0.42, y1, z - 0.42, x + 0.42, y1 + 0.1, z + 0.42, 4);
  b.paint(C.terracotta, K.PLAIN, 0);
  b.cyl(x + 0.08, y1 + 0.1, z, 0.11, 0.09, y1 + 0.42, 7, 0);
  b.paint([0.05, 0.04, 0.04], K.PLAIN, 0);
  b.disc(x + 0.08, y1 + 0.4, z, 0.075, 7);
}

/** Windows set out along one wall in bays, storey by storey; a door in one bay of the front. */
function fenestrate(b, len, h, rnd, o) {
  const bays = Math.max(1, Math.floor((len - 1.0) / 2.35));
  const step = len / bays;
  const doorBay = o.door ? (bays === 1 ? 0 : rnd.int(0, bays - 1)) : -1;
  for (let st = 0; st < o.storeys; st++) {
    for (let i = 0; i < bays; i++) {
      const x = -len / 2 + step * (i + 0.5);
      if (st === 0 && i === doorBay) {
        doorAt(b, x, { ...o, seed: rnd() });
        continue;
      }
      if (rnd() < (st === 0 ? 0.12 : 0.18)) continue;
      const w = st === 0 ? 0.86 : 0.8;
      const wh = st === 0 ? 1.18 : 1.06;
      const y = st === 0 ? 1.6 : 3.0 * st + 1.5;
      if (y + wh / 2 + 0.3 > h) continue;
      windowAt(b, x, y, w, wh, {
        trim: o.trim,
        shutter: o.shutters ? o.shutter : null,
        box: o.boxes && rnd() < (st > 0 ? 0.75 : 0.35) ? { paint: o.boxPaint, flowers: o.flowers } : null,
        lit: rnd() < 0.62,
        seed: rnd(),
        detail: o.detail,
      });
    }
  }
}

/**
 * A house. h = { x, y, z, yaw, w, d, storeys, roof: 'side'|'front'|'hip', wall, roofC, door, shutter, seed,
 * shutters, boxes, chimneys: [[x, z]...] (house frame), smoke: bool } . Returns chimney tops (world) for smoke.
 */
export function house(b, h, detail = 1) {
  const r = rng(Math.floor(h.seed * 1e6) + 3);
  const W = h.w;
  const D = h.d;
  const H = h.storeys === 1 ? 3.2 + r() * 0.3 : 5.9 + r() * 0.4;
  const R = (h.roof === 'front' ? W / 2 : D / 2) * (0.62 + r() * 0.2);
  b.ground(-1e4).seedOf(h.seed).still();
  b.place(h.x, h.y, h.z, h.yaw);
  wall(b, -W / 2, D / 2, W / 2, D / 2, H, h.wall);
  wall(b, W / 2, -D / 2, -W / 2, -D / 2, H, h.wall);
  wall(b, W / 2, D / 2, W / 2, -D / 2, H, h.wall);
  wall(b, -W / 2, -D / 2, -W / 2, D / 2, H, h.wall);
  const o = {
    storeys: h.storeys,
    trim: C.trim,
    shutter: h.shutter,
    shutters: h.shutters,
    boxes: h.boxes,
    boxPaint: r() < 0.5 ? C.terracotta : h.shutter,
    flowers: [FLOWERS[r.int(0, FLOWERS.length - 1)], FLOWERS[r.int(0, FLOWERS.length - 1)], C.fRed],
    door: h.door,
    stone: C.stoneLight,
    roof: h.roofC,
    lamp: r() < 0.4,
    canopy: r() < 0.3,
    pots: r() < 0.55 ? r.int(1, 2) : 0,
    detail,
  };
  onWall(b, 'front', W, D, () => fenestrate(b, W, H, r, { ...o, door: true }));
  onWall(b, 'right', W, D, () => fenestrate(b, D, H, r, { ...o, door: false, boxes: false }));
  onWall(b, 'left', W, D, () => fenestrate(b, D, H, r, { ...o, door: false, boxes: false }));
  // the roof
  b.push();
  if (h.roof === 'front') b.rotY(Math.PI / 2);
  const L = h.roof === 'front' ? D / 2 : W / 2;
  const S = h.roof === 'front' ? W / 2 : D / 2;
  if (h.roof === 'hip') hipRoof(b, L, S, H, R, 0.45, h.roofC);
  else {
    gableEnds(b, L, S, H, R, h.wall);
    gableRoof(b, L, S, H, R, 0.45, 0.32, h.roofC);
    // a small window up in a gable (the one facing the road when the gable does)
    if (detail > 0.5 && R > 1.6) {
      if (h.roof === 'front') b.push().translate(-L, 0, 0).rotY(-Math.PI / 2);
      else b.push().translate(L, 0, 0).rotY(Math.PI / 2);
      windowAt(b, 0, H + R * 0.36, 0.56, 0.66, { trim: C.trim, lit: r() < 0.4, seed: r(), detail });
      b.pop();
    }
  }
  b.pop();
  // chimneys
  const tops = [];
  const nCh = h.chimneys ?? (W > 8 && r() < 0.4 ? 2 : 1);
  for (let i = 0; i < nCh; i++) {
    const along = (i === 0 ? 1 : -1) * (L - 0.9 - r() * 0.6);
    const across = (r() - 0.5) * S * 0.5;
    const cx = h.roof === 'front' ? across : along;
    const cz = h.roof === 'front' ? -along : across;
    const top = H + R * (1 - Math.abs(across) / S) + 0.7 + r() * 0.5;
    chimney(b, cx, cz, H + R * (1 - Math.abs(across) / S) - 1.2, top, h.chimneyC || [0.72, 0.56, 0.46]);
    const w = b.world(cx + 0.08, top + 0.45, cz, [0, 0, 0]);
    tops.push(w);
  }
  return { tops, H, R };
}

/** The chapel: a nave with a slate roof and a square tower with a pointed cap, a bell in its opening. */
export function chapel(b, c, detail = 1) {
  const r = rng(Math.floor(c.seed * 1e6) + 11);
  const W = 7;
  const D = 13;
  const H = 6.2;
  const R = 3.6;
  b.ground(-1e4).seedOf(c.seed).still();
  b.place(c.x, c.y, c.z, c.yaw);
  // the nave runs back from the road; its gable faces the road
  wall(b, -W / 2, D / 2, W / 2, D / 2, H, c.wall);
  wall(b, W / 2, -D / 2, -W / 2, -D / 2, H, c.wall);
  wall(b, W / 2, D / 2, W / 2, -D / 2, H, c.wall);
  wall(b, -W / 2, -D / 2, -W / 2, D / 2, H, c.wall);
  b.push().rotY(Math.PI / 2);
  gableEnds(b, D / 2, W / 2, H, R, c.wall);
  gableRoof(b, D / 2, W / 2, H, R, 0.4, 0.3, c.roof);
  b.pop();
  // tall arched windows down the sides, a round window and the door in the front
  for (const side of ['right', 'left']) {
    onWall(b, side, W, D, () => {
      for (let i = -1; i <= 1; i++) windowAt(b, i * 3.6, 3.2, 0.9, 2.2, { trim: C.trim, lit: r() < 0.5, seed: r(), detail });
    });
  }
  onWall(b, 'front', W, D, () => {
    doorAt(b, 0, { door: [0.3, 0.2, 0.12], stone: C.stoneLight, seed: r(), lamp: true });
    windowAt(b, 0, H + 1.0, 1.0, 1.0, { trim: C.trim, lit: true, seed: r(), detail });
  });
  // the tower beside the front, a little taller each time
  const T = 4.2;
  const TH = 13 + r() * 3;
  b.push().translate(W / 2 + T / 2 - 0.4, 0, D / 2 - T / 2 - 0.6);
  wall(b, -T / 2, T / 2, T / 2, T / 2, TH, c.wall);
  wall(b, T / 2, -T / 2, -T / 2, -T / 2, TH, c.wall);
  wall(b, T / 2, T / 2, T / 2, -T / 2, TH, c.wall);
  wall(b, -T / 2, -T / 2, -T / 2, T / 2, TH, c.wall);
  // belfry openings (dark) and a bell
  for (const which of ['front', 'back', 'left', 'right']) {
    onWall(b, which, T, T, () => {
      b.paint([0.05, 0.05, 0.07], K.PLAIN, 0);
      b.face([[-0.6, TH - 3.0, 0.02], [0.6, TH - 3.0, 0.02], [0.6, TH - 1.1, 0.02], [-0.6, TH - 1.1, 0.02]]);
      b.paint(C.stoneLight, K.BRICK, 0);
      b.box(-0.8, TH - 3.2, 0, 0.8, TH - 3.0, 0.16, 16);
      b.box(-0.8, TH - 1.1, 0, 0.8, TH - 0.9, 0.12, 16);
    });
  }
  b.paint([0.62, 0.46, 0.2], K.METAL, 0);
  b.lathe([[0.02, TH - 2.6], [0.5, TH - 2.55], [0.42, TH - 2.2], [0.3, TH - 1.7], [0.05, TH - 1.55]], 9);
  // a clock face on the front
  onWall(b, 'front', T, T, () => {
    b.paint(C.trim, K.PLAIN, 0);
    b.push().translate(0, TH - 4.6, 0.04).rotX(Math.PI / 2);
    b.disc(0, 0, 0, 0.62, 16);
    b.pop();
    b.paint(C.iron, K.METAL, 0);
    b.box(-0.03, TH - 4.6, 0.05, 0.03, TH - 4.15, 0.08, 0);
    b.box(-0.03, TH - 4.63, 0.05, 0.32, TH - 4.57, 0.08, 0);
  });
  // the cap: a pyramid of slate (or tiles) and a little cross
  b.paint(c.capC || c.roof, K.ROOF, 0);
  const k = T / 2 + 0.35;
  const top = [0, TH + 6.5, 0];
  const base = [[-k, TH, k], [k, TH, k], [k, TH, -k], [-k, TH, -k]];
  const sl = Math.hypot(k, 6.5);
  for (let i = 0; i < 4; i++) {
    const p = base[i];
    const q = base[(i + 1) % 4];
    b.face([p, q, top], [[0, -k, 0], [0, k, 0], [1, 0, sl]]);
  }
  b.paint(C.iron, K.METAL, 0);
  b.box(-0.05, TH + 6.4, -0.05, 0.05, TH + 7.6, 0.05, 4);
  b.box(-0.35, TH + 7.1, -0.05, 0.35, TH + 7.2, 0.05, 4);
  b.pop();
  return { tops: [] };
}

/** A small log hut with a shingled roof, a stone chimney and a door (woods, lake). */
export function hut(b, h, detail = 1) {
  const r = rng(Math.floor(h.seed * 1e6) + 5);
  const W = h.w || 4.6;
  const D = h.d || 3.8;
  const H = 2.5;
  const R = 1.7;
  b.ground(-1e4).seedOf(h.seed).still();
  b.place(h.x, h.y, h.z, h.yaw);
  // log walls: boards laid level, in the paint of weathered logs
  b.paint(h.logs || [0.46, 0.33, 0.21], K.WOOD, 0);
  b.box(-W / 2, FOOT, -D / 2, W / 2, H, D / 2, 4 | 8);
  // log ends at the corners
  b.paint(C.cutWood, K.ENDGRAIN, 0.6);
  for (const [sx, sz] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) {
    for (let y = 0.15; y < H; y += 0.3) {
      b.push().translate(sx * (W / 2 + 0.02), y, sz * (D / 2 + 0.02));
      b.blob(0, 0, 0, 0.16, 0.15, 0.16, 0);
      b.pop();
    }
  }
  b.push().rotY(0);
  gableEnds(b, W / 2, D / 2, H, R, h.logs || [0.46, 0.33, 0.21]);
  b.paint(h.roofC || [0.46, 0.4, 0.34], K.SHINGLE, 0);
  // the roof: shingles
  const oe = 0.4;
  const yE = H - (R * oe) / (D / 2);
  const sl = Math.hypot(D / 2 + oe, R + (R * oe) / (D / 2));
  for (const side of [1, -1]) {
    const zE = side * (D / 2 + oe);
    const x0 = -W / 2 - 0.35;
    const x1 = W / 2 + 0.35;
    const P = side > 0 ? [[x0, yE, zE], [x1, yE, zE], [x1, H + R, 0], [x0, H + R, 0]] : [[x1, yE, zE], [x0, yE, zE], [x0, H + R, 0], [x1, H + R, 0]];
    const U = side > 0 ? [[0, x0, 0], [0, x1, 0], [1, x1, sl], [1, x0, sl]] : [[0, -x1, 0], [0, -x0, 0], [1, -x0, sl], [1, -x1, sl]];
    b.face(P, U);
    b.paint(shadeBy(C.woodDark, 0.8), K.WOOD, 0);
    b.face([[P[1][0], P[1][1] - 0.12, P[1][2]], [P[0][0], P[0][1] - 0.12, P[0][2]], [P[3][0], P[3][1] - 0.12, P[3][2]], [P[2][0], P[2][1] - 0.12, P[2][2]]]);
    b.face([[P[0][0], P[0][1] - 0.12, P[0][2]], [P[1][0], P[1][1] - 0.12, P[1][2]], P[1], P[0]]);
    b.paint(h.roofC || [0.46, 0.4, 0.34], K.SHINGLE, 0);
  }
  b.pop();
  onWall(b, 'front', W, D, () => {
    doorAt(b, -W / 2 + 1.1, { door: [0.36, 0.25, 0.15], stone: [0.5, 0.4, 0.3], seed: r(), lamp: !!h.lamp });
    windowAt(b, W / 2 - 1.2, 1.5, 0.7, 0.8, { trim: [0.5, 0.38, 0.26], lit: true, seed: r(), detail });
  });
  // a stone chimney up the gable end
  b.paint(C.stone, K.DRYSTONE, 0);
  b.box(W / 2 - 0.1, FOOT, -0.45, W / 2 + 0.6, H + R + 0.6, 0.45, 4);
  const top = b.world(W / 2 + 0.25, H + R + 0.8, 0, [0, 0, 0]);
  return { tops: [top] };
}

/** A boathouse on stilts at the water's edge: plank walls, an open door to the water, a shingled roof. */
export function boathouse(b, h, floorY, detail = 1) {
  const r = rng(Math.floor(h.seed * 1e6) + 9);
  const W = 5.2;
  const D = 7.0;
  const H = 3.0;
  const R = 1.9;
  b.ground(-1e4).seedOf(h.seed).still();
  b.place(h.x, floorY, h.z, h.yaw);
  // stilts down into the water
  b.paint(C.woodGrey, K.TIMBER, 0);
  for (const sx of [-1, 1])
    for (const sz of [-1, 0, 1]) b.cyl(sx * (W / 2 - 0.1), -2.6, sz * (D / 2 - 0.2), 0.13, 0.12, 0.05, 6, 0);
  // the deck and plank walls (upright boards), the side to the water open
  b.paint(C.woodGrey, K.WOOD, 0);
  b.box(-W / 2 - 0.3, -0.2, -D / 2 - 0.3, W / 2 + 0.3, 0.0, D / 2 + 0.3, 0);
  b.paint(h.boards || [0.5, 0.32, 0.22], K.WOOD, 1);
  b.box(-W / 2, 0, -D / 2, -W / 2 + 0.12, H, D / 2, 4 | 8);
  b.box(W / 2 - 0.12, 0, -D / 2, W / 2, H, D / 2, 4 | 8);
  b.box(-W / 2, 0, -D / 2, W / 2, H, -D / 2 + 0.12, 4 | 8);
  // the front to the water: posts and a lintel over the opening
  b.box(-W / 2, 0, D / 2 - 0.12, -W / 2 + 0.8, H, D / 2, 4 | 8);
  b.box(W / 2 - 0.8, 0, D / 2 - 0.12, W / 2, H, D / 2, 4 | 8);
  b.box(-W / 2, H - 0.7, D / 2 - 0.12, W / 2, H, D / 2, 4 | 8);
  b.paint([0.04, 0.05, 0.06], K.PLAIN, 0);
  b.face([[-W / 2 + 0.8, 0, D / 2 - 0.4], [W / 2 - 0.8, 0, D / 2 - 0.4], [W / 2 - 0.8, H - 0.7, D / 2 - 0.4], [-W / 2 + 0.8, H - 0.7, D / 2 - 0.4]]);
  // gables and a shingled roof, ridge running to the water
  b.push().rotY(Math.PI / 2);
  b.paint(h.boards || [0.5, 0.32, 0.22], K.WOOD, 1);
  b.face([[D / 2, H, W / 2], [D / 2, H, -W / 2], [D / 2, H + R, 0]], [[0, -W / 2, H], [0, W / 2, H], [1, 0, H + R]]);
  b.face([[-D / 2, H, -W / 2], [-D / 2, H, W / 2], [-D / 2, H + R, 0]], [[0, -W / 2, H], [0, W / 2, H], [1, 0, H + R]]);
  const oe = 0.4;
  const S = W / 2;
  const yE = H - (R * oe) / S;
  const sl = Math.hypot(S + oe, R + (R * oe) / S);
  for (const side of [1, -1]) {
    const zE = side * (S + oe);
    const x0 = -D / 2 - 0.4;
    const x1 = D / 2 + 0.4;
    const P = side > 0 ? [[x0, yE, zE], [x1, yE, zE], [x1, H + R, 0], [x0, H + R, 0]] : [[x1, yE, zE], [x0, yE, zE], [x0, H + R, 0], [x1, H + R, 0]];
    const U = side > 0 ? [[0, x0, 0], [0, x1, 0], [1, x1, sl], [1, x0, sl]] : [[0, -x1, 0], [0, -x0, 0], [1, -x0, sl], [1, -x1, sl]];
    b.paint(h.roofC || [0.42, 0.38, 0.34], K.SHINGLE, 0);
    b.face(P, U);
    b.paint(shadeBy(C.woodDark, 0.8), K.WOOD, 0);
    b.face([[P[1][0], P[1][1] - 0.12, P[1][2]], [P[0][0], P[0][1] - 0.12, P[0][2]], [P[3][0], P[3][1] - 0.12, P[3][2]], [P[2][0], P[2][1] - 0.12, P[2][2]]]);
    b.face([[P[0][0], P[0][1] - 0.12, P[0][2]], [P[1][0], P[1][1] - 0.12, P[1][2]], P[1], P[0]]);
  }
  b.pop();
  // a lantern by the opening, lit at night
  b.paint(C.flame, K.GLOW, 0.9);
  b.box(W / 2 - 0.5, H - 1.0, D / 2 + 0.02, W / 2 - 0.3, H - 0.72, D / 2 + 0.2, 0);
  void r;
  void detail;
  return { tops: [] };
}
