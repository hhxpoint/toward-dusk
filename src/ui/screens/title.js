// Boot and title.
//
// Boot: warm paper over everything (the web splash's look, so the hand-over from the DOM splash is seamless), the
// title in soft ink, a breathing light and "山谷正在画出来" with a hairline of progress.
// Then the paper lifts off the finished valley while the title rises into the sky and turns to white handwriting;
// the subtitle, the prompt (breathing), the best record, the cloaks and the settings drift in after it.

import { C, CLOAK_SWATCH } from '../look.js';
import { CLOAKS } from '../../core/save.js';
import { approach, smooth, easeInOut, clamp01, lerp, mixRGB } from '../kit.js';

export function createTitle(U) {
  const { B, game, save, world } = U;
  let bootA = 1; // the loading paper
  let progress = 0;
  let shownProgress = 0;
  let sinceBoot = -1; // seconds since the boot ended (-1 while booting)
  let titleA = 0; // the title screen's words
  let leaveT = 0; // seconds since the run began (the title drifting away)
  let afterBoot = false; // this title follows the boot (the long reveal)
  let cloakMsg = null; // { id, t }
  let bestStr = '';
  let focusCloak = -1;
  const col = [1, 1, 1];
  const debugBoot = U.params.screen === 'boot';

  function bootProgress() {
    const st = world && world.streamer;
    if (!st) return 0;
    let n = 0;
    let ready = 0;
    for (const ch of st.chunks.values()) {
      const d = Math.hypot(ch.cx - st.px, ch.cz - st.pz);
      if (d > 230) continue;
      n++;
      if (ch.ready) ready++;
    }
    return n ? ready / n : 0;
  }

  function refreshBest() {
    const b = save.data.best;
    const T = U.T;
    if (b.dist > 0) bestStr = `${T.farthest} ${Math.floor(b.dist)} ${T.metres}  ·  ${T.litLabel} ${b.lit} ${T.lanterns}`;
    else bestStr = '';
  }
  refreshBest();

  function unlockedIds() {
    return CLOAKS.filter((c) => save.data.cloaks.includes(c.id)).map((c) => c.id);
  }

  function cycleCloak(dir) {
    const ids = unlockedIds();
    if (ids.length < 2) {
      if (CLOAKS.length > 1) cloakMsg = { id: CLOAKS[1].id, t: 0 };
      return;
    }
    const i = Math.max(0, ids.indexOf(save.data.cloak));
    const n = ids[(i + dir + ids.length) % ids.length];
    U.selectCloak(n);
    cloakMsg = null;
  }

  function tapCloak(id) {
    if (save.data.cloaks.includes(id)) {
      U.selectCloak(id);
      cloakMsg = null;
    } else cloakMsg = { id, t: 0 };
  }

  function start() {
    if (game.state !== 'title' || titleA < 0.35) return;
    game.start();
  }

  // ------------------------------------------------------------------ layout
  function L() {
    const { W, H, u: k, safe, portrait } = U;
    const m = 18 * k;
    // the boot group, centred as the web splash centres it
    const Ts = Math.min(0.12 * W, 0.12 * H);
    const ps = Math.min(0.034 * W, 0.026 * H);
    const groupH = Ts * 1.25 + 19.2 + 8 + 19.2 + ps * 1.3;
    const bootLogoY = H / 2 - groupH / 2 + Ts * 0.98;
    const bootDotY = bootLogoY + Ts * 0.28 + 19.2 + 4;
    const bootTextY = bootDotY + 4 + 19.2 + ps * 0.95;
    // the title
    const logoK = k * (portrait ? Math.min(1.0, W / (k * 330)) : 1.12);
    const logoY = portrait ? Math.max(safe.top + 96 * k, H * 0.2) : Math.max(safe.top + 80 * k, H * 0.27);
    const subY = logoY + 44 * k * (logoK / k);
    const promptY = portrait ? H - safe.bottom - Math.max(54 * k, H * 0.075) : H - safe.bottom - Math.max(42 * k, H * 0.085);
    const cloakY = portrait ? promptY - 70 * k : H - safe.bottom - m - 20 * k;
    const cloakX = portrait ? W / 2 : W - safe.right - m - 2 * 30 * k - 10 * k;
    const bestY = portrait ? subY + 30 * k : H - safe.bottom - m - 14 * k;
    const bestX = portrait ? W / 2 : safe.left + m + 4 * k;
    const bestAlign = portrait ? 0.5 : 0;
    // the settings word sits where the HUD's right cluster does (under the WeChat capsule)
    let setY = safe.top + m + 8 * k;
    if (U.reserve) setY = Math.max(setY, U.reserve.bottom + 14 * k);
    const setX = W - safe.right - m;
    return { k, m, Ts, ps, bootLogoY, bootDotY, bootTextY, logoK, logoY, subY, promptY, cloakY, cloakX, bestY, bestX, bestAlign, setX, setY };
  }

  // ------------------------------------------------------------------ frame
  function update(dt) {
    const st = game.state;
    if (st === 'boot') {
      progress = Math.max(progress, bootProgress() * 0.94);
      shownProgress += (progress - shownProgress) * Math.min(1, dt * 4);
      return;
    }
    if (sinceBoot < 0) {
      sinceBoot = 0;
      afterBoot = true;
      progress = 1;
    }
    sinceBoot += dt;
    shownProgress += (1 - shownProgress) * Math.min(1, dt * 5);
    if (!debugBoot) bootA = afterBoot ? 1 - easeInOut(clamp01((sinceBoot - 0.25) / 1.5)) : 0;
    const showing = st === 'title' && !U.screens.menus.settingsOpen() && !U.covering;
    const tIn = afterBoot && sinceBoot < 3 ? 0.9 : 0.6;
    titleA = approach(titleA, showing || (st === 'title' && U.covering), dt, tIn, 0.45);
    if (st === 'title') leaveT = 0;
    else leaveT += dt;
    if (afterBoot && sinceBoot > 4) afterBoot = false;
    if (cloakMsg) {
      cloakMsg.t += dt;
      if (cloakMsg.t > 3.2) cloakMsg = null;
    }
  }

  function onEvent(type, p) {
    if (type === 'state') {
      if (p.to === 'title') {
        refreshBest();
        cloakMsg = null;
        focusCloak = -1;
      }
    } else if (type === 'over') refreshBest();
  }

  // ------------------------------------------------------------------ drawing
  function drawBoot(l) {
    const a = bootA;
    if (a <= 0.001) return;
    B.fade(1);
    B.color(C.paper, a);
    B.veil(U.W, U.H);
    const wordsA = U.game.state === 'boot' || debugBoot ? 1 : clamp01(1 - sinceBoot / 0.6);
    if (wordsA <= 0.001) return;
    // the breathing light (web splash: 2.2 s, scale .75..1.1, opacity .6..1)
    const br = 0.5 - 0.5 * Math.cos((U.t / 2.2) * Math.PI * 2);
    const r = 4 * (0.75 + 0.35 * br);
    B.color(C.dotGlow, (0.35 + 0.35 * br) * wordsA * a);
    B.glowDisc(U.W / 2, l.bootDotY, 26 * (0.8 + 0.3 * br), 0.35);
    B.color(C.dot, (0.6 + 0.4 * br) * wordsA * a);
    B.disc(U.W / 2, l.bootDotY, r, 0.8);
    // the loading words and their hairline of progress
    const sp = U.sp.loading;
    if (sp) {
      const kk = l.ps / 14.5;
      B.glow(C.glow, 0);
      B.color(C.bootInk, 0.75 * wordsA * a);
      const w = B.text(sp, U.W / 2, l.bootTextY, kk, 0.5);
      const pw = w * shownProgress;
      if (pw > 1) {
        B.color(C.bootInk, 0.28 * wordsA * a);
        B.line(U.W / 2 - pw / 2, l.bootTextY + l.ps * 0.75, U.W / 2 + pw / 2, l.bootTextY + l.ps * 0.75, 0.55, 0.3);
      }
    }
  }

  function drawLogo(l) {
    const sp = U.sp.logo;
    if (!sp) return;
    // from the boot position (ink, centred) to the title position (white, in the sky)
    let m = 1;
    if (game.state === 'boot' || debugBoot) m = 0;
    else if (afterBoot) m = easeInOut(clamp01((sinceBoot - 0.2) / 1.7));
    const visible = game.state === 'boot' || debugBoot ? 1 : afterBoot ? Math.max(titleA, 1 - m) : titleA;
    if (visible <= 0.001) return;
    const kBoot = l.Ts / 58;
    const k = lerp(kBoot, l.logoK, m);
    const y = lerp(l.bootLogoY, l.logoY, m) - leaveT * 14 * U.u;
    mixRGB(C.bootInk, U.ink, m, col);
    B.glow(C.glow, U.glowA * m, 1.25, 1.1);
    B.color(col, visible);
    B.text(sp, U.W / 2, y, k, 0.5);
  }

  function drawTitle(l) {
    const a = titleA;
    if (a <= 0.001) return;
    const k = l.k;
    const reveal = (t0) => (afterBoot ? smooth(clamp01((sinceBoot - t0) / 0.9)) : 1);
    const drift = (v) => (1 - v) * 8 * k;
    B.glow(C.glow, U.glowA, 1.4, 1.2);
    // subtitle (and the English name under the logo in English)
    let y = l.subY;
    const r1 = reveal(1.15) * a;
    if (U.lang === 'en' && U.sp.logoEn) {
      B.color(U.ink, 0.9 * r1);
      B.text(U.sp.logoEn, U.W / 2, y + drift(r1) - leaveT * 10 * k, k * 1.05, 0.5);
      y += 26 * k;
    }
    if (U.sp.subtitle) {
      B.color(U.ink, 0.86 * r1);
      B.text(U.sp.subtitle, U.W / 2, y + drift(r1) - leaveT * 10 * k, k * (U.portrait ? Math.min(1, U.W / (k * 360)) : 1), 0.5);
    }
    // the prompt, breathing
    const r2 = reveal(1.7) * a;
    const T = U.sp;
    const prompt = U.mobile ? T.tapStart : U.lastInput === 'pad' ? T.padStart : T.keyStart;
    if (prompt) {
      const br = 0.5 - 0.5 * Math.cos((U.t / 3.4) * Math.PI * 2);
      B.color(U.ink, (0.5 + 0.46 * br) * r2);
      B.text(prompt, U.W / 2, l.promptY + drift(r2), k, 0.5);
    }
    // best record
    const r3 = reveal(2.0) * a;
    if (bestStr && U.dyn) {
      const sp = U.dyn.text('title.best', bestStr, 'small');
      if (sp) {
        B.color(U.ink, 0.72 * r3);
        B.text(sp, l.bestX, l.bestY + drift(r3), k, l.bestAlign);
      }
    }
    drawCloaks(l, r3);
    // settings
    const ss = U.sp.settings;
    if (ss) {
      B.color(U.ink, 0.78 * r3);
      const w = ss.adv * k;
      B.text(ss, l.setX, l.setY + drift(r3), k, 1);
      if (a > 0.6 && game.state === 'title') U.hit(l.setX - w - 18 * k, l.setY - 26 * k, l.setX + 14 * k, l.setY + 16 * k, openSettings);
    }
    if (a > 0.5 && game.state === 'title' && !U.covering) {
      // anywhere else: begin (registered first, so every control above wins)
      hitAll();
    }
  }

  let allHit = false;
  function hitAll() {
    allHit = true;
  }

  function drawCloaks(l, a) {
    if (a <= 0.001) return;
    const k = l.k;
    const n = CLOAKS.length;
    const gap = 30 * k;
    const x0 = l.cloakX - ((n - 1) * gap) / 2;
    const y = l.cloakY;
    for (let i = 0; i < n; i++) {
      const c = CLOAKS[i];
      const x = x0 + i * gap;
      const have = save.data.cloaks.includes(c.id);
      const sel = save.data.cloak === c.id;
      const sw = CLOAK_SWATCH[c.id] || C.paper;
      if (have) {
        B.color(C.glow, 0.22 * a);
        B.disc(x, y + 1.2 * k, 8.6 * k, 2.4 * k);
        B.color(sw, (sel ? 1 : 0.82) * a);
        B.disc(x, y, 7.6 * k, 0.7);
        if (sel) {
          B.color(U.ink, 0.92 * a);
          B.ring(x, y, 12 * k, 1.15 * k);
        }
      } else {
        B.color(U.ink, 0.38 * a);
        B.ring(x, y, 7.2 * k, 1 * k, 0, 1, 0.02, 10);
      }
      if (U.keys && focusCloak === i) {
        B.color(U.ink, 0.35 * a);
        B.ring(x, y, 16 * k, 0.8 * k);
      }
      if (a > 0.6 && game.state === 'title') U.hit(x - gap / 2, y - 20 * k, x + gap / 2, y + 18 * k, tapCloak, c.id);
    }
    // the name of the cloak he wears, or what a locked one needs
    let label = null;
    let la = 0.78;
    if (cloakMsg && U.dyn) {
      const c = CLOAKS.find((q) => q.id === cloakMsg.id);
      const T = U.T;
      const name = U.lang === 'en' ? c.en : c.name;
      const have = Math.floor(save.data.totals.light);
      const str = U.lang === 'en' ? `${name} · ${T.cloakNeed} ${c.need} ${T.cloakUnlock} (${have})` : `${name} · ${T.cloakNeed} ${c.need} ${T.cloakUnlock}（${have} / ${c.need}）`;
      label = U.dyn.text('title.cloakMsg', str, 'small');
      la = 0.86 * smooth(clamp01(cloakMsg.t / 0.3)) * smooth(clamp01((3.2 - cloakMsg.t) / 0.6));
    } else label = U.cloakName[save.data.cloak];
    if (label) {
      B.color(U.ink, la * a);
      B.text(label, l.cloakX, y + 30 * k, k, 0.5);
    }
  }

  function draw() {
    const l = L();
    B.fade(1);
    B.rotate(0);
    allHit = false;
    drawTitle(l);
    drawLogo(l);
    drawBoot(l);
  }

  function openSettings() {
    U.screens.menus.openSettings();
  }

  function handle(action, info) {
    const st = game.state;
    if (st !== 'title' || U.screens.menus.settingsOpen()) return false;
    if (action === 'tap') {
      if (allHit) start();
      return true;
    }
    if (action === 'up' || action === 'confirm') {
      start();
      return true;
    }
    if (action === 'left' || action === 'right') {
      cycleCloak(action === 'left' ? -1 : 1);
      if (info && (info.key || info.pad)) {
        const ids = CLOAKS.map((c) => c.id);
        focusCloak = ids.indexOf(save.data.cloak);
      }
      return true;
    }
    if (action === 'pause') {
      openSettings();
      return true;
    }
    if (action === 'down') return true;
    return false;
  }

  return {
    update,
    draw,
    handle,
    onEvent,
    openSettings,
    get bootShowing() {
      return bootA > 0.001;
    },
  };
}
