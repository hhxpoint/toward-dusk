// The land: one height function and one set of paint masks for the whole world, read by the ground mesh, the grass,
// the trees, the props and the camera alike (healing's "everything reads the same heightAt" rule).
//
// Height = the road's own height (blended between the two nearest roads, so there is never a cliff where one road's
// land meets another's) + zone hills that grow away from the road + features (brook channels, lake basins, house
// pads...) that dressing modules register when a stretch is planned, long before its land is built.

import { CFG } from '../../core/config.js';
import { smoothstep, clamp, lerp } from '../../core/math.js';
import { baseHeight } from '../../core/land.js';

const HALF = CFG.pathHalf;
const REACH = 170; // roads further than this do not shape the land
const W0 = 1 / Math.pow(REACH, 3); // the weight of "no road": far from every road the land is plain base + hills
const DEFAULT_HILL = 8;
const _rp = {};
function roadPointX(h) {
  h.seg.frame(h.s, 0, _rp);
  h._rx = _rp.px;
  h._rz = _rp.pz;
  return h._rx;
}
function roadPointZ(h) {
  return h._rz;
}

/** Per-zone land: hills (m), an escarpment (drop: m, negative = the land falls away between dropA and dropB), small rolls (m), and paint. */
export const ZONE_LAND = {
  meadow: { hill: 9, roll: 1.4, dry: 0.12, flowers: 1.0, growth: 1.0, wet: 0.0 },
  orchard: { hill: 4, roll: 0.7, dry: 0.22, flowers: 0.35, growth: 0.88, wet: 0.0 },
  brook: { hill: 6, roll: 1.1, dry: 0.0, flowers: 0.7, growth: 1.0, wet: 0.45 },
  village: { hill: 2.2, roll: 0.4, dry: 0.18, flowers: 0.55, growth: 0.75, wet: 0.0 },
  woods: { hill: 8, roll: 1.4, dry: 0.08, flowers: 0.25, growth: 0.44, wet: 0.1 },
  wheat: { hill: 6, roll: 0.9, dry: 0.8, flowers: 0.2, growth: 1.0, wet: 0.0 },
  lake: { hill: 0, roll: 0.3, dry: 0.0, flowers: 0.15, growth: 0.85, wet: 0.6 },
  ridge: { hill: 0, drop: -42, dropA: 6, dropB: 46, roll: 1.8, dry: 0.32, flowers: 0.3, growth: 0.9, wet: 0.0 },
};

/** How far below the road the valley mist lies (m). */
export const MIST_BELOW = 15;

// --- fast seeded value noise (CPU) -------------------------------------------------------------------------------
function h2(ix, iz, seed) {
  let h = Math.imul(ix, 374761393) + Math.imul(iz, 668265263) + Math.imul(seed, 2246822519);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

export function vnoise(x, z, seed = 0) {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  let fx = x - ix;
  let fz = z - iz;
  fx = fx * fx * (3 - 2 * fx);
  fz = fz * fz * (3 - 2 * fz);
  const a = h2(ix, iz, seed);
  const b = h2(ix + 1, iz, seed);
  const c = h2(ix, iz + 1, seed);
  const d = h2(ix + 1, iz + 1, seed);
  return a + (b - a) * fx + (c - a) * fz + (a - b - c + d) * fx * fz;
}

export function fbm(x, z, seed = 0, oct = 3) {
  let v = 0;
  let amp = 1;
  let tot = 0;
  let f = 1;
  for (let i = 0; i < oct; i++) {
    v += vnoise(x * f, z * f, seed + i * 17) * amp;
    tot += amp;
    amp *= 0.5;
    f *= 2.03;
  }
  return v / tot;
}

/** A reusable result for Terrain.sample(). */
export function makeSample() {
  return { y: 0, roadY: 0, growth: 1, flowers: 0, dry: 0, wet: 0, water: -Infinity, dist: 0, lat: 0, s: 0, seg: null, zone: 'meadow', zone2: 'meadow', zw: 1, blocked: false, steep: 0, ridge: 0, mist: -1e9 };
}

export class Terrain {
  constructor(roads, seed = 1) {
    this.roads = roads;
    this.seed = seed | 0;
    this.features = [];
    this._s = makeSample();
  }

  reset(seed) {
    this.seed = seed | 0;
    this.features.length = 0;
  }

  /** Register a land feature. f: { segId, minX, minZ, maxX, maxZ, apply(x, z, out) } — apply edits a sample. */
  addFeature(f) {
    this.features.push(f);
  }

  removeFeaturesOf(segId) {
    this.features = this.features.filter((f) => f.segId !== segId);
  }

  heightAt(x, z) {
    return this.sample(x, z, this._s).y;
  }

  /** Everything about the land at (x, z). `out` is reused by the caller. */
  sample(x, z, out = makeSample()) {
    const seed = this.seed;
    const B = baseHeight(x, z, seed);
    const n = this.roads.within(x, z, REACH);
    const hits = this.roads.hits;
    // nearest road, and the land's correction toward each road near it
    let d1 = 1e9;
    let near = null;
    let corrW = 0;
    let corrSum = 0;
    let zoneW = W0;
    let hillSum = W0 * DEFAULT_HILL;
    let fallSum = 0;
    let steepSum = 0;
    let ridgeSum = 0;
    let lakeSum = 0;
    let lakeY = 0;
    let lakeBed = 0;
    const P = { growth: 0, flowers: 0, dry: 0, wet: 0, roll: 0 };
    for (const k in P) P[k] = W0 * ZONE_LAND.meadow[k];
    for (let i = 0; i < n; i++) {
      const h = hits[i];
      const d = h.dist;
      if (d < d1) {
        d1 = d;
        near = h;
      }
      const w = (1 / Math.pow(Math.max(d, 0.5), 3)) * (1 - smoothstep(REACH * 0.7, REACH, d));
      // how the road sits against the base land: blended only near roads, gone before two roads can compete
      const cw = w * (1 - smoothstep(HALF + 2, 44, d));
      corrW += w;
      corrSum += cw * (h.y - baseHeight(roadPointX(h), roadPointZ(h), seed));
      const zl = ZONE_LAND[h.seg.zone] || ZONE_LAND.meadow;
      zoneW += w;
      hillSum += w * Math.max(zl.hill, 0);
      for (const k in P) P[k] += w * zl[k];
      if (zl.hill < 0) fallSum += w * zl.hill * smoothstep(HALF + 3, 75, d);
      if (zl.drop) {
        // an escarpment: a shoulder that falls faster than the eye's own rays, so the road reads as a crest and the
        // valley shows far below it; then a long gentle run-out to the valley floor
        const t1 = clamp((d - zl.dropA) / (zl.dropB - zl.dropA), 0, 1);
        const t2 = clamp((d - zl.dropB) / 96, 0, 1);
        fallSum += w * zl.drop * (0.82 * t1 * t1 * (3 - 2 * t1) + 0.18 * t2 * t2 * (3 - 2 * t2));
        steepSum += w * -zl.drop * ((0.82 * 6 * t1 * (1 - t1)) / (zl.dropB - zl.dropA) + (0.18 * 6 * t2 * (1 - t2)) / 96);
      }
      if (h.seg.zone === 'ridge') ridgeSum += w;
      if (h.seg.zone === 'lake') {
        const seg = h.seg;
        const along = smoothstep(CFG.junctionClear, CFG.junctionClear + 12, h.s) * smoothstep(seg.L - CFG.junctionClear, seg.L - CFG.junctionClear - 12, h.s);
        const wl = w * along * (1 - smoothstep(110, 165, d));
        lakeSum += wl;
        lakeY += wl * (h.y - 0.95);
        lakeBed += wl * (h.y - 0.95 - 0.7 - 1.6 * smoothstep(5, 36, d));
      }
    }
    for (const k in P) P[k] /= zoneW;
    const corr = corrW > 0 ? corrSum / corrW : 0;
    const hillAmp = hillSum / zoneW;
    const fall = fallSum / zoneW;
    const steep = clamp(steepSum / zoneW / 0.75, 0, 1);
    const d = near ? d1 : 300;

    // hills grow away from the road; the road's own shoulder is level with it
    const k = smoothstep(HALF + 0.6, HALF + 30, d);
    const shape = (fbm(x / 240, z / 240, seed + 3, 3) - 0.32) * 2;
    const roll = fbm(x / 41, z / 41, seed + 7, 2) - 0.5;
    let y = B + corr + (shape * hillAmp + roll * P.roll * 2) * k + fall - 0.03 * (1 - k);

    // lake: the boardwalk crosses open water in the middle of a lake stretch; land at its ends
    let water = -Infinity;
    const lw = lakeSum / zoneW;
    if (lw > 0.001) {
      const wy = lakeY / lakeSum;
      const bed = lakeBed / lakeSum;
      const land = y;
      y = lerp(y, Math.min(y, bed), smoothstep(0.0, 0.35, lw));
      // a lake floods its own basin only: land that already lies well under its level (the valley below the ridge)
      // stays dry, or the whole valley would be under water
      if (lw > 0.08 && land > wy - 1.2) water = wy;
    }

    // paint masks
    const edgeNoise = (vnoise(x / 2.7, z / 2.7, seed + 11) - 0.5) * 0.7;
    const drift = smoothstep(0.42, 0.72, fbm(x / 23, z / 23, seed + 13, 2));
    const roadside = 0.3 + 0.7 * (1 - smoothstep(4, 26, d - HALF));
    out.y = y;
    out.roadY = near ? near.y : y;
    out.dist = d;
    out.seg = near ? near.seg : null;
    out.s = near ? near.s : 0;
    out.lat = near ? near.lat : 0;
    out.zone = near ? near.seg.zone : 'meadow';
    out.water = water;
    out.growth = smoothstep(HALF - 0.3, HALF + 0.6, d + edgeNoise) * P.growth * (1 - 0.82 * steep);
    out.flowers = drift * roadside * P.flowers * smoothstep(HALF + 0.4, HALF + 1.6, d) * (1 - steep);
    out.dry = clamp(P.dry + (fbm(x / 60, z / 60, seed + 17, 2) - 0.5) * 0.3, 0, 1);
    out.wet = P.wet * (1 - smoothstep(10, 60, d));
    out.blocked = d < HALF + 0.4;
    out.steep = steep;
    out.ridge = ridgeSum / zoneW;
    out.mist = (near ? near.y : y) - MIST_BELOW;

    // features last: they may dig, flatten, wet, block
    const fs = this.features;
    for (let i = 0; i < fs.length; i++) {
      const f = fs[i];
      if (x < f.minX || x > f.maxX || z < f.minZ || z > f.maxZ) continue;
      f.apply(x, z, out);
    }
    if (out.water > out.y) {
      out.growth *= 1 - smoothstep(out.y, out.y + 0.15, out.water);
      out.flowers = 0;
      out.blocked = true;
    }
    return out;
  }

  /** Is (x, z) free for a tree/prop of radius r (off the road, out of water, not on a feature that blocks)? */
  free(x, z, r = 1) {
    const s = this.sample(x, z, this._s);
    if (s.blocked) return false;
    if (s.dist < HALF + 0.5 + r) return false;
    return true;
  }
}

/**
 * A brook (or ditch) crossing the road at a gap: water flowing across, a dug channel with soft banks, wet land and
 * no scenery in it. The channel runs perpendicular to the road and meanders a little.
 */
export function brookFeature(seg, e, opts = {}) {
  const width = Math.max(1.2, e.s1 - e.s); // water width where it crosses the road
  const reach = opts.reach || 95;
  const sc = (e.s + e.s1) / 2;
  const phase = (e.id * 1.37) % 6.283;
  const f = {};
  const pts = [];
  for (let t = -reach; t <= reach; t += 4) {
    const s = sc + Math.sin(t / 17 + phase) * Math.min(4, Math.abs(t) * 0.12);
    seg.frame(s, t, f);
    pts.push([f.px, f.pz]);
  }
  seg.frame(sc, 0, f);
  const waterY = f.py - (opts.drop ?? 0.55);
  const bedY = waterY - (opts.depth ?? 0.75);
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
  const pad = width / 2 + 4;
  const half = width / 2;
  return {
    kind: 'brook',
    segId: seg.id,
    entity: e.id,
    points: pts,
    width,
    waterY,
    minX: minX - pad,
    minZ: minZ - pad,
    maxX: maxX + pad,
    maxZ: maxZ + pad,
    distance(x, z) {
      let best = Infinity;
      for (let i = 0; i + 1 < pts.length; i++) {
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
        if (d2 < best) best = d2;
      }
      return Math.sqrt(best);
    },
    apply(x, z, out) {
      const d = this.distance(x, z);
      if (d > half + 4) return;
      const bank = smoothstep(half - 0.25, half + 1.9, d);
      const dug = bedY + bank * (out.y - bedY);
      if (dug < out.y) out.y = dug;
      if (d < half + 0.9) out.water = Math.max(out.water, waterY);
      out.wet = Math.max(out.wet, 1 - smoothstep(half, half + 3.5, d));
      out.growth *= smoothstep(half + 0.1, half + 1.2, d);
      out.flowers *= smoothstep(half + 1, half + 3, d);
      if (d < half + 1.6) out.blocked = true;
    },
  };
}
