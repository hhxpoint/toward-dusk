// The WeChat mini-game entry. Built by tools/build-wechat.mjs into a single game.js (CommonJS, no modules, no DOM).
// The adapter below hands the mini-game runtime the few globals three.js expects.

/* eslint-disable no-undef */
const g = typeof GameGlobal !== 'undefined' ? GameGlobal : typeof globalThis !== 'undefined' ? globalThis : this;

// three r162 probes a few browser globals at import time; on the mini-game they simply do not exist
if (typeof g.window === 'undefined') g.window = g;
if (typeof g.self === 'undefined') g.self = g;
if (typeof g.document === 'undefined') {
  g.document = {
    createElementNS: () => ({ style: {}, getContext: () => null, setAttribute() {} }),
    createElement: () => ({ style: {}, getContext: () => null, setAttribute() {} }),
    addEventListener() {},
    removeEventListener() {},
    documentElement: { style: {} },
  };
}
if (typeof g.navigator === 'undefined') g.navigator = { userAgent: 'wechat-minigame', maxTouchPoints: 5, getGamepads: null };
if (typeof g.performance === 'undefined') g.performance = { now: () => Date.now() };

const { createWechatPlatform } = require('../src/platform/wechat.js');
const { createApp } = require('../src/app.js');

try {
  const platform = createWechatPlatform();
  // small screens: start on the medium tier unless the frame proves it can do more
  if (!platform.params.quality) platform.params.quality = 'auto';
  const app = createApp(platform);
  g.__td = app;
} catch (err) {
  console.error('toward-dusk: failed to start', err && err.stack ? err.stack : err);
  if (wx.showToast) wx.showToast({ title: '山谷没能画出来', icon: 'none' });
}
