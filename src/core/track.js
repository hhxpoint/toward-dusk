// The road. A run is a tree of straight-ish stretches joined by square junctions, planned well ahead of the runner.
//
// Headings: 0 = north (-Z), 1 = east (+X), -1 = west (-X). The road never heads south, so it climbs north like a
// staircase and can never run back into itself: every east/west stretch sits on its own latitude, separated from the
// next by a northward stretch at least CFG.segN[0] long.
//
// A stretch (Segment) runs from the centre of the junction it starts at to the centre of the junction it ends at.
// Within CFG.junctionClear of either end it is straight and level, so turning is plain geometry. In between it may
// meander sideways and rise and fall gently. Gameplay works in track coordinates (s along, x lateral, y up); only the
// renderer needs world positions, through Segment.frame().

import { CFG } from './config.js';
import { Rng } from './rng.js';
import { ZONES, nextZone } from './zones.js';
import { smootherstep, clamp, TAU } from './math.js';
import { baseHeight } from './land.js';

export const FWD = { '0': [0, -1], '1': [1, 0], '-1': [-1, 0] };
export const RIGHT = { '0': [1, 0], '1': [0, 1], '-1': [0, -1] };
export const YAW = { '0': 0, '1': -Math.PI / 2, '-1': Math.PI / 2 }; // three.js rotation.y that faces the heading

/** Heading after turning `dir` (-1 left, +1 right) from heading `h`, or null if that would face south. */
export function turned(h, dir) {
  const n = h + dir;
  return n >= -1 && n <= 1 ? n : null;
}

const J = () => CFG.junctionClear;

export class Segment {
  constructor(o) {
    this.id = o.id;
    this.heading = o.heading;
    this.x0 = o.x0;
    this.z0 = o.z0;
    this.L = o.L;
    this.d0 = o.d0; // route distance at the entry junction centre
    this.y0 = o.y0;
    this.y1 = o.y1;
    this.zone = o.zone;
    this.zoneLen = o.zoneLen; // metres the zone has lasted before this stretch began
    this.endType = o.endType; // 'L' | 'R' | 'T'
    this.forkZones = o.forkZones || null; // {'-1': zoneId, '1': zoneId} for 'T'
    this.parent = o.parent || null;
    this.children = { '-1': null, '1': null };
    this.forkCooldownUntil = o.forkCooldownUntil;
    this.wig = o.wig || [];
    this.bumps = o.bumps || [];
    this.first = !!o.first;
    // the road begins: the very first stretch has a lead-in behind the start, so the title view shows a road
    // coming from somewhere rather than starting at his heels
    this.sMin = this.first ? -90 : -CFG.junctionHalf;
    this.abandoned = false;
    this.depth = o.depth || 0;
    const f = FWD[this.heading];
    const r = RIGHT[this.heading];
    this.fx = f[0];
    this.fz = f[1];
    this.rx = r[0];
    this.rz = r[1];
    this.x1 = this.x0 + this.fx * this.L;
    this.z1 = this.z0 + this.fz * this.L;
    this.yaw = YAW[this.heading];
  }

  get d1() {
    return this.d0 + this.L;
  }

  /** The turn directions that lead on from the far junction. */
  exits() {
    if (this.endType === 'L') return [-1];
    if (this.endType === 'R') return [1];
    return [-1, 1];
  }

  canTurn(dir) {
    return this.exits().includes(dir);
  }

  envelope(s) {
    const j = J();
    return smootherstep(j, j + 34, s) * smootherstep(this.L - j, this.L - j - 34, s);
  }

  hEnvelope(s) {
    const j = J();
    return smootherstep(j, j + 60, s) * smootherstep(this.L - j, this.L - j - 60, s);
  }

  /** Steepest grade along the stretch (sampled). */
  maxGrade() {
    let m = 0;
    const h = 0.5;
    for (let s = 0; s <= this.L; s += 2) m = Math.max(m, Math.abs(this.height(s + h) - this.height(s - h)) / (2 * h));
    return m;
  }

  /**
   * Closest point of this stretch's centreline (extended through both junction squares) to world (x, z).
   * Writes out.dist, out.s, out.y (road height there), out.side (+1 right of the road, -1 left), out.lat (signed
   * lateral offset, + right). Analytic: projection on the base line, then two Gauss-Newton steps for the meander.
   */
  closest(x, z, out) {
    const a = this.sMin;
    const b = this.L + CFG.junctionHalf;
    let s = (x - this.x0) * this.fx + (z - this.z0) * this.fz;
    s = s < a ? a : s > b ? b : s;
    if (this.wig.length) {
      for (let it = 0; it < 2; it++) {
        const o = this.offset(s);
        const h = 0.5;
        const dO = (this.offset(s + h) - this.offset(s - h)) / (2 * h);
        const cx = this.x0 + this.fx * s + this.rx * o;
        const cz = this.z0 + this.fz * s + this.rz * o;
        const tx = this.fx + this.rx * dO;
        const tz = this.fz + this.rz * dO;
        const step = ((cx - x) * tx + (cz - z) * tz) / (tx * tx + tz * tz);
        s -= step;
        s = s < a ? a : s > b ? b : s;
      }
    }
    const o = this.offset(s);
    const cx = this.x0 + this.fx * s + this.rx * o;
    const cz = this.z0 + this.fz * s + this.rz * o;
    const qx = x - cx;
    const qz = z - cz;
    const lat = qx * this.rx + qz * this.rz;
    out.dist = Math.sqrt(qx * qx + qz * qz);
    out.s = s;
    out.lat = lat;
    out.side = lat >= 0 ? 1 : -1;
    out.y = this.height(s);
    out.seg = this;
    return out;
  }

  /** Axis-aligned bounds of the stretch (with its junction squares and meander), as [minX, minZ, maxX, maxZ]. */
  bounds(pad = 0) {
    const m = CFG.junctionHalf + 4 + pad;
    const xs = [this.x0 + this.fx * this.sMin, this.x1 + this.fx * CFG.junctionHalf];
    const zs = [this.z0 + this.fz * this.sMin, this.z1 + this.fz * CFG.junctionHalf];
    return [Math.min(...xs) - m, Math.min(...zs) - m, Math.max(...xs) + m, Math.max(...zs) + m];
  }

  /** Lateral meander of the centreline at s. */
  offset(s) {
    if (!this.wig.length) return 0;
    const e = this.envelope(s);
    if (e === 0) return 0;
    let w = 0;
    for (const h of this.wig) w += h.a * Math.sin((TAU * s) / h.w + h.p);
    return e * w;
  }

  /** Height of the road surface at s. */
  height(s) {
    const j = J();
    let y = this.y0 + (this.y1 - this.y0) * smootherstep(j, this.L - j, s);
    if (this.bumps.length) {
      const e = this.hEnvelope(s);
      if (e > 0) {
        let b = 0;
        for (const h of this.bumps) b += h.a * Math.sin((TAU * s) / h.w + h.p);
        y += e * b;
      }
    }
    return y;
  }

  /**
   * World frame of the road at (s, lateral x). Writes into `out` (allocated by the caller once):
   * px,py,pz position on the surface; tx,tz unit tangent; nx,nz unit right; yaw (three.js rotation.y of the tangent).
   */
  frame(s, x, out) {
    const h = 0.35;
    const o = this.offset(s);
    const dO = (this.offset(s + h) - this.offset(s - h)) / (2 * h);
    // tangent = f + r * dO (normalised)
    let tx = this.fx + this.rx * dO;
    let tz = this.fz + this.rz * dO;
    const inv = 1 / Math.hypot(tx, tz);
    tx *= inv;
    tz *= inv;
    const nx = -tz; // right of the tangent
    const nz = tx;
    const bx = this.x0 + this.fx * s + this.rx * o;
    const bz = this.z0 + this.fz * s + this.rz * o;
    out.px = bx + nx * x;
    out.pz = bz + nz * x;
    out.py = this.height(s);
    out.tx = tx;
    out.tz = tz;
    out.nx = nx;
    out.nz = nz;
    out.yaw = Math.atan2(-tx, -tz);
    out.grade = (this.height(s + h) - this.height(s - h)) / (2 * h);
    return out;
  }
}

export class Track {
  constructor(seed = 1) {
    this.seed = seed >>> 0;
    this.rng = new Rng(this.seed ^ 0x9e3779b9);
    this.nextId = 1;
    this.segments = new Map();
    this.listeners = { add: [], remove: [] };
    this.root = this._make(null, 0, {
      x0: 0,
      z0: 0,
      d0: 0,
      y0: baseHeight(0, 0, this.seed),
      zone: 'meadow',
      zoneLen: 0,
      first: true,
      forkCooldownUntil: CFG.firstSeg + 600, // no fork at the first junction: it teaches the turn
    });
  }

  on(type, fn) {
    this.listeners[type].push(fn);
    // replay what already exists so late subscribers see the whole road
    if (type === 'add') for (const s of this.segments.values()) fn(s);
  }

  _emit(type, seg) {
    for (const fn of this.listeners[type]) fn(seg);
  }

  /** Build one stretch. `parent` null for the root. */
  _make(parent, dir, o) {
    const rng = this.rng;
    const heading = parent ? turned(parent.heading, dir) : 0;
    const north = heading === 0;
    let L;
    if (o.first) L = CFG.firstSeg;
    else L = north ? rng.range(CFG.segN[0], CFG.segN[1]) : rng.range(CFG.segSide[0], CFG.segSide[1]);
    L = Math.round(L);

    const zone = o.zone;
    const z = ZONES[zone];
    // gentle meander: two harmonics, scaled by how much this place bends
    const wig = [];
    const amp = rng.range(CFG.wiggleAmp[0], CFG.wiggleAmp[1]) * z.wiggle;
    if (amp > 0.3 && L > 2 * CFG.junctionClear + 80) {
      const w1 = rng.range(CFG.wiggleWave[0], CFG.wiggleWave[1]);
      wig.push({ a: amp, w: w1, p: rng.range(0, TAU) });
      wig.push({ a: amp * 0.35, w: w1 * rng.range(0.38, 0.5), p: rng.range(0, TAU) });
    }
    // rise and fall: the road follows the lie of the land (core/land.js) toward its far junction, within the grade
    const span = Math.max(1, L - 2 * CFG.junctionClear);
    const maxRise = CFG.maxGrade * span * 0.45;
    const fv = FWD[heading];
    const ex = o.x0 + fv[0] * L;
    const ez = o.z0 + fv[1] * L;
    const target = clamp(baseHeight(ex, ez, this.seed) - o.y0, -maxRise, maxRise);
    const y1 = o.y0 + target;
    const bumps = [];
    const bAmp = rng.range(CFG.hillAmp[0], CFG.hillAmp[1]) * z.hills;
    if (bAmp > 0.4 && span > 90) {
      const bw = rng.range(90, 170);
      // keep the slope of the bumps under the grade limit
      const a = Math.min(bAmp, (CFG.maxGrade * 0.55 * bw) / TAU);
      bumps.push({ a, w: bw, p: rng.range(0, TAU) });
    }

    // how the far end turns
    let endType;
    let forkZones = null;
    const zoneLen = o.zoneLen + L;
    if (heading === 1) endType = 'L';
    else if (heading === -1) endType = 'R';
    else {
      const canFork = o.d0 + L >= o.forkCooldownUntil;
      if (canFork && rng.chance(CFG.forkChance)) {
        endType = 'T';
        const a = nextZone(rng, zone);
        const b = nextZone(rng, zone, a);
        forkZones = { '-1': a, '1': b };
      } else {
        // lean back toward x = 0 so the world stays near the origin on average
        const bias = clamp(-(o.x0 || 0) / 900, -0.3, 0.3);
        endType = rng.chance(0.5 + bias) ? 'R' : 'L';
      }
    }

    const seg = new Segment({
      id: this.nextId++,
      heading,
      x0: o.x0,
      z0: o.z0,
      L,
      d0: o.d0,
      y0: o.y0,
      y1,
      zone,
      zoneLen: o.zoneLen,
      endType,
      forkZones,
      parent,
      forkCooldownUntil: endType === 'T' ? o.d0 + L + CFG.forkCooldown : o.forkCooldownUntil,
      wig,
      bumps,
      first: o.first,
      depth: parent ? parent.depth + 1 : 0,
    });
    // the rise and the bumps can stack: measure, and scale both down until the steepest grade is within the limit
    const g = seg.maxGrade();
    if (g > CFG.maxGrade) {
      const k = CFG.maxGrade / g;
      seg.y1 = seg.y0 + (seg.y1 - seg.y0) * k;
      for (const b of seg.bumps) b.a *= k;
    }
    // a zone stays a while, then changes at a junction; the zoneLen of the child is reset there
    seg._zoneSpan = zoneLen;
    this.segments.set(seg.id, seg);
    this._emit('add', seg);
    return seg;
  }

  _child(parent, dir) {
    if (parent.children[dir]) return parent.children[dir];
    let zone = parent.zone;
    let zoneLen = parent._zoneSpan;
    if (parent.endType === 'T') {
      zone = parent.forkZones[dir];
      zoneLen = 0;
    } else {
      // change place after a while (sooner on short side stretches)
      const stay = this.rng.range(260, 620);
      if (zoneLen > stay) {
        zone = nextZone(this.rng, parent.zone);
        zoneLen = 0;
      }
    }
    const child = this._make(parent, dir, {
      x0: parent.x1,
      z0: parent.z1,
      d0: parent.d1,
      y0: parent.y1,
      zone,
      zoneLen,
      forkCooldownUntil: parent.forkCooldownUntil,
    });
    parent.children[dir] = child;
    return child;
  }

  /** Make sure every road leading on from `seg` is decided at least CFG.lookahead past route distance d. */
  ensure(seg, d) {
    const horizon = d + CFG.lookahead;
    const stack = [seg];
    while (stack.length) {
      const s = stack.pop();
      if (s.abandoned) continue;
      if (s.d1 >= horizon) continue;
      for (const dir of s.exits()) stack.push(this._child(s, dir));
    }
  }

  /** The runner took `dir` at the end of `seg`: forget the arm not taken (beyond its first stretch). */
  choose(seg, dir) {
    if (seg.endType !== 'T') return;
    const other = seg.children[-dir];
    if (!other) return;
    other.abandoned = true;
    const drop = [];
    const walk = (s) => {
      for (const k of ['-1', '1']) {
        const c = s.children[k];
        if (c) {
          drop.push(c);
          walk(c);
        }
      }
    };
    walk(other);
    for (const s of drop) this._remove(s);
    other.children = { '-1': null, '1': null };
  }

  _remove(seg) {
    if (!this.segments.has(seg.id)) return;
    this.segments.delete(seg.id);
    if (seg.parent) {
      for (const k of ['-1', '1']) if (seg.parent.children[k] === seg) seg.parent.children[k] = null;
    }
    this._emit('remove', seg);
  }

  /** Forget stretches that lie wholly behind the runner by more than CFG.keepBehind. */
  prune(d) {
    for (const seg of [...this.segments.values()]) {
      if (seg.d1 < d - CFG.keepBehind && !this._isAncestorOfLive(seg, d)) this._remove(seg);
      else if (seg.abandoned && seg.d1 < d - 60) this._remove(seg);
    }
  }

  _isAncestorOfLive() {
    return false;
  }

  /** All segments currently known (planned, live or recently passed). */
  all() {
    return this.segments.values();
  }
}

/**
 * Nearest-road queries for terrain and scenery: a spatial hash of short centreline pieces.
 * nearest(x, z) -> distance from the road centreline, the stretch, s along it, and the road height there.
 */
export class PathIndex {
  constructor(cell = 24, step = 3) {
    this.cell = cell;
    this.step = step;
    this.grid = new Map();
    this.bySeg = new Map();
    this._f = {};
    this.result = { dist: Infinity, seg: null, s: 0, y: 0, side: 0 };
  }

  _key(ix, iz) {
    return ix * 73856093 + iz * 19349663;
  }

  add(seg) {
    const pieces = [];
    const f = this._f;
    // extend a little into each junction so the square is covered by both arms
    const a = seg.sMin;
    const b = seg.L + CFG.junctionHalf;
    let prev = null;
    for (let s = a; s <= b + 1e-6; s += this.step) {
      seg.frame(s, 0, f);
      const p = { x: f.px, z: f.pz, y: f.py, s };
      if (prev) pieces.push({ seg, ax: prev.x, az: prev.z, ay: prev.y, as: prev.s, bx: p.x, bz: p.z, by: p.y, bs: p.s });
      prev = p;
    }
    this.bySeg.set(seg.id, pieces);
    for (const pc of pieces) {
      const minX = Math.floor(Math.min(pc.ax, pc.bx) / this.cell);
      const maxX = Math.floor(Math.max(pc.ax, pc.bx) / this.cell);
      const minZ = Math.floor(Math.min(pc.az, pc.bz) / this.cell);
      const maxZ = Math.floor(Math.max(pc.az, pc.bz) / this.cell);
      for (let ix = minX; ix <= maxX; ix++)
        for (let iz = minZ; iz <= maxZ; iz++) {
          const k = this._key(ix, iz);
          let list = this.grid.get(k);
          if (!list) this.grid.set(k, (list = []));
          list.push(pc);
        }
    }
  }

  remove(seg) {
    const pieces = this.bySeg.get(seg.id);
    if (!pieces) return;
    this.bySeg.delete(seg.id);
    for (const [k, list] of this.grid) {
      const kept = list.filter((p) => p.seg !== seg);
      if (kept.length) this.grid.set(k, kept);
      else this.grid.delete(k);
    }
  }

  /** Nearest road within `reach` metres (searches the cells that could hold it). Result object is reused. */
  nearest(x, z, reach = 60) {
    const r = this.result;
    r.dist = Infinity;
    r.seg = null;
    const c = this.cell;
    const n = Math.ceil(reach / c);
    const cx = Math.floor(x / c);
    const cz = Math.floor(z / c);
    let best = reach * reach;
    for (let ix = cx - n; ix <= cx + n; ix++)
      for (let iz = cz - n; iz <= cz + n; iz++) {
        const list = this.grid.get(this._key(ix, iz));
        if (!list) continue;
        for (let i = 0; i < list.length; i++) {
          const p = list[i];
          const dx = p.bx - p.ax;
          const dz = p.bz - p.az;
          const len2 = dx * dx + dz * dz;
          let t = len2 > 0 ? ((x - p.ax) * dx + (z - p.az) * dz) / len2 : 0;
          t = t < 0 ? 0 : t > 1 ? 1 : t;
          const qx = p.ax + dx * t - x;
          const qz = p.az + dz * t - z;
          const d2 = qx * qx + qz * qz;
          if (d2 < best) {
            best = d2;
            r.seg = p.seg;
            r.s = p.as + (p.bs - p.as) * t;
            r.y = p.ay + (p.by - p.ay) * t;
            // which side of the road: sign of cross(tangent, point - road)
            r.side = dx * -qz - dz * -qx > 0 ? 1 : -1;
          }
        }
      }
    if (r.seg) r.dist = Math.sqrt(best);
    return r;
  }
}
