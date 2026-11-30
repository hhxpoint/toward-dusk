// Turns raw pointer / key events into the four moves (and taps). Platform shells feed it; it knows nothing of the DOM.
//
// A swipe fires as soon as the finger has travelled far enough (no waiting for the finger to lift), so the runner
// reacts on the frame the intent is clear. Keep moving without lifting and a second swipe can chain.

export class Gestures {
  constructor(onAction) {
    this.onAction = onAction;
    this.touches = new Map();
    this.scale = 1; // CSS px per "design px"; set by the shell from the screen size
    this.minSwipe = 22; // CSS px, recomputed by setViewport
  }

  setViewport(w, h) {
    const m = Math.min(w, h);
    this.minSwipe = Math.max(16, Math.min(46, m * 0.052));
  }

  start(id, x, y, t) {
    this.touches.set(id, { x0: x, y0: y, x, y, t0: t, fired: 0, lastT: t });
  }

  move(id, x, y, t) {
    const p = this.touches.get(id);
    if (!p) return;
    p.x = x;
    p.y = y;
    const dx = x - p.x0;
    const dy = y - p.y0;
    const need = this.minSwipe * (p.fired ? 1.4 : 1);
    if (dx * dx + dy * dy < need * need) return;
    let dir;
    if (Math.abs(dx) >= Math.abs(dy) * 0.9) dir = dx < 0 ? 'left' : 'right';
    else dir = dy < 0 ? 'up' : 'down';
    p.x0 = x;
    p.y0 = y;
    // a long drag in the same direction is one swipe, never two lane changes
    if (p.fired && dir === p.lastDir) return;
    p.fired++;
    p.lastDir = dir;
    p.lastT = t;
    this.onAction(dir, { x, y, t, swipe: true });
  }

  end(id, x, y, t) {
    const p = this.touches.get(id);
    if (!p) return;
    this.touches.delete(id);
    if (p.fired) return;
    const dx = x - p.x0;
    const dy = y - p.y0;
    const d = Math.hypot(dx, dy);
    const quick = t - p.t0 < 260;
    if (d < this.minSwipe * 0.6) {
      if (t - p.t0 < 450) this.onAction('tap', { x, y, t });
    } else if (quick || d >= this.minSwipe * 0.85) {
      // a quick flick that ended before move events caught up
      let dir;
      if (Math.abs(dx) >= Math.abs(dy) * 0.9) dir = dx < 0 ? 'left' : 'right';
      else dir = dy < 0 ? 'up' : 'down';
      this.onAction(dir, { x, y, t, swipe: true });
    }
  }

  cancel(id) {
    this.touches.delete(id);
  }

  clear() {
    this.touches.clear();
  }
}

const KEYMAP = {
  ArrowLeft: 'left',
  KeyA: 'left',
  ArrowRight: 'right',
  KeyD: 'right',
  ArrowUp: 'up',
  KeyW: 'up',
  Space: 'up',
  ArrowDown: 'down',
  KeyS: 'down',
  ShiftLeft: 'down',
  ShiftRight: 'down',
  Escape: 'pause',
  KeyP: 'pause',
  Enter: 'confirm',
  NumpadEnter: 'confirm',
  KeyM: 'mute',
};

/** Map a KeyboardEvent.code to an action name, or null. */
export function keyAction(code) {
  return KEYMAP[code] || null;
}

/** Standard-mapping gamepad -> actions, edge-triggered. Call poll() each frame with navigator.getGamepads(). */
export class PadReader {
  constructor(onAction) {
    this.onAction = onAction;
    this.prev = new Map();
  }

  poll(pads) {
    if (!pads) return;
    for (const pad of pads) {
      if (!pad || !pad.connected) continue;
      const b = pad.buttons;
      const ax = pad.axes || [];
      const now = {
        left: (b[14] && b[14].pressed) || ax[0] < -0.6,
        right: (b[15] && b[15].pressed) || ax[0] > 0.6,
        up: (b[12] && b[12].pressed) || (b[0] && b[0].pressed) || ax[1] < -0.6,
        down: (b[13] && b[13].pressed) || (b[1] && b[1].pressed) || ax[1] > 0.6,
        pause: b[9] && b[9].pressed,
        confirm: b[0] && b[0].pressed,
      };
      const before = this.prev.get(pad.index) || {};
      for (const k of Object.keys(now)) if (now[k] && !before[k]) this.onAction(k, { pad: true });
      this.prev.set(pad.index, now);
    }
  }
}
