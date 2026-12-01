// The pause menu (歇一会儿) and the settings panel: floating words over the dimmed painting, no boxes.
// One list widget: rows of actions, on/off toggles and choices; a soft light marks the keyboard/pad focus;
// every row has a generous hit area. Settings write the save at once and announce themselves
// (game.events 'settings') so the audio follows.

import { C } from '../look.js';
import { approach, smooth, clamp01 } from '../kit.js';

const QUALITIES = ['auto', 'high', 'medium', 'low'];
const QKEYS = { auto: 'qAuto', high: 'qHigh', medium: 'qMedium', low: 'qLow' };

export function createMenus(U) {
  const { B, game, ctx } = U;
  let pauseA = 0;
  let setA = 0;
  let settingsOn = false;
  let focus = 0;
  let which = null; // 'pause' | 'settings' (what keyboard focus applies to)
  let lastQualityNote = 0;

  // ------------------------------------------------------------------ actions
  const restart = () =>
    U.cover(() => {
      game.again(U.newSeed());
      if (ctx.onNewWorld) ctx.onNewWorld();
    });
  const toTitle = () =>
    U.cover(() => {
      game.toTitle(U.newSeed());
      if (ctx.onNewWorld) ctx.onNewWorld();
    });
  const s = () => U.settings();

  const pauseRows = [
    { kind: 'action', label: 'resume', act: () => game.resume() },
    { kind: 'action', label: 'restart', act: restart },
    { kind: 'action', label: 'toTitle', act: toTitle },
    { kind: 'toggle', label: 'sound', key: 'sound', gap: true },
    { kind: 'toggle', label: 'music', key: 'music' },
  ];

  function settingsRows() {
    const rows = [
      { kind: 'toggle', label: 'sound', key: 'sound' },
      { kind: 'toggle', label: 'music', key: 'music' },
    ];
    if (U.mobile) rows.push({ kind: 'toggle', label: 'vibrate', key: 'vibrate' });
    rows.push({ kind: 'choice', label: 'quality', key: 'quality', values: QUALITIES, names: QUALITIES.map((q) => QKEYS[q]) });
    rows.push({ kind: 'choice', label: 'language', key: 'lang', values: ['zh', 'en'], names: ['langZh', 'langEn'] });
    rows.push({ kind: 'action', label: 'done', act: () => closeSettings(), gap: true });
    return rows;
  }
  let setRows = settingsRows();

  function toggle(row) {
    U.setSetting(row.key, !s()[row.key]);
  }
  function choose(row, v) {
    U.setSetting(row.key, v);
    if (row.key === 'quality') lastQualityNote = U.t;
  }
  function step(row, dir) {
    if (row.kind === 'toggle') toggle(row);
    else if (row.kind === 'choice') {
      const i = row.values.indexOf(s()[row.key]);
      const n = row.values[(Math.max(0, i) + dir + row.values.length) % row.values.length];
      choose(row, n);
    }
  }
  function activate(row) {
    if (!row) return;
    if (row.kind === 'action') row.act();
    else step(row, 1);
  }

  function openSettings() {
    setRows = settingsRows();
    settingsOn = true;
    which = 'settings';
    focus = 0;
  }
  function closeSettings() {
    settingsOn = false;
    which = game.state === 'pause' ? 'pause' : null;
    focus = 0;
  }

  // ------------------------------------------------------------------ frame
  function update(dt) {
    const paused = game.state === 'pause' && !U.covering;
    pauseA = approach(pauseA, paused && !settingsOn, dt, 0.35, 0.25);
    if (settingsOn && game.state !== 'title' && game.state !== 'pause') settingsOn = false;
    setA = approach(setA, settingsOn && !U.covering, dt, 0.4, 0.28);
    if (paused && which !== 'settings') which = 'pause';
    if (!paused && which === 'pause') which = null;
  }

  function onEvent(type, p) {
    if (type === 'state' && p.to === 'pause') {
      focus = 0;
      which = 'pause';
    }
  }

  function layout(rows) {
    const { W, H, u: k, safe } = U;
    let gaps = 0;
    for (const r of rows) if (r.gap) gaps++;
    const head = 70 * k;
    const avail = H - safe.top - safe.bottom - 40 * k - head - gaps * 16 * k;
    const rh = Math.max(34 * k, Math.min(50 * k, avail / rows.length));
    const total = head + rows.length * rh + gaps * 16 * k;
    const y0 = Math.max(safe.top + 16 * k, (H - total) / 2 - 8 * k);
    const colW = Math.min(W - 2 * Math.max(28 * k, safe.left + 16 * k, safe.right + 16 * k), 340 * k);
    return { k, rh, y0, total, cx: W / 2, colW };
  }

  function rowY(l, rows, i) {
    let y = l.y0 + 70 * l.k;
    for (let j = 0; j <= i; j++) {
      if (rows[j].gap) y += 16 * l.k;
      if (j < i) y += l.rh;
    }
    return y + l.rh / 2;
  }

  function drawMenu(rows, titleSp, a, kind) {
    if (a <= 0.001) return;
    const l = layout(rows);
    const k = l.k;
    const e = smooth(a);
    const drift = (1 - e) * 10 * k;
    const sp = U.sp;
    // a soft shade behind the words, for bright skies
    B.color(C.veil, 0.3 * e);
    B.glowOval(l.cx, l.y0 + l.total / 2, Math.min(U.W * 0.55, 300 * k), Math.min(U.H * 0.5, l.total * 0.75), 0);
    B.glow(C.glow, U.glowA, 1.4, 1.2);
    // title and a thin brush line
    B.color(U.ink, 0.96 * e);
    if (titleSp) B.text(titleSp, l.cx, l.y0 + 30 * k + drift, k, 0.5);
    B.color(U.ink, 0.42 * e);
    B.line(l.cx - 46 * k, l.y0 + 48 * k + drift, l.cx + 46 * k, l.y0 + 48 * k + drift, 0.6 * k, 0.7, 0.5 * k, 3);
    const interactive = a > 0.6 && !U.covering;
    const focusOn = U.keys && which === kind;
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i];
      const y = rowY(l, rows, i) + drift;
      const base = y + 6 * k; // text baseline for the row's centre
      const f = focusOn && focus === i;
      const lab = sp[r.label];
      if (r.kind === 'action') {
        B.color(U.ink, (f ? 1 : 0.84) * e);
        const w = B.text(lab, l.cx, base, k, 0.5);
        if (f) focusMark(l.cx - w / 2 - 16 * k, y, k, e);
        if (interactive) U.hit(l.cx - Math.max(w / 2 + 40 * k, 110 * k), y - l.rh / 2, l.cx + Math.max(w / 2 + 40 * k, 110 * k), y + l.rh / 2, () => activate(r));
      } else if (r.kind === 'toggle' && kind === 'pause') {
        // "声音  开" centred as a pair
        const on = !!U.settings()[r.key];
        const val = on ? sp.on : sp.off;
        B.color(U.ink, (f ? 1 : 0.8) * e);
        const wl = lab ? lab.adv * k : 0;
        B.text(lab, l.cx - 8 * k, base, k, 1);
        B.color(U.ink, (on ? 0.95 : 0.5) * e);
        const wv = B.text(val, l.cx + 10 * k, base, k, 0);
        if (on) {
          B.color(U.ink, 0.5 * e);
          B.line(l.cx + 10 * k, base + 7 * k, l.cx + 10 * k + wv, base + 7 * k, 0.55 * k, 0.5);
        }
        if (f) focusMark(l.cx - 8 * k - wl - 16 * k, y, k, e);
        if (interactive) U.hit(l.cx - 130 * k, y - l.rh / 2, l.cx + 130 * k, y + l.rh / 2, () => toggle(r));
      } else {
        // label on the left, options on the right (the chosen one bright and underlined)
        const x0 = l.cx - l.colW / 2;
        const x1 = l.cx + l.colW / 2;
        B.color(U.ink, (f ? 1 : 0.86) * e);
        B.text(lab, x0, base, k, 0);
        if (f) focusMark(x0 - 14 * k, y, k, e);
        const opts = r.kind === 'toggle' ? [true, false] : r.values;
        const names = r.kind === 'toggle' ? ['on', 'off'] : r.names;
        const cur = U.settings()[r.key];
        let x = x1;
        for (let j = opts.length - 1; j >= 0; j--) {
          const os = sp[names[j]];
          if (!os) continue;
          const w = os.adv * k;
          const chosen = cur === opts[j];
          B.color(U.ink, (chosen ? 0.98 : 0.42) * e);
          B.text(os, x, base, k, 1);
          if (chosen) {
            B.color(U.ink, 0.55 * e);
            B.line(x - w, base + 7 * k, x, base + 7 * k, 0.55 * k, 0.5);
          }
          if (interactive) {
            const v = opts[j];
            U.hit(x - w - 9 * k, y - l.rh / 2, x + 9 * k, y + l.rh / 2, () => (r.kind === 'toggle' ? U.setSetting(r.key, v) : choose(r, v)));
          }
          x -= w + 20 * k;
        }
        if (interactive) U.hit(x0 - 10 * k, y - l.rh / 2, x0 + (lab ? lab.adv * k : 60 * k) + 10 * k, y + l.rh / 2, () => step(r, 1));
        // the quality note
        if (r.key === 'quality' && cur !== U.launchQuality && sp.nextLaunch) {
          const na = clamp01((U.t - lastQualityNote) / 0.4);
          B.color(U.ink, 0.6 * e * Math.max(0.6, na));
          B.text(sp.nextLaunch, x1, base + 17 * k, k * 0.92, 1);
        }
      }
    }
  }

  function focusMark(x, y, k, e) {
    const br = 0.5 - 0.5 * Math.cos(U.t * 2.6);
    B.color(C.lampGlow, 0.5 * e);
    B.glowDisc(x, y, 9 * k, 1);
    B.color(C.lampHi, (0.75 + 0.25 * br) * e);
    B.disc(x, y, 2.3 * k, 0.7);
  }

  function draw() {
    B.fade(1);
    B.rotate(0);
    if (setA > 0.001 && setA >= pauseA) {
      // a tap outside the list closes the settings (registered first: every row wins over it)
      if (setA > 0.6) U.hit(0, 0, U.W, U.H, closeSettings);
    }
    drawMenu(pauseRows, U.sp.pause, pauseA, 'pause');
    drawMenu(setRows, U.sp.settingsTitle, setA, 'settings');
  }

  function handle(action, info) {
    const rows = settingsOn ? setRows : game.state === 'pause' ? pauseRows : null;
    if (!rows) return false;
    void info;
    switch (action) {
      case 'up':
        focus = (focus + rows.length - 1) % rows.length;
        return true;
      case 'down':
        focus = (focus + 1) % rows.length;
        return true;
      case 'left':
      case 'right': {
        const r = rows[focus];
        if (r && r.kind !== 'action') step(r, action === 'left' ? -1 : 1);
        return true;
      }
      case 'confirm':
        activate(rows[focus]);
        return true;
      case 'pause':
        if (settingsOn) closeSettings();
        else game.resume();
        return true;
      case 'tap':
        return true; // taps on nothing do nothing here
      default:
        return false;
    }
  }

  return {
    update,
    draw,
    handle,
    onEvent,
    openSettings,
    closeSettings,
    settingsOpen: () => settingsOn,
    open: () => settingsOn || game.state === 'pause',
    dim: () => Math.max(pauseA * 0.95, setA * 0.8),
  };
}
