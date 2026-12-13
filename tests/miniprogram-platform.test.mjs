// Unit tests for the Mini Program platform adapter (the only new glue in the migration).
// Mocks the `wx` global and the page-supplied hooks. The game core is untouched and has its own 33 tests.

import test from 'node:test';
import assert from 'node:assert/strict';
import { createMiniprogramPlatform } from '../miniprogram/platform.js';

function mockWx(overrides = {}) {
  const store = new Map();
  const wx = {
    getStorageSync: (k) => (store.has(k) ? store.get(k) : ''),
    setStorageSync: (k, v) => store.set(k, v),
    createOffscreenCanvas: (o) => ({ width: o.width, height: o.height, getContext: () => ({}) }),
    vibrateShort: () => { wx.__vibrated = true; },
    createWebAudioContext: () => ({ state: 'running' }),
    onWindowResize: () => {},
    ...overrides,
  };
  const prev = globalThis.wx;
  globalThis.wx = wx;
  return { wx, restore: () => { globalThis.wx = prev; }, store };
}

test('platform exposes the full interface the game core reads', () => {
  const { restore } = mockWx();
  try {
    const p = createMiniprogramPlatform({ canvas: {}, context: {}, w: 390, h: 844, dpr: 3 });
    for (const k of ['canvas', 'context', 'mobile', 'params', 'now', 'raf', 'size', 'safeArea',
      'storage', 'createCanvas', 'onResize', 'onPointer', 'onKey', 'onVisibility', 'pads',
      'vibrate', 'audioContext', 'ready', 'log', 'share', 'prepareShareImage', 'destroy']) {
      assert.ok(k in p, `missing platform.${k}`);
    }
    assert.equal(p.mobile, true);
    assert.equal(p.pads, null);
    assert.equal(p.shareImageTried, true, 'share card must be disabled on mini program');
  } finally { restore(); }
});

test('size() caps dpr at 2', () => {
  const { restore } = mockWx();
  try {
    const p = createMiniprogramPlatform({ canvas: {}, w: 390, h: 844, dpr: 3 });
    assert.deepEqual(p.size(), { w: 390, h: 844, dpr: 2 });
  } finally { restore(); }
});

test('storage falls back to memory when wx throws', () => {
  const { restore } = mockWx({
    getStorageSync: () => { throw new Error('no storage'); },
    setStorageSync: () => { throw new Error('no storage'); },
  });
  try {
    const p = createMiniprogramPlatform({ canvas: {} });
    p.storage.set('k', { a: 1 });
    assert.deepEqual(p.storage.get('k'), { a: 1 });
    assert.equal(p.storage.get('missing'), null);
  } finally { restore(); }
});

test('createCanvas uses offscreen 2d canvas and fixes dimensions', () => {
  const { restore } = mockWx({
    createOffscreenCanvas: (o) => ({ width: 1, height: 1, getContext: () => ({}) }),
  });
  try {
    const p = createMiniprogramPlatform({ canvas: {} });
    const c = p.createCanvas(256, 128);
    assert.equal(c.width, 256);
    assert.equal(c.height, 128);
    assert.ok(c.getContext('2d'));
  } finally { restore(); }
});

test('createCanvas returns null when no offscreen 2D canvas exists (fails loudly, not silently)', () => {
  const { restore } = mockWx({ createOffscreenCanvas: undefined });
  try {
    const p = createMiniprogramPlatform({ canvas: {} });
    assert.equal(p.createCanvas(64, 32), null);
    assert.equal(p.diag().canvas2d, 'none');
  } finally { restore(); }
});

test('raf/cancelRaf go through page-supplied hooks', () => {
  const { restore } = mockWx();
  try {
    const calls = [];
    const p = createMiniprogramPlatform({
      canvas: {},
      raf: (fn) => { calls.push('raf'); return 42; },
      cancelRaf: (id) => calls.push('cancel:' + id),
    });
    const id = p.raf(() => {});
    assert.equal(id, 42);
    p.cancelRaf(id);
    assert.deepEqual(calls, ['raf', 'cancel:42']);
  } finally { restore(); }
});

test('touch forwarding bridges page events to game gesture handlers', () => {
  const { restore } = mockWx();
  try {
    let captured = null;
    const p = createMiniprogramPlatform({
      canvas: {},
      touch: { onPointer: (h) => { captured = h; } },
    });
    const h = { down() {}, move() {}, up() {}, cancel() {} };
    let seen = null;
    h.down = (id, x, y, t) => { seen = { id, x, y, t }; };
    p.onPointer(h);
    assert.ok(captured, 'page must receive the pointer handler');
    captured.down(0, 100, 200, 1234);
    assert.deepEqual(seen, { id: 0, x: 100, y: 200, t: 1234 });
  } finally { restore(); }
});

test('audioContext degrades to null when WebAudio is unavailable', () => {
  const { restore } = mockWx({ createWebAudioContext: undefined });
  try {
    const p = createMiniprogramPlatform({ canvas: {} });
    assert.equal(p.audioContext(), null);
  } finally { restore(); }
});

test('lifecycle hooks are forwarded to the page', () => {
  const { restore } = mockWx();
  try {
    let resized = null, visible = null;
    const p = createMiniprogramPlatform({
      canvas: {},
      onResize: (fn) => { resized = fn; },
      onVisibility: (fn) => { visible = fn; },
    });
    const r = () => {}, v = () => {};
    p.onResize(r);
    p.onVisibility(v);
    assert.equal(resized, r);
    assert.equal(visible, v);
  } finally { restore(); }
});
