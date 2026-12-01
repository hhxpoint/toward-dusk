// 一路向晚 · the WeChat mini-game. tools/build-wechat.mjs bundles this file (and everything it imports) into
// wechat/game.js: one IIFE, ES2017, strict, minified. The game itself is the shared src/app.js; this file only adds
// what is WeChat's: the canvas made first thing, the painted splash, keep-awake, share cards, updates, and a
// dynamic-resolution governor for phones whose GPU cannot hold 60 fps.

import { screen } from './env.js'; // FIRST: the on-screen canvas and its WebGL1 context (see env.js)
import { createWechatPlatform } from '../../src/platform/wechat.js';
import { createApp } from '../../src/app.js';
import { hourLabel } from '../../src/render/hours.js';
import { createSplash } from './splash.js';

/* global wx, GameGlobal */

const platform = createWechatPlatform(screen);
const G = typeof GameGlobal !== 'undefined' ? GameGlobal : {};

function fail(err) {
  const msg = String(err && err.message ? err.message : err);
  platform.log('error', '[toward-dusk] boot failed:', err);
  try {
    wx.showModal({ title: '一路向晚', content: '这台设备暂时画不出这片山谷。\n（' + msg.slice(0, 120) + '）', showCancel: false });
  } catch (e) {
    /* nothing more we can show */
  }
}

/** "一路向晚 · 我点亮了 3 盏灯，走到了日落" — what a share card says after a run. */
function shareTitle(res) {
  const name = hourLabel(res.hour).name;
  const verb = name === '夜里' || name === '深夜' ? '走进了' : '走到了';
  return res.lit > 0 ? `一路向晚 · 我点亮了 ${res.lit} 盏灯，${verb}${name}` : `一路向晚 · 我${verb}${name}`;
}

/**
 * Dynamic resolution. While running, a phone whose frames keep arriving late (rAF is capped at 60 Hz) although the
 * frame's own JS is short is GPU-bound: drop the drawing buffer a step (engine.setScale, 1 -> 0.7). Each step
 * re-allocates the canvas, so never more than one every few seconds; a smooth run earns one step back before the next.
 * A run whose JS alone is near the budget is CPU-bound instead: fewer pixels would not help, so the platform is told
 * (notePerf) and the next launch starts on the lighter quality.
 */
function createGovernor(app) {
  const { engine, game } = app;
  let last = 0;
  let slow = 0; // seconds of sustained late frames
  let quiet = 0; // seconds of on-time frames in this run
  let cool = 0; // seconds until the next step is allowed
  let trials = 0; // step-ups that had to be taken back
  let raised = false;
  let state = '';
  const run = { frames: 0, cpu: 0, late: 0 };
  return function govern() {
    const t = platform.now();
    const dt = last ? Math.min(0.25, (t - last) / 1000) : 1 / 60;
    last = t;
    if (game.state !== state) {
      const was = state;
      state = game.state;
      if (state === 'intro' && was !== 'pause') {
        // a new run: a previous smooth one may have earned a step back up
        if (engine.scale < 0.99 && quiet > 25 && trials < 2) {
          engine.setScale(engine.scale + 0.1);
          raised = true;
        } else raised = false;
        quiet = 0;
        slow = 0;
        run.frames = run.cpu = run.late = 0;
      } else if (state === 'ending' || state === 'over') {
        if (run.frames) platform.notePerf({ quality: engine.quality.name, frames: run.frames, cpuMs: run.cpu / run.frames, late: run.late / run.frames });
        run.frames = run.cpu = run.late = 0;
      }
    }
    if (state !== 'run') return;
    run.frames++;
    run.cpu += platform.frameCpu;
    if (dt > 0.0195) run.late++;
    cool = Math.max(0, cool - dt);
    if (dt > 0.0195 && platform.frameCpu < 11) slow += dt;
    else slow = Math.max(0, slow - dt * 0.5);
    if (dt < 0.0185) quiet += dt;
    if (slow > 2.5 && cool === 0 && engine.scale > 0.71) {
      engine.setScale(engine.scale - 0.1);
      platform.log('info', `[toward-dusk] GPU-bound: resolution scale ${engine.scale.toFixed(2)}`);
      if (raised) trials++;
      raised = false;
      slow = 0;
      quiet = 0;
      cool = 4;
    }
  };
}

function wire(app) {
  const { game, engine } = app;
  G.__td = app; // a handle for vConsole and for tools/wx-preview

  // what WeChat caught outside the frame's own try/catch joins the app's list
  platform.onError((msg) => {
    app.errors.push({ where: 'wx', msg: String(msg) });
    if (app.errors.length > 20) app.errors.shift();
  });
  platform.onMemoryWarning(() => engine.setScale(engine.scale - 0.15));

  // the splash over the boot frames, then the governor, after every frame
  const splash = createSplash(app, platform);
  const govern = createGovernor(app);
  platform.whenReady(() => splash.hide());
  platform.afterFrame = () => {
    splash.frame();
    govern();
  };

  // updates are offered only between runs
  let update = null;
  let offered = false;
  const offerUpdate = () => {
    if (!update || offered || (game.state !== 'title' && game.state !== 'over')) return;
    offered = true;
    try {
      wx.showModal({
        title: '新的山路',
        content: '新版本已经备好，重新打开就能走上新的路。',
        confirmText: '重新打开',
        cancelText: '稍后',
        success: (r) => {
          if (r && r.confirm) update.applyUpdate();
        },
      });
    } catch (e) {
      /* next launch */
    }
  };
  try {
    const um = typeof wx.getUpdateManager === 'function' ? wx.getUpdateManager() : null;
    if (um && um.onUpdateReady) {
      um.onUpdateReady(() => {
        update = um;
        offerUpdate();
      });
    }
  } catch (e) {
    /* no update manager (old base library, the browser preview) */
  }

  game.events.on('state', (p) => {
    platform.keepAwake(p.to === 'intro' || p.to === 'run' || p.to === 'ending');
    offerUpdate();
  });
  // the card says where the last run reached, and a friend who opens it walks the same valley
  game.events.on('over', (res) => platform.share({ title: shareTitle(res), query: 'seed=' + res.seed }));

  const i = platform.info;
  const version = typeof __TD_VERSION__ !== 'undefined' ? __TD_VERSION__ : 'dev'; // eslint-disable-line no-undef
  platform.log(
    'info',
    `[toward-dusk ${version}] wechat ${i.wechat} sdk ${i.sdk} · ${i.platform} ${i.model} · tier ${engine.tier} ${engine.quality.name} (${i.tier.why}) · ${engine.caps.renderer}`,
  );
}

let app = null;
try {
  app = createApp(platform);
} catch (err) {
  fail(err);
}
if (app) wire(app);
