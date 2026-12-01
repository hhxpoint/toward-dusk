// Notes laid over the run: the place card when a new place begins, the tutorial hints, and small toasts.
//
// Place card: the name large and widely spaced, a thin brush line, one of the place's lines — fading in at the top
// for about three seconds, like a title card in a film.
// Hints: a soft fingertip tracing the swipe (keycaps on a keyboard) and a few words; they go as soon as the move is
// made.

import { C } from '../look.js';
import { ZONES } from '../../core/zones.js';
import { smooth, clamp01, easeInOut } from '../kit.js';

const HINT_KEYS = {
  up: ['hintUp', 'keyUp'],
  down: ['hintDown', 'keyDown'],
  side: ['hintSide', 'keySide'],
  turn: ['hintTurn', 'keyTurn'],
};
const DONE_BY = { up: 'jump', down: 'slide', side: 'lane', turn: 'turn' };

function sstep(a, b, x) {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
}

export function createNotes(U) {
  const { B, game } = U;
  const card = { id: null, line: 0, t: 99, delay: 0, hold: 2.6 };
  const hint = { kind: null, dir: 0, t: 99, done: -1, max: 7 };
  const toast = { key: null, t: 99 };
  let lineSeq = 0;

  function onEvent(type, p) {
    if (type === 'zone' && p && p.zone) {
      const z = p.zone;
      const n = (U.lang === 'en' ? z.linesEn || z.lines : z.lines).length;
      card.id = z.id;
      card.line = (lineSeq++ + (z.id.length * 7)) % Math.max(1, n);
      card.t = 0;
      // the first card waits for the camera to settle behind him
      card.delay = p.first ? 1.1 : 0.15;
    } else if (type === 'hint' && p) {
      hint.kind = p.kind;
      hint.dir = p.dir || 0;
      hint.t = 0;
      hint.done = -1;
    } else if (hint.kind && hint.done < 0 && DONE_BY[hint.kind] === type) {
      if (hint.kind !== 'turn' || true) hint.done = hint.t;
    } else if (type === 'world') {
      card.t = 99;
      hint.t = 99;
      hint.kind = null;
    }
  }

  function update(dt) {
    if (game.state === 'pause') return; // notes wait while he rests
    card.t += dt;
    hint.t += dt;
    toast.t += dt;
  }

  function cardAlpha() {
    const t = card.t - card.delay;
    if (t < 0) return 0;
    return sstep(0, 1.0, t) * (1 - sstep(1.0 + card.hold, 2.3 + card.hold, t));
  }

  function drawCard() {
    if (!card.id) return;
    const a = cardAlpha();
    if (a <= 0.001) return;
    const z = U.zone[card.id];
    if (!z || !z.name) return;
    const { W, H, u: k, safe } = U;
    const t = card.t - card.delay;
    const rise = (1 - easeInOut(clamp01(t / 1.3))) * 10 * k + (t > 1.3 ? -((t - 1.3) * 2.2 * k) : 0);
    const yName = Math.max(safe.top + (U.portrait ? 150 : 118) * k, H * (U.portrait ? 0.2 : 0.22)) + rise;
    const st = game.state;
    const visible = st === 'run' || st === 'intro' || st === 'pause' ? 1 : 0;
    if (!visible) return;
    const e = a * (st === 'pause' ? 0.4 : 1);
    // a soft shade so the white reads over bright clouds
    B.color(C.veil, 0.16 * e);
    B.glowOval(W / 2, yName + 4 * k, 190 * k, 62 * k, 0);
    B.glow(C.glow, U.glowA, 1.45, 1.25);
    B.color(U.ink, 0.97 * e);
    B.text(z.name, W / 2, yName, k, 0.5);
    // the brush line draws itself out from the middle
    const lw = 44 * k * easeInOut(clamp01((t - 0.25) / 1.1));
    if (lw > 1) {
      B.color(U.ink, 0.55 * e);
      B.line(W / 2 - lw, yName + 17 * k, W / 2 + lw, yName + 17 * k, 0.65 * k, 0.75, 0.6 * k, 7);
    }
    const ln = z.lines[card.line] || z.lines[0];
    if (ln) {
      const la = sstep(0.45, 1.5, t) * (1 - sstep(1.0 + card.hold, 2.3 + card.hold, t));
      B.color(U.ink, 0.9 * la * (st === 'pause' ? 0.4 : 1));
      B.text(ln, W / 2, yName + 44 * k, k * (U.portrait ? Math.min(1, W / (ln.adv * k + 40 * k)) : 1), 0.5);
    }
  }

  // ------------------------------------------------------------------ hints
  function hintAlpha() {
    if (!hint.kind) return 0;
    const t = hint.t;
    const maxT = hint.kind === 'done' ? 3.2 : hint.max;
    let a = sstep(0, 0.45, t) * (1 - sstep(maxT - 0.9, maxT, t));
    if (hint.done >= 0) a *= 1 - sstep(hint.done + 0.25, hint.done + 0.75, t);
    return a;
  }

  function drawFinger(cx, cy, k, a, kind, dir) {
    // one stroke every 1.7 s: the fingertip presses, travels and lifts, leaving a fading trail
    const T = 1.7;
    const ph = (hint.t % T) / T;
    const move = easeInOut(clamp01((ph - 0.12) / 0.5));
    const show = sstep(0.0, 0.1, ph) * (1 - sstep(0.72, 0.92, ph));
    const span = 24 * k;
    let x0 = cx;
    let y0 = cy;
    let x1 = cx;
    let y1 = cy;
    let bend = 0;
    if (kind === 'up') {
      y0 = cy + span;
      y1 = cy - span;
      bend = 4 * k;
    } else if (kind === 'down') {
      y0 = cy - span;
      y1 = cy + span;
      bend = -4 * k;
    } else if (kind === 'side') {
      const flip = Math.floor(hint.t / T) % 2 ? -1 : 1;
      x0 = cx - span * flip;
      x1 = cx + span * flip;
      bend = 5 * k;
    } else if (kind === 'turn') {
      const d = dir || 1;
      x0 = cx - span * 0.6 * d;
      y0 = cy + span * 0.5;
      x1 = cx + span * d;
      y1 = cy - span * 0.15;
      bend = 9 * k * d;
    }
    const at = (s, out) => {
      const x = x0 + (x1 - x0) * s;
      const y = y0 + (y1 - y0) * s;
      const b = Math.sin(s * Math.PI) * bend;
      // bend perpendicular to the stroke
      const dx = x1 - x0;
      const dy = y1 - y0;
      const L = Math.hypot(dx, dy) || 1;
      out[0] = x - (dy / L) * b;
      out[1] = y + (dx / L) * b;
      return out;
    };
    // the guide: faint dots along the path
    for (let i = 0; i <= 8; i++) {
      at(i / 8, P);
      B.color(U.ink, 0.16 * a);
      B.disc(P[0], P[1], 1 * k, 0.6);
    }
    // the trail
    for (let i = 6; i >= 1; i--) {
      const s = move - i * 0.045;
      if (s <= 0) continue;
      at(s, P);
      B.color(U.ink, 0.3 * (1 - i / 7) * show * a);
      B.disc(P[0], P[1], (4.8 - i * 0.45) * k, 0.8);
    }
    at(move, P);
    B.color(C.glow, 0.25 * show * a);
    B.disc(P[0], P[1] + 1 * k, 9 * k, 4 * k);
    B.color(U.ink, 0.92 * show * a);
    B.disc(P[0], P[1], 6.2 * k, 0.9);
    B.color(C.lampGlow, 0.25 * show * a);
    B.glowDisc(P[0], P[1], 16 * k, 1);
  }

  function keycap(cx, cy, k, a, rot, pressPh) {
    const press = Math.sin(clamp01(pressPh) * Math.PI);
    const y = cy + press * 1.6 * k;
    B.color(C.glow, 0.2 * a);
    B.rect(cx, y + 2 * k, 15 * k, 15 * k, 5 * k, 4 * k);
    B.color(U.ink, (0.12 + 0.25 * press) * a);
    B.rect(cx, y, 13 * k, 13 * k, 4.5 * k, 0.6);
    B.color(U.ink, 0.85 * a);
    B.outline(cx, y, 13 * k, 13 * k, 4.5 * k, 1.1 * k, 0);
    if (U.icon.arrow) {
      B.rotate(rot, cx, y);
      B.glow(C.glow, 0);
      B.color(U.ink, 0.95 * a);
      B.icon(U.icon.arrow, cx, y, 0.95 * k);
      B.rotate(0);
    }
  }

  function drawKeys(cx, cy, k, a, kind, dir) {
    const T = 1.4;
    const ph = (hint.t % T) / T;
    const pp = (ph - 0.25) / 0.3;
    if (kind === 'up') keycap(cx, cy, k, a, 0, pp);
    else if (kind === 'down') keycap(cx, cy, k, a, Math.PI, pp);
    else if (kind === 'side') {
      const alt = Math.floor(hint.t / T) % 2;
      keycap(cx - 18 * k, cy, k, a, -Math.PI / 2, alt ? -1 : pp);
      keycap(cx + 18 * k, cy, k, a, Math.PI / 2, alt ? pp : -1);
    } else if (kind === 'turn') keycap(cx, cy, k, a, (dir < 0 ? -1 : 1) * (Math.PI / 2), pp);
  }

  function drawHint() {
    const a = hintAlpha();
    if (a <= 0.001) return;
    const st = game.state;
    if (st !== 'run' && st !== 'intro' && st !== 'pause') return;
    const { W, H, u: k } = U;
    const e = a * (st === 'pause' ? 0.35 : 1);
    const cy = H * (U.portrait ? 0.33 : 0.31);
    const rise = (1 - smooth(clamp01(hint.t / 0.6))) * 8 * k;
    B.color(C.veil, 0.14 * e);
    B.glowOval(W / 2, cy + 26 * k, 200 * k, 70 * k, 0);
    if (hint.kind === 'done') {
      const sp = U.sp.hintDone;
      if (U.icon.star) {
        B.color(C.lampGlow, 0.4 * e);
        B.glowDisc(W / 2, cy + 6 * k, 18 * k, 1);
        B.glow(C.glow, U.glowA, 1.2, 1);
        B.color(C.lampHi, 0.95 * e);
        B.icon(U.icon.star, W / 2, cy + 6 * k + rise, 0.9 * k);
      }
      B.glow(C.glow, U.glowA, 1.4, 1.2);
      B.color(U.ink, 0.95 * e);
      B.text(sp, W / 2, cy + 46 * k + rise, k, 0.5);
      return;
    }
    const keys = !U.mobile && U.lastInput !== 'touch';
    if (keys) drawKeys(W / 2, cy + rise, k, e, hint.kind, hint.dir);
    else drawFinger(W / 2, cy + rise, k, e, hint.kind, hint.dir);
    const words = HINT_KEYS[hint.kind];
    if (!words) return;
    const sp = U.sp[keys ? words[1] : words[0]];
    B.glow(C.glow, U.glowA, 1.4, 1.2);
    B.color(U.ink, 0.95 * e);
    const kk = k * Math.min(1, (W - 32 * k) / Math.max(1, (sp ? sp.adv : 1) * k));
    B.text(sp, W / 2, cy + 50 * k + rise, kk, 0.5);
  }

  // ------------------------------------------------------------------ toasts
  function drawToast() {
    if (!toast.key || toast.t > 2.4) return;
    const sp = U.sp[toast.key];
    if (!sp) return;
    const a = sstep(0, 0.25, toast.t) * (1 - sstep(1.6, 2.4, toast.t));
    const { W, H, u: k, safe } = U;
    const y = H - safe.bottom - 34 * k - (1 - smooth(clamp01(toast.t / 0.4))) * 6 * k;
    B.color(C.veil, 0.2 * a);
    B.glowOval(W / 2, y - 4 * k, 90 * k, 22 * k, 0);
    B.glow(C.glow, U.glowA, 1.4, 1.2);
    B.color(U.ink, 0.92 * a);
    B.text(sp, W / 2, y, k, 0.5);
  }

  function draw() {
    B.fade(1);
    B.rotate(0);
    drawCard();
    drawHint();
    drawToast();
  }

  const P = [0, 0];

  return {
    update,
    draw,
    onEvent,
    toast(key) {
      toast.key = key;
      toast.t = 0;
    },
    get cardShowing() {
      return cardAlpha() > 0.05;
    },
    zones: ZONES,
  };
}
