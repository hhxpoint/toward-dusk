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
  try {
    // opened from a friend's share: wx passes the query string of the shared path
    const launch = wx.getLaunchOptionsSync ? wx.getLaunchOptionsSync() : null;
    const q = (launch && launch.query) || {};
    for (const k in q) params[k] = q[k];
    if (launch && launch.scene === 1007 || launch && launch.scene === 1008) params.from = params.from || 'share';
  } catch {
    /* no launch options: a fresh open */
  }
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

    // ---------------------------------------------------------------- sharing
    // The mini-game shares through the top-right menu and through an explicit button in the postcard screen.
    // The card picture is painted once, off-screen, and cached: sharing must never wait on a canvas.
    shareImage: null,
    shareTitle: '一路向晚 · 拾光点灯，天就跟着晚下来',

    /** Register the default share for the menu (and the timeline). `payload()` returns {title, query}. */
    onShare(payload) {
      if (!wx.showShareMenu) return;
      try {
        wx.showShareMenu({ withShareTicket: true, menus: ['shareAppMessage', 'shareTimeline'] });
      } catch {
        /* an old base library: the menu still opens, just without the timeline entry */
      }
      const build = () => {
        let p = {};
        try {
          p = payload() || {};
        } catch {
          /* never let a share payload take the game down */
        }
        const out = { title: p.title || platform.shareTitle, query: p.query || '' };
        if (platform.shareImage) out.imageUrl = platform.shareImage;
        return out;
      };
      wx.onShareAppMessage(() => build());
      if (wx.onShareTimeline) {
        wx.onShareTimeline(() => {
          const p = build();
          return { title: p.title, query: p.query, imageUrl: p.imageUrl };
        });
      }
      platform.prepareShareImage();
    },

    /** Share right now (must be called from a user gesture). */
    share(payload) {
      if (!wx.shareAppMessage) return false;
      const p = payload || {};
      const out = { title: p.title || platform.shareTitle, query: p.query || '' };
      if (platform.shareImage) out.imageUrl = platform.shareImage;
      try {
        wx.shareAppMessage(out);
        return true;
      } catch {
        return false;
      }
    },

    /**
     * Paint a 5:4 share card once (a painted dusk, a road, a few lit lamps, the numbers of this run are left to the
     * title). Drawn with the 2D context when the runtime has one; if anything is missing the card is simply skipped
     * and WeChat falls back to its own screenshot.
     */
    prepareShareImage() {
      if (platform.shareImage || platform.shareImageTried) return;
      platform.shareImageTried = true;
      try {
        const c = wx.createCanvas();
        c.width = 500;
        c.height = 400;
        const g = c.getContext('2d');
        if (!g) return;
        const sky = g.createLinearGradient(0, 0, 0, 400);
        sky.addColorStop(0, '#f7d9a8');
        sky.addColorStop(0.45, '#f3b98a');
        sky.addColorStop(0.72, '#c98fa4');
        sky.addColorStop(1, '#6f6f9c');
        g.fillStyle = sky;
        g.fillRect(0, 0, 500, 400);
        // the sun, low and warm
        g.fillStyle = 'rgba(255, 236, 190, 0.95)';
        g.beginPath();
        g.arc(352, 250, 30, 0, Math.PI * 2);
        g.fill();
        // a hill on each side, a road between them
        g.fillStyle = '#6f8a4e';
        g.beginPath();
        g.moveTo(0, 300);
        g.quadraticCurveTo(110, 250, 250, 292);
        g.lineTo(250, 400);
        g.lineTo(0, 400);
        g.closePath();
        g.fill();
        g.fillStyle = '#5d7742';
        g.beginPath();
        g.moveTo(500, 296);
        g.quadraticCurveTo(380, 248, 250, 292);
        g.lineTo(250, 400);
        g.lineTo(500, 400);
        g.closePath();
        g.fill();
        g.fillStyle = '#e4cfa8';
        g.beginPath();
        g.moveTo(232, 400);
        g.quadraticCurveTo(246, 330, 250, 292);
        g.quadraticCurveTo(254, 330, 268, 400);
        g.closePath();
        g.fill();
        // lamps along the road, lit, one by one into the distance
        for (let i = 0; i < 6; i++) {
          const t = i / 5;
          const x = 250 + (i % 2 === 0 ? -1 : 1) * (26 + 40 * t);
          const y = 372 - 66 * t;
          g.fillStyle = 'rgba(255, 196, 110, 0.95)';
          g.beginPath();
          g.arc(x, y, 4.5 - t * 2, 0, Math.PI * 2);
          g.fill();
          g.fillStyle = 'rgba(255, 196, 110, 0.18)';
          g.beginPath();
          g.arc(x, y, 14 - t * 6, 0, Math.PI * 2);
          g.fill();
        }
        // title
        g.fillStyle = 'rgba(60, 44, 36, 0.92)';
        g.font = '600 44px "Songti SC", "STSong", "Noto Serif SC", serif';
        g.textAlign = 'center';
        g.fillText('一路向晚', 250, 92);
        g.font = '400 19px "Songti SC", "STSong", "Noto Serif SC", serif';
        g.fillStyle = 'rgba(78, 58, 46, 0.82)';
        g.fillText('拾光点灯，天就跟着晚下来', 250, 128);
        c.toTempFilePath({
          x: 0,
          y: 0,
          width: 500,
          height: 400,
          destWidth: 500,
          destHeight: 400,
          success: (res) => {
            platform.shareImage = res.tempFilePath;
          },
          fail: () => {
            /* no card: WeChat's own screenshot is fine */
          },
        });
      } catch {
        /* no 2D canvas: same fallback */
      }
    },
    log(level, ...args) {
      const fn = level === 'error' ? console.error : console.log;
      fn(...args);
    },
  };
  return platform;
}
