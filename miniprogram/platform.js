// WeChat Mini Program platform adapter for 一路向晚.
//
// Same surface as src/platform/wechat.js (mini-game) and web.js, but for a Mini Program page that owns a
// <canvas type="webgl"> node. The game core (src/core, src/render, src/ui, src/audio) is UNCHANGED — every
// platform difference is contained here. The page (packageDusk/pages/play/play.js) creates this adapter
// after it has the canvas node + GL context, and wires page touch events + RAF into it.
//
// Contract: createMiniprogramPlatform(opts) where opts = {
//   canvas, context, w, h, dpr, safeArea, params,
//   now(), raf(fn), cancelRaf(id),            // supplied by the page (canvas.requestAnimationFrame)
//   onResize(fn), onVisibility(fn),           // page registers these on its lifecycle
//   touch: { onPointer(handler) },            // page forwards bindtouch* to handler.down/move/up/cancel
//   vibrate(ms), audioContext(), log(level, ...args)
// }

/* eslint-disable no-undef */

// Which way of getting a 2D canvas this device supports. Probed once, then reused: 'type2d' | 'plain' | 'none'.
let canvas2dMode = null;

function makeOffscreen(w, h) {
  const modes = canvas2dMode && canvas2dMode !== 'none' ? [canvas2dMode] : ['type2d', 'plain'];
  for (const m of modes) {
    try {
      if (typeof wx === 'undefined' || !wx.createOffscreenCanvas) break;
      const c =
        m === 'type2d'
          ? wx.createOffscreenCanvas({ type: '2d', width: w, height: h })
          : wx.createOffscreenCanvas({ width: w, height: h });
      if (!c || typeof c.getContext !== 'function') continue;
      if (c.width !== w) c.width = w;
      if (c.height !== h) c.height = h;
      // A canvas without a 2D context is useless here (UI text + sign atlas are drawn with it).
      if (!c.getContext('2d')) continue;
      canvas2dMode = m;
      return c;
    } catch (e) {
      /* try the next mode */
    }
  }
  canvas2dMode = 'none';
  return null;
}

export function createMiniprogramPlatform(opts = {}) {
  const o = opts;
  const canvas = o.canvas;
  const W = o.w || 375;
  const H = o.h || 667;
  const dpr = Math.min(2, o.dpr || 1);

  const params = {};
  try {
    const p = o.params || {};
    for (const k in p) params[k] = p[k];
  } catch { /* no params */ }

  const mem = new Map();
  let rafId = 0;

  const platform = {
    name: 'miniprogram',
    canvas,
    // Pre-acquired GL context (page calls canvas.getContext('webgl', ...)). Passing it into the engine
    // bypasses engine.js's own canvas.getContext('webgl2', attrs), whose attributes the mini-program
    // canvas node does not reliably accept.
    context: o.context || null,
    mobile: true,
    params,

    now: () => (typeof o.now === 'function' ? o.now() : Date.now()),
    raf: (fn) => {
      if (typeof o.raf === 'function') return o.raf(fn);
      // last-resort timer driver (engine has fixed-step + dt clamping, safe)
      return setTimeout(() => fn(platform.now()), 16);
    },
    cancelRaf: (id) => {
      if (typeof o.cancelRaf === 'function') return o.cancelRaf(id);
      clearTimeout(id);
    },

    size: () => ({ w: W, h: H, dpr }),
    safeArea: () => {
      if (o.safeArea) return o.safeArea;
      return { top: 0, right: 0, bottom: 0, left: 0 };
    },

    storage: {
      get(key) {
        try {
          const v = wx.getStorageSync(key);
          return v === '' ? null : v;
        } catch (e) {
          return mem.has(key) ? mem.get(key) : null;
        }
      },
      set(key, value) {
        try {
          wx.setStorageSync(key, value);
        } catch (e) {
          mem.set(key, value);
        }
      },
    },

    // Textures are generated at runtime from 2D canvases (UI text, sign atlas, brush dabs).
    // Returns null when this device has no usable offscreen 2D canvas: the game's own callers degrade
    // (vegetation rasterises in JS) and the page reports it in the on-screen diagnostics.
    createCanvas(w = 1, h = 1) {
      return makeOffscreen(w, h);
    },

    /** For the page's diagnostics panel. */
    diag: () => ({ canvas2d: canvas2dMode || 'unknown' }),

    onResize(fn) {
      if (typeof o.onResize === 'function') o.onResize(fn);
    },

    onPointer(handler) {
      // The page forwards normalized {id, x, y, t} through opts.touch.onPointer(handler).
      if (o.touch && typeof o.touch.onPointer === 'function') o.touch.onPointer(handler);
    },

    onKey() { /* no keyboard on a phone */ },

    onVisibility(fn) {
      if (typeof o.onVisibility === 'function') o.onVisibility(fn);
    },

    pads: null,

    vibrate(ms) {
      try {
        if (wx.vibrateShort) wx.vibrateShort({ type: ms > 18 ? 'heavy' : 'light' });
      } catch (e) { /* ignore */ }
    },

    audioContext() {
      try {
        if (typeof o.audioContext === 'function') return o.audioContext() || null;
        if (wx.createWebAudioContext) return wx.createWebAudioContext();
      } catch (e) { /* silent degrade */ }
      return null;
    },

    ready() { /* page owns its own loading UI */ },

    // ---- sharing: reuse wx's native app-message sharing; skip the offscreen share card (use screenshot fallback)
    shareImage: null,
    shareImageTried: true, // prevents prepareShareImage from running (it needs canvas.toTempFilePath, unavailable here)
    shareTitle: '一路向晚 · 拾光点灯，天就跟着晚下来',
    onShare() { /* page sets wx.onShareAppMessage itself */ },
    share(payload) {
      try {
        if (wx.shareAppMessage) {
          const p = payload || {};
          wx.shareAppMessage({ title: p.title || platform.shareTitle, query: p.query || '' });
          return true;
        }
      } catch (e) { /* ignore */ }
      return false;
    },
    prepareShareImage() { /* no-op: mini-program offscreen canvas has no toTempFilePath */ },

    log(level, ...args) {
      try {
        const fn = level === 'error' ? console.error : console.log;
        fn(...args);
      } catch (e) { /* ignore */ }
    },

    // convenience for the page to stop the frame loop when leaving
    destroy() {
      if (rafId) platform.cancelRaf(rafId);
      rafId = 0;
    },
  };
  return platform;
}
