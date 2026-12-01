// The WeChat mini-game platform. Same surface as the web one (see src/platform/web.js): the game code never knows
// which one it is running on. Everything wx-specific lives here.
//
// Notes: the mini-game runtime has no DOM. The first canvas created is the on-screen one; three.js draws into it
// with WebGL1 (engine picks tier C, the forward path). Touch events come from wx.onTouch* and use the same
// gesture vocabulary as the browser (clientX/clientY in CSS pixels).

/* eslint-disable no-undef */
export function createWechatPlatform() {
  const canvas = wx.createCanvas();
  const info = wx.getSystemInfoSync ? wx.getSystemInfoSync() : { screenWidth: 375, screenHeight: 667, pixelRatio: 2 };
  const W = info.screenWidth || info.windowWidth || 375;
  const H = info.screenHeight || info.windowHeight || 667;
  const dpr = Math.min(2, info.pixelRatio || 1);
  canvas.width = Math.round(W * dpr);
  canvas.height = Math.round(H * dpr);

  const params = {};
  const mem = new Map();
  const pointers = new Map();
  let pointerHandlers = null;

  const platform = {
    name: 'wechat',
    canvas,
    context: null,
    mobile: true,
    params,
    now: () => (typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now()),
    raf: (fn) => requestAnimationFrame(fn),
    size: () => ({ w: W, h: H, dpr }),
    safeArea() {
      const sa = info.safeArea;
      if (!sa) return { top: 0, right: 0, bottom: 0, left: 0 };
      return { top: sa.top || 0, right: W - (sa.right || W), bottom: H - (sa.bottom || H), left: sa.left || 0 };
    },
    storage: {
      get(key) {
        try {
          const v = wx.getStorageSync(key);
          return v === '' ? null : v;
        } catch {
          return mem.has(key) ? mem.get(key) : null;
        }
      },
      set(key, value) {
        try {
          wx.setStorageSync(key, value);
        } catch {
          mem.set(key, value);
        }
      },
    },
    createCanvas(w = 1, h = 1) {
      const c = wx.createCanvas();
      c.width = w;
      c.height = h;
      return c;
    },
    onResize() {
      /* the mini-game window does not resize on a phone */
    },
    onPointer(h) {
      pointerHandlers = h;
      const touch = (e, kind) => {
        const t = (e.changedTouches && e.changedTouches[0]) || (e.touches && e.touches[0]);
        if (!t) return;
        const id = t.identifier || 0;
        if (kind === 'down') {
          pointers.set(id, { x: t.clientX, y: t.clientY });
          h.down(id, t.clientX, t.clientY, platform.now());
        } else if (kind === 'move') {
          h.move(id, t.clientX, t.clientY, platform.now());
        } else {
          const p = pointers.get(id);
          pointers.delete(id);
          if (kind === 'up') h.up(id, t.clientX, t.clientY, platform.now());
          else h.cancel(id, p ? p.x : 0, p ? p.y : 0, platform.now());
        }
      };
      wx.onTouchStart((e) => touch(e, 'down'));
      wx.onTouchMove((e) => touch(e, 'move'));
      wx.onTouchEnd((e) => touch(e, 'up'));
      wx.onTouchCancel((e) => touch(e, 'cancel'));
    },
    onKey() {
      /* no keyboard */
    },
    onVisibility(fn) {
      wx.onShow(() => fn(true));
      wx.onHide(() => fn(false));
    },
    pads: null,
    vibrate(ms) {
      if (wx.vibrateShort) wx.vibrateShort({ type: ms > 18 ? 'heavy' : 'light' });
    },
    audioContext() {
      try {
        return wx.createWebAudioContext ? wx.createWebAudioContext() : null;
      } catch {
        return null;
      }
    },
    ready() {
      /* the mini-game has no splash element of its own */
    },
    log(level, ...args) {
      const fn = level === 'error' ? console.error : console.log;
      fn(...args);
    },
  };
  return platform;
}
