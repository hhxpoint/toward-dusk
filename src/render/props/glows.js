// Light as additive quads, one draw per layer:
//  - motes: every light mote in the world (slots allocated per stretch, freed when the stretch goes)
//  - glows: lantern flames, halos, catch-rings and fireflies; power-up halos and the fireflies in the jar
// Instanced where the GPU can (WebGL2, or WebGL1 + ANGLE_instanced_arrays); otherwise the same shaders run on
// merged quads (each instance's data written to its four corners).

import { makeMaterial, blendPresets } from '../materials.js';
import { MOTE_VERT, MOTE_FRAG, GLOW_VERT, GLOW_FRAG, GLOW_SLOTS, LAMP_SLOTS, POWER_SLOT0 } from './shaders.js';

/**
 * A batch of camera-facing quads with per-quad attributes. attrs: { name: itemSize }.
 * set(name, i, a, b, c, d) writes quad i; count(n) sets how many are drawn.
 */
function quadBatch(THREE, capacity, attrs, instancing) {
  const corners = [-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0];
  const data = {};
  let geo;
  if (instancing) {
    geo = new THREE.InstancedBufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(corners, 3));
    geo.setIndex([0, 1, 2, 0, 2, 3]);
    for (const [name, size] of Object.entries(attrs)) {
      const a = new THREE.InstancedBufferAttribute(new Float32Array(capacity * size), size);
      a.setUsage(THREE.DynamicDrawUsage);
      geo.setAttribute(name, a);
      data[name] = a;
    }
    geo.instanceCount = 0;
  } else {
    geo = new THREE.BufferGeometry();
    const pos = new Float32Array(capacity * 12);
    for (let i = 0; i < capacity; i++) pos.set(corners, i * 12);
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const idx = new Uint16Array(capacity * 6);
    for (let i = 0; i < capacity; i++) idx.set([i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3], i * 6);
    geo.setIndex(new THREE.BufferAttribute(idx, 1));
    for (const [name, size] of Object.entries(attrs)) {
      const a = new THREE.BufferAttribute(new Float32Array(capacity * 4 * size), size);
      a.setUsage(THREE.DynamicDrawUsage);
      geo.setAttribute(name, a);
      data[name] = a;
    }
    geo.setDrawRange(0, 0);
  }
  // a huge bounding sphere: these quads are everywhere (the meshes are not frustum culled anyway)
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e7);
  const dirty = {};
  for (const name of Object.keys(attrs)) dirty[name] = [Infinity, -1];
  return {
    geo,
    capacity,
    set(name, i, a, b, c, d) {
      const attr = data[name];
      const size = attr.itemSize;
      const arr = attr.array;
      const reps = instancing ? 1 : 4;
      const k0 = i * size * reps;
      for (let r = 0; r < reps; r++) {
        const k = k0 + r * size;
        arr[k] = a;
        if (size > 1) arr[k + 1] = b;
        if (size > 2) arr[k + 2] = c;
        if (size > 3) arr[k + 3] = d;
      }
      const dr = dirty[name];
      if (i < dr[0]) dr[0] = i;
      if (i > dr[1]) dr[1] = i;
    },
    get(name, i, k = 0) {
      const attr = data[name];
      return attr.array[i * attr.itemSize * (instancing ? 1 : 4) + k];
    },
    /** Upload what changed (one range per attribute per frame). */
    flush() {
      for (const name of Object.keys(dirty)) {
        const dr = dirty[name];
        if (dr[1] < 0) continue;
        const attr = data[name];
        const size = attr.itemSize * (instancing ? 1 : 4);
        attr.addUpdateRange(dr[0] * size, (dr[1] - dr[0] + 1) * size);
        attr.needsUpdate = true;
        dr[0] = Infinity;
        dr[1] = -1;
      }
    },
    count(n) {
      if (instancing) geo.instanceCount = n;
      else geo.setDrawRange(0, n * 6);
    },
    dispose() {
      geo.dispose();
    },
  };
}

function glowBlend(ctx) {
  const THREE = ctx.THREE;
  const add = { ...blendPresets(THREE).ADD };
  // Tier C blends after the grade, in display values: screen (src + dst * (1 - src)) instead of a plain add, so
  // overlapping glows over a sunlit road ease toward white instead of clipping to a flat disc. Alpha is not used in
  // this tier. (critic note 3.4)
  if (ctx.engine.tier !== 'A') add.blendDst = THREE.OneMinusSrcColorFactor;
  return add;
}

// ---------------------------------------------------------------------------------------------------------------

/** Every light mote in the world, in one draw. */
export function createMotes(ctx, capacity = 3072) {
  const THREE = ctx.THREE;
  const batch = quadBatch(THREE, capacity, { aMote: 4, aTake: 1 }, !!ctx.engine.caps.instancing);
  const mat = makeMaterial(ctx, { vertexShader: MOTE_VERT, fragmentShader: MOTE_FRAG, ...glowBlend(ctx) });
  const mesh = new THREE.Mesh(batch.geo, mat);
  mesh.name = 'props motes';
  mesh.frustumCulled = false;
  mesh.renderOrder = 8;
  const free = [];
  let top = 0; // slots [0, top) have been handed out at some time
  for (let i = 0; i < capacity; i++) batch.set('aTake', i, -2);
  batch.flush();
  let warned = false;

  return {
    mesh,
    /** A new mote at world (x, y, z). Returns its slot, or -1 if full. */
    add(x, y, z, seed) {
      let i;
      if (free.length) i = free.pop();
      else if (top < capacity) i = top++;
      else {
        if (!warned && ctx.onError) ctx.onError(new Error('props: mote capacity reached'), 'props');
        warned = true;
        return -1;
      }
      batch.set('aMote', i, x, y, z, seed);
      batch.set('aTake', i, -1);
      batch.count(top);
      return i;
    },
    take(i, time) {
      if (i < 0) return;
      batch.set('aTake', i, time);
    },
    remove(i) {
      if (i < 0) return;
      batch.set('aTake', i, -2);
      free.push(i);
    },
    flush() {
      batch.flush();
    },
    reset() {
      for (let i = 0; i < top; i++) batch.set('aTake', i, -2);
      free.length = 0;
      top = 0;
      batch.count(0);
      batch.flush();
    },
    get used() {
      return top - free.length;
    },
    dispose() {
      batch.dispose();
      mat.dispose();
    },
  };
}

// ---------------------------------------------------------------------------------------------------------------

const PER_LAMP = 6; // flame, halo, ring, three fireflies
const PER_POWER = 6; // halo, five jar fireflies
const POWER_SLOTS = GLOW_SLOTS - POWER_SLOT0;
const LAMP_WARM = [1.0, 0.62, 0.27];
const FLAME = [1.0, 0.74, 0.4];
const FIREFLY = [0.78, 1.0, 0.42];

/** Lantern and power-up glows, one draw. State per slot lives in the shared uGlow uniform array. */
export function createGlows(ctx, uGlow) {
  const THREE = ctx.THREE;
  const cap = LAMP_SLOTS * PER_LAMP + POWER_SLOTS * PER_POWER;
  const batch = quadBatch(THREE, cap, { aCenter: 4, aKind: 4, aTint: 3 }, !!ctx.engine.caps.instancing);
  const mat = makeMaterial(ctx, { vertexShader: GLOW_VERT, fragmentShader: GLOW_FRAG, uniforms: { uGlow }, ...glowBlend(ctx) });
  const mesh = new THREE.Mesh(batch.geo, mat);
  mesh.name = 'props glows';
  mesh.frustumCulled = false;
  mesh.renderOrder = 9;
  for (let i = 0; i < cap; i++) {
    batch.set('aCenter', i, 0, -1e4, 0, 0);
    batch.set('aKind', i, -1, 0, 0, 0);
    batch.set('aTint', i, 0, 0, 0);
  }
  batch.count(cap);
  batch.flush();

  return {
    mesh,
    /** Place lantern slot `slot`'s glows round the firebox centre (world x, y, z). */
    setLamp(slot, x, y, z, seed) {
      const i0 = slot * PER_LAMP;
      batch.set('aCenter', i0, x, y, z, slot);
      batch.set('aKind', i0, 0, 0.62, seed, 0);
      batch.set('aTint', i0, FLAME[0] * 2.2, FLAME[1] * 2.2, FLAME[2] * 2.2);
      batch.set('aCenter', i0 + 1, x, y + 0.05, z, slot);
      batch.set('aKind', i0 + 1, 1, 3.6, seed, 0);
      batch.set('aTint', i0 + 1, LAMP_WARM[0], LAMP_WARM[1], LAMP_WARM[2]);
      batch.set('aCenter', i0 + 2, x, y, z, slot);
      batch.set('aKind', i0 + 2, 2, 2.4, seed, 0);
      batch.set('aTint', i0 + 2, LAMP_WARM[0] * 1.3, LAMP_WARM[1] * 1.3, LAMP_WARM[2] * 1.3);
      for (let k = 0; k < 3; k++) {
        batch.set('aCenter', i0 + 3 + k, x, y - 0.2, z, slot);
        batch.set('aKind', i0 + 3 + k, 3, 0.085, seed * 3.1 + k * 0.377, 0);
        batch.set('aTint', i0 + 3 + k, FIREFLY[0] * 1.6, FIREFLY[1] * 1.6, FIREFLY[2] * 1.6);
      }
    },
    clearLamp(slot) {
      const i0 = slot * PER_LAMP;
      for (let k = 0; k < PER_LAMP; k++) batch.set('aKind', i0 + k, -1, 0, 0, 0);
    },
    /** A power-up's halo (and, for the jar, its fireflies). slot is the glow slot (POWER_SLOT0..). */
    setPower(slot, x, y, z, tint, size, flies) {
      const i0 = LAMP_SLOTS * PER_LAMP + (slot - POWER_SLOT0) * PER_POWER;
      batch.set('aCenter', i0, x, y, z, slot);
      batch.set('aKind', i0, 4, size, slot, 0);
      batch.set('aTint', i0, tint[0], tint[1], tint[2]);
      for (let k = 0; k < 5; k++) {
        batch.set('aCenter', i0 + 1 + k, x, y, z, slot);
        batch.set('aKind', i0 + 1 + k, flies ? 5 : -1, 0.07, k * 1.618 + slot, 0);
        batch.set('aTint', i0 + 1 + k, FIREFLY[0] * 2.4, FIREFLY[1] * 2.4, FIREFLY[2] * 2.4);
      }
    },
    clearPower(slot) {
      const i0 = LAMP_SLOTS * PER_LAMP + (slot - POWER_SLOT0) * PER_POWER;
      for (let k = 0; k < PER_POWER; k++) batch.set('aKind', i0 + k, -1, 0, 0, 0);
    },
    flush() {
      batch.flush();
    },
    reset() {
      for (let i = 0; i < cap; i++) batch.set('aKind', i, -1, 0, 0, 0);
      batch.flush();
    },
    dispose() {
      batch.dispose();
      mat.dispose();
    },
  };
}
