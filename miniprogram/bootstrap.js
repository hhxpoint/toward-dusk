// Mini Program entry for 一路向晚. Bundled by tools/build-miniprogram.mjs into a single CJS file
// (packageDusk/engine/bundle.js). The page (play.js) requires this module and calls start(opts) once it
// has the <canvas type="webgl"> node + GL context. All three.js/DOM probes live here, mirroring wechat/game.js.

/* eslint-disable no-undef */
const g = typeof GameGlobal !== 'undefined' ? GameGlobal : typeof globalThis !== 'undefined' ? globalThis : this;

// three r162 probes a few browser globals at import time. In a Mini Program page there is no DOM, only a
// canvas node; install small stubs so three's feature checks don't throw. The renderer uses the supplied
// GL context + canvas node directly, so these stubs are only for import-time probes.
if (typeof g.window === 'undefined') g.window = g;
if (typeof g.self === 'undefined') g.self = g;
if (typeof g.document === 'undefined') {
  g.document = {
    createElementNS: () => ({ style: {}, getContext: () => null, setAttribute() {}, appendChild() {} }),
    createElement: () => ({ style: {}, getContext: () => null, setAttribute() {}, appendChild() {} }),
    addEventListener() {},
    removeEventListener() {},
    documentElement: { style: {} },
    body: { appendChild() {}, removeChild() {} },
  };
}
if (typeof g.navigator === 'undefined') g.navigator = { userAgent: 'miniprogram', maxTouchPoints: 5, getGamepads: null };
if (typeof g.performance === 'undefined') g.performance = { now: () => Date.now() };

import { createMiniprogramPlatform } from './platform.js';
import { createApp } from '../src/app.js';

/**
 * Start the game inside a Mini Program page.
 * @param {object} opts  canvas, context, w, h, dpr, safeArea, params, now, raf, cancelRaf,
 *                       onResize, onVisibility, touch, vibrate, audioContext, log
 * @returns {{platform, app}} on success; throws on failure (page should catch and show a toast)
 */
function start(opts) {
  const platform = createMiniprogramPlatform(opts);
  if (!platform.params.quality) platform.params.quality = 'auto';
  const app = createApp(platform);
  g.__tdDusk = app;
  return { platform, app };
}

// Expose on the global: esbuild bundles this as a side-effect-only CJS file for the mini program,
// whose `require` returns an empty object. The page reads GameGlobal.__duskStart (mini program's global).
g.__duskStart = start;
g.__duskCreatePlatform = createMiniprogramPlatform;
