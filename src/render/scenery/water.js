// Water beside and under the road.
//
//  Brooks and ditches: every 'gap' the spawner cuts for a brook or a ditch gets a channel across the land
//  (planSegment, from terrain.js's brookFeature: its course and width) whose water level follows the land, running
//  downhill from the high side to the low side, and a ribbon of flowing water down it (buildSegment).
//  The lake: the terrain digs a basin under a lake stretch; its calm sheet is laid per chunk on the ground's own grid
//  (buildChunk), so the shore line and the shallows match the land exactly. The boardwalk's posts and stringers stand
//  in it, lily pads float on it.
//
// One water material for all of it (shaders.js WATER); brooks of a stretch are one mesh, a lake chunk one mesh.

import { CFG } from '../../core/config.js';
import { brookFeature } from '../world/terrain.js';
import { K, rng } from './geom.js';
import { C } from './palette.js';

const STEP = 2; // the ground's grid (ground.js): vertices every 2 m on even world coordinates

function smooth(a, b, x) {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

/** What kind of crossing a gap is (or null: no water). Ridge gaps are cracks in the rock; lake gaps are holes. */
export function waterStyle(e) {
  if (e.kind !== 'gap') return null;
  if (e.zone === 'ridge' || e.zone === 'lake' || e.style === 'planks') return null;
  if (e.style === 'brook' || e.zone === 'brook') return 'brook';
  if (e.style === 'ditch') return 'ditch';
  return null;
}

const STYLE = {
  // drop: water below the road where it crosses / below the banks away from the road; depth: bed below the water
  brook: { reach: 70, dropRoad: 0.55, dropSide: 0.42, depth: 0.72, bank: 2.6, speed: 0.75 },
  ditch: { reach: 46, dropRoad: 0.72, dropSide: 0.34, depth: 0.36, bank: 2.0, speed: 0.4 },
};

/**
 * Plan a brook (or ditch) across the road at gap `e`: register its channel with the terrain and return it.
 * The course comes from brookFeature(); the water level is ours: it follows the land, never runs uphill, never
 * floats above its banks, and ends (tapering into the grass) where the land would make it do either.
 */
export function planBrook(ctx, seg, e, style) {
  const P = STYLE[style];
  const base = brookFeature(seg, e, { reach: P.reach, drop: P.dropRoad, depth: P.depth });
  const pts = base.points;
  const n = pts.length;
  const i0 = Math.round((n - 1) / 2); // the crossing
  const terrain = ctx.terrain;
  const roadY = base.waterY + P.dropRoad;
  const lat = (i) => (i - i0) * 4;
  const r = rng(e.id * 7919 + 17);
  const phase = r() * 6;
  const level = new Array(n).fill(NaN);
  const halfs = new Array(n).fill(base.width / 2);
  let iA = i0;
  let iB = i0;
  let tA = 0;
  let tB = 0;
  let minX = Infinity;
  let minZ = Infinity;
  let maxX = -Infinity;
  let maxZ = -Infinity;
  for (const p of pts) {
    minX = Math.min(minX, p[0]);
    maxX = Math.max(maxX, p[0]);
    minZ = Math.min(minZ, p[1]);
    maxZ = Math.max(maxZ, p[1]);
  }
  const pad0 = base.width / 2 + P.bank + 1.5;
  const hit = { i: 0, f: 0, d: 0 };
  const feature = {
    kind: 'brook',
    style,
    segId: seg.id,
    entity: e.id,
    points: pts,
    width: base.width,
    waterY: roadY - P.dropRoad,
    levels: level,
    halfs,
    iA,
    iB,
    i0,
    flow: 1,
    ready: false,
    empty: false,
    busy: false,
    minX: minX - pad0,
    minZ: minZ - pad0,
    maxX: maxX + pad0,
    maxZ: maxZ + pad0,
    /**
     * Work out the water's level along the course from the land as it lies without this channel (sampled through
     * the terrain with this feature switched off): it follows the land, never runs uphill, never floats above its
     * banks, and the brook ends (tapering into the grass) where the land would make it do either. Done lazily, the
     * first time anything asks the land here (or ahead of time by the scenery's planner).
     */
    prepare() {
      if (this.ready || this.busy) return;
      this.busy = true;
      const S = {};
      const land = [];
      for (let i = 0; i < n; i++) {
        const s = terrain.sample(pts[i][0], pts[i][1], S);
        const blocked = (s.seg && s.seg !== seg && s.dist < 14) || s.water > s.y - 0.05;
        land.push({ y: s.y, blocked });
      }
      const want = [];
      for (let i = 0; i < n; i++) {
        let sum = 0;
        let w = 0;
        for (let k = -2; k <= 2; k++) {
          const j = Math.min(n - 1, Math.max(0, i + k));
          const wk = 3 - Math.abs(k);
          sum += land[j].y * wk;
          w += wk;
        }
        const t = Math.abs(lat(i));
        const drop = P.dropRoad + (P.dropSide - P.dropRoad) * smooth(4, 14, t);
        want.push(sum / w - drop);
      }
      want[i0] = roadY - P.dropRoad;
      // which way it runs: from the side whose land stands higher
      let a = 0;
      let b = 0;
      for (let i = 0; i < i0; i++) a += want[i];
      for (let i = i0 + 1; i < n; i++) b += want[i];
      const flow = a / Math.max(1, i0) >= b / Math.max(1, n - 1 - i0) ? 1 : -1; // +1: from low index to high
      level[i0] = want[i0];
      iA = i0;
      iB = i0;
      // upstream the level may only rise (following the land up), and must stay under its banks
      const upDir = flow > 0 ? -1 : 1;
      for (let i = i0 + upDir, prev = level[i0]; i >= 0 && i < n; i += upDir) {
        if (land[i].blocked) break;
        const L = Math.max(prev, Math.min(want[i], prev + 4 * 0.14));
        if (land[i].y - L < 0.22 || land[i].y - L > 3.2) break;
        level[i] = L;
        prev = L;
        if (upDir < 0) iA = i;
        else iB = i;
      }
      // downstream it may only fall
      for (let i = i0 - upDir, prev = level[i0]; i >= 0 && i < n; i -= upDir) {
        if (land[i].blocked) break;
        const L = Math.min(prev, want[i]);
        if (land[i].y - L < 0.22 || land[i].y - L > 3.2) break;
        level[i] = L;
        prev = L;
        if (upDir > 0) iA = i;
        else iB = i;
      }
      // the bed's half width along the course (a ditch narrows to a rill away from the road)
      for (let i = 0; i < n; i++) {
        const t = Math.abs(lat(i));
        const h0 = base.width / 2;
        const h = style === 'ditch' ? h0 + (1.05 - h0) * smooth(5, 16, t) : h0 * (1 + 0.22 * Math.sin(i * 0.9 + phase) * smooth(6, 20, t));
        halfs[i] = Math.max(0.9, h);
      }
      tA = lat(iA);
      tB = lat(iB);
      this.iA = iA;
      this.iB = iB;
      this.flow = flow;
      this.empty = iB - iA < 2;
      // shrink the bounds to the wet part
      let x0 = Infinity;
      let z0 = Infinity;
      let x1 = -Infinity;
      let z1 = -Infinity;
      for (let i = iA; i <= iB; i++) {
        x0 = Math.min(x0, pts[i][0]);
        x1 = Math.max(x1, pts[i][0]);
        z0 = Math.min(z0, pts[i][1]);
        z1 = Math.max(z1, pts[i][1]);
      }
      let hmax = 0;
      for (const h of halfs) hmax = Math.max(hmax, h);
      const pad = hmax + P.bank + 1;
      this.minX = x0 - pad;
      this.maxX = x1 + pad;
      this.minZ = z0 - pad;
      this.maxZ = z1 + pad;
      this.busy = false;
      this.ready = true;
    },
    /** Nearest point of the course (within its wet part): fills hit {i, f, d}. */
    nearest(x, z) {
      let best = Infinity;
      for (let i = iA; i < iB; i++) {
        const ax = pts[i][0];
        const az = pts[i][1];
        const dx = pts[i + 1][0] - ax;
        const dz = pts[i + 1][1] - az;
        const l2 = dx * dx + dz * dz;
        let t = ((x - ax) * dx + (z - az) * dz) / l2;
        t = t < 0 ? 0 : t > 1 ? 1 : t;
        const qx = ax + dx * t - x;
        const qz = az + dz * t - z;
        const d2 = qx * qx + qz * qz;
        if (d2 < best) {
          best = d2;
          hit.i = i;
          hit.f = t;
        }
      }
      hit.d = Math.sqrt(best);
      return hit;
    },
    distance(x, z) {
      if (!this.ready) this.prepare();
      if (this.empty) return Infinity;
      return this.nearest(x, z).d;
    },
    apply(x, z, out) {
      if (!this.ready) {
        // (asked while working out its own levels: the land as it is without the channel)
        if (this.busy) return;
        this.prepare();
      }
      if (this.empty) return;
      const h = this.nearest(x, z);
      const half = halfs[h.i] + (halfs[h.i + 1] - halfs[h.i]) * h.f;
      const d = h.d;
      if (d > half + P.bank + 0.6) return;
      const lv = level[h.i] + (level[h.i + 1] - level[h.i]) * h.f;
      // the brook tapers out into the grass at both ends
      const t = lat(h.i) + 4 * h.f;
      const endK = smooth(tA - 0.01, tA + 7, t) * smooth(tB + 0.01, tB - 7, t);
      const bed = lv - P.depth;
      const bank = smooth(half - 0.35, half + P.bank, d);
      let dug = bed + bank * (out.y - bed);
      dug = out.y + (dug - out.y) * endK;
      if (dug < out.y) out.y = dug;
      if (d < half + 0.9 && endK > 0.3) out.water = Math.max(out.water, lv);
      out.wet = Math.max(out.wet, (1 - smooth(half, half + 3.5, d)) * endK);
      const g = smooth(half + 0.1, half + 1.2, d);
      out.growth *= 1 - (1 - g) * endK;
      out.flowers *= 1 - (1 - smooth(half + 1, half + 3, d)) * endK;
      if (d < half + 1.6 && endK > 0.2) out.blocked = true;
    },
  };
  terrain.addFeature(feature);
  return feature;
}

// ------------------------------------------------------------------------------------------------ ground replica
/** The ground mesh's own height at (x, z): the same grid samples and the same triangles as ground.js. */
export function groundReplica(terrain) {
  const cache = new Map();
  const S = {};
  const H = (i, j) => {
    const k = i * 1000003 + j;
    let y = cache.get(k);
    if (y === undefined) {
      y = terrain.sample(i * STEP, j * STEP, S).y;
      cache.set(k, y);
    }
    return y;
  };
  return (x, z) => {
    const gx = x / STEP;
    const gz = z / STEP;
    const i = Math.floor(gx);
    const j = Math.floor(gz);
    const fx = gx - i;
    const fz = gz - j;
    const a = H(i, j);
    const b = H(i + 1, j);
    const c = H(i, j + 1);
    const d = H(i + 1, j + 1);
    if ((((i + j) % 2) + 2) % 2 === 1) {
      if (fx + fz <= 1) return a + (b - a) * fx + (c - a) * fz;
      return d + (c - d) * (1 - fx) + (b - d) * (1 - fz);
    }
    if (fz >= fx) return a + (c - a) * fz + (d - c) * fx;
    return a + (b - a) * fx + (d - b) * fz;
  };
}

// ------------------------------------------------------------------------------------------------ water meshes
/** A growable store of water vertices (position mesh-local, aWater, aUv) and indices. */
export class WaterStore {
  constructor(ox = 0, oy = 0, oz = 0) {
    this.O = [ox, oy, oz];
    this.pos = [];
    this.wat = [];
    this.uv = [];
    this.idx = [];
    this.n = 0;
    this.bb = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
  }

  vert(x, y, z, depth, speed, fx, fz, u, v, fade) {
    const px = x - this.O[0];
    const py = y - this.O[1];
    const pz = z - this.O[2];
    this.pos.push(px, py, pz);
    this.wat.push(depth, speed, fx, fz);
    this.uv.push(u, v, fade);
    const B = this.bb;
    if (px < B[0]) B[0] = px;
    if (py < B[1]) B[1] = py;
    if (pz < B[2]) B[2] = pz;
    if (px > B[3]) B[3] = px;
    if (py > B[4]) B[4] = py;
    if (pz > B[5]) B[5] = pz;
    return this.n++;
  }

  geometry(THREE) {
    if (!this.idx.length) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('aWater', new THREE.Float32BufferAttribute(this.wat, 4));
    g.setAttribute('aUv', new THREE.Float32BufferAttribute(this.uv, 3));
    g.setIndex(new THREE.Uint16BufferAttribute(this.idx, 1));
    const [x0, y0, z0, x1, y1, z1] = this.bb;
    g.boundingBox = new THREE.Box3(new THREE.Vector3(x0, y0, z0), new THREE.Vector3(x1, y1, z1));
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2), Math.hypot(x1 - x0, y1 - y0, z1 - z0) / 2 + 0.5);
    return g;
  }
}

/**
 * The ribbon of water down a brook's channel (generator: yields as it goes).
 * ground: groundReplica(terrain). Writes into the WaterStore `ws`.
 */
export function* brookRibbon(ws, brook, ground, clock) {
  if (!brook.ready) brook.prepare();
  if (brook.empty) return;
  const P = STYLE[brook.style];
  const pts = brook.points;
  const { iA, iB, levels, halfs, flow } = brook;
  // resample the course every ~1.4 m (by arc length along the polyline)
  const rows = [];
  for (let i = iA; i < iB; i++) {
    const ax = pts[i][0];
    const az = pts[i][1];
    const bx = pts[i + 1][0];
    const bz = pts[i + 1][1];
    const len = Math.hypot(bx - ax, bz - az);
    const m = Math.max(1, Math.round(len / 1.4));
    for (let k = 0; k < m || (i === iB - 1 && k === m); k++) {
      const f = k / m;
      rows.push({ x: ax + (bx - ax) * f, z: az + (bz - az) * f, i, f });
    }
  }
  const nr = rows.length;
  if (nr < 3) return;
  let arc = 0;
  const J = 10;
  const first = ws.n;
  const fades = new Float32Array(nr);
  const lv = new Float32Array(nr);
  // the level along the rows, and where the banks would not hold it (the ribbon fades out there)
  for (let r = 0; r < nr; r++) {
    const R = rows[r];
    const i = Math.min(R.i, levels.length - 2);
    lv[r] = levels[i] + (levels[i + 1] - levels[i]) * R.f;
    const p = rows[Math.max(0, r - 1)];
    const q = rows[Math.min(nr - 1, r + 1)];
    let tx = q.x - p.x;
    let tz = q.z - p.z;
    const tl = Math.hypot(tx, tz) || 1;
    tx /= tl;
    tz /= tl;
    R.tx = tx;
    R.tz = tz;
    const half = halfs[i] + (halfs[i + 1] - halfs[i]) * R.f;
    R.half = half;
    const reach = half + P.bank + 0.4;
    const yl = ground(R.x - tz * reach, R.z + tx * reach);
    const yr = ground(R.x + tz * reach, R.z - tx * reach);
    fades[r] = smooth(lv[r] + 0.02, lv[r] + 0.14, Math.min(yl, yr));
    if (clock.over()) {
      yield;
      clock.start();
    }
  }
  // soften the fade along the course, and taper both ends
  const fsm = new Float32Array(nr);
  for (let r = 0; r < nr; r++) {
    let m = 1;
    for (let k = -3; k <= 3; k++) m = Math.min(m, fades[Math.min(nr - 1, Math.max(0, r + k))] + Math.abs(k) * 0.18);
    const ends = smooth(0, 5, r * 1.4) * smooth(0, 5, (nr - 1 - r) * 1.4);
    fsm[r] = Math.min(1, m) * ends;
  }
  for (let r = 0; r < nr; r++) {
    const R = rows[r];
    if (r > 0) arc += Math.hypot(R.x - rows[r - 1].x, R.z - rows[r - 1].z);
    // the flow runs along the course from the high side; quicker where it falls
    const fdx = R.tx * flow;
    const fdz = R.tz * flow;
    const slope = r > 0 && r < nr - 1 ? Math.abs(lv[r + 1] - lv[r - 1]) / 2.8 : 0;
    const speed = Math.min(2.2, P.speed * (1 + 5 * slope));
    const W = R.half + P.bank * 0.75;
    for (let j = 0; j <= J; j++) {
      const o = -W + (2 * W * j) / J;
      // right of the course: (-tz, tx) rotated so that +o is to the right of the direction of increasing index
      const x = R.x - R.tz * o;
      const z = R.z + R.tx * o;
      const depth = lv[r] - ground(x, z);
      ws.vert(x, lv[r], z, depth, speed, fdx, fdz, o / W, arc * flow, fsm[r]);
    }
    if (clock.over()) {
      yield;
      clock.start();
    }
  }
  for (let r = 0; r < nr - 1; r++)
    for (let j = 0; j < J; j++) {
      const a = first + r * (J + 1) + j;
      const b = a + 1;
      const c = a + J + 1;
      const d = c + 1;
      // j runs to the right of the course, r along it: counter-clockwise seen from above
      ws.idx.push(a, b, c, b, d, c);
    }
}

/** A small round pool of still water (a fountain's basin, a trough). */
export function waterDisc(ws, x, y, z, r, depth = 0.35, seg = 14) {
  const c = ws.vert(x, y, z, depth, 0.05, 1, 0, 0, 0, 1);
  for (let i = 0; i <= seg; i++) {
    const a = (i / seg) * Math.PI * 2;
    ws.vert(x + Math.cos(a) * r, y, z + Math.sin(a) * r, depth, 0.05, 1, 0, 0, 0, 1);
  }
  for (let i = 0; i < seg; i++) ws.idx.push(c, c + 2 + i, c + 1 + i);
}

// ------------------------------------------------------------------------------------------------ the lake
/** Is there a lake stretch near this chunk at all? */
export function lakeNear(roads, ch, reach = 190) {
  for (const e of roads.list) {
    if (e.seg.zone !== 'lake') continue;
    const dx = Math.max(e.minX - (ch.x0 + ch.size), ch.x0 - e.maxX, 0);
    const dz = Math.max(e.minZ - (ch.z0 + ch.size), ch.z0 - e.maxZ, 0);
    if (dx * dx + dz * dz < reach * reach) return true;
  }
  return false;
}

/**
 * The lake's sheet over one chunk, on the ground's own grid: exact shallows and shore. `notLake(x, z)` says where
 * the water belongs to a brook instead. Returns a WaterStore (origin at the chunk's corner) or null.
 */
export function* lakeChunk(ch, notLake) {
  const g = ch.grid;
  if (!g) return null;
  const n = g.n;
  const n1 = n + 1;
  const wet = new Uint8Array(n1 * n1);
  const level = new Float32Array(n1 * n1);
  let any = 0;
  for (let j = 0; j <= n; j++) {
    for (let i = 0; i <= n; i++) {
      const k = j * n1 + i;
      const w = g.water[k];
      if (w > -1e6 && !notLake(g.x0 + i * g.step, g.z0 + j * g.step)) {
        wet[k] = 1;
        level[k] = w;
        any++;
      }
    }
    if (j % 16 === 15) yield;
  }
  if (!any) return null;
  // dry corners next to wet ones take the level of their wet neighbours (so the sheet runs on into the bank)
  const lv = new Float32Array(level);
  const near = new Uint8Array(n1 * n1);
  for (let j = 0; j <= n; j++)
    for (let i = 0; i <= n; i++) {
      const k = j * n1 + i;
      if (wet[k]) {
        near[k] = 1;
        continue;
      }
      let sum = 0;
      let c = 0;
      for (let dj = -1; dj <= 1; dj++)
        for (let di = -1; di <= 1; di++) {
          const ii = i + di;
          const jj = j + dj;
          if (ii < 0 || jj < 0 || ii > n || jj > n) continue;
          const kk = jj * n1 + ii;
          if (wet[kk]) {
            sum += level[kk];
            c++;
          }
        }
      if (c) {
        lv[k] = sum / c;
        near[k] = 1;
      }
    }
  const ws = new WaterStore(g.x0, 0, g.z0);
  const vid = new Int32Array(n1 * n1).fill(-1);
  const V = (i, j) => {
    const k = j * n1 + i;
    if (vid[k] < 0) {
      const gy = g.heights[k * 3 + 1];
      vid[k] = ws.vert(g.x0 + i * g.step, lv[k], g.z0 + j * g.step, lv[k] - gy, 0, 1, 0, 0, 0, 1);
    }
    return vid[k];
  };
  // big blocks of deep open water are drawn as one quad; the rest cell by cell, as the ground is
  const B = 8;
  const deepBlock = (bi, bj) => {
    for (let j = bj; j <= bj + B; j++)
      for (let i = bi; i <= bi + B; i++) {
        const k = j * n1 + i;
        if (!wet[k] || lv[k] - g.heights[k * 3 + 1] < 1.5) return false;
      }
    return true;
  };
  for (let bj = 0; bj < n; bj += B) {
    for (let bi = 0; bi < n; bi += B) {
      if (deepBlock(bi, bj)) {
        const a = V(bi, bj);
        const b = V(bi + B, bj);
        const c = V(bi, bj + B);
        const d = V(bi + B, bj + B);
        ws.idx.push(a, c, b, b, c, d);
        continue;
      }
      for (let j = bj; j < bj + B; j++)
        for (let i = bi; i < bi + B; i++) {
          const k = j * n1 + i;
          if (!(wet[k] || wet[k + 1] || wet[k + n1] || wet[k + n1 + 1])) continue;
          if (!(near[k] && near[k + 1] && near[k + n1] && near[k + n1 + 1])) continue;
          const a = V(i, j);
          const b = V(i + 1, j);
          const c = V(i, j + 1);
          const d = V(i + 1, j + 1);
          if ((i + j) % 2) ws.idx.push(a, c, b, b, c, d);
          else ws.idx.push(a, c, d, a, d, b);
        }
    }
    yield;
  }
  return ws.idx.length ? ws : null;
}

// ------------------------------------------------------------------------------------------------ the boardwalk
/**
 * Posts and stringers under the boardwalk where it crosses water (road.js lays the planks). Skips the holes the
 * props leave in it (they draw their own beams there).
 */
export function* boardwalk(b, seg, terrain, gaps, clock) {
  const f = {};
  const S = {};
  const edge = CFG.pathHalf + 0.3;
  const r = rng(seg.id * 131 + 7);
  const inGap = (s, pad) => gaps.some((g) => s > g[0] - pad && s < g[1] + pad);
  const s0 = seg.first ? 0 : 0;
  const s1 = seg.L;
  let run = null;
  const flush = (sEnd) => {
    if (!run) return;
    // a stringer along each edge, from the start of this run of water to its end
    for (const side of [-1, 1]) {
      const x = side * (edge - 0.1);
      const pts = [];
      for (let s = run; s <= sEnd + 0.01; s += 2) {
        seg.frame(Math.min(s, sEnd), x, f);
        pts.push([f.px, f.py, f.pz]);
      }
      b.paint(C.woodGrey, K.WOOD, 0);
      for (let i = 0; i + 1 < pts.length; i++) {
        const p = pts[i];
        const q = pts[i + 1];
        b.identity();
        b.beam(p[0], p[1] - 0.17, p[2], q[0], q[1] - 0.17, q[2], 0.16, 0.26, false);
      }
    }
    run = null;
  };
  for (let s = s0; s <= s1; s += 2.4) {
    if (clock.over()) {
      yield;
      clock.start();
    }
    seg.frame(s, 0, f);
    const lx = f.px;
    const lz = f.pz;
    const roadY = f.py;
    const sm = terrain.sample(lx, lz, S);
    const wetHere = sm.water > sm.y + 0.05 || roadY - sm.y > 0.6;
    if (!wetHere || inGap(s, 0.6)) {
      flush(s - 1.2);
      continue;
    }
    if (run === null) run = s;
    for (const side of [-1, 1]) {
      seg.frame(s, side * (edge - 0.06), f);
      const gy = terrain.sample(f.px, f.pz, S).y;
      const top = f.py - 0.05;
      const bot = Math.min(gy - 0.3, top - 0.6);
      b.paint(C.woodGrey, K.TIMBER, 0).seedOf(r());
      b.ground(-1e4);
      b.identity();
      b.cyl(f.px, bot, f.pz, 0.12, 0.11, top, 6, 2, r() * 3);
    }
    // a bearer across under the planks
    if (!inGap(s, 1.5)) {
      seg.frame(s, -edge + 0.1, f);
      const ax = f.px;
      const ay = f.py;
      const az = f.pz;
      seg.frame(s, edge - 0.1, f);
      b.paint(C.woodGrey, K.TIMBER, 0);
      b.identity();
      b.beam(ax, ay - 0.36, az, f.px, f.py - 0.36, f.pz, 0.14, 0.16, true);
    }
  }
  flush(s1);
}

/** Lily pads in the lake's shallows near the boardwalk, a few in flower. */
export function* lilies(b, seg, terrain, quality, clock) {
  const f = {};
  const S = {};
  const r = rng(seg.id * 977 + 3);
  const clusters = Math.round((10 + r() * 6) * quality);
  for (let c = 0; c < clusters; c++) {
    if (clock.over()) {
      yield;
      clock.start();
    }
    const s = r.range(20, seg.L - 20);
    // most of them near the boardwalk, where he sees them; some further out
    const x = (r() < 0.5 ? -1 : 1) * (r() < 0.6 ? r.range(6.5, 14) : r.range(14, 36));
    seg.frame(s, x, f);
    const cx = f.px;
    const cz = f.pz;
    const n = r.int(6, 16);
    const spread = r.range(2.2, 4.2);
    for (let i = 0; i < n; i++) {
      const a = r() * Math.PI * 2;
      const d = Math.sqrt(r()) * spread;
      const px = cx + Math.cos(a) * d;
      const pz = cz + Math.sin(a) * d;
      const sm = terrain.sample(px, pz, S);
      if (!(sm.water > sm.y + 0.2) || sm.dist < CFG.pathHalf + 1.2) continue;
      const rad = r.range(0.26, 0.58);
      const y = sm.water + 0.025;
      b.ground(-1e4).seedOf(r());
      b.place(px, y, pz, r() * 6.28);
      // a pad: a disc with a notch cut to its middle
      b.paint([C.lily[0] * r.range(0.85, 1.2), C.lily[1] * r.range(0.9, 1.15), C.lily[2]], K.PLAIN, 0);
      const seg2 = 9;
      b.room(seg2 + 2, seg2 * 3);
      const c0 = b.n;
      b.vert(0, 0, 0, 0, 1, 0, 1, 0, 0);
      for (let k = 0; k <= seg2; k++) {
        const ang = 0.35 + (k / seg2) * (Math.PI * 2 - 0.7);
        b.vert(Math.cos(ang) * rad, 0, Math.sin(ang) * rad, 0, 1, 0, 1, Math.cos(ang) * rad, Math.sin(ang) * rad);
      }
      for (let k = 0; k < seg2; k++) b.tri(c0, c0 + 2 + k, c0 + 1 + k);
      if (r() < 0.28) {
        b.paint(r() < 0.6 ? C.fWhite : C.fPink, K.FLOWER, 0);
        for (let k = 0; k < 6; k++) {
          const ang = (k / 6) * Math.PI * 2;
          b.push().translate(Math.cos(ang) * 0.07, 0.05, Math.sin(ang) * 0.07).rotY(-ang).rotZ(0.5);
          b.blob(0, 0, 0, 0.03, 0.06, 0.035, 0);
          b.pop();
        }
        b.paint(C.fYellow, K.FLOWER, 0).blob(0, 0.05, 0, 0.035, 0.03, 0.035, 0);
      }
    }
  }
}
