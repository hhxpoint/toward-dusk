// The interface, drawn entirely in the canvas (no DOM: the same code runs in WeChat).
//
//   createUI(ctx) -> { overlay: { scene, camera }, resize(w, h, dpr, safe), update(dt), handle(action, info) -> bool }
//   ctx = { THREE, engine, platform, game, world, save, onNewWorld }
//
// How it is drawn: every word and icon is painted ONCE into atlas pages (src/ui/atlas.js) — glyph, wide glow and
// tight halo in separate channels — and every frame the screens push a few dozen quads into one batch
// (src/ui/batch.js): one draw call, one small vertex upload, no texture redrawn. Numbers are digit sprites;
// rings, arcs, glows, paper and the postcard photo are shapes in the shader, driven by numbers per vertex.
//
// Screens (src/ui/screens/*): boot + title, the run HUD, notes over the run (place cards, hints, milestones),
// the pause and settings menus, and the postcard. Everything eases in and drifts; nothing pops.

import { createBatch } from './batch.js';
import { Sheet, DynSheet } from './atlas.js';
import { ICONS } from './icons.js';
import { STYLES, NUM_CHARS, C, uiScale } from './look.js';
import { table } from './strings.js';
import { damp, mixRGB, clamp01 } from './kit.js';
import { ZONES, ZONE_IDS } from '../core/zones.js';
import { CLOAKS } from '../core/save.js';
import { hourLabel } from '../render/hours.js';
import { createTitle } from './screens/title.js';
import { createHud } from './screens/hud.js';
import { createNotes } from './screens/notes.js';
import { createMenus } from './screens/menus.js';
import { createPostcard } from './screens/postcard.js';

const NUM_STYLES = ['numL', 'numM', 'numS', 'numXL', 'cardNum'];

/** Every hour name hourLabel can say, in a language. */
function hourNames(lang) {
  const set = new Set();
  for (let h = 0; h < 24; h += 0.125) set.add(hourLabel(h, lang).name);
  return [...set];
}

/** What the boot screen needs before anything else (built at once). */
function bootSpecs(lang) {
  const T = table(lang);
  return [
    { key: 's:logo', text: T.logo, style: 'logo' },
    { key: 's:loading', text: T.loading, style: 'sub' },
  ];
}

/** Everything else the interface can show in a language. */
function allSpecs(lang) {
  const T = table(lang);
  const list = bootSpecs(lang);
  const add = (key, text, style) => list.push({ key, text, style });
  add('s:logoEn', T.logoEn, 'logoEn');
  add('s:subtitle', T.subtitle, 'sub');
  for (const k of ['tapStart', 'keyStart', 'padStart']) add('s:' + k, T[k], 'prompt');
  for (const k of ['settings', 'farthest', 'litLabel', 'nextLaunch', 'soundOff', 'soundOn', 'hintDone']) add('s:' + k, T[k], 'small');
  for (const k of ['metres', 'lanterns']) add('s:' + k, T[k], 'unit');
  add('s:metresBody', T.metres, 'body');
  for (const k of ['pause', 'settingsTitle']) add('s:' + k, k === 'settingsTitle' ? T.settings : T[k], 'mtitle');
  for (const k of ['resume', 'restart', 'toTitle', 'again', 'sound', 'music', 'vibrate', 'quality', 'language', 'done']) add('s:' + k, T[k], 'menu');
  for (const k of ['on', 'off', 'qAuto', 'qHigh', 'qMedium', 'qLow', 'langZh', 'langEn']) add('s:' + k, T[k], 'body');
  for (const k of ['hintUp', 'hintDown', 'hintSide', 'hintTurn', 'keyUp', 'keyDown', 'keySide', 'keyTurn']) add('s:' + k, T[k], 'line');
  for (const id of ZONE_IDS) {
    const z = ZONES[id];
    add('z:' + id, lang === 'en' ? z.en : z.name, 'place');
    const lines = lang === 'en' ? z.linesEn || z.lines : z.lines;
    lines.forEach((l, i) => add(`zl:${id}:${i}`, l, 'line'));
  }
  for (const n of hourNames(lang)) add('h:' + n, n, 'small');
  for (const c of CLOAKS) add('c:' + c.id, lang === 'en' ? c.en : c.name, 'small');
  for (const st of NUM_STYLES) for (const ch of NUM_CHARS) add(`n:${st}:${ch}`, ch, st);
  for (const name of Object.keys(ICONS)) list.push({ key: 'i:' + name, icon: name });
  return list;
}

export function createUI(ctx) {
  const { THREE, engine, platform, game, world, save } = ctx;
  const params = platform.params || {};
  const B = createBatch(THREE);
  const env = { THREE, platform, styles: STYLES, maxTex: engine.caps && engine.caps.maxTex ? engine.caps.maxTex : 2048 };
  const mobile = !!platform.mobile || platform.name === 'wechat';

  const U = {
    THREE,
    engine,
    platform,
    game,
    world,
    save,
    ctx,
    params,
    B,
    mobile,
    wechat: platform.name === 'wechat',
    W: 1,
    H: 1,
    dpr: 1,
    ratio: 1, // drawing-buffer px per CSS px
    u: 1, // CSS px per design px
    safe: { top: 0, right: 0, bottom: 0, left: 0 },
    reserve: null, // the WeChat capsule (CSS px), kept clear
    portrait: false,
    lang: save.data.settings.lang === 'en' ? 'en' : 'zh',
    T: null,
    t: 0,
    frame: 0,
    keys: false, // keyboard / pad focus marks are visible
    lastInput: mobile ? 'touch' : 'key',
    night: 0,
    ink: [1, 1, 1], // handwriting colour for the hour
    glowA: 0.5,
    dimTarget: 0,
    sheet: null,
    dyn: null,
    sp: {}, // resolved sprites (short names)
    num: {}, // digit sets per numeral style
    icon: {},
    zone: {},
    hour: {},
    cloakName: {},
    covering: false,
    launchQuality: save.data.settings.quality,
  };
  U.T = table(U.lang);

  // ------------------------------------------------------------------ sprites
  let building = null;
  const releaseCanvases = mobile;

  function resolve() {
    const S = U.sheet;
    const g = (k) => S.get(k);
    const sp = {};
    for (const [key] of S.sprites) if (key.startsWith('s:')) sp[key.slice(2)] = S.get(key);
    U.sp = sp;
    const icon = {};
    for (const name of Object.keys(ICONS)) icon[name] = g('i:' + name);
    U.icon = icon;
    const num = {};
    for (const st of NUM_STYLES) {
      const d = [];
      let adv = 0;
      for (let i = 0; i < 10; i++) {
        const s = g(`n:${st}:${i}`);
        d.push(s);
        if (s) adv = Math.max(adv, s.adv);
      }
      const sym = {};
      for (const ch of NUM_CHARS) if (!(ch >= '0' && ch <= '9')) sym[ch] = g(`n:${st}:${ch}`);
      num[st] = d[0] ? { d, adv: adv * 0.97, sym } : null;
    }
    U.num = num;
    const zone = {};
    for (const id of ZONE_IDS) {
      const z = ZONES[id];
      const lines = [];
      const n = (U.lang === 'en' ? z.linesEn || z.lines : z.lines).length;
      for (let i = 0; i < n; i++) lines.push(g(`zl:${id}:${i}`));
      zone[id] = { name: g('z:' + id), lines };
    }
    U.zone = zone;
    const hour = {};
    for (const n of hourNames(U.lang)) hour[n] = g('h:' + n);
    U.hour = hour;
    const cn = {};
    for (const c of CLOAKS) cn[c.id] = g('c:' + c.id);
    U.cloakName = cn;
    U.gen = (U.gen || 0) + 1;
  }

  function targetF() {
    const ratio = engine.width / Math.max(1, engine.cssWidth);
    U.ratio = ratio;
    return Math.min(4.2, U.u * Math.max(ratio, 1.5));
  }

  function swapIn(sheet) {
    const old = U.sheet;
    U.sheet = sheet;
    sheet.dropScratch();
    if (U.dyn) U.dyn.dispose();
    U.dyn = new DynSheet(env, sheet.lang, sheet.F);
    U.lang = sheet.lang;
    U.T = table(U.lang);
    resolve();
    B.setPages(sheet.pages[0] && sheet.pages[0].tex, sheet.pages[1] && sheet.pages[1].tex, U.dyn.tex);
    if (old) old.dispose();
    for (const s of screens) if (s.onSheet) s.onSheet();
  }

  function startBuild(lang, F) {
    const sheet = new Sheet(env, lang, F);
    sheet.full = true;
    building = { sheet, it: sheet.job(allSpecs(lang)), lang, F };
  }

  /** Run the build for up to `ms`; swap it in once it is drawn and on the GPU (one page per frame). */
  function stepBuild(ms) {
    if (!building) return;
    const b = building;
    if (!b.sheet.ready) {
      const t0 = platform.now();
      try {
        while (platform.now() - t0 < ms) if (b.it.next().done) break;
      } catch (err) {
        building = null;
        if (platform.log) platform.log('error', 'ui atlas', err);
        return;
      }
    }
    if (b.sheet.ready && b.sheet.uploadStep(engine.renderer, releaseCanvases)) {
      building = null;
      swapIn(b.sheet);
    }
  }

  /** Change the language now (the old words stay until the new ones are painted, a few frames). */
  U.setLang = (lang) => {
    wantLang = lang;
    if (building && building.lang !== lang) building = null;
  };

  // what the sheet should be: the full set, in this language, at this scale
  let wantLang = U.lang;
  let wantF = 1.5;
  let settleAt = -1; // a new scale is adopted once resizing has paused
  function wantBuild() {
    if (building) return;
    const S = U.sheet;
    const off = !S || Math.abs(wantF / S.F - 1) > 0.03;
    if (S && S.full && S.lang === wantLang && !off) return;
    if (off && S && S.full && U.t < settleAt) return;
    startBuild(wantLang, wantF);
  }

  // ------------------------------------------------------------------ hit areas (rebuilt every frame)
  const hits = [];
  let nh = 0;
  U.hit = (x0, y0, x1, y1, fn, arg) => {
    let h = hits[nh];
    if (!h) hits[nh] = h = { x0: 0, y0: 0, x1: 0, y1: 0, fn: null, arg: null };
    h.x0 = x0;
    h.y0 = y0;
    h.x1 = x1;
    h.y1 = y1;
    h.fn = fn;
    h.arg = arg;
    nh++;
  };
  function tapAt(x, y) {
    for (let i = nh - 1; i >= 0; i--) {
      const h = hits[i];
      if (x >= h.x0 && x <= h.x1 && y >= h.y0 && y <= h.y1) {
        h.fn(h.arg);
        return true;
      }
    }
    return false;
  }

  // ------------------------------------------------------------------ shared actions
  U.newSeed = () => (Math.floor(Math.random() * 0x7fffffff) ^ Math.floor(platform.now() * 1000)) >>> 0;
  U.settings = () => save.data.settings;
  U.setSetting = (k, v) => {
    const s = save.data.settings;
    if (s[k] === v) return;
    s[k] = v;
    save.write();
    game.events.emit('settings', s);
    if (k === 'lang') U.setLang(v);
  };
  U.toggleMute = () => {
    const s = save.data.settings;
    const on = !(s.sound || s.music);
    s.sound = on;
    s.music = on;
    save.write();
    game.events.emit('settings', s);
    notes.toast(on ? 'soundOn' : 'soundOff');
  };
  U.selectCloak = (id) => {
    if (!save.data.cloaks.includes(id) || save.data.cloak === id) return;
    save.data.cloak = id;
    save.write();
    game.events.emit('cloak', id);
  };

  // A soft paper cover over a change of world: fade in, swap the world while nothing moves on screen (and build the
  // land around the new start), fade out.
  let cover = null;
  U.cover = (fn) => {
    if (cover) return;
    cover = { t: 0, a: 0, fn, done: false, pumped: 0 };
    U.covering = true;
  };
  function stepCover(dt) {
    if (!cover) return;
    const c = cover;
    c.t += dt;
    if (!c.done) {
      c.a = Math.min(1, c.a + dt / 0.42);
      if (c.a >= 1) {
        // the frame is all paper now: change the world and let the land build behind it
        c.done = true;
        try {
          c.fn();
          if (world.update) world.update(1 / 60);
        } catch (err) {
          if (platform.log) platform.log('error', 'ui cover', err);
        }
        c.hold = 0;
      }
    } else if (c.hold !== undefined && c.hold < 5) {
      c.hold++;
      if (world.streamer) {
        world.streamer.pump(45);
        if (world.streamer.settled(150) && c.hold >= 2) c.hold = 5;
      } else c.hold = 5;
    } else {
      c.a = Math.max(0, c.a - dt / 0.8);
      if (c.a <= 0) {
        cover = null;
        U.covering = false;
      }
    }
  }

  // ------------------------------------------------------------------ screens
  const title = createTitle(U);
  const hud = createHud(U);
  const notes = createNotes(U);
  const menus = createMenus(U);
  const postcard = createPostcard(U);
  const screens = [hud, notes, title, menus, postcard];
  U.screens = { title, hud, notes, menus, postcard };

  const off = game.events.on('*', (p, type) => {
    for (const s of screens) if (s.onEvent) s.onEvent(type, p);
  });

  // the boot words at once (at a guessed scale); everything else once the screen is measured
  {
    const sz = platform.size ? platform.size() : { w: 1280, h: 720, dpr: 1 };
    U.u = uiScale(sz.w, sz.h);
    const F0 = Math.min(4.2, U.u * Math.max(1.5, Math.min(sz.dpr || 1, 2)));
    const boot = new Sheet(env, U.lang, F0);
    const it = boot.job(bootSpecs(U.lang));
    while (!it.next().done);
    while (!boot.uploadStep(null, false));
    swapIn(boot);
    wantF = F0;
  }

  // ------------------------------------------------------------------ layout
  function layout(w, h, dpr, safe) {
    U.W = Math.max(1, w);
    U.H = Math.max(1, h);
    U.dpr = dpr || 1;
    U.safe = {
      top: Math.max(0, (safe && safe.top) || 0),
      right: Math.max(0, (safe && safe.right) || 0),
      bottom: Math.max(0, (safe && safe.bottom) || 0),
      left: Math.max(0, (safe && safe.left) || 0),
    };
    U.portrait = U.H > U.W * 1.05;
    U.u = uiScale(U.W, U.H);
    U.reserve = null;
    if (U.wechat) {
      let r = null;
      try {
        r = platform.capsule ? platform.capsule() : null;
      } catch {
        r = null;
      }
      if (r && r.width > 0) {
        const left = r.left !== undefined ? r.left : r.x;
        const top = r.top !== undefined ? r.top : r.y;
        U.reserve = { left: left - 6, top: 0, right: U.W, bottom: top + r.height + 6 };
      } else U.reserve = { left: U.W - 100, top: 0, right: U.W, bottom: 60 };
    }
    wantF = targetF();
    B.setView(U.W, U.H, 0.75 / Math.max(0.5, U.ratio));
    settleAt = U.t + (game.state === 'boot' ? 0 : 0.3);
    if (building && Math.abs(building.F / wantF - 1) > 0.03) building = null;
    for (const s of screens) if (s.resize) s.resize();
  }

  // ------------------------------------------------------------------ debug (?over=1, ?screen=name)
  const debug = { t: 0, screen: params.screen || null, did: {} };
  function stepDebug(dt) {
    const st = game.state;
    if (st === 'boot') return;
    debug.t += dt;
    const once = (k, fn) => {
      if (!debug.did[k]) {
        debug.did[k] = true;
        fn();
      }
    };
    const r = game.runner;
    if (params.over && (st === 'run' || st === 'intro') && game.stateT > 0 && r.time > 4 && r.alive) r._crash('block');
    const sc = debug.screen;
    if (!sc) return;
    if (sc === 'settings' && st === 'title' && debug.t > 1.2) once('settings', () => title.openSettings());
    if (sc === 'cloak' && st === 'title') once('cloak', () => {
      save.data.cloaks = CLOAKS.map((c) => c.id);
      save.data.best.dist = Math.max(save.data.best.dist, 2864);
      save.data.best.lit = Math.max(save.data.best.lit, 9);
    });
    if ((sc === 'pause' || sc === 'over' || sc === 'hud' || sc === 'hint' || sc === 'zone' || sc === 'milestone' || sc === 'run') && st === 'title' && debug.t > 0.3) once('start', () => game.start());
    if (sc === 'pause' && st === 'run' && r.time > 3) once('pause', () => game.pause());
    if (sc === 'over' && st === 'run' && r.time > 3) once('over', () => r._crash('block'));
    if (sc === 'hud' && st === 'run' && r.time > 2.5) {
      once('hud', () => {
        r.hatOn = false;
        r.hatT = 3.1;
        r.power = 'magnet';
        r.powerT = 6.4;
        r.powerDur = 10;
        r.shield = true;
        r.shieldT = 21;
        r.carry = 23;
        r.lit = 3;
        game.events.emit('stumble', { cause: 'trip' });
        game.events.emit('power', { power: 'magnet', time: 10 });
        game.events.emit('power', { power: 'shield', time: 30 });
        game.events.emit('lanternLit', {});
      });
    }
    if (sc === 'hint' && st === 'run' && r.time > 2) once('hint', () => game.events.emit('hint', { kind: params.hint || 'up', dir: -1 }));
    if (sc === 'zone' && st === 'run' && r.time > 4.5) once('zone', () => game.events.emit('zone', { zone: ZONES[params.zone || 'brook'], first: false }));
    if (sc === 'milestone' && st === 'run' && r.time > 2) once('ms', () => game.events.emit('milestone', { dist: 1500 }));
  }

  // ------------------------------------------------------------------ frame
  const tmpCol = [1, 1, 1];
  function update(dt) {
    dt = Math.min(0.1, Math.max(0, dt || 0));
    U.t += dt;
    U.dt = dt;
    U.frame++;
    // the words for this screen size / language
    wantBuild();
    stepBuild(game.state === 'boot' ? 14 : U.covering ? 10 : 3);
    // the handwriting follows the hour: warm ivory at night, the glow softer
    const fs = world && world.field && world.field.sample;
    U.night = fs ? clamp01(fs.night) : 0;
    mixRGB(C.paper, C.paperNight, U.night, tmpCol);
    U.ink[0] = tmpCol[0];
    U.ink[1] = tmpCol[1];
    U.ink[2] = tmpCol[2];
    U.glowA = 0.52 - 0.14 * U.night;
    if (padUp && U.frame > padUp) {
      padUp = 0;
      routeMove('up', { pad: true });
    }
    stepDebug(dt);
    stepCover(dt);
    for (const s of screens) if (s.update) s.update(dt);
    // the frame behind menus and the postcard dims
    let dim = 0;
    for (const s of screens) if (s.dim) dim = Math.max(dim, s.dim());
    engine.dim = damp(engine.dim || 0, dim, 0.16, dt);
    if (engine.dim < 0.002 && dim === 0) engine.dim = 0;
    // draw
    nh = 0;
    B.begin();
    for (const s of screens) if (s.draw) s.draw();
    if (cover && cover.a > 0) {
      B.fade(1);
      B.rotate(0);
      B.color(C.paper, cover.a * cover.a * (3 - 2 * cover.a));
      B.veil(U.W, U.H);
    }
    B.end();
    if (U.dyn) U.dyn.flush();
  }

  // ------------------------------------------------------------------ input
  let padUp = 0;
  function routeMove(action, info) {
    for (let i = screens.length - 1; i >= 0; i--) {
      const s = screens[i];
      if (s.handle && s.handle(action, info)) return true;
    }
    return false;
  }

  function handle(action, info) {
    info = info || {};
    if (info.pad) U.lastInput = 'pad';
    else if (info.key) U.lastInput = 'key';
    else if (info.x !== undefined) U.lastInput = 'touch';
    if (info.key || info.pad) U.keys = true;
    else if (action === 'tap') U.keys = false;
    if (action === 'mute') {
      U.toggleMute();
      return true;
    }
    if (cover) return true; // the world is changing under the paper
    if (game.state === 'boot') return true;
    // Space arrives as 'up'; in menus it means "this one"
    if (action === 'up' && info.code === 'Space' && menuOpen()) action = 'confirm';
    // a pad's A button sends 'up' then 'confirm': in a menu wait a frame to see which it was
    if (action === 'up' && info.pad && menuOpen()) {
      padUp = U.frame;
      return true;
    }
    if (action === 'confirm' && info.pad) padUp = 0;
    if (action === 'tap') {
      if (tapAt(info.x, info.y)) return true;
    }
    return routeMove(action, info);
  }

  function menuOpen() {
    return menus.open() || postcard.open() || title.settingsOpen();
  }

  return {
    overlay: { scene: B.scene, camera: B.camera },
    resize(w, h, dpr, safe) {
      layout(w, h, dpr, safe);
    },
    update(dt) {
      try {
        update(dt);
      } catch (err) {
        B.begin();
        B.end();
        if (platform.log) platform.log('error', 'ui', err);
        throw err;
      }
    },
    handle(action, info) {
      return handle(action, info);
    },
    /** For tools and tests: the state of the screens. */
    get debug() {
      return { U, screens: U.screens, quads: B.count, building: !!building, F: U.sheet && U.sheet.F, hits: nh };
    },
    dispose() {
      off();
      if (U.sheet) U.sheet.dispose();
      if (U.dyn) U.dyn.dispose();
      postcard.dispose && postcard.dispose();
    },
  };
}
