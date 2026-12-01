// A pool of particles drawn in ONE call: a camera-facing quad instanced per particle (or, where WebGL1 has no
// instancing, four vertices each in one merged buffer). The simulation state lives in a flat Float32Array (STRIDE
// floats a particle, compacted by swap-remove); each frame the live ones are written into a 12-float interleaved
// buffer the shader reads. Nothing is allocated after creation.

import { makeMaterial, blendPresets } from '../materials.js';
import { PARTICLE_VERT, GLOW_FRAG, PAINT_FRAG } from './shaders.js';

/** Field offsets inside one particle's record. */
export const F = {
  X: 0, Y: 1, Z: 2, // position (m, world)
  VX: 3, VY: 4, VZ: 5, // velocity (m/s); also the heading of a dragonfly
  AGE: 6, LIFE: 7, // seconds
  S0: 8, S1: 9, // size (half extent, m) at birth and at death
  KIND: 10, // shader kind (GK / PK)
  BEH: 11, // how it moves (B in index.js)
  A0: 12, // alpha / intensity
  COL: 13, // packed colour
  PH: 14, // phase 0..1 (random per particle)
  ANG: 15, // angle (rad) — or the seconds of motion a streak shows
  ANGV: 16, // turn rate (rad/s)
  DRAG: 17, // 1/s
  GRAV: 18, // m/s^2 (negative falls)
  WIND: 19, // how much it rides the wind (0..1)
  FIN: 20, // fade-in time (s)
  FOUT: 21, // fade-out time (s)
  DELAY: 22, // unseen until its age passes this
  TY: 23, // ambient type + 1 (0 = an effect)
  P0: 24, P1: 25, P2: 26, P3: 27, P4: 28, P5: 29, P6: 30, P7: 31, // behaviour parameters
  VIS: 32, // ambient: how much distance lets it show (near and far fades)
  FLAG: 33, // paint: shown with the gusts (wind-borne fluff); light: twinkles / sheds glitter
};
export const STRIDE = 34;
const GPU = 12; // floats a particle in the vertex buffer

const QUAD = [-1, -1, 1, -1, 1, 1, -1, 1];

/**
 * createPool(ctx, { capacity, glow, renderOrder, name, uniforms })
 *  glow: true for light (additive), false for paint (see-through).
 */
export function createPool(ctx, opts) {
  const THREE = ctx.THREE;
  const engine = ctx.engine;
  const cap = opts.capacity;
  const glow = !!opts.glow;
  const data = new Float32Array(cap * STRIDE);
  const instancing = !!engine.caps.instancing;
  const presets = blendPresets(THREE);
  let blend;
  if (!glow) blend = presets.MIX;
  else if (engine.tier === 'A') {
    // add light; on alpha, MIN can only lower PAINT to DONE where a point of light sits (see GLOW_FRAG)
    blend = Object.assign({}, presets.ADD, { blendEquationAlpha: THREE.MinEquation });
  } else {
    // tier C blends after the grade: "screen" never clips to a flat white disc (critic note §3.4)
    blend = Object.assign({}, presets.ADD, { blendDst: THREE.OneMinusSrcColorFactor });
  }
  const material = makeMaterial(ctx, {
    vertexShader: PARTICLE_VERT,
    fragmentShader: glow ? GLOW_FRAG : PAINT_FRAG,
    uniforms: opts.uniforms,
    defines: Object.assign(glow ? { GLOW: '' } : {}, { MIN_PX: glow ? '1.4' : '1.6' }),
    depthTest: true,
    ...blend,
  });
  material.name = opts.name;

  const make = (n) => {
    let geo;
    let gpu;
    let buffer;
    if (instancing) {
      geo = new THREE.InstancedBufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
      geo.setIndex(new THREE.BufferAttribute(new Uint16Array([0, 1, 2, 0, 2, 3]), 1));
      gpu = new Float32Array(n * GPU);
      buffer = new THREE.InstancedInterleavedBuffer(gpu, GPU, 1);
      geo.instanceCount = 0;
    } else {
      geo = new THREE.BufferGeometry();
      const corners = new Float32Array(n * 12);
      const index = new Uint16Array(n * 6);
      for (let i = 0; i < n; i++) {
        for (let k = 0; k < 4; k++) {
          corners[(i * 4 + k) * 3] = QUAD[k * 2];
          corners[(i * 4 + k) * 3 + 1] = QUAD[k * 2 + 1];
        }
        const b = i * 4;
        index[i * 6] = b;
        index[i * 6 + 1] = b + 1;
        index[i * 6 + 2] = b + 2;
        index[i * 6 + 3] = b;
        index[i * 6 + 4] = b + 2;
        index[i * 6 + 5] = b + 3;
      }
      geo.setAttribute('position', new THREE.BufferAttribute(corners, 3));
      geo.setIndex(new THREE.BufferAttribute(index, 1));
      gpu = new Float32Array(n * 4 * GPU);
      buffer = new THREE.InterleavedBuffer(gpu, GPU);
      geo.setDrawRange(0, 0);
    }
    buffer.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('aP', new THREE.InterleavedBufferAttribute(buffer, 4, 0));
    geo.setAttribute('aV', new THREE.InterleavedBufferAttribute(buffer, 4, 4));
    geo.setAttribute('aK', new THREE.InterleavedBufferAttribute(buffer, 4, 8));
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);
    return { geo, gpu, buffer };
  };

  const main = make(cap);
  const mesh = new THREE.Mesh(main.geo, material);
  mesh.name = opts.name;
  mesh.frustumCulled = false;
  mesh.renderOrder = opts.renderOrder;
  mesh.matrixAutoUpdate = false;
  mesh.visible = false;

  // one drawn (invisible) particle of the same layout, compiled and drawn behind the loading screen
  const warm = make(1);
  warm.gpu[3] = 0.01;
  if (instancing) warm.geo.instanceCount = 1;
  else warm.geo.setDrawRange(0, 6);
  const warmMesh = new THREE.Mesh(warm.geo, material);
  warmMesh.name = opts.name + ' warm-up';

  let written = 0;
  const pool = {
    data,
    cap,
    count: 0,
    glow,
    mesh,
    material,
    warmMesh,
    /** A fresh slot (fields zeroed), or -1 when full. Returns the record's offset in `data`. */
    spawn() {
      if (pool.count >= cap) return -1;
      const o = pool.count * STRIDE;
      data.fill(0, o, o + STRIDE);
      pool.count++;
      return o;
    },
    /** Remove the particle at index i (swap with the last). Iterate downwards when killing in a loop. */
    kill(i) {
      const last = pool.count - 1;
      if (i !== last) data.copyWithin(i * STRIDE, last * STRIDE, last * STRIDE + STRIDE);
      pool.count = last;
    },
    clear() {
      pool.count = 0;
    },
    begin() {
      written = 0;
    },
    /** Queue one particle for drawing this frame. */
    put(x, y, z, size, vx, vy, vz, ang, kind, alpha, col, ph) {
      if (written >= cap) return;
      const g = main.gpu;
      if (instancing) {
        const o = written * GPU;
        g[o] = x;
        g[o + 1] = y;
        g[o + 2] = z;
        g[o + 3] = size;
        g[o + 4] = vx;
        g[o + 5] = vy;
        g[o + 6] = vz;
        g[o + 7] = ang;
        g[o + 8] = kind;
        g[o + 9] = alpha;
        g[o + 10] = col;
        g[o + 11] = ph;
      } else {
        for (let k = 0; k < 4; k++) {
          const o = (written * 4 + k) * GPU;
          g[o] = x;
          g[o + 1] = y;
          g[o + 2] = z;
          g[o + 3] = size;
          g[o + 4] = vx;
          g[o + 5] = vy;
          g[o + 6] = vz;
          g[o + 7] = ang;
          g[o + 8] = kind;
          g[o + 9] = alpha;
          g[o + 10] = col;
          g[o + 11] = ph;
        }
      }
      written++;
    },
    end() {
      if (instancing) main.geo.instanceCount = written;
      else main.geo.setDrawRange(0, written * 6);
      mesh.visible = written > 0;
      if (written > 0) main.buffer.needsUpdate = true;
      return written;
    },
    get drawn() {
      return written;
    },
    dispose() {
      main.geo.dispose();
      warm.geo.dispose();
      material.dispose();
    },
  };
  return pool;
}
