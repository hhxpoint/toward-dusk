// The browser (and Electron) platform.

export function createWebPlatform(canvas) {
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
  const coarse = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
  const mobile = /Android|iPhone|iPad|iPod|Mobile|HarmonyOS/i.test(ua) || (coarse && navigator.maxTouchPoints > 1);
  const params = {};
  try {
    for (const [k, v] of new URLSearchParams(location.search)) params[k] = v === '' ? '1' : v;
  } catch {
    /* no query */
  }
  let storageOk = true;
  try {
    localStorage.setItem('toward-dusk.probe', '1');
  } catch {
    storageOk = false;
  }
  const mem = new Map();

  // safe area from CSS env(): measured once per resize through a probe element
  const probe = document.createElement('div');
  probe.style.cssText = 'position:fixed;left:0;top:0;visibility:hidden;pointer-events:none;padding:env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left)';
  document.body.appendChild(probe);

  const platform = {
    name: 'web',
    canvas,
    context: null,
    mobile,
    params,
    now: () => performance.now(),
    raf: (fn) => requestAnimationFrame(fn),
    size: () => ({ w: window.innerWidth, h: window.innerHeight, dpr: window.devicePixelRatio || 1 }),
    safeArea() {
      const cs = getComputedStyle(probe);
      return { top: parseFloat(cs.paddingTop) || 0, right: parseFloat(cs.paddingRight) || 0, bottom: parseFloat(cs.paddingBottom) || 0, left: parseFloat(cs.paddingLeft) || 0 };
    },
    storage: {
      get: (k) => (storageOk ? localStorage.getItem(k) : mem.has(k) ? mem.get(k) : null),
      set: (k, v) => (storageOk ? localStorage.setItem(k, v) : mem.set(k, v)),
    },
    createCanvas(w = 1, h = 1) {
      const c = document.createElement('canvas');
      c.width = w;
      c.height = h;
      return c;
    },
    onResize(fn) {
      let pending = 0;
      const go = () => {
        cancelAnimationFrame(pending);
        pending = requestAnimationFrame(fn);
      };
      window.addEventListener('resize', go);
      window.addEventListener('orientationchange', go);
    },
    onPointer(h) {
      canvas.style.touchAction = 'none';
      canvas.addEventListener('pointerdown', (e) => {
        canvas.setPointerCapture && canvas.setPointerCapture(e.pointerId);
        h.down(e.pointerId, e.clientX, e.clientY, e.timeStamp);
      });
      canvas.addEventListener('pointermove', (e) => h.move(e.pointerId, e.clientX, e.clientY, e.timeStamp));
      canvas.addEventListener('pointerup', (e) => h.up(e.pointerId, e.clientX, e.clientY, e.timeStamp));
      canvas.addEventListener('pointercancel', (e) => h.cancel(e.pointerId));
      canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    },
    onKey(fn) {
      window.addEventListener('keydown', (e) => {
        if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
        if (!e.repeat) fn(e.code, true);
      });
      window.addEventListener('keyup', (e) => fn(e.code, false));
    },
    onVisibility(fn) {
      document.addEventListener('visibilitychange', () => fn(document.visibilityState === 'visible'));
      window.addEventListener('blur', () => fn(false));
    },
    pads: () => (navigator.getGamepads ? navigator.getGamepads() : null),
    vibrate(ms) {
      if (navigator.vibrate) navigator.vibrate(ms);
    },
    audioContext() {
      const AC = window.AudioContext || window.webkitAudioContext;
      return AC ? new AC({ latencyHint: 'interactive' }) : null;
    },
    ready() {
      const splash = document.getElementById('splash');
      if (splash) {
        splash.classList.add('gone');
        setTimeout(() => splash.remove(), 900);
      }
    },
    log(level, ...args) {
      // eslint-disable-next-line no-console
      (console[level] || console.log)(...args);
    },
  };
  return platform;
}
