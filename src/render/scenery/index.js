// Scenery: the roadside life of each place and the water.
//
//   village   houses lining the street (red tiles, limewash, shutters, flower boxes, lit windows at night), a chapel
//             now and then, yard walls with a cat asleep on one, laundry, a fountain near a junction
//   meadow    fences, dry-stone walls, grazing sheep, a far windmill     orchard  ladders, baskets, crates
//   brook     a mill with a turning wheel, a footbridge                   wheat    a windmill, scarecrows, stooks
//   woods     stumps, woodpiles, a woodcutter's hut                       lake     jetties, rowing boats, a boathouse
//   ridge     cairns, a wayside shrine                                    and now and then a ring of standing
//             stones, a great old tree with a swing, a chapel in the fields; chimney smoke over all of it
//   water     brooks and ditches across the road in channels that follow the land; the lake's calm sheet per chunk
//
// One streamer module. Draws: one solid mesh per built stretch (a second only past 65k vertices), one water mesh
// per stretch with brooks, one per chunk of lake, one for all the smoke. Materials: three (paint, water, smoke).

import { makeMaterial, blendPresets } from '../materials.js';
import { PAINT_VERT, PAINT_FRAG, WATER_VERT, WATER_FRAG } from './shaders.js';
import { Builder, toGeometries, K } from './geom.js';
import { createSmoke } from './smoke.js';
import { planBrook, waterStyle, groundReplica, WaterStore, brookRibbon, lakeNear, lakeChunk, boardwalk, lilies, waterDisc } from './water.js';
import { planStretch, buildItems, warmBuilders } from './plan.js';
import { getShade } from '../vegetation/shade.js';

export function createScenery(ctx) {
  const THREE = ctx.THREE;
  const quality = ctx.quality || { name: 'high' };
  const q = { detail: quality.name === 'high' ? 1 : quality.name === 'medium' ? 0.75 : 0.5, name: quality.name, trees: quality.trees ?? 1 };
  const now = () => (ctx.platform && ctx.platform.now ? ctx.platform.now() : 0);
  const shade = getShade(ctx);
  const casters = new Set(); // caster lists of the stretches whose shade is on the land now

  // ------------------------------------------------------------------ materials
  const uPxScale = { value: 0.0012 };
  const paintMat = makeMaterial(ctx, { vertexShader: PAINT_VERT, fragmentShader: PAINT_FRAG, uniforms: { uPxScale } });
  const sky = ctx.field.skyUniforms;
  const waterMat = makeMaterial(ctx, {
    vertexShader: WATER_VERT,
    fragmentShader: WATER_FRAG,
    uniforms: {
      uZenith: sky.uZenith,
      uMid: sky.uMid,
      uHorizon: sky.uHorizon,
      uGlow: sky.uGlow,
      uCloudLit: sky.uCloudLit,
      uCloudMid: sky.uCloudMid,
      uCloudShadeC: sky.uCloudShadeC,
      uTrueSunDir: sky.uTrueSunDir,
      uMoonDir: sky.uMoonDir,
      uStars: sky.uStars,
      uSunUp: sky.uSunUp,
      uMoonUp: sky.uMoonUp,
    },
    ...blendPresets(THREE).MIX,
  });
  const smoke = createSmoke(ctx, quality.name === 'low' ? 36 : 72);
  ctx.worldGroup.add(smoke.mesh);

  // compile every material x object kind behind the loading screen
  {
    const b = new Builder(64);
    b.paint([0.5, 0.5, 0.5], K.PLAIN, 0).box(0, 0, 0, 0.01, 0.01, 0.01);
    const g = toGeometries(THREE, b.finish())[0];
    ctx.warm(new THREE.Mesh(g, paintMat));
    const ws = new WaterStore();
    waterDisc(ws, 0, -50, 0, 0.01, 0.3, 4);
    const wm = new THREE.Mesh(ws.geometry(THREE), waterMat);
    wm.renderOrder = 5;
    ctx.warm(wm);
    // and the builders' code, so the first real village does not stall a frame while it compiles
    try {
      warmBuilders(new Builder(8192), new WaterStore(), q);
    } catch (err) {
      if (ctx.onError) ctx.onError(err, 'scenery:warm');
    }
  }

  const live = new Set(); // brook channels planned and not yet dropped (the lake leaves their water alone)
  let maxHalf = 2;
  const notLake = (x, z) => {
    for (const br of live) {
      if (x < br.minX || x > br.maxX || z < br.minZ || z > br.maxZ) continue;
      if (br.distance(x, z) < maxHalf + 3) return true;
    }
    return false;
  };
  const stats = { ms: 0, planMs: 0, planSlice: 0, maxStep: 0 };
  // time slices: planning runs a little each frame (the stretches it plans are ~1 km ahead); building steps through
  // the streamer's budget, each step stopping when its slice is spent
  const clock = {
    t0: 0,
    budget: 0.7,
    start() {
      this.t0 = now();
    },
    over() {
      return now() - this.t0 > this.budget;
    },
  };
  const pending = []; // stretches whose roadside is still being decided: { seg, P, gen }
  let fresh = true; // a new world: plan what is near the start at once (the loading screen hides it)
  const recs = new Map();
  const f = {};

  /** Run a generator, timing each step (the streamer only looks at the clock between steps). */
  function* timed(gen) {
    while (true) {
      const t = now();
      const r = gen.next();
      const dt = now() - t;
      if (dt > stats.maxStep) {
        stats.maxStep = dt;
        stats.maxWhere = clock.label;
      }
      if (r.done) return r.value;
      yield;
    }
  }

  /** The whole of a stretch's planning: its brooks' levels first, then what stands beside it. */
  function* planAll(seg, P) {
    for (const br of P.brooks) {
      br.prepare();
      if (clock.over()) {
        yield;
        clock.start();
      }
    }
    yield* planStretch(ctx, seg, P, q, clock);
  }

  /** Finish a stretch's planning now, all of it. */
  function finishPlan(rec) {
    const keep = clock.budget;
    clock.budget = Infinity;
    clock.label = 'plan';
    try {
      while (!rec.gen.next().done);
    } catch (err) {
      if (ctx.onError) ctx.onError(err, 'scenery:plan');
    }
    clock.budget = keep;
    rec.P.pending = false;
    const i = pending.indexOf(rec);
    if (i >= 0) pending.splice(i, 1);
  }

  function distTo(seg, x, z) {
    const b = seg.bounds(60);
    const dx = x < b[0] ? b[0] - x : x > b[2] ? x - b[2] : 0;
    const dz = z < b[1] ? b[1] - z : z > b[3] ? z - b[3] : 0;
    return Math.hypot(dx, dz);
  }

  /** Where the runner is, for deciding what must be planned at once (the start, in a new world). */
  function here() {
    const st = ctx.streamer;
    if (fresh || !st) {
      const root = ctx.game && ctx.game.track && ctx.game.track.root;
      return root ? [root.x0, root.z0] : [0, 0];
    }
    return [st.px, st.pz];
  }

  /** A stretch's roadside: one solid mesh (or two), one water mesh, its chimneys' smoke. */
  function* build(seg, plan) {
    const P = plan.scenery;
    if (!P) return null;
    if (P.pending && P.rec) finishPlan(P.rec);
    clock.start();
    if (P.casters && P.casters.length) {
      shade.addMany(P.casters);
      casters.add(P.casters);
    }
    seg.frame(seg.L / 2, 0, f);
    const O = [Math.round(f.px), Math.round(f.py), Math.round(f.pz)];
    const b = new Builder(8192).origin(O[0], O[1], O[2]);
    const ws = new WaterStore(O[0], O[1], O[2]);
    const ground = groundReplica(ctx.terrain);
    const tops = [];
    yield* buildItems(ctx, seg, P, b, ws, tops, ground, q, clock);
    if (seg.zone === 'lake') {
      yield* boardwalk(b, seg, ctx.terrain, P.gaps || [], clock);
      yield* lilies(b, seg, ctx.terrain, q.detail, clock);
    }
    clock.label = 'brook';
    for (const br of P.brooks) yield* brookRibbon(ws, br, ground, clock);
    const group = new THREE.Group();
    group.name = `scenery ${seg.id}`;
    let verts = 0;
    let tris = 0;
    clock.label = 'geometry';
    for (const g of toGeometries(THREE, b.finish())) {
      const m = new THREE.Mesh(g, paintMat);
      m.name = 'scenery';
      m.position.set(O[0], O[1], O[2]);
      m.matrixAutoUpdate = false;
      m.updateMatrix();
      group.add(m);
      verts += g.attributes.position.count;
      tris += g.index.count / 3;
    }
    yield;
    const wg = ws.geometry(THREE);
    if (wg) {
      const m = new THREE.Mesh(wg, waterMat);
      m.name = 'water';
      m.renderOrder = 5;
      m.position.set(O[0], O[1], O[2]);
      m.matrixAutoUpdate = false;
      m.updateMatrix();
      group.add(m);
    }
    ctx.worldGroup.add(group);
    const slots = [];
    for (const t of tops) {
      const s = smoke.add(t[0], t[1], t[2], t[3], t[4]);
      if (s >= 0) slots.push(s);
    }
    recs.set(seg.id, { verts, tris });
    return {
      dispose() {
        ctx.worldGroup.remove(group);
        group.traverse((o) => {
          if (o.geometry) o.geometry.dispose();
        });
        for (const s of slots) smoke.remove(s);
        if (P.casters && casters.delete(P.casters)) shade.removeMany(P.casters);
        recs.delete(seg.id);
      },
    };
  }

  /** The lake's sheet over one chunk. */
  function* lake(ch) {
    clock.start();
    clock.label = 'lake';
    const ws = yield* lakeChunk(ch, notLake);
    if (!ws) return null;
    const g = ws.geometry(THREE);
    if (!g) return null;
    const m = new THREE.Mesh(g, waterMat);
    m.name = 'lake';
    m.renderOrder = 5;
    m.position.set(ch.x0, 0, ch.z0);
    m.matrixAutoUpdate = false;
    m.updateMatrix();
    ch.group.add(m);
    return null;
  }

  const module = {
    name: 'scenery',
    scenery: true,
    materials: { paint: paintMat, water: waterMat, smoke: smoke.material },

    planSegment(seg, plan) {
      const t0 = now();
      const P = { brooks: [], items: [], gaps: [], casters: [], lake: false, pending: true, rec: null };
      plan.scenery = P;
      try {
        // the brooks' channels are registered at once (the props look for them when they plan their gaps); their
        // levels are worked out later, the first time anything asks the land there
        const ents = (ctx.game && ctx.game.entities && ctx.game.entities.get(seg.id)) || [];
        for (const e of ents) {
          const st = waterStyle(e);
          if (!st) continue;
          const br = planBrook(ctx, seg, e, st);
          P.brooks.push(br);
          live.add(br);
          for (const h of br.halfs) maxHalf = Math.max(maxHalf, h);
        }
        const rec = { seg, P, gen: planAll(seg, P) };
        P.rec = rec;
        pending.push(rec);
        const [x, z] = here();
        if (distTo(seg, x, z) < 560) finishPlan(rec);
      } catch (err) {
        if (ctx.onError) ctx.onError(err, 'scenery:plan');
      }
      stats.planMs = Math.max(stats.planMs, now() - t0);
    },

    update() {
      fresh = false;
      if (!pending.length) return;
      // anything that has come close is finished now (it never should: plans run ~1 km ahead)
      const [x, z] = here();
      for (let i = pending.length - 1; i >= 0; i--) if (distTo(pending[i].seg, x, z) < 520) finishPlan(pending[i]);
      // a slice of the next plan
      const t0 = now();
      clock.budget = ctx.game && ctx.game.state === 'boot' ? 6 : 0.7;
      clock.start();
      while (pending.length && !clock.over()) {
        const rec = pending[0];
        let done = true;
        try {
          done = rec.gen.next().done;
        } catch (err) {
          if (ctx.onError) ctx.onError(err, 'scenery:plan');
        }
        if (done) {
          rec.P.pending = false;
          pending.shift();
        }
      }
      clock.budget = 0.7;
      stats.planSlice = Math.max(stats.planSlice, now() - t0);
    },

    buildSegment(seg, plan) {
      return timed(build(seg, plan));
    },

    buildChunk(ch) {
      if (!ch.grid || !lakeNear(ctx.roads, ch)) return null;
      return timed(lake(ch));
    },

    dropSegment(seg, plan) {
      const P = plan && plan.scenery;
      if (P) for (const br of P.brooks) live.delete(br);
    },

    frame() {
      const t0 = now();
      const cam = ctx.camera;
      const h = ctx.engine.height || 720;
      uPxScale.value = (2 * Math.tan(((cam.fov || 50) * Math.PI) / 360)) / Math.max(1, h);
      smoke.flush();
      stats.ms = now() - t0;
    },

    reset() {
      live.clear();
      smoke.clear();
      recs.clear();
      for (const list of casters) shade.removeMany(list);
      casters.clear();
      pending.length = 0;
      fresh = true;
    },

    /** Forget the worst times seen so far (after a loading screen, to measure the run alone). */
    resetStats() {
      stats.planMs = 0;
      stats.planSlice = 0;
      stats.maxStep = 0;
    },

    stats() {
      let verts = 0;
      let tris = 0;
      for (const r of recs.values()) {
        verts += r.verts;
        tris += r.tris;
      }
      return {
        stretches: recs.size,
        verts,
        tris,
        smoke: smoke.count,
        frameMs: Math.round(stats.ms * 1000) / 1000,
        planMs: Math.round(stats.planMs * 100) / 100,
        planSliceMs: Math.round(stats.planSlice * 100) / 100,
        pending: pending.length,
        maxStepMs: Math.round(stats.maxStep * 100) / 100,
        maxWhere: stats.maxWhere,
      };
    },
  };
  return [module];
}
