// The WeChat mini-game platform: the contract of src/platform/web.js, over wx.* (no DOM, no window, no performance).
//
// Boot order (wechat/src/env.js -> wechat/src/main.js, bundled into wechat/game.js by tools/build-wechat.mjs):
//   1. the very first statements of game.js make the on-screen canvas and its WebGL1 context (createScreen) and paint
//      it paper-coloured; that is what makes WeChat take its own loading screen away;
//   2. three.js and the game are evaluated;
//   3. createWechatPlatform(screen) wraps that canvas and hands the platform to createApp(), as every shell does.
//
// Facts this file relies on (WeChat docs, see _ref/notes/platforms.md §2):
//  - the first wx.createCanvas() is the screen, every later one is an offscreen canvas (2D canvases for text);
//  - a wx canvas has no addEventListener/style/getBoundingClientRect: three r162 gets no-op stand-ins (it only listens
//    for context loss, and never writes style because the engine calls setSize(w, h, false));
//  - wx.getPerformance().now() counts MICROseconds on phones and milliseconds in DevTools: calibrated once here;
//  - touches arrive only through wx.onTouchStart/Move/End/Cancel, in logical px (the window's units);
//  - requestAnimationFrame is a global, capped at 60 Hz, and its callback gets no timestamp.

const noop = function () {};

function getWx() {
  return typeof wx !== 'undefined' ? wx : null; // eslint-disable-line no-undef
}

function getGlobal() {
  // eslint-disable-next-line no-undef
  return typeof GameGlobal !== 'undefined' ? GameGlobal : typeof globalThis !== 'undefined' ? globalThis : {};
}

const has = (api, name) => !!api && typeof api[name] === 'function';

function call(api, name, arg) {
  if (!has(api, name)) return undefined;
  try {
    return api[name](arg);
  } catch (e) {
    return undefined;
  }
}

// ------------------------------------------------------------------------------------------------ clock

/**
 * A millisecond clock on every host. wx.getPerformance().now() is calibrated against Date.now() over the first
 * 200 ms (phones count microseconds, DevTools milliseconds); until then, and wherever it is missing, Date.now().
 * Never runs backwards.
 */
export function createClock(api) {
  let perf = null;
  try {
    const p = has(api, 'getPerformance') ? api.getPerformance() : null;
    if (p && typeof p.now === 'function' && Number.isFinite(p.now())) perf = p;
  } catch (e) {
    perf = null;
  }
  const d0 = Date.now();
  const p0 = perf ? perf.now() : 0;
  let k = 0; // ms per perf unit; 0 = not calibrated yet
  let base = d0; // perf reading p maps to base + (p - p0) * k
  let last = 0;
  return function now() {
    let t = Date.now();
    if (perf !== null) {
      if (k > 0) t = base + (perf.now() - p0) * k;
      else if (t - d0 >= 200) {
        const rate = (perf.now() - p0) / (t - d0); // perf units per ms: ~1000 on a phone, ~1 in DevTools
        const e = Math.round(Math.log10(rate) / 3); // the nearest power of 1000
        if (Number.isFinite(e) && Math.abs(e) <= 3) {
          k = Math.pow(1000, -e);
          base = t - (perf.now() - p0) * k; // seamless switch from Date to perf
        } else perf = null;
      }
    }
    if (t < last) t = last;
    last = t;
    return t;
  };
}

const sharedNow = createClock(getWx());

/**
 * What the bundle sees as the global `performance` (tools/build-wechat.mjs injects it for every free reference), so a
 * stray performance.now() anywhere in the game or in three counts milliseconds on WeChat too.
 */
export const wxPerformance = { now: sharedNow };

// ------------------------------------------------------------------------------------------------ screen

/** The context attributes of the one on-screen WebGL1 context (WeChat: request 'webgl' explicitly). */
export const GL_ATTRS = { antialias: true, alpha: false, depth: true, stencil: false, premultipliedAlpha: false, preserveDrawingBuffer: false };

/** The splash paper (#f3e6cf), as display values: the first colour WeChat shows after its own loading screen. */
export const PAPER = [0.953, 0.902, 0.812];

function readWindow(api) {
  let wi = has(api, 'getWindowInfo') ? call(api, 'getWindowInfo') : null;
  if (!wi || !(wi.windowWidth > 0)) wi = call(api, 'getSystemInfoSync') || wi || {};
  const w = wi.windowWidth || wi.screenWidth || 375;
  const h = wi.windowHeight || wi.screenHeight || 667;
  const dpr = wi.pixelRatio > 0 ? wi.pixelRatio : 2;
  return { w, h, dpr, sb: Math.max(0, wi.statusBarHeight || 0), safe: wi.safeArea || null, screenW: wi.screenWidth || w, screenH: wi.screenHeight || h };
}

/** Insets of the safe area in logical px (portrait). Missing or odd data falls back to the status bar height. */
export function insetsOf(win) {
  const { w, h, sb, safe } = win;
  const cap = (v, m) => Math.min(Math.max(0, v || 0), m);
  if (!safe || !(safe.width > 0) || !(safe.height > 0)) return { top: cap(sb, h * 0.15), right: 0, bottom: 0, left: 0 };
  return {
    top: cap(Math.max(safe.top || 0, sb), h * 0.15),
    right: cap(w - (safe.right != null ? safe.right : w), w * 0.15),
    bottom: cap(h - (safe.bottom != null ? safe.bottom : h), h * 0.15),
    left: cap(safe.left || 0, w * 0.15),
  };
}

/** Give a wx canvas the few things three r162 touches on a canvas element. */
export function asElement(c, sizeOf) {
  if (!c) return c;
  try {
    if (typeof c.addEventListener !== 'function') c.addEventListener = noop;
    if (typeof c.removeEventListener !== 'function') c.removeEventListener = noop;
    if (!c.style) c.style = {};
    if (typeof c.getBoundingClientRect !== 'function') {
      c.getBoundingClientRect = function () {
        const s = sizeOf ? sizeOf() : { w: c.width, h: c.height };
        return { x: 0, y: 0, left: 0, top: 0, right: s.w, bottom: s.h, width: s.w, height: s.h };
      };
    }
  } catch (e) {
    /* a frozen host object: three only needs addEventListener, and only on the screen canvas */
  }
  return c;
}

/**
 * The on-screen canvas and its WebGL1 context. Call it before anything else calls wx.createCanvas(): the first canvas
 * made is the screen, every later one is offscreen.
 */
export function createScreen(api = getWx()) {
  if (!api || !has(api, 'createCanvas')) return { canvas: null, context: null };
  const canvas = api.createCanvas();
  asElement(canvas, () => readWindow(api));
  let context = null;
  try {
    context = canvas.getContext('webgl', GL_ATTRS);
  } catch (e) {
    context = null;
  }
  if (context) {
    try {
      context.clearColor(PAPER[0], PAPER[1], PAPER[2], 1);
      context.clear(context.COLOR_BUFFER_BIT);
    } catch (e) {
      /* nothing on screen yet is fine */
    }
  }
  return { canvas, context };
}

// ------------------------------------------------------------------------------------------------ device tier

/**
 * What quality 'auto' means on this device: 'low' on weak devices, 'medium' otherwise (never 'high': tier C).
 * In order: desktop WeChat; a device measured CPU-bound in an earlier run (sticky); little memory; the official
 * wx.getDeviceBenchmarkInfo() result cached from an earlier launch; wx.getDeviceInfo().benchmarkLevel (Android);
 * the iPhone's chip generation in its model id (iOS without high-performance mode runs JS without JIT, so it needs
 * a newer chip); and last the panel's real pixel count (budget phones have small panels).
 */
export function pickQuality(dev, win, opts = {}) {
  const plat = String((dev && dev.platform) || '').toLowerCase();
  if (plat === 'devtools' || plat === 'windows' || plat === 'mac' || plat === 'ohos_pc') return { name: 'medium', why: plat };
  const ios = plat === 'ios' || /iphone|ipad|ios/i.test(String((dev && (dev.system || dev.model)) || ''));
  const jit = !ios || !!opts.iosHighPerformance;
  if (opts.perf && opts.perf.slow) return { name: 'low', why: 'measured CPU-bound' };
  const mem = Number(dev && dev.memorySize) || 0; // MB (base library >= 2.30)
  if (mem && mem < 2800) return { name: 'low', why: `memory ${mem} MB` };
  const bench = opts.bench;
  if (bench && (bench.modelLevel > 0 || bench.benchmarkLevel > 0)) {
    // modelLevel: 1 high, 2 mid, 3 low. benchmarkLevel (2026 table): Android mid >= 23; iOS mid 30-35, high >= 36
    const ml = bench.modelLevel;
    const bl = bench.benchmarkLevel;
    const why = `benchmark ${ml || '-'}/${bl > 0 ? bl : '-'}`;
    if (ml === 3) return { name: 'low', why };
    if (ml === 1 || (ml === 2 && jit)) return { name: 'medium', why };
    if (!ml && bl > 0 && !ios) return { name: bl >= 23 ? 'medium' : 'low', why };
    if (!ml && bl > 0 && jit) return { name: bl >= 30 ? 'medium' : 'low', why };
    // an iPhone without JIT and a middling score: its chip decides below
  }
  const bl = Number(dev && dev.benchmarkLevel);
  if (bl > 0) return { name: bl >= 23 ? 'medium' : 'low', why: `benchmarkLevel ${bl}` };
  const m = /iPhone(\d+),\d+/.exec(String((dev && dev.model) || ''));
  if (m) {
    const gen = Number(m[1]); // iPhone12,x = A13 (iPhone 11), iPhone14,x = A15 (iPhone 13/14), iPhone15,x = A16 ...
    return { name: gen >= (jit ? 12 : 14) ? 'medium' : 'low', why: `iPhone${gen}${jit ? ' (JIT)' : ''}` };
  }
  const px = win.w * win.h * win.dpr * win.dpr;
  return { name: px >= 2.0e6 ? 'medium' : 'low', why: `${Math.round(px / 1e4) / 100} Mpx` };
}

const BENCH_KEY = 'toward-dusk.device';
const PERF_KEY = 'toward-dusk.perf';

// ------------------------------------------------------------------------------------------------ the platform

/**
 * createWechatPlatform({ canvas, context }) -> the platform object of src/platform/web.js, plus WeChat extras:
 * capsule(), share(), keepAwake(), whenReady(), onError(), onMemoryWarning(), afterFrame, frameCpu, autoQuality, info.
 */
export function createWechatPlatform(screen = {}, api = getWx()) {
  if (!api) throw new Error('wx is not available');
  const G = getGlobal();
  const now = sharedNow;
  let canvas = screen.canvas || null;
  let context = screen.context || null;
  if (!canvas) ({ canvas, context } = createScreen(api));
  let win = readWindow(api);
  asElement(canvas, () => win);

  // launch query -> params (DevTools "启动参数", a share card's query, or the browser preview's URL)
  const params = {};
  const launch = call(api, 'getLaunchOptionsSync');
  const q = launch && launch.query;
  if (q && typeof q === 'object') for (const k of Object.keys(q)) params[k] = q[k] === '' || q[k] == null ? '1' : String(q[k]);

  // storage: strings in, strings out; a write that fails (10 MB quota) still lives on in memory for this session
  const mem = new Map();
  const storage = {
    get(k) {
      if (mem.has(k)) return mem.get(k);
      try {
        const v = api.getStorageSync(k);
        return v === '' || v == null ? null : typeof v === 'string' ? v : JSON.stringify(v);
      } catch (e) {
        return null;
      }
    },
    set(k, v) {
      mem.set(k, String(v));
      api.setStorageSync(k, String(v)); // may throw: Save records it as lastError
    },
  };

  // device and tier
  const dev = call(api, 'getDeviceInfo') || call(api, 'getSystemInfoSync') || {};
  const base = call(api, 'getAppBaseInfo') || {};
  const readJSON = (k) => {
    try {
      return JSON.parse(storage.get(k) || 'null');
    } catch (e) {
      return null;
    }
  };
  const bench = readJSON(BENCH_KEY);
  const perf = readJSON(PERF_KEY);
  const tierPick = pickQuality(dev, win, { bench, perf, iosHighPerformance: !!G.isIOSHighPerformanceMode });
  if (has(api, 'getDeviceBenchmarkInfo')) {
    // the official benchmark is asynchronous: remembered for the next launch
    try {
      api.getDeviceBenchmarkInfo({
        success(res) {
          if (!res) return;
          const b = { benchmarkLevel: Number(res.benchmarkLevel) || 0, modelLevel: Number(res.modelLevel) || 0 };
          try {
            storage.set(BENCH_KEY, JSON.stringify(b));
          } catch (e) {
            /* next launch decides from the heuristics again */
          }
        },
      });
    } catch (e) {
      /* old base library */
    }
  }

  // lifecycle fan-out
  const resizeFns = [];
  const visFns = [];
  const errFns = [];
  const memFns = [];
  const readyFns = [];
  const audios = [];
  let awake = false;
  let hidden = false;
  const visible = (v) => {
    for (let i = 0; i < visFns.length; i++) visFns[i](v);
  };
  const keepScreen = (on) => call(api, 'setKeepScreenOn', { keepScreenOn: on, fail: noop });
  const holdAudio = () => {
    for (const a of audios) {
      try {
        if (a.ac.state === 'running') {
          a.held = true;
          a.ac.suspend();
        }
      } catch (e) {
        /* closed */
      }
    }
  };
  const releaseAudio = () => {
    for (const a of audios) {
      if (!a.held) continue;
      a.held = false;
      try {
        const p = a.ac.resume();
        if (p && p.catch) p.catch(noop);
      } catch (e) {
        /* closed */
      }
    }
  };
  call(api, 'onHide', () => {
    hidden = true;
    holdAudio();
    if (awake) keepScreen(false);
    visible(false);
  });
  call(api, 'onShow', () => {
    hidden = false;
    releaseAudio();
    if (awake) keepScreen(true);
    visible(true);
  });
  call(api, 'onAudioInterruptionBegin', () => {
    holdAudio();
    visible(false); // a call or an alarm: the run waits for the player
  });
  call(api, 'onAudioInterruptionEnd', () => {
    if (!hidden) releaseAudio();
  });
  const report = (msg, stack) => {
    platform.log('error', '[wx]', msg, stack || '');
    for (let i = 0; i < errFns.length; i++) errFns[i](msg);
  };
  call(api, 'onError', (res) => report(res && (res.message || res.errMsg) ? res.message || res.errMsg : String(res), res && res.stack));
  call(api, 'onUnhandledRejection', (res) => {
    const r = res && res.reason;
    report('unhandled rejection: ' + (r && r.message ? r.message : String(r)), r && r.stack);
  });
  call(api, 'onMemoryWarning', (res) => {
    platform.log('warn', '[wx] memory warning', res && res.level);
    call(api, 'triggerGC');
    for (let i = 0; i < memFns.length; i++) memFns[i](res && res.level);
  });

  // share: the card title follows the last run ("一路向晚 · 我走到了日落"); WeChat screenshots the game for the picture
  const shareData = { title: '一路向晚 · 我走到了傍晚', query: '', imageUrl: '' };
  const shareOut = () => {
    const o = { title: shareData.title };
    if (shareData.query) o.query = shareData.query;
    if (shareData.imageUrl) o.imageUrl = shareData.imageUrl;
    return o;
  };
  call(api, 'showShareMenu', { withShareTicket: false, menus: ['shareAppMessage', 'shareTimeline'], fail: noop });
  call(api, 'onShareAppMessage', shareOut);
  call(api, 'onShareTimeline', shareOut);

  // realtime log (visible in the mini-game console, 实时日志) for warnings and errors, rationed per session
  let rlog = null;
  try {
    rlog = has(api, 'getRealtimeLogManager') ? api.getRealtimeLogManager() : null;
  } catch (e) {
    rlog = null;
  }
  let rlogLeft = 30;

  const rAF = typeof requestAnimationFrame === 'function' ? requestAnimationFrame : (f) => setTimeout(f, 16); // eslint-disable-line no-undef

  // window size: re-read on wx.onWindowResize (PC window, iPad, split screen), listeners called once per frame
  let resizePending = false;
  const resized = () => {
    resizePending = false;
    win = readWindow(api);
    for (let i = 0; i < resizeFns.length; i++) resizeFns[i]();
  };
  call(api, 'onWindowResize', () => {
    if (resizePending) return;
    resizePending = true;
    rAF(resized);
  });

  let rafFn = null;
  let rafWrap = null;
  let lastVibe = -1e9;
  const holdKeys = new Set();

  const platform = {
    name: 'wechat',
    canvas,
    context,
    mobile: true,
    params,
    /** 'low' | 'medium': what quality 'auto' means here (read by the engine). */
    autoQuality: tierPick.name,
    info: {
      platform: dev.platform || '',
      model: dev.model || '',
      system: dev.system || '',
      sdk: base.SDKVersion || '',
      wechat: base.version || '',
      tier: tierPick,
      highPerformance: !!G.isIOSHighPerformanceMode,
    },
    now,
    /** Called after every frame (the WeChat splash paints over the picture while the land is being built). */
    afterFrame: null,
    /** JS time of the last frame callback, ms. */
    frameCpu: 0,
    raf(fn) {
      if (fn !== rafFn) {
        rafFn = fn;
        rafWrap = () => {
          const t0 = now();
          fn();
          if (platform.afterFrame) platform.afterFrame();
          platform.frameCpu = now() - t0;
        };
      }
      return rAF(rafWrap);
    },
    size: () => ({ w: win.w, h: win.h, dpr: win.dpr }),
    safeArea: () => insetsOf(win),
    /** The WeChat menu capsule (top right, nothing of ours may sit under it), logical px, or null. */
    capsule() {
      const r = call(api, 'getMenuButtonBoundingClientRect');
      if (!r || !(r.width > 0) || !(r.height > 0) || !(r.bottom > 0)) return null;
      return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height };
    },
    storage,
    createCanvas(w = 1, h = 1) {
      const c = asElement(api.createCanvas());
      c.width = w;
      c.height = h;
      return c;
    },
    onResize(fn) {
      resizeFns.push(fn);
    },
    onPointer(h) {
      const each = (fn) => (res) => {
        const list = (res && (res.changedTouches || res.touches)) || [];
        const t = now();
        for (let i = 0; i < list.length; i++) {
          const p = list[i];
          const x = typeof p.clientX === 'number' ? p.clientX : p.pageX || 0;
          const y = typeof p.clientY === 'number' ? p.clientY : p.pageY || 0;
          fn(p.identifier != null ? p.identifier : i, x, y, t);
        }
      };
      call(api, 'onTouchStart', each(h.down));
      call(api, 'onTouchMove', each(h.move));
      call(api, 'onTouchEnd', each(h.up));
      call(api, 'onTouchCancel', each((id) => h.cancel(id)));
    },
    /** Phones have no keys; PC WeChat (base >= 3.6) has wx.onKeyDown/onKeyUp with web-style codes. */
    onKey(fn) {
      call(api, 'onKeyDown', (e) => {
        const code = e && (e.code || e.key);
        if (!code || holdKeys.has(code)) return; // no auto-repeat
        holdKeys.add(code);
        fn(code, true);
      });
      call(api, 'onKeyUp', (e) => {
        const code = e && (e.code || e.key);
        if (!code) return;
        holdKeys.delete(code);
        fn(code, false);
      });
    },
    onVisibility(fn) {
      visFns.push(fn);
    },
    pads: null,
    vibrate(ms = 15) {
      const t = now();
      if (t - lastVibe < 40) return;
      lastVibe = t;
      call(api, 'vibrateShort', { type: ms >= 60 ? 'heavy' : ms >= 25 ? 'medium' : 'light', fail: noop });
    },
    audioContext() {
      if (!has(api, 'createWebAudioContext')) return null;
      try {
        const ac = api.createWebAudioContext();
        if (!ac) return null;
        audios.push({ ac, held: false });
        return ac;
      } catch (e) {
        platform.log('warn', '[wx] no WebAudio', e && e.message);
        return null;
      }
    },
    ready() {
      for (let i = 0; i < readyFns.length; i++) readyFns[i]();
      readyFns.length = 0;
    },
    whenReady(fn) {
      readyFns.push(fn);
    },
    /** Keep the screen awake (during a run). */
    keepAwake(on) {
      on = !!on;
      if (on === awake) return;
      awake = on;
      if (!hidden) keepScreen(on);
    },
    /** Set what a share card says ({title, query, imageUrl}); {open: true} also opens the share sheet now. */
    share(opts = {}) {
      if (opts.title) shareData.title = String(opts.title);
      if (opts.query !== undefined) shareData.query = String(opts.query || '');
      if (opts.imageUrl !== undefined) shareData.imageUrl = String(opts.imageUrl || '');
      if (opts.open && has(api, 'shareAppMessage')) {
        call(api, 'shareAppMessage', shareOut());
        return true;
      }
      return false;
    },
    /** Uncaught errors and rejections reported by WeChat (wx.onError / wx.onUnhandledRejection). */
    onError(fn) {
      errFns.push(fn);
    },
    onMemoryWarning(fn) {
      memFns.push(fn);
    },
    /**
     * How a run went ({ quality, frames, cpuMs: mean JS ms per frame, late: share of frames over 19.5 ms }). A device
     * that ran 'medium' CPU-bound (JS alone near the frame budget) starts on 'low' from the next launch on.
     */
    notePerf(r) {
      if (!r || r.quality !== 'medium' || !(r.frames > 600)) return;
      if (r.cpuMs > 12.5 && r.late > 0.2) {
        try {
          storage.set(PERF_KEY, JSON.stringify({ slow: true, cpuMs: Math.round(r.cpuMs * 10) / 10, late: Math.round(r.late * 100) / 100 }));
        } catch (e) {
          /* decided again next time */
        }
      }
    },
    log(level, ...args) {
      // eslint-disable-next-line no-console
      const c = typeof console !== 'undefined' ? console : null;
      if (c) (c[level] || c.log).apply(c, args);
      if (rlog && (level === 'error' || level === 'warn') && rlogLeft > 0) {
        rlogLeft--;
        try {
          rlog[level === 'error' ? 'error' : 'warn'](args.map((a) => (a && a.message ? a.message : String(a))).join(' ').slice(0, 500));
        } catch (e) {
          rlog = null;
        }
      }
    },
  };
  return platform;
}
