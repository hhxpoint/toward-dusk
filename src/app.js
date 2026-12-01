// The application: platform in, game out. One file for web, desktop and WeChat — the platform object hides the
// differences (canvas & context, clock, frame callback, storage, input, audio, screen and safe area).

import * as THREE from 'three';
import { createEngine } from './render/engine.js';
import { Game } from './core/game.js';
import { Bot } from './core/bot.js';
import { Save } from './core/save.js';
import { Gestures, keyAction, PadReader } from './core/input.js';
import { createWorld } from './render/world/index.js';
import { createUI } from './ui/ui.js';
import { createAudio } from './audio/index.js';

export function createApp(platform) {
  const params = platform.params || {};
  const errors = [];
  const onError = (err, where) => {
    errors.push({ where, msg: String(err && err.message ? err.message : err) });
    if (errors.length > 20) errors.shift();
    if (platform.log) platform.log('error', where, err);
  };
  const save = new Save(platform.storage);
  if (params.fresh) {
    save.data.tutorialDone = false;
  } else if (params.tutorial === '0' || params.autoplay) {
    save.data.tutorialDone = true;
  }
  const engine = createEngine(THREE, {
    canvas: platform.canvas,
    context: platform.context || null,
    platform,
    quality: params.quality || save.data.settings.quality || 'auto',
  });
  const game = new Game({ save });
  const world = createWorld({ THREE, engine, platform, game, onError });
  const ui = createUI({ THREE, engine, platform, game, world, save, onNewWorld: () => world.snap() });
  const audio = createAudio({ platform, game, save, world });
  // WeChat (and anything else with a share surface): the menu and the postcard button use the same words
  if (platform.onShare) platform.onShare(() => (ui.sharePayload ? ui.sharePayload() : null));
  game.events.on('*', (p, type) => {
    try {
      audio.onEvent(type, p);
    } catch (err) {
      onError(err, 'audio:' + type);
    }
  });
  let unlocked = false;
  const unlockAudio = () => {
    if (unlocked) return;
    unlocked = true;
    try {
      audio.unlock();
    } catch (err) {
      onError(err, 'audio:unlock');
    }
  };
  let bot = params.autoplay ? new Bot(game, { seed: 7 }) : null;

  const randSeed = () => (Math.floor(Math.random() * 0x7fffffff) ^ (platform.now() * 1000)) >>> 0;
  const seed = params.seed ? Number(params.seed) >>> 0 : randSeed();
  if (params.hour) world.forceHour(Number(params.hour));

  // ------------------------------------------------------------------ input
  const act = (a, info) => {
    unlockAudio();
    if (ui.handle(a, info || {})) return;
    if (a === 'pause' || a === 'left' || a === 'right' || a === 'up' || a === 'down') game.action(a);
  };
  const gestures = new Gestures(act);
  const pads = new PadReader(act);
  if (platform.onPointer)
    platform.onPointer({
      down: (id, x, y, t) => gestures.start(id, x, y, t),
      move: (id, x, y, t) => gestures.move(id, x, y, t),
      up: (id, x, y, t) => gestures.end(id, x, y, t),
      cancel: (id) => gestures.cancel(id),
    });
  if (platform.onKey)
    platform.onKey((code, down) => {
      if (!down) return;
      const a = keyAction(code);
      if (a) act(a, { key: true });
    });
  if (platform.onVisibility)
    platform.onVisibility((visible) => {
      if (!visible) game.pause();
      gestures.clear();
    });

  function resize() {
    const s = platform.size();
    engine.setSize(s.w, s.h, s.dpr);
    world.setAspect(s.w / Math.max(1, s.h));
    gestures.setViewport(s.w, s.h);
    ui.resize(s.w, s.h, s.dpr, platform.safeArea ? platform.safeArea() : { top: 0, bottom: 0, left: 0, right: 0 });
  }
  if (platform.onResize) platform.onResize(resize);
  resize();

  // ------------------------------------------------------------------ boot
  game.state = 'boot';
  game.newWorld(seed);
  world.snap();
  let booting = true;
  let bootT = 0;
  let compiled = false;
  let compiling = false;
  let compileDone = false;
  let dbgAt = 0;

  function finishBoot() {
    booting = false;
    game.state = 'title';
    game.events.emit('state', { from: 'boot', to: 'title' });
    if (params.start || params.autoplay) game.start();
    if (platform.ready) platform.ready();
  }

  // ------------------------------------------------------------------ loop
  let last = platform.now();
  const stats = { fps: 60, ms: 16.7, frames: 0 };
  function frame() {
    const t = platform.now();
    let dt = (t - last) / 1000;
    last = t;
    if (!(dt > 0)) dt = 1 / 60;
    dt = Math.min(dt, 0.1);
    stats.frames++;
    stats.ms += (dt * 1000 - stats.ms) * 0.05;
    stats.fps = 1000 / stats.ms;
    try {
      if (booting) {
        // build the land around the start behind the title text, flat out
        bootT += dt;
        // the sky's clouds and far country are painted once, a strip at a time, behind the loading screen
        const sky = world.ctx.sky;
        const c0 = platform.now();
        const skyDone = !sky || params.nobake || sky.pump(10);
        const c1 = platform.now();
        world.streamer.pump(params.fastboot ? 400 : 110);
        const c2 = platform.now();
        world.update(1 / 60);
        const c3 = platform.now();
        if (params.debug && c3 - dbgAt > 400) {
          dbgAt = c3;
          platform.log('log', `[boot] f${stats.frames} bootT ${bootT.toFixed(1)} s110 ${world.streamer.settled(110)} s160 ${world.streamer.settled(160)} skyDone ${skyDone} compiled ${compiled} jobs ${world.streamer.stats.built} q ${world.streamer.stats.queued}`);
        }
        // boot waits only for the near ring: the rest of the view streams in while the title is up
        if (!compiled && world.streamer.settled(110)) {
          compiled = true;
          compiling = true;
          const cc = platform.now();
          engine
            .compileAsync(world.scene, world.camera)
            // the sky's bake programs are heavy: link them in the background and let the dome start on its gradient
            .then(() => {
              if (world.ctx.sky && world.ctx.sky.compileAsync) world.ctx.sky.compileAsync();
              return null;
            })
            .then(() => {
              compiling = false;
              compileDone = true;
              if (params.debug) platform.log('log', `[boot] compileAsync ${Math.round(platform.now() - cc)}ms`);
            })
            .catch((err) => {
              onError(err, 'compile');
              compiling = false;
              compileDone = true;
            });
        } else if (compileDone && world.streamer.settled(160)) {
          world.clearWarm();
          finishBoot();
        }
        else if (bootT > 30 || (compiling && bootT > 22)) finishBoot(); // never hang on the loading screen
      } else {
        // the sky's paint may still be finishing when the game starts: let it take a few ms a frame
        const sk = world.ctx.sky;
        if (sk && !sk.ready) sk.pump(7);
        if (pads && platform.pads) pads.poll(platform.pads());
        if (bot && (game.state === 'run' || game.state === 'intro')) {
          const a = bot.think(dt);
          if (a) game.action(a);
        }
        if (bot && game.state === 'over' && game.stateT > 2.5) {
          game.again(randSeed());
          world.snap();
        }
        game.update(dt);
        world.update(dt);
        audio.update(dt, { game, world });
      }
      ui.update(dt);
      // Behind the loading screen only the overlay is drawn: drawing the world here would compile every heavy
      // shader synchronously on the first frame and freeze the page for seconds (the compile is asked for
      // explicitly, in parallel, as soon as the near ring is built).
      engine.renderer.info.reset();
      if (booting) engine.renderOverlay([ui.overlay]);
      else world.render([ui.overlay]);
    } catch (err) {
      onError(err, 'frame');
    }
    platform.raf(frame);
  }
  engine.renderer.info.autoReset = false;
  platform.raf(frame);

  const app = { THREE, engine, game, world, ui, audio, save, stats, errors, params, setBot(on) { bot = on ? new Bot(game, { seed: 7 }) : null; } };
  return app;
}
