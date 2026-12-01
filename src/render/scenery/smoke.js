// Chimney smoke: one pool of soft puffs for the whole world, one draw. Each chimney is a slot of PUFFS quads whose
// rise, growth, drift and fade are worked out in the vertex shader from the time, so the CPU writes a chimney once
// when its stretch is built and clears it when the stretch goes.

import { makeMaterial, blendPresets } from '../materials.js';
import { SMOKE_VERT, SMOKE_FRAG } from './shaders.js';

const PUFFS = 9;

export function createSmoke(ctx, capacity = 72) {
  const THREE = ctx.THREE;
  const quads = capacity * PUFFS;
  const pos = new Float32Array(quads * 4 * 3);
  const emit = new Float32Array(quads * 4 * 4);
  const seed = new Float32Array(quads * 4 * 4);
  const idx = new Uint16Array(quads * 6);
  const corner = [-1, -1, 1, -1, 1, 1, -1, 1];
  for (let q = 0; q < quads; q++) {
    for (let k = 0; k < 4; k++) {
      pos[(q * 4 + k) * 3] = corner[k * 2];
      pos[(q * 4 + k) * 3 + 1] = corner[k * 2 + 1];
    }
    const v = q * 4;
    idx.set([v, v + 1, v + 2, v, v + 2, v + 3], q * 6);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const aEmit = new THREE.BufferAttribute(emit, 4);
  const aSeed = new THREE.BufferAttribute(seed, 4);
  aEmit.setUsage(THREE.DynamicDrawUsage);
  aSeed.setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute('aEmit', aEmit);
  geo.setAttribute('aSeed', aSeed);
  geo.setIndex(new THREE.BufferAttribute(idx, 1));
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e9);
  geo.userData.shared = true;
  const mat = makeMaterial(ctx, { vertexShader: SMOKE_VERT, fragmentShader: SMOKE_FRAG, ...blendPresets(THREE).MIX });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'smoke';
  mesh.frustumCulled = false;
  mesh.renderOrder = 6;
  geo.setDrawRange(0, 0);
  const free = [];
  for (let i = capacity - 1; i >= 0; i--) free.push(i);
  const used = new Set();
  let dirty = false;

  function write(slot, x, y, z, k, size, r0) {
    // one pace for the whole column (so its puffs never bunch up), a little different for every chimney
    const rate = 0.062 + 0.02 * ((slot * 0.754877) % 1);
    for (let p = 0; p < PUFFS; p++) {
      const q = slot * PUFFS + p;
      // a deterministic spread of phases so the puffs follow one another up the column
      const h = Math.sin((slot * 12.9898 + p * 78.233) * 43758.5453);
      const rnd = h - Math.floor(h);
      for (let c = 0; c < 4; c++) {
        const i = (q * 4 + c) * 4;
        emit[i] = x;
        emit[i + 1] = y;
        emit[i + 2] = z;
        emit[i + 3] = k;
        seed[i] = (p + rnd * 0.6) / PUFFS + r0;
        seed[i + 1] = rate;
        seed[i + 2] = size * (0.8 + 0.4 * rnd);
        seed[i + 3] = rnd;
      }
    }
    dirty = true;
  }

  function range() {
    let hi = -1;
    for (const s of used) if (s > hi) hi = s;
    geo.setDrawRange(0, (hi + 1) * PUFFS * 6);
  }

  return {
    mesh,
    material: mat,
    /** A chimney at (x, y, z) (world): returns its slot, or -1 when the pool is full. */
    add(x, y, z, strength = 1, size = 1) {
      if (!free.length) return -1;
      const slot = free.pop();
      used.add(slot);
      write(slot, x, y, z, strength, size, (slot * 0.618) % 1);
      range();
      return slot;
    },
    remove(slot) {
      if (slot < 0 || !used.has(slot)) return;
      used.delete(slot);
      free.push(slot);
      write(slot, 0, -1e4, 0, 0, 0, 0);
      range();
    },
    clear() {
      for (const s of [...used]) this.remove(s);
    },
    /** Upload what changed (call once a frame; cheap when nothing did). */
    flush() {
      if (!dirty) return;
      aEmit.needsUpdate = true;
      aSeed.needsUpdate = true;
      dirty = false;
    },
    get count() {
      return used.size;
    },
  };
}
