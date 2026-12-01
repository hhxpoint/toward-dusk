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
import { planStretch, buildItems } from './plan.js';

export function createScenery(ctx) {
  const THREE = ctx.THREE;
  const quality = ctx.quality || { name: 'high' };
  const q = { detail: quality.name === 'high' ? 1 : quality.name === 'medium' ? 0.75 : 0.5, name: quality.name };
  const now = () => (ctx.platform && ctx.platform.now ? ctx.platform.now() : 0);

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
  }

  const live = new Set(); // brook channels planned and not yet dropped (the lake leaves their water alone)
  let maxHalf = 2;
  const notLake = (x, z) => {
    for (const f of live) {
      if (x < f.minX || x > f.maxX || z < f.minZ || z > f.maxZ) continue;
      if (f.nearest(x, z).d < maxHalf + 3) return true;
    }
    return false;
  };
  const stats = { stretches: 0, verts: 0, tris: 0, ms: 0, lakes: 0, buildMs: 0 };
  const recs = new Map();
  const f = {};

  const module = {
    name: 'scenery',
    scenery: true,
    materials: { paint: paintMat, water: waterMat, smoke: smoke.material },

    planSegment(seg, plan) {
      const P = { brooks: [], items: [], gaps: [], lake: false };
      plan.scenery = P;
      try {
        const ents = (ctx.game && ctx.game.entities && ctx.game.entities.get(seg.id)) || [];
        for (const e of ents) {
          const st = waterStyle(e);
          if (!st) continue;
          const br = planBrook(ctx, seg, e, st);
          if (!br) continue;
          P.brooks.push(br);
          live.add(br);
          for (const h of br.halfs) maxHalf = Math.max(maxHalf, h);
        }
        planStretch(ctx, seg, P, q);
      } catch (err) {
        if (ctx.onError) ctx.onError(err, 'scenery:plan');
      }
    },

    *buildSegment(seg, plan) {
      const P = plan.scenery;
      if (!P) return null;
      const t0 = now();
      seg.frame(seg.L / 2, 0, f);
      const O = [Math.round(f.px), Math.round(f.py), Math.round(f.pz)];
      const b = new Builder(8192).origin(O[0], O[1], O[2]);
      const ws = new WaterStore(O[0], O[1], O[2]);
      const ground = groundReplica(ctx.terrain);
      const tops = [];
      yield* buildItems(ctx, seg, P, b, ws, tops, ground, q);
      if (seg.zone === 'lake') {
        boardwalk(b, seg, ctx.terrain, P.gaps || []);
        yield;
        lilies(b, seg, ctx.terrain, q.detail);
        yield;
      }
      for (const br of P.brooks) yield* brookRibbon(ws, br, ground);
      const group = new THREE.Group();
      group.name = `scenery ${seg.id}`;
      let verts = 0;
      let tris = 0;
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
      const rec = { group, slots, verts, tris };
      recs.set(seg.id, rec);
      stats.buildMs = now() - t0;
      return {
        dispose() {
          ctx.worldGroup.remove(group);
          group.traverse((o) => {
            if (o.geometry) o.geometry.dispose();
          });
          for (const s of slots) smoke.remove(s);
          recs.delete(seg.id);
        },
      };
    },

    *buildChunk(ch) {
      if (!ch.grid || !lakeNear(ctx.roads, ch)) return null;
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
    },

    stats() {
      let verts = 0;
      let tris = 0;
      for (const r of recs.values()) {
        verts += r.verts;
        tris += r.tris;
      }
      return { stretches: recs.size, verts, tris, smoke: smoke.count, frameMs: Math.round(stats.ms * 1000) / 1000, lastBuildMs: Math.round(stats.buildMs) };
    },
  };
  return [module];
}
