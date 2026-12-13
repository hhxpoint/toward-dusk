// Props: everything the runner interacts with — obstacles dressed per place, light motes, power-ups, roadside stone
// lanterns, signposts and junction ends, bridges at gaps. One streamer module (createProps(ctx)):
//
//   planSegment   registers land features: the dug ditch / crack / hole under a gap, the footprints of lanterns,
//                 signposts and junction ends (so nothing else grows or stands there)
//   buildSegment  (a generator, time-sliced) writes every static prop of the stretch into ONE merged cel mesh
//                 (a second only past 65k vertices), adds its motes to the world's one mote draw, its lanterns'
//                 glows to the one glow draw, and its power-ups as small meshes
//   frame         lantern catch / flicker / dim, the nearest lit lanterns into field.uLamps, power-ups turning
//   onEvent       collect (the mote flies into his hip lantern), lanternLit / lanternDim, power (the power-up pops),
//                 stumble / brush / shielded (the thing he knocked shivers)
//
// Draws: one per built stretch (~4-7) + motes 1 + glows 1 + one per visible power-up.

import { makeMaterial } from '../materials.js';
import { ALPHA } from '../glsl.js';
import { Builder, toGeometries, rand } from './mesh.js';
import { CEL_VERT, CEL_FRAG, GLOW_SLOTS, LAMP_SLOTS, POWER_SLOT0 } from './shaders.js';
import { createMotes, createGlows } from './glows.js';
import { writeLantern, LANTERN_FIREBOX_Y } from './lantern.js';
import { writeObstacle } from './obstacles.js';
import { writeGap, gapFeature } from './gaps.js';
import { createSignAtlas, writeSign, writeDeadEnd, junctionFeatures } from './signs.js';
import { createPowerModels } from './powers.js';

const KNOCK = { trip: 0.075, bonk: 0.09, side: 0.07, block: 0.05, gap: 0 };

export function createProps(ctx) {
  const THREE = ctx.THREE;
  const field = ctx.field;
  const U = field.uniforms;
  const q = ctx.quality || { name: 'high' };
  const detail = q.name === 'high' ? 1 : q.name === 'medium' ? 0.75 : 0.55;
  const now = () => (ctx.platform && ctx.platform.now ? ctx.platform.now() : Date.now());

  // ---------------------------------------------------------------------------------------- shared state
  const glowState = [];
  for (let i = 0; i < GLOW_SLOTS; i++) glowState.push(new THREE.Vector4(0, 1, -1, 0));
  const uGlow = { value: glowState };
  const uHit = { value: new THREE.Vector4(0, -999, 0, -99) };
  const uHitDir = { value: new THREE.Vector4(0, 0, 0, 0) };
  const atlas = createSignAtlas(ctx);

  const celMat = makeMaterial(ctx, {
    vertexShader: CEL_VERT,
    fragmentShader: CEL_FRAG,
    uniforms: { uGlow, uHit, uHitDir, uSpin: { value: 0 }, uId: { value: ALPHA.PROP }, tSigns: { value: atlas.texture } },
    side: THREE.DoubleSide,
  });
  const pickMat = makeMaterial(ctx, {
    vertexShader: CEL_VERT,
    fragmentShader: CEL_FRAG,
    uniforms: {
      uGlow,
      uHit: { value: new THREE.Vector4(0, -999, 0, -99) },
      uHitDir: { value: new THREE.Vector4(0, 0, 0, 0) },
      uSpin: { value: 1 },
      uId: { value: ALPHA.PICKUP },
      tSigns: { value: atlas.texture },
    },
    side: THREE.DoubleSide,
  });

  const motes = createMotes(ctx, q.name === 'low' ? 2048 : 3072);
  const glows = createGlows(ctx, uGlow);
  ctx.worldGroup.add(motes.mesh);
  ctx.worldGroup.add(glows.mesh);
  const powerModels = createPowerModels(ctx, detail);

  // compile every material x object kind behind the loading screen
  {
    const tiny = new Builder(64);
    tiny.use([[0.5, 0.5, 0.5], [0.3, 0.3, 0.3]]).box(0.01, 0.01, 0.01);
    const g = toGeometries(THREE, tiny.finish())[0];
    ctx.warm(new THREE.Mesh(g, celMat));
    ctx.warm(new THREE.Mesh(g, pickMat));
  }

  const builder = new Builder(16384);
  const recs = new Map(); // seg id -> record
  const moteOf = new Map(); // mote entity id -> slot
  const lampOf = new Map(); // lantern entity id -> lamp record
  const powerOf = new Map(); // power entity id -> power record
  const knockOf = new Map(); // obstacle entity id -> [x, y, z] world
  const lamps = new Set();
  const powers = new Set();
  const lampFree = [];
  for (let i = LAMP_SLOTS - 1; i >= 0; i--) lampFree.push(i);
  const powerFree = [];
  for (let i = GLOW_SLOTS - 1; i >= POWER_SLOT0; i--) powerFree.push(i);
  const f = {};
  const f2 = {};
  const tmp = [0, 0, 0];

  function record(seg) {
    let r = recs.get(seg.id);
    if (!r) {
      r = { seg, meshes: [], motes: [], moteIds: [], lamps: [], powers: [], knocks: [], dead: false };
      recs.set(seg.id, r);
    }
    return r;
  }

  function cleanup(segId) {
    const r = recs.get(segId);
    if (!r) return;
    recs.delete(segId);
    r.dead = true;
    for (const m of r.meshes) {
      if (m.parent) m.parent.remove(m);
      m.geometry.dispose();
    }
    r.meshes.length = 0;
    for (const s of r.motes) motes.remove(s);
    for (const id of r.moteIds) moteOf.delete(id);
    motes.flush();
    for (const L of r.lamps) {
      lamps.delete(L);
      lampOf.delete(L.e.id);
      if (L.slot >= 0) {
        glowState[L.slot].set(0, 1, -1, 0);
        glows.clearLamp(L.slot);
        lampFree.push(L.slot);
      }
    }
    for (const P of r.powers) {
      powers.delete(P);
      powerOf.delete(P.e.id);
      if (P.mesh.parent) P.mesh.parent.remove(P.mesh);
      glowState[P.slot].set(0, 1, 0, 0);
      glows.clearPower(P.slot);
      powerFree.push(P.slot);
    }
    for (const id of r.knocks) knockOf.delete(id);
    glows.flush();
  }

  // ---------------------------------------------------------------------------------------- pieces
  function addMote(r, seg, e) {
    seg.frame(e.s, e.x, f);
    const slot = motes.add(f.px, f.py + e.y, f.pz, (e.id * 0.6180339) % 1);
    if (slot < 0) return;
    r.motes.push(slot);
    r.moteIds.push(e.id);
    moteOf.set(e.id, slot);
  }

  function addLantern(r, seg, e, O) {
    seg.frame(e.s, e.x, f);
    const gy = ctx.terrain.heightAt(f.px, f.pz);
    const slot = lampFree.length ? lampFree.pop() : -1;
    const rnd = rand(e.id * 31 + 7);
    const b = builder;
    b.push();
    b.at(f.px - O[0], gy - 0.07 - O[1], f.pz - O[2], f.yaw + (rnd() - 0.5) * 0.16);
    b.groundY = gy;
    writeLantern(b, slot, e.id % 97, detail);
    b.pop();
    const L = { e, slot, x: f.px, y: gy - 0.07 + LANTERN_FIREBOX_Y, z: f.pz, state: e.lit ? 'lit' : 'dark', t: 9, phase: rnd() * 6.28, rec: r };
    if (slot >= 0) {
      glows.setLamp(slot, L.x, L.y, L.z, (e.id * 0.37) % 1);
      glowState[slot].set(e.lit ? 1 : 0, 1, -1, 0);
    }
    r.lamps.push(L);
    lamps.add(L);
    lampOf.set(e.id, L);
  }

  function addPower(r, seg, e) {
    if (!powerFree.length) return;
    const slot = powerFree.pop();
    seg.frame(e.s, e.x, f);
    const model = powerModels[e.power] || powerModels.glide;
    const mesh = new THREE.Mesh(model.geo, pickMat);
    mesh.name = 'power ' + e.power;
    const y = f.py + e.y;
    mesh.position.set(f.px, y, f.pz);
    mesh.rotation.y = f.yaw;
    mesh.frustumCulled = true;
    ctx.worldGroup.add(mesh);
    const P = { e, slot, mesh, x: f.px, y, z: f.pz, yaw: f.yaw, state: 'idle', t: 0, rec: r };
    glows.setPower(slot, f.px, y, f.pz, model.tint, model.halo, e.power === 'magnet');
    glowState[slot].set(0, 1, 0, 1);
    r.powers.push(P);
    powers.add(P);
    powerOf.set(e.id, P);
  }

  // ---------------------------------------------------------------------------------------- the stretch
  function* build(seg) {
    const r = record(seg);
    const ents = ctx.game.entities.get(seg.id) || [];
    const b = builder;
    b.reset();
    seg.frame(0, 0, f2);
    const O = [f2.px, f2.py, f2.pz];
    b.oy = O[1];
    let t0 = now();
    const step = () => {
      if (now() - t0 > 0.5) {
        t0 = now();
        return true;
      }
      return false;
    };
    for (let i = 0; i < ents.length; i++) {
      if (r.dead) return null;
      const e = ents[i];
      switch (e.kind) {
        case 'mote':
          if (!e.taken) addMote(r, seg, e);
          break;
        case 'lantern':
          addLantern(r, seg, e, O);
          break;
        case 'power':
          if (!e.taken) addPower(r, seg, e);
          break;
        case 'sign':
          writeSign(b, seg, e, O, atlas, ctx);
          if (step()) yield;
          writeDeadEnd(b, seg, O, ctx, detail);
          break;
        case 'gap':
          writeGap(b, seg, e, O, ctx, detail);
          break;
        case 'jump':
        case 'slide':
        case 'block': {
          const mid = (e.s + e.s1) / 2;
          const xm = (e.lane0 + e.lane1) * 0.9;
          seg.frame(mid, xm, f);
          b.push();
          b.frame(f, O[0], O[1], O[2]);
          b.groundY = f.py + 0.02;
          // it stands on the road: the shader lets the whole thing thin out as the camera comes over it (its centre,
          // its half-length and the ground under it ride in the vertex data; pop() restores the builder's own)
          b.misc[2] = -(1 + (e.s1 - e.s) / 2);
          b.misc[3] = f.py + 0.02;
          const ax = f.px - O[0];
          const az = f.pz - O[2];
          b.uv = (x, y, z) => {
            b.apply(x, y, z, tmp);
            return [ax - tmp[0], az - tmp[2]];
          };
          writeObstacle(b, e, detail);
          b.uv = null;
          b.pop();
          knockOf.set(e.id, [f.px, f.py, f.pz]);
          r.knocks.push(e.id);
          break;
        }
        default:
          break;
      }
      if (step()) {
        motes.flush();
        glows.flush();
        yield;
      }
    }
    motes.flush();
    glows.flush();
    if (r.dead) return null;
    const geos = toGeometries(THREE, b.finish());
    for (const g of geos) {
      const m = new THREE.Mesh(g, celMat);
      m.name = 'props ' + seg.id;
      m.position.set(O[0], O[1], O[2]);
      m.matrixAutoUpdate = false;
      m.updateMatrix();
      ctx.worldGroup.add(m);
      r.meshes.push(m);
    }
    return {
      dispose() {
        cleanup(seg.id);
      },
    };
  }

  // ---------------------------------------------------------------------------------------- per frame
  const lit4 = [];
  const smooth = (a, b, x) => {
    const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
    return t * t * (3 - 2 * t);
  };

  function frameLamps(dt) {
    const T = U.uTime.value;
    const cam = ctx.camera.position;
    lit4.length = 0;
    for (const L of lamps) {
      L.t += dt;
      let g = 0;
      let halo = 1;
      let ring = -1;
      const flick = 0.86 + 0.14 * Math.sin(T * 7.3 + L.phase) * Math.sin(T * 2.1 + L.phase);
      if (L.state === 'catch') {
        const t = L.t;
        const rise = smooth(0, 0.2, t);
        const flare = Math.exp(-Math.pow((t - 0.28) / 0.17, 2)) * 1.5;
        g = rise * (1 + flare) * (0.92 + 0.08 * flick);
        halo = 1 + 0.85 * Math.exp(-Math.pow((t - 0.32) / 0.26, 2));
        ring = t < 1 ? t : -1;
        if (t > 1.2) L.state = 'lit';
      } else if (L.state === 'lit') {
        g = flick;
      } else if (L.state === 'dim') {
        const t = L.t;
        // a faint flicker that dies: the light sputters in the window and goes
        g = 0.34 * Math.max(0, Math.sin(t * 19 + 1.0)) * Math.max(0, Math.sin(t * 7.1)) * Math.max(0, 1 - t / 1.05);
        if (t > 1.1) L.state = 'dark';
      }
      if (L.slot >= 0) glowState[L.slot].set(g, halo, ring, 0);
      if (g > 0.05 && (L.state === 'lit' || L.state === 'catch')) {
        const d = Math.hypot(L.x - cam.x, L.y - cam.y, L.z - cam.z);
        const k = 1 - smooth(110, 170, d);
        if (k > 0) {
          L._d = d;
          L._w = 1.6 * Math.min(g, 1.6) * k;
          lit4.push(L);
        }
      }
    }
    lit4.sort((a, b) => a._d - b._d);
    const lampsU = U.uLamps.value;
    for (let i = 0; i < 4; i++) {
      const L = lit4[i];
      if (L) lampsU[i].set(L.x, L.y, L.z, L._w);
      else lampsU[i].set(0, -999, 0, 0);
    }
  }

  function framePowers(dt) {
    const T = U.uTime.value;
    for (const P of powers) {
      const m = P.mesh;
      const st = glowState[P.slot];
      if (P.state === 'idle') {
        m.position.y = P.y + Math.sin(T * 1.7 + P.slot) * 0.12;
        m.rotation.y = P.yaw + T * 0.7;
        st.set(0, 1, 0, 1);
      } else if (P.state === 'pop') {
        P.t += dt;
        const t = P.t / 0.26;
        const s = t < 0.3 ? 1 + t * 1.2 : Math.max(0, 1.36 * (1 - (t - 0.3) / 0.7));
        m.scale.setScalar(Math.max(0.001, s));
        m.rotation.y += dt * 9;
        st.set(0, 1, 1 + Math.sin(Math.min(1, t) * Math.PI) * 1.5, Math.max(0, 1 - t) * 1.6);
        if (t >= 1) {
          P.state = 'gone';
          m.visible = false;
          st.set(0, 1, 0, 0);
        }
      }
    }
  }

  function knock(e, cause, dirYaw) {
    const p = knockOf.get(e.id);
    const k = KNOCK[cause];
    if (!p || !k) return;
    uHit.value.set(p[0], p[1], p[2], U.uTime.value);
    let dx = -Math.sin(dirYaw);
    let dz = -Math.cos(dirYaw);
    if (cause === 'side') {
      const r = ctx.game.runner;
      const s = r.x > r.xPrev ? 1 : -1;
      const ox = dx;
      dx = -dz * s;
      dz = ox * s;
    }
    uHitDir.value.set(dx, dz, k, 0);
  }

  const pose = { px: 0, py: 0, pz: 0, yaw: 0 };

  return {
    name: 'props',
    planSegment(seg) {
      const ents = ctx.game.entities.get(seg.id) || [];
      for (const e of ents) {
        if (e.kind === 'gap') {
          const ft = gapFeature(seg, e, ctx.terrain);
          if (ft) ctx.terrain.addFeature(ft);
        }
      }
      for (const ft of junctionFeatures(seg, ents)) ctx.terrain.addFeature(ft);
    },
    buildSegment(seg) {
      return build(seg);
    },
    dropSegment(seg) {
      cleanup(seg.id);
    },
    entAdd(seg, list) {
      const r = recs.get(seg.id) || record(seg);
      for (const e of list) if (e.kind === 'mote' && !e.taken) addMote(r, seg, e);
      motes.flush();
    },
    onEvent(type, p) {
      if (!p) return;
      if (type === 'collect') {
        const slot = moteOf.get(p.id);
        if (slot !== undefined) {
          motes.take(slot, U.uTime.value);
          motes.flush();
        }
      } else if (type === 'lanternLit') {
        const L = lampOf.get(p.id);
        if (L) {
          L.state = 'catch';
          L.t = 0;
        }
      } else if (type === 'lanternDim') {
        const L = lampOf.get(p.id);
        if (L && L.state === 'dark') {
          L.state = 'dim';
          L.t = 0;
        }
      } else if (type === 'power') {
        const P = p.e ? powerOf.get(p.e.id) : null;
        if (P && P.state === 'idle') {
          P.state = 'pop';
          P.t = 0;
        }
      } else if (type === 'stumble' || type === 'brush' || type === 'shielded' || type === 'crash') {
        if (p.e) {
          ctx.game.lerpPose(pose);
          knock(p.e, p.cause, pose.yaw);
        }
      }
    },
    frame(dt) {
      frameLamps(dt);
      framePowers(dt);
      glows.flush();
    },
    reset() {
      for (const id of [...recs.keys()]) cleanup(id);
      motes.reset();
      glows.reset();
      for (let i = 0; i < GLOW_SLOTS; i++) glowState[i].set(0, 1, -1, 0);
      const lampsU = U.uLamps.value;
      for (let i = 0; i < 4; i++) lampsU[i].set(0, -999, 0, 0);
      uHit.value.set(0, -999, 0, -99);
    },
    /** For tools: counts. */
    stats() {
      let verts = 0;
      for (const r of recs.values()) for (const m of r.meshes) verts += m.geometry.attributes.position.count;
      return { stretches: recs.size, motes: motes.used, lamps: lamps.size, powers: powers.size, verts };
    },
    _debug: { builder, celMat, pickMat, atlas, glowState, motes, glows, writeObstacle, writeGap, writeSign, writeDeadEnd, toGeometries, recs },
  };
}
