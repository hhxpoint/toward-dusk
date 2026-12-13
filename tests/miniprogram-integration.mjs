// Integration smoke test: load the BUILT mini-program bundle and boot the game with a mock WebGL canvas.
// Exercises the exact code that ships (bundle.js -> bootstrap -> platform -> createApp), catching wiring
// errors that unit tests cannot. Mock WebGL is a Proxy returning safe defaults; rendering calls are no-ops.
// Goal: no exceptions during boot + first frames + touch + teardown.

import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const g = globalThis;

// ---- constants three.js may read off the gl object
const GLC = {
  RENDERER: 7937, UNMASKED_RENDERER_WEBGL: 9246, FRAGMENT_SHADER: 35632, VERTEX_SHADER: 35633,
  HIGH_FLOAT: 36338, MAX_TEXTURE_SIZE: 3379, MAX_VERTEX_ATTRIBS: 34921, COMPILE_STATUS: 35713,
  LINK_STATUS: 35714, ARRAY_BUFFER: 34962, ELEMENT_ARRAY_BUFFER: 34963, STATIC_DRAW: 35044,
  FLOAT: 5126, UNSIGNED_SHORT: 5123, TEXTURE_2D: 3553, TEXTURE0: 33984,
  VERSION: 7938, SHADING_LANGUAGE_VERSION: 35724, MAX_COMBINED_TEXTURE_IMAGE_UNITS: 35661,
  SCISSOR_BOX: 3088, VIEWPORT: 2978,
};

function makeGL() {
  const state = { draws: 0 };
  const methods = {
    getExtension: (name) => {
      if (name === 'WEBGL_debug_renderer_info') return { UNMASKED_RENDERER_WEBGL: 9246 };
      if (name === 'ANGLE_instanced_arrays') return {
        drawArraysInstancedANGLE() {}, drawElementsInstancedANGLE() {}, vertexAttribDivisorANGLE() {},
      };
      return {};
    },
    getParameter: (p) => {
      if (p === GLC.RENDERER || p === GLC.UNMASKED_RENDERER_WEBGL) return 'MockGL';
      if (p === GLC.VERSION) return 'WebGL 1.0 (Mock)';
      if (p === GLC.SHADING_LANGUAGE_VERSION) return 'WebGL GLSL ES 1.0 (Mock)';
      if (p === GLC.MAX_TEXTURE_SIZE) return 4096;
      if (p === GLC.MAX_VERTEX_ATTRIBS) return 16;
      if (p === GLC.MAX_COMBINED_TEXTURE_IMAGE_UNITS) return 16;
      if (p === GLC.SCISSOR_BOX || p === GLC.VIEWPORT) return [0, 0, 780, 1688];
      return 0;
    },
    getShaderPrecisionFormat: () => ({ precision: 23, rangeMin: 127, rangeMax: 127 }),
    getShaderParameter: () => true, getProgramParameter: () => true,
    getShaderInfoLog: () => '', getProgramInfoLog: () => '',
    getAttribLocation: () => 0, getUniformLocation: () => ({}),
    getError: () => 0, isContextLost: () => false,
    getSupportedExtensions: () => [],
    getContextAttributes: () => ({ alpha: false, depth: true, stencil: false, antialias: true,
      premultipliedAlpha: false, preserveDrawingBuffer: false, powerPreference: 'high-performance' }),
    checkFramebufferStatus: () => 36053,
    drawArrays() { state.draws++; }, drawElements() { state.draws++; },
    drawArraysInstanced() { state.draws++; }, drawElementsInstanced() { state.draws++; },
  };
  const cache = {};
  return new Proxy(GLC, {
    get(target, prop) {
      if (prop === '_draws') return state.draws;
      if (prop in methods) return methods[prop];
      if (prop in target) return target[prop];
      if (typeof prop === 'string' && /^[a-z]/.test(prop)) {
        if (!cache[prop]) cache[prop] = (prop.startsWith('create') ? () => ({}) : () => {});
        return cache[prop];
      }
      return 1;
    },
  });
}

function make2D() {
  const base = {
    createLinearGradient: () => ({ addColorStop() {} }),
    measureText: () => ({ width: 10 }),
    getImageData: (x, y, w, h) => ({ data: new Uint8ClampedArray(Math.max(1, w * h * 4)) }),
    createImageData: (w, h) => ({ data: new Uint8ClampedArray(Math.max(1, w * h * 4)) }),
    putImageData() {},
  };
  return new Proxy(base, {
    get(t, k) { return k in t ? t[k] : () => {}; },
    set(t, k, v) { t[k] = v; return true; },
  });
}

// ---- mock wx
const store = new Map();
g.wx = {
  getStorageSync: (k) => (store.has(k) ? store.get(k) : ''),
  setStorageSync: (k, v) => store.set(k, v),
  createOffscreenCanvas: (o) => ({ width: o.width, height: o.height, getContext: () => make2D() }),
  createWebAudioContext: () => null, // silent-audio degrade path
  vibrateShort() {},
  getWindowInfo: () => ({ windowWidth: 390, windowHeight: 844, pixelRatio: 2,
    safeArea: { top: 44, left: 0, right: 390, bottom: 844 } }),
  showToast() {},
};

// ---- canvas node: RAF queue driven manually
const rafQueue = [];
let rafId = 0;
const canvas = {
  width: 780, height: 1688,
  getContext: (kind) => (kind === 'webgl' || kind === 'experimental-webgl') ? makeGL() : make2D(),
  requestAnimationFrame: (fn) => { rafQueue.push(fn); return ++rafId; },
  cancelAnimationFrame: () => {},
  // three.js calls canvas.addEventListener('webglcontextlost'/'webglcontextrestored') at construction.
  // A real mini-program canvas node has no DOM methods, so the page must install these stubs.
  addEventListener() {}, removeEventListener() {},
};

const bundlePath = process.argv[2] || 'release/miniprogram/bundle.js';
require(bundlePath.startsWith('/') || /^[A-Za-z]:/.test(bundlePath) ? bundlePath : './' + bundlePath);
const start = globalThis.__duskStart;
if (typeof start !== 'function') throw new Error('bundle did not expose __duskStart');

const errors = [];
const pointer = { down() {}, move() {}, up() {}, cancel() {} };
const opts = {
  canvas,
  context: canvas.getContext('webgl'),
  w: 390, h: 844, dpr: 2,
  params: { quality: 'low' },
  safeArea: { top: 0, left: 0, right: 0, bottom: 0 },
  now: () => Date.now(),
  raf: (fn) => { rafQueue.push(fn); return ++rafId; },
  cancelRaf: () => {},
  onResize() {}, onVisibility() {},
  touch: { onPointer: (h) => Object.assign(pointer, h) },
  vibrate() {},
  audioContext: () => null,
  log: (level, ...args) => { if (level === 'error') errors.push(args.map(String).join(' ')); },
};

let result;
try {
  result = start(opts);
  console.log('boot: OK, app keys:', Object.keys(result.app || {}).join(','));
} catch (e) {
  console.error('boot FAILED:', e && e.stack ? e.stack.split('\n').slice(0, 5).join('\n') : e);
  process.exit(1);
}

let frames = 0;
for (let i = 0; i < 12; i++) {
  const fn = rafQueue.shift();
  if (!fn) break;
  try { fn(Date.now() + i * 16.7); frames++; }
  catch (e) { console.error('frame FAILED:', e && e.message ? e.message : e); errors.push('frame: ' + e.message); break; }
}
console.log('frames driven:', frames);

try {
  pointer.down(0, 195, 400, Date.now());
  pointer.move(0, 260, 400, Date.now());
  pointer.up(0, 260, 400, Date.now());
  console.log('touch: OK');
} catch (e) { console.error('touch FAILED:', e.message); errors.push('touch: ' + e.message); }

try {
  if (result.platform && result.platform.destroy) result.platform.destroy();
  console.log('teardown: OK');
} catch (e) { console.error('teardown FAILED:', e.message); errors.push('teardown: ' + e.message); }

console.log('runtime errors:', errors.length ? errors.slice(0, 6) : 'NONE');
if (frames < 1) { console.error('NO FRAMES DRIVEN'); process.exit(1); }
if (errors.length) { console.error('HAS RUNTIME ERRORS'); process.exit(1); }
console.log('INTEGRATION_OK');
