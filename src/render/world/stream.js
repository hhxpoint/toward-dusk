// Streaming the world in and out without a hitch.
//
// Two kinds of content:
//  - chunks: 128 m squares of land on a fixed world grid, built for every square within `radius` of the runner
//    (the land, the grass, trees, scattered things). Ground is built first and leaves its height/paint grid on the
//    chunk for the other modules to read.
//  - stretches: everything that belongs to a road stretch (the road surface, its junction, obstacles, lanterns,
//    signposts, the houses of a village street...), built when the stretch comes within `segRadius`.
//
// All building runs as generator jobs inside a per-frame time budget, nearest first. Roads stay known to the
// terrain until they are far from every chunk that was built with them, so neighbouring chunks always agree.

import { CFG } from '../../core/config.js';

export const CHUNK = 128; // metres; 65x65 ground vertices at 2 m (Uint16 indices), ~15-25 chunks in view

function now(platform) {
  return platform && platform.now ? platform.now() : typeof performance !== 'undefined' ? performance.now() : Date.now();
}

export class Streamer {
  constructor(ctx, opts = {}) {
    this.ctx = ctx;
    this.radius = opts.radius || 300;
    this.segRadius = opts.segRadius || 360;
    this.keep = opts.keep || 60; // hysteresis before a chunk is dropped
    this.budget = opts.budget || 3; // ms per frame
    this.modules = [];
    this.chunks = new Map();
    this.segs = new Map(); // seg.id -> { seg, built, handles, pruned }
    this.queue = []; // jobs: { key, pri, gen, kind, target }
    this.active = null;
    this.px = 0;
    this.pz = 0;
    this.stats = { chunks: 0, segs: 0, queued: 0, built: 0, ms: 0 };
  }

  use(mod) {
    this.modules.push(mod);
    return mod;
  }

  // ------------------------------------------------------------------ road events (from the game)
  segAdd(seg) {
    const ctx = this.ctx;
    ctx.roads.add(seg);
    const rec = { seg, built: false, building: false, handles: [], pruned: false, plan: {} };
    this.segs.set(seg.id, rec);
    // planning is synchronous and cheap: it registers land features (brook channels, house pads) long before any
    // land near them is built
    for (const m of this.modules) if (m.planSegment) m.planSegment(seg, rec.plan);
  }

  segRemove(seg) {
    const rec = this.segs.get(seg.id);
    if (rec) rec.pruned = true; // kept (and kept in the terrain) until far from everything built
  }

  // ------------------------------------------------------------------ per frame
  update(px, pz, dt, extraBudget = 0) {
    this.px = px;
    this.pz = pz;
    const ctx = this.ctx;
    // 1. chunks wanted
    const r = this.radius;
    const c = CHUNK;
    const ix0 = Math.floor((px - r) / c);
    const ix1 = Math.floor((px + r) / c);
    const iz0 = Math.floor((pz - r) / c);
    const iz1 = Math.floor((pz + r) / c);
    for (let ix = ix0; ix <= ix1; ix++)
      for (let iz = iz0; iz <= iz1; iz++) {
        const cx = (ix + 0.5) * c;
        const cz = (iz + 0.5) * c;
        const d = Math.hypot(cx - px, cz - pz) - c * 0.71;
        if (d > r) continue;
        const key = ix * 100003 + iz;
        if (!this.chunks.has(key)) this._newChunk(key, ix, iz, d);
      }
    // 2. chunks no longer wanted
    for (const [key, ch] of this.chunks) {
      const d = Math.hypot(ch.cx - px, ch.cz - pz) - c * 0.71;
      if (d > r + this.keep) this._dropChunk(key, ch);
    }
    // 3. stretches: build near, drop far
    for (const rec of this.segs.values()) {
      const d = segDistance(rec.seg, px, pz);
      rec.dist = d;
      if (!rec.built && !rec.building && !rec.pruned && d < this.segRadius) {
        rec.building = true;
        this._enqueue({ kind: 'seg', key: 's' + rec.seg.id, pri: d - 40, gen: this._buildSeg(rec), target: rec });
      }
      if (rec.pruned && d > this.radius + 220) this._dropSeg(rec);
    }
    // 4. run jobs within the budget
    const t0 = now(ctx.platform);
    const limit = this.budget + extraBudget;
    let jobs = 0;
    while (true) {
      if (!this.active) {
        if (!this.queue.length) break;
        this._sortQueue();
        this.active = this.queue.shift();
      }
      const job = this.active;
      if (job.cancelled) {
        this.active = null;
        continue;
      }
      let res;
      try {
        res = job.gen.next();
      } catch (err) {
        if (ctx.onError) ctx.onError(err, 'stream:' + job.key);
        res = { done: true };
      }
      if (res.done) {
        this.active = null;
        jobs++;
        this.stats.built++;
        if (job.kind === 'chunk') job.target.ready = true;
        else if (job.kind === 'seg') {
          job.target.built = true;
          job.target.building = false;
        }
      }
      if (now(ctx.platform) - t0 > limit) break;
    }
    this.stats.ms = now(ctx.platform) - t0;
    this.stats.chunks = this.chunks.size;
    this.stats.segs = this.segs.size;
    this.stats.queued = this.queue.length + (this.active ? 1 : 0);
    for (const m of this.modules) if (m.update) m.update(dt);
    return jobs;
  }

  /** Is everything near the runner built? (for the loading screen) */
  settled(radius = 160) {
    for (const ch of this.chunks.values()) if (!ch.ready && Math.hypot(ch.cx - this.px, ch.cz - this.pz) < radius) return false;
    for (const rec of this.segs.values()) if (!rec.built && !rec.pruned && rec.dist < radius) return false;
    return true;
  }

  _sortQueue() {
    // nearest first; recompute priorities from the current position
    for (const j of this.queue) {
      if (j.kind === 'chunk') j.pri = Math.hypot(j.target.cx - this.px, j.target.cz - this.pz);
      else j.pri = segDistance(j.target.seg, this.px, this.pz) - 40;
    }
    this.queue.sort((a, b) => a.pri - b.pri);
  }

  _enqueue(job) {
    this.queue.push(job);
  }

  _newChunk(key, ix, iz, d) {
    const THREE = this.ctx.THREE;
    const group = new THREE.Group();
    group.name = `chunk ${ix},${iz}`;
    const ch = {
      key,
      ix,
      iz,
      x0: ix * CHUNK,
      z0: iz * CHUNK,
      cx: (ix + 0.5) * CHUNK,
      cz: (iz + 0.5) * CHUNK,
      size: CHUNK,
      group,
      handles: [],
      ready: false,
      grid: null,
      job: null,
    };
    this.ctx.worldGroup.add(group);
    this.chunks.set(key, ch);
    const job = { kind: 'chunk', key: 'c' + key, pri: d, gen: this._buildChunk(ch), target: ch };
    ch.job = job;
    this._enqueue(job);
  }

  *_buildChunk(ch) {
    for (const m of this.modules) {
      if (!m.buildChunk) continue;
      const r = m.buildChunk(ch);
      if (r && typeof r.next === 'function') {
        let step;
        while (!(step = r.next()).done) yield;
        if (step.value) ch.handles.push(step.value);
      } else if (r) ch.handles.push(r);
      yield;
    }
  }

  _dropChunk(key, ch) {
    if (ch.job) ch.job.cancelled = true;
    if (this.active === ch.job) this.active = null;
    this.queue = this.queue.filter((j) => j !== ch.job);
    for (const h of ch.handles) disposeHandle(h);
    ch.handles.length = 0;
    this.ctx.worldGroup.remove(ch.group);
    disposeGroup(ch.group);
    this.chunks.delete(key);
  }

  *_buildSeg(rec) {
    for (const m of this.modules) {
      if (!m.buildSegment) continue;
      const r = m.buildSegment(rec.seg, rec.plan);
      if (r && typeof r.next === 'function') {
        let step;
        while (!(step = r.next()).done) yield;
        if (step.value) rec.handles.push(step.value);
      } else if (r) rec.handles.push(r);
      yield;
    }
  }

  _dropSeg(rec) {
    for (const h of rec.handles) disposeHandle(h);
    rec.handles.length = 0;
    this.queue = this.queue.filter((j) => j.target !== rec);
    if (this.active && this.active.target === rec) this.active = null;
    for (const m of this.modules) if (m.dropSegment) m.dropSegment(rec.seg, rec.plan);
    this.ctx.roads.remove(rec.seg);
    this.ctx.terrain.removeFeaturesOf(rec.seg.id);
    this.segs.delete(rec.seg.id);
  }

  /** Throw everything away (a new world). */
  clear() {
    for (const [key, ch] of [...this.chunks]) this._dropChunk(key, ch);
    for (const rec of [...this.segs.values()]) this._dropSeg(rec);
    this.queue.length = 0;
    this.active = null;
    for (const m of this.modules) if (m.reset) m.reset();
  }

  /** Run jobs flat out (loading screen) until everything within `radius` is built or `maxMs` passes. */
  pump(maxMs = 40) {
    this.update(this.px, this.pz, 0, maxMs);
  }
}

function segDistance(seg, px, pz) {
  const b = seg.bounds();
  const dx = px < b[0] ? b[0] - px : px > b[2] ? px - b[2] : 0;
  const dz = pz < b[1] ? b[1] - pz : pz > b[3] ? pz - b[3] : 0;
  return Math.hypot(dx, dz);
}

export function disposeHandle(h) {
  if (!h) return;
  if (typeof h.dispose === 'function') h.dispose();
  else if (h.isObject3D) {
    if (h.parent) h.parent.remove(h);
    disposeGroup(h);
  }
}

/** Dispose geometries (not shared materials) under an object. Materials flagged userData.owned are disposed too. */
export function disposeGroup(obj) {
  obj.traverse((o) => {
    if (o.geometry && !o.geometry.userData.shared) o.geometry.dispose();
    if (o.material && o.material.userData && o.material.userData.owned) o.material.dispose();
  });
}

export { CFG };
