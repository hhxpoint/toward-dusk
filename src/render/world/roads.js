// The live road network seen from the renderer: every stretch the planner knows, with bounds, and fast
// "which roads are nearest to this point" queries for terrain, scenery placement and the camera.

import { CFG } from '../../core/config.js';

export class Roads {
  constructor() {
    this.list = [];
    this._a = { dist: 0, s: 0, y: 0, side: 0, lat: 0, seg: null };
    this._b = { dist: 0, s: 0, y: 0, side: 0, lat: 0, seg: null };
    this._t = { dist: 0, s: 0, y: 0, side: 0, lat: 0, seg: null };
    this.hits = [];
  }

  clear() {
    this.list.length = 0;
  }

  add(seg) {
    if (this.list.some((e) => e.seg === seg)) return;
    const b = seg.bounds();
    this.list.push({ seg, minX: b[0], minZ: b[1], maxX: b[2], maxZ: b[3] });
  }

  remove(seg) {
    const i = this.list.findIndex((e) => e.seg === seg);
    if (i >= 0) this.list.splice(i, 1);
  }

  /**
   * The two nearest stretches to (x, z) within `reach`. Returns the number found (0..2); results in this.a / this.b
   * (reused objects: copy what you keep). a is the nearest.
   */
  nearest2(x, z, reach = 420) {
    const A = this._a;
    const B = this._b;
    const T = this._t;
    A.dist = B.dist = Infinity;
    A.seg = B.seg = null;
    let n = 0;
    for (let i = 0; i < this.list.length; i++) {
      const e = this.list[i];
      // distance from the point to the stretch's box: a lower bound for its distance to the road
      const dx = x < e.minX ? e.minX - x : x > e.maxX ? x - e.maxX : 0;
      const dz = z < e.minZ ? e.minZ - z : z > e.maxZ ? z - e.maxZ : 0;
      const lb = Math.sqrt(dx * dx + dz * dz);
      if (lb > reach || lb > B.dist) continue;
      e.seg.closest(x, z, T);
      if (T.dist > reach) continue;
      n++;
      if (T.dist < A.dist) {
        copy(B, A);
        copy(A, T);
      } else if (T.dist < B.dist) copy(B, T);
    }
    return Math.min(n, 2);
  }

  get a() {
    return this._a;
  }

  get b() {
    return this._b;
  }

  /**
   * Every stretch within `reach` of (x, z). Fills this.hits[0..n) (reused objects) and returns n.
   * hits[i] = { dist, s, y, side, lat, seg }.
   */
  within(x, z, reach) {
    let n = 0;
    const hits = this.hits;
    for (let i = 0; i < this.list.length; i++) {
      const e = this.list[i];
      const dx = x < e.minX ? e.minX - x : x > e.maxX ? x - e.maxX : 0;
      const dz = z < e.minZ ? e.minZ - z : z > e.maxZ ? z - e.maxZ : 0;
      if (dx * dx + dz * dz > reach * reach) continue;
      if (n === hits.length) hits.push({ dist: 0, s: 0, y: 0, side: 0, lat: 0, seg: null });
      const h = hits[n];
      e.seg.closest(x, z, h);
      if (h.dist <= reach) n++;
    }
    return n;
  }

  /** Nearest stretch only (result in this.a). */
  nearest(x, z, reach = 420) {
    const n = this.nearest2(x, z, reach);
    return n > 0 ? this._a : null;
  }
}

function copy(dst, src) {
  dst.dist = src.dist;
  dst.s = src.s;
  dst.y = src.y;
  dst.side = src.side;
  dst.lat = src.lat;
  dst.seg = src.seg;
}

export const ROAD_HALF = CFG.pathHalf;
