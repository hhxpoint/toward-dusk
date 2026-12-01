// Placing things beside a stretch: the road's frame, what is already taken, and the land feature that keeps the
// rest of the world out of what is built here (it flattens a pad under each house and blocks it, so no tree or tuft
// of grass grows through a wall, a fence, a jetty or a shrine).
//
// Footprints are oriented rectangles in the ground plane: centre (x, z), half sizes hx (local x) and hz (local z),
// turned by yaw (three.js rotation.y: local +z points to world (sin yaw, cos yaw)).

import { CFG } from '../../core/config.js';

const CELL = 16;

function smooth(a, b, x) {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

/** Do two oriented rectangles overlap (separating axis test)? */
function overlaps(a, b) {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const ra = Math.hypot(a.hx, a.hz);
  const rb = Math.hypot(b.hx, b.hz);
  if (dx * dx + dz * dz > (ra + rb) * (ra + rb)) return false;
  const axes = [
    [Math.cos(a.yaw), -Math.sin(a.yaw)],
    [Math.sin(a.yaw), Math.cos(a.yaw)],
    [Math.cos(b.yaw), -Math.sin(b.yaw)],
    [Math.sin(b.yaw), Math.cos(b.yaw)],
  ];
  for (const [ux, uz] of axes) {
    const pa = a.hx * Math.abs(Math.cos(a.yaw) * ux - Math.sin(a.yaw) * uz) + a.hz * Math.abs(Math.sin(a.yaw) * ux + Math.cos(a.yaw) * uz);
    const pb = b.hx * Math.abs(Math.cos(b.yaw) * ux - Math.sin(b.yaw) * uz) + b.hz * Math.abs(Math.sin(b.yaw) * ux + Math.cos(b.yaw) * uz);
    if (Math.abs(dx * ux + dz * uz) > pa + pb) return false;
  }
  return true;
}

export class Site {
  constructor(ctx, seg) {
    this.ctx = ctx;
    this.seg = seg;
    this.terrain = ctx.terrain;
    this.taken = [];
    this.pads = [];
    this.f = {};
    this.S = {};
    this.lanterns = [];
    const ents = (ctx.game && ctx.game.entities && ctx.game.entities.get(seg.id)) || [];
    for (const e of ents) {
      if (e.kind !== 'lantern') continue;
      seg.frame(e.s, e.x, this.f);
      // a lantern keeps 1.2 m clear round it (and it is half a metre across itself)
      this.taken.push({ x: this.f.px, z: this.f.pz, yaw: 0, hx: 1.9, hz: 1.9, lantern: true });
      this.lanterns.push({ s: e.s, x: e.x });
    }
    this.gaps = ents.filter((e) => e.kind === 'gap').map((e) => [e.s, e.s1]);
    this.clock = { start() {}, over: () => false };
  }

  /** The road's frame at (s, lateral x): a fresh object (planning is not a per-frame path). */
  at(s, x) {
    return this.seg.frame(s, x, {});
  }

  /** Yaw that turns a thing's local +z to face the road from the side it stands on. */
  faceRoad(s, x) {
    const f = this.seg.frame(s, x, this.f);
    // the right of the road is (nx, nz); a thing on the right faces left (-n)
    const dx = x > 0 ? -f.nx : f.nx;
    const dz = x > 0 ? -f.nz : f.nz;
    return Math.atan2(dx, dz);
  }

  /** Is the land free here (off every road, out of water, not blocked by any feature)? */
  freeAt(x, z, r = 0.5) {
    return this.terrain.free(x, z, r);
  }

  sample(x, z) {
    return this.terrain.sample(x, z, this.S);
  }

  /** Near a gap in the road (a ditch, a brook)? */
  nearGap(s, pad = 4) {
    for (const g of this.gaps) if (s > g[0] - pad && s < g[1] + pad) return true;
    return false;
  }

  /** Does an oriented footprint fit: free land at its corners and middle, nothing of ours or a lantern in it? */
  fits(x, z, yaw, hx, hz, opts = {}) {
    const fp = { x, z, yaw, hx: hx + (opts.gap || 0.4), hz: hz + (opts.gap || 0.4) };
    for (const t of this.taken) if (overlaps(fp, t)) return false;
    const c = Math.cos(yaw);
    const s = Math.sin(yaw);
    const pts = [[0, 0], [hx, hz], [-hx, hz], [hx, -hz], [-hx, -hz], [hx, 0], [-hx, 0], [0, hz], [0, -hz]];
    const r = opts.r ?? 0.4;
    for (const [lx, lz] of pts) {
      const wx = x + c * lx + s * lz;
      const wz = z - s * lx + c * lz;
      if (!this.terrain.free(wx, wz, r)) return false;
      if (opts.maxSlope !== undefined || opts.dry) {
        const S = this.terrain.sample(wx, wz, this.S);
        if (S.water > S.y - 0.1) return false;
      }
    }
    if (opts.maxSlope !== undefined) {
      let lo = Infinity;
      let hi = -Infinity;
      for (const [lx, lz] of pts) {
        const y = this.terrain.heightAt(x + c * lx + s * lz, z - s * lx + c * lz);
        lo = Math.min(lo, y);
        hi = Math.max(hi, y);
      }
      if (hi - lo > opts.maxSlope) return false;
    }
    return true;
  }

  take(x, z, yaw, hx, hz) {
    this.taken.push({ x, z, yaw, hx, hz });
  }

  /**
   * A land pad: flattened to y over the footprint (blending out over `margin`), blocked, no grass or flowers in it.
   * opts: { y (NaN: leave the height alone), margin, block (true), clear (true), grow (growth kept, when not clear) }
   */
  pad(x, z, yaw, hx, hz, opts = {}) {
    const p = {
      x,
      z,
      c: Math.cos(yaw),
      s: Math.sin(yaw),
      hx,
      hz,
      margin: opts.margin ?? 2.5,
      y: opts.y ?? NaN,
      block: opts.block ?? true,
      clear: opts.clear ?? true,
      grow: opts.grow ?? 1,
      fringe: opts.fringe ?? 0.6,
    };
    this.pads.push(p);
    return p;
  }

  /** The ground's height here as it is now (before our own pads are registered). */
  heightAt(x, z) {
    return this.terrain.heightAt(x, z);
  }

  /** Register one land feature for every pad of this stretch (call once, at the end of planning). */
  register() {
    const pads = this.pads;
    if (!pads.length) return null;
    const grid = new Map();
    let minX = Infinity;
    let minZ = Infinity;
    let maxX = -Infinity;
    let maxZ = -Infinity;
    pads.forEach((p, i) => {
      const r = Math.hypot(p.hx, p.hz) + p.margin + 0.5;
      minX = Math.min(minX, p.x - r);
      maxX = Math.max(maxX, p.x + r);
      minZ = Math.min(minZ, p.z - r);
      maxZ = Math.max(maxZ, p.z + r);
      for (let ix = Math.floor((p.x - r) / CELL); ix <= Math.floor((p.x + r) / CELL); ix++)
        for (let iz = Math.floor((p.z - r) / CELL); iz <= Math.floor((p.z + r) / CELL); iz++) {
          const k = ix * 73856093 + iz * 19349663;
          let list = grid.get(k);
          if (!list) grid.set(k, (list = []));
          list.push(i);
        }
    });
    const feature = {
      kind: 'scenery',
      segId: this.seg.id,
      minX,
      minZ,
      maxX,
      maxZ,
      apply(x, z, out) {
        const list = grid.get(Math.floor(x / CELL) * 73856093 + Math.floor(z / CELL) * 19349663);
        if (!list) return;
        for (let i = 0; i < list.length; i++) {
          const p = pads[list[i]];
          const dx = x - p.x;
          const dz = z - p.z;
          const lx = p.c * dx - p.s * dz;
          const lz = p.s * dx + p.c * dz;
          const ex = Math.abs(lx) - p.hx;
          const ez = Math.abs(lz) - p.hz;
          const d = Math.hypot(Math.max(ex, 0), Math.max(ez, 0));
          if (d > p.margin) continue;
          // (never fill in a brook's channel: where water stands, the land stays as the channel made it)
          if (p.y === p.y && !(out.water > out.y)) {
            const w = 1 - smooth(0, p.margin, d);
            out.y += (p.y - out.y) * w;
          }
          if (d <= 0) {
            if (p.block) out.blocked = true;
            if (p.clear) {
              out.growth = 0;
              out.flowers = 0;
            } else {
              out.growth *= p.grow;
              out.flowers *= p.grow;
            }
          } else if (p.clear && d < p.fringe) {
            const k = d / p.fringe;
            out.growth *= k;
            out.flowers *= k;
            if (p.block && d < 0.25) out.blocked = true;
          }
        }
      },
    };
    this.terrain.addFeature(feature);
    return feature;
  }
}

/** Lateral distance from the road's centre to its edge. */
export const EDGE = CFG.pathHalf;
