// The run HUD — white handwriting at the edges of the painting.
//
//  top-left   distance (Georgia's old-style figures + 米), and below it the status rings: the straw hat (a swallow
//             carries the ring round while it brings the hat back), the active power-up (its ring drains), the
//             paper-lantern shield.
//  top-centre a thin sun-dial arc: the sun (or, after dusk, the moon) travels along it with the hour — the run's
//             progress written in the sky; when a lantern pushes the hour on, the new hour is named under it.
//  top-right  the little glass lantern (fills with warm light and glows with runner.carry / carryMax) and the
//             count; the lanterns lit with a tiny +1; the pause button (kept clear of the WeChat capsule).
//  centre     a quiet milestone number.

import { C } from '../look.js';
import { CFG } from '../../core/config.js';
import { hourLabel } from '../../render/hours.js';
import { approach, smooth, clamp01, lerp, damp, drawInt, intWidth } from '../kit.js';

const SUNRISE = 5.75;
const SUNSET = 19.3;
const MOONRISE = 19.5;
const MOONSET = 29.55;

const TINT = {
  glide: [1, 0.98, 0.93],
  magnet: [1, 0.93, 0.66],
  wind: [0.86, 0.95, 1],
  shield: [1, 0.86, 0.66],
};
const ICON_OF = { glide: 'dandelion', magnet: 'fireflies', wind: 'wind', shield: 'paperLantern' };

function sstep(a, b, x) {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
}

export function createHud(U) {
  const { B, game } = U;
  let hudA = 0;
  let carryShown = 0;
  let lampPulse = 0;
  let dimT = 9;
  let plusT = 9;
  let litFlash = 0;
  let msT = 99;
  let msDist = 0;
  let hourT = 99;
  let hourName = null;
  let hourClock = 0; // minutes since midnight
  let hourA = 0;
  // status rings: hat, power, shield
  const hat = { a: 0, x: 0, back: 9, placed: false };
  const pow = { a: 0, x: 0, kind: null, fill: 1, placed: false, burst: 9 };
  const shd = { a: 0, x: 0, fill: 1, placed: false, burst: 9 };
  let pauseHit = null;

  function on() {
    const st = game.state;
    if (st === 'pause') return true;
    if (st === 'run') return true;
    if (st === 'intro') return game.stateT > 0.75;
    return false;
  }

  function update(dt) {
    const r = game.runner;
    hudA = approach(hudA, on() && !U.covering, dt, 0.9, game.state === 'ending' ? 0.9 : 0.4);
    carryShown = damp(carryShown, r.carry, 0.18, dt);
    lampPulse = damp(lampPulse, 0, 0.22, dt);
    litFlash = damp(litFlash, 0, 0.45, dt);
    dimT += dt;
    plusT += dt;
    msT += dt;
    hourT += dt;
    hourA = approach(hourA, hourT < 3.1, dt, 0.5, 1.1);
    // the hat: off, or flying home
    hat.back += dt;
    hat.a = approach(hat.a, !r.hatOn || hat.back < 1.1, dt, 0.35, 0.8);
    if (r.power) {
      pow.kind = r.power;
      pow.fill = clamp01(r.powerT / Math.max(0.01, r.powerDur));
    }
    pow.burst += dt;
    pow.a = approach(pow.a, !!r.power, dt, 0.35, 0.7);
    if (r.shield) shd.fill = clamp01(r.shieldT / CFG.shieldTime);
    shd.burst += dt;
    shd.a = approach(shd.a, !!r.shield, dt, 0.35, shd.burst < 1 ? 0.9 : 0.6);
  }

  function onEvent(type, p) {
    switch (type) {
      case 'collect':
        lampPulse = Math.min(1, lampPulse + 0.3);
        break;
      case 'lanternLit':
        plusT = 0;
        litFlash = 1;
        lampPulse = 1;
        break;
      case 'lanternDim':
        dimT = 0;
        break;
      case 'hatBack':
        hat.back = 0;
        break;
      case 'stumble':
        hat.back = 9;
        break;
      case 'powerEnd':
        if (p && p.power === 'shield') {
          if (p.broken) shd.burst = 0;
        } else if (p && !p.replaced) pow.burst = 0;
        break;
      case 'milestone':
        msT = 0;
        msDist = p.dist;
        break;
      case 'hour': {
        const hl = hourLabel(p.target, U.lang);
        hourName = hl.name;
        const h = ((p.target % 24) + 24) % 24;
        hourClock = Math.floor(h) * 60 + Math.floor(((h - Math.floor(h)) * 60) / 10) * 10;
        hourT = 0;
        break;
      }
      case 'world':
        carryShown = 0;
        hat.back = 9;
        hat.a = 0;
        pow.a = 0;
        shd.a = 0;
        msT = 99;
        hourT = 99;
        hourA = 0;
        plusT = 9;
        break;
      default:
        break;
    }
  }

  // ------------------------------------------------------------------ layout
  function L() {
    const { W, H, u: k, safe } = U;
    const m = 18 * k;
    const left = safe.left + m;
    const top = safe.top + Math.max(13 * k, m * 0.8);
    const right = W - safe.right - m;
    let rTop = top;
    if (U.reserve) rTop = Math.max(top, U.reserve.bottom + 4 * k);
    // sun-dial between the clusters (or lower, on very narrow screens)
    const room = W - 2 * Math.max(150 * k, left + 120 * k, W - right + 120 * k);
    let cw = Math.max(104 * k, Math.min(196 * k, room));
    let dialTop = top + 3 * k;
    if (U.reserve && U.W / 2 + cw / 2 + 8 * k > U.reserve.left && U.reserve.bottom > dialTop) dialTop = U.reserve.bottom + 6 * k;
    if (room < 104 * k) dialTop = top + 86 * k;
    cw = Math.min(cw, W - 2 * m);
    return { k, m, left, top, right, rTop, cw, dialTop, W, H };
  }

  // ------------------------------------------------------------------ drawing
  function pen(a) {
    B.glow(C.glow, U.glowA, 1.4, 1.2);
    B.color(U.ink, a);
  }

  function drawDistance(l, a) {
    const k = l.k;
    const set = U.num.numL;
    const y = l.top + 25 * k;
    pen(0.96 * a);
    const w = drawInt(B, set, game.runner.dist, l.left, y, k, 0);
    pen(0.78 * a);
    B.text(U.sp.metres, l.left + w + 5 * k, y, k, 0);
  }

  function ringItem(x, y, k, a, fill, iconSp, iconK, tint, swallow) {
    const R = 13.5 * k;
    B.color(C.glow, 0.18 * a);
    B.disc(x, y, R + 2 * k, 5 * k);
    B.color(U.ink, 0.24 * a);
    B.ring(x, y, R, 1.1 * k);
    B.color(tint || U.ink, 0.9 * a);
    B.ring(x, y, R, 1.6 * k, 0, fill, 0.012);
    B.glow(C.glow, U.glowA * 0.8, 1.2, 1.1);
    B.color(tint || U.ink, (0.62 + 0.38 * (swallow ? fill : 1)) * a);
    B.icon(iconSp, x, y + 0.4 * k, iconK);
    if (swallow && fill < 0.995 && U.icon.swallow) {
      const ang = fill * Math.PI * 2;
      const sx = x + Math.sin(ang) * R;
      const sy = y - Math.cos(ang) * R;
      B.rotate(ang + Math.PI / 2, sx, sy);
      B.color(U.ink, 0.95 * a);
      B.icon(U.icon.swallow, sx, sy, 0.58 * k);
      B.rotate(0);
    }
  }

  function drawStatus(l, a, dt) {
    const k = l.k;
    const y = l.top + 58 * k;
    const slot0 = l.left + 14 * k;
    const gap = 38 * k;
    let n = 0;
    const r = game.runner;
    const items = [hat, pow, shd];
    for (const it of items) {
      if (it.a <= 0.001) {
        it.placed = false;
        continue;
      }
      const target = slot0 + n * gap;
      if (!it.placed) {
        it.x = target;
        it.placed = true;
      } else it.x = damp(it.x, target, 0.12, dt);
      n++;
    }
    if (hat.a > 0.001) {
      const e = smooth(hat.a) * a;
      const fill = r.hatOn ? 1 : clamp01(1 - r.hatT / CFG.hatReturn);
      const drift = (1 - smooth(hat.a)) * 6 * k;
      if (hat.back < 1.1) {
        const p = hat.back / 1.1;
        B.color(C.lampGlow, 0.5 * (1 - p) * e);
        B.glowDisc(hat.x, y, (16 + 14 * p) * k, 1);
      }
      ringItem(hat.x, y + drift, k, e, fill, U.icon.hat, 0.62 * k, C.hat, true);
    }
    if (pow.a > 0.001 && pow.kind) {
      const e = smooth(pow.a) * a;
      const tint = TINT[pow.kind] || U.ink;
      if (pow.burst < 0.9) {
        const p = pow.burst / 0.9;
        B.color(tint, 0.35 * (1 - p) * e);
        B.glowDisc(pow.x, y, (16 + 12 * p) * k, 1);
      }
      ringItem(pow.x, y + (1 - smooth(pow.a)) * 6 * k, k, e, pow.fill, U.icon[ICON_OF[pow.kind]], 0.66 * k, tint, false);
    }
    if (shd.a > 0.001) {
      const e = smooth(shd.a) * a;
      if (shd.burst < 1) {
        const p = shd.burst;
        B.color(C.lampGlow, 0.55 * (1 - p) * e);
        B.glowDisc(shd.x, y, (16 + 18 * p) * k, 1);
      }
      ringItem(shd.x, y + (1 - smooth(shd.a)) * 6 * k, k, e, r.shield ? shd.fill : 0, U.icon.paperLantern, 0.6 * k, TINT.shield, false);
    }
  }

  function drawRight(l, a) {
    const k = l.k;
    const r = game.runner;
    // pause button
    const px = l.right - 15 * k;
    const py = l.rTop + 15 * k;
    B.color(C.glow, 0.16 * a);
    B.disc(px, py, 16 * k, 5 * k);
    B.color(U.ink, 0.5 * a);
    B.ring(px, py, 14 * k, 1.05 * k);
    B.color(U.ink, 0.88 * a);
    B.rect(px - 3.1 * k, py, 0.95 * k, 5 * k, 0.9 * k);
    B.rect(px + 3.1 * k, py, 0.95 * k, 5 * k, 0.9 * k);
    if (a > 0.5 && (game.state === 'run' || game.state === 'intro')) U.hit(px - 28 * k, py - 26 * k, px + 26 * k, py + 30 * k, pauseHit || (pauseHit = () => game.pause()));
    // the glass lantern: warm light up to carry / carryMax
    const lx = l.right - 54 * k;
    const ly = l.rTop + 15 * k;
    const fill = clamp01(carryShown / CFG.carryMax);
    const ready = r.carry >= CFG.lanternCost ? 1 : 0;
    let dim = 1;
    if (dimT < 0.9) dim = 1 - 0.55 * Math.sin((dimT / 0.9) * Math.PI);
    const glowA = (0.1 + 0.42 * Math.sqrt(fill) + 0.1 * ready + 0.35 * lampPulse) * dim;
    B.color(C.lampGlow, Math.min(0.85, glowA) * a);
    B.glowDisc(lx, ly + 3 * k, (17 + 12 * fill + 6 * lampPulse) * k, 1);
    // the glass occupies 10.8..23.8 of the icon's 31 dp height: map the fill into it
    const lvl = (31 - 23.8) / 31 + (fill * 13) / 31;
    B.color(C.lampHi, (0.25 + 0.7 * Math.min(1, fill * 3)) * dim * a);
    if (fill > 0.004) B.fill(U.icon.lampMask, lx, ly, k, lvl, 0.03);
    pen(0.92 * a);
    B.icon(U.icon.lamp, lx, ly, k);
    const numR = lx - 16 * k;
    pen((0.95 - 0.35 * (1 - dim)) * a);
    drawInt(B, U.num.numM, r.carry, numR, ly + 7 * k, k, 1);
    // lanterns lit
    const sy = l.rTop + 50 * k;
    if (r.lit > 0 || litFlash > 0.01) {
      B.color(C.lampGlow, (0.22 + 0.5 * litFlash) * a);
      B.glowDisc(lx, sy - 1 * k, (10 + 10 * litFlash) * k, 1);
    }
    pen(0.86 * a);
    B.icon(U.icon.stone, lx, sy, 0.8 * k);
    pen(0.92 * a);
    const w = drawInt(B, U.num.numM, r.lit, numR, sy + 7 * k, k, 1);
    // +1
    if (plusT < 1.6 && U.num.numS) {
      const p = plusT / 1.6;
      const pa = sstep(0, 0.12, p) * (1 - sstep(0.45, 1, p));
      pen(0.95 * pa * a);
      const set = U.num.numS;
      const x = numR - w - 7 * k;
      const y = sy + 4 * k - (4 + 16 * smooth(p)) * k;
      const wd = drawInt(B, set, 1, x, y, k, 1);
      B.text(set.sym['+'], x - wd - 1 * k, y, k, 1);
    }
  }

  function dialFrac(hour) {
    const h = ((hour % 24) + 24) % 24;
    const fd = (h - SUNRISE) / (SUNSET - SUNRISE);
    const hn = h < 12 ? h + 24 : h;
    const fn = (hn - MOONRISE) / (MOONSET - MOONRISE);
    return [fd, fn];
  }

  function drawDial(l, a) {
    const k = l.k;
    const cw = l.cw;
    const sh = cw * 0.19;
    const cx = l.W / 2;
    const top = l.dialTop;
    const R = (cw * cw) / 4 / (2 * sh) + sh / 2;
    const cy = top + R;
    const th0 = Math.asin(Math.min(1, cw / 2 / R));
    const start = 1 - th0 / (Math.PI * 2);
    const len = (2 * th0) / (Math.PI * 2);
    const bx0 = cx - cw / 2 - 6 * k;
    const bx1 = cx + cw / 2 + 6 * k;
    const by0 = top - 4 * k;
    const by1 = top + sh + 3 * k;
    const hour = U.world && U.world.field ? U.world.field.hour : game.hour;
    const [fd, fn] = dialFrac(hour);
    const sunA = sstep(-0.04, 0, fd) * (1 - sstep(1.0, 1.03, fd));
    const moonA = sstep(-0.03, 0.02, fn) * (1 - sstep(0.97, 1.02, fn));
    const night = moonA > sunA;
    const f = clamp01(night ? fn : fd);
    // a faint horizon, the arc, and the part of it already walked
    B.color(U.ink, 0.2 * a);
    B.line(cx - cw / 2 - 12 * k, top + sh, cx + cw / 2 + 12 * k, top + sh, 0.42 * k, 0.9);
    B.color(C.glow, 0.12 * a);
    B.arc(cx, cy + 1 * k, R, 3.5 * k, start, len, len * 0.12, bx0, by0, bx1, by1 + 2 * k, 2 * k);
    B.color(U.ink, 0.3 * a);
    B.arc(cx, cy, R, 0.95 * k, start, len, len * 0.1, bx0, by0, bx1, by1);
    if (f > 0.01) {
      B.color(U.ink, 0.62 * a);
      B.arc(cx, cy, R, 1.25 * k, start, len * f, len * 0.05, bx0, by0, bx1, by1);
    }
    // the sun / the moon on it
    const place = (ff) => {
      const ph = -th0 + 2 * th0 * ff;
      return [cx + Math.sin(ph) * R, cy - Math.cos(ph) * R];
    };
    if (sunA > 0.01) {
      const [x, y] = place(fd);
      const warm = sstep(0.72, 1, fd);
      const c0 = [lerp(C.sun[0], C.sunLow[0], warm), lerp(C.sun[1], C.sunLow[1], warm), lerp(C.sun[2], C.sunLow[2], warm)];
      B.color(C.sunGlow, 0.55 * sunA * a);
      B.glowDisc(x, y, 15 * k, 1);
      B.color(c0, sunA * a);
      B.disc(x, y, 3.5 * k, 0.8);
    }
    if (moonA > 0.01 && U.icon.moon) {
      const [x, y] = place(fn);
      B.color(C.moonGlow, 0.4 * moonA * a);
      B.glowDisc(x, y, 13 * k, 1);
      B.glow(C.glow, 0);
      B.color(C.moon, 0.95 * moonA * a);
      B.icon(U.icon.moon, x, y, 0.72 * k);
    }
    // the hour, named when a lantern moves it
    if (hourA > 0.001 && hourName && U.hour[hourName]) {
      const e = smooth(hourA);
      const y = top + sh + 17 * k + (1 - e) * 5 * k;
      const ns = U.hour[hourName];
      const set = U.num.numS;
      const cwid = set ? set.adv * 4 * k + (set.sym[':'] ? set.sym[':'].adv * k : 3 * k) : 0;
      const total = ns.adv * k + 8 * k + cwid;
      const x0 = cx - total / 2;
      pen(0.85 * e * a);
      B.text(ns, x0, y, k, 0);
      drawClock(set, hourClock, x0 + ns.adv * k + 8 * k, y, k);
    }
  }

  function drawClock(set, minutes, x, y, k) {
    if (!set) return;
    const hh = Math.floor(minutes / 60) % 24;
    const mm = minutes % 60;
    const adv = set.adv * k;
    const d = [Math.floor(hh / 10), hh % 10, -1, Math.floor(mm / 10), mm % 10];
    let xx = x;
    for (const v of d) {
      if (v < 0) {
        const c = set.sym[':'];
        if (c) B.text(c, xx, y - 0.5 * k, k, 0);
        xx += c ? c.adv * k : 3 * k;
      } else {
        const sp = set.d[v];
        B.text(sp, xx + (adv - sp.adv * k) / 2, y, k, 0);
        xx += adv;
      }
    }
  }

  function drawMilestone(l, a) {
    if (msT > 4.2) return;
    const k = l.k;
    const p = msT;
    const e = sstep(0, 0.8, p) * (1 - sstep(2.3, 4.2, p));
    if (e <= 0.001) return;
    const set = U.num.numXL;
    const unit = U.sp.metresBody;
    const cardUp = U.screens.notes.cardShowing ? 74 * k : 0;
    const y = (U.portrait ? U.H * 0.31 : U.H * 0.34) + cardUp - smooth(p / 4.2) * 14 * k;
    const wn = intWidth(set, msDist, k);
    const wu = unit ? unit.adv * k + 8 * k : 0;
    const x0 = l.W / 2 - (wn + wu) / 2;
    B.glow(C.glow, U.glowA * 0.8, 1.3, 1.1);
    B.color(U.ink, 0.6 * e * a);
    drawInt(B, set, msDist, x0, y, k, 0);
    if (unit) {
      B.color(U.ink, 0.5 * e * a);
      B.text(unit, x0 + wn + 8 * k, y, k * 1.15, 0);
    }
    B.color(U.ink, 0.25 * e * a);
    B.line(l.W / 2 - 30 * k, y + 14 * k, l.W / 2 + 30 * k, y + 14 * k, 0.5 * k, 0.8);
  }

  function draw() {
    if (hudA <= 0.001) return;
    const l = L();
    B.fade(1);
    B.rotate(0);
    const paused = game.state === 'pause';
    const a = smooth(hudA) * (paused ? 0.55 : 1);
    drawDial(l, a);
    drawDistance(l, a);
    drawStatus(l, a, U.dt || 0);
    drawRight(l, a);
    drawMilestone(l, a);
  }

  return { update, draw, onEvent };
}
