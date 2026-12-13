// The world as seen: one THREE.Scene holding the streamed land and roads, the sky, the wanderer and the effects;
// the shared light (field) driven by the game's hour; the chase camera. Modules plug into the streamer.

import { createField } from '../field.js';
import { Roads } from './roads.js';
import { Terrain } from './terrain.js';
import { Streamer } from './stream.js';
import { createGround } from './ground.js';
import { createRoad } from './road.js';
import { createProps } from '../props/index.js';
import { createVegetation } from '../vegetation/index.js';
import { createScenery } from '../scenery/index.js';
import { createFX } from '../fx/index.js';
import { createSky } from '../sky/sky.js';
import { createHero } from '../hero/hero.js';
import { createChaseCamera } from '../camera.js';
import { CFG } from '../../core/config.js';

export function createWorld(base) {
  const { THREE, engine, platform, game } = base;
  const scene = new THREE.Scene();
  const worldGroup = new THREE.Group();
  worldGroup.name = 'world';
  scene.add(worldGroup);
  const fxGroup = new THREE.Group();
  fxGroup.name = 'fx';
  scene.add(fxGroup);
  const field = createField(THREE);
  const roads = new Roads();
  const terrain = new Terrain(roads, 1);
  const chase = createChaseCamera(THREE);
  const ctx = {
    THREE,
    engine,
    platform,
    game,
    field,
    scene,
    worldGroup,
    fxGroup,
    roads,
    terrain,
    camera: chase.camera,
    chase,
    quality: engine.quality,
    onError: base.onError,
  };
  const mobile = !!(platform && platform.mobile);
  const streamer = new Streamer(ctx, {
    radius: engine.tier === 'A' ? 300 : mobile ? 230 : 270,
    segRadius: engine.tier === 'A' ? 380 : 320,
    budget: engine.tier === 'A' ? 4 : 3,
  });
  ctx.streamer = streamer;
  field.uniforms.uFogFar.value = streamer.radius - 24;

  const modules = [];
  const use = (m) => {
    modules.push(m);
    streamer.use(m);
    return m;
  };
  // materials and object kinds to compile behind the loading screen (one tiny object per kind; removed after boot)
  const warmGroup = new THREE.Group();
  warmGroup.name = 'warm-up';
  scene.add(warmGroup);
  ctx.warm = (obj) => {
    obj.frustumCulled = false;
    warmGroup.add(obj);
    return obj;
  };

  // order matters inside a chunk: the ground leaves the height/paint grid the others read
  use(createGround(ctx));
  use(createRoad(ctx));
  for (const m of [].concat(createVegetation(ctx) || [])) use(m);
  for (const m of [].concat(createScenery(ctx) || [])) use(m);
  const entities = use(createProps(ctx));
  const fx = createFX(ctx);
  modules.push(fx);

  const sky = createSky(ctx);
  scene.add(sky.mesh);
  const hero = createHero(ctx);
  scene.add(hero.group);
  ctx.hero = hero;

  // ------------------------------------------------------------------ game events
  const off = [];
  off.push(
    game.events.on('world', (w) => {
      streamer.clear();
      roads.clear();
      terrain.reset(w.seed);
    }),
  );
  off.push(game.events.on('segAdd', (seg) => streamer.segAdd(seg)));
  off.push(game.events.on('segRemove', (seg) => streamer.segRemove(seg)));
  off.push(
    game.events.on('entAdd', (p) => {
      if (entities.entAdd) entities.entAdd(p.seg, p.list);
    }),
  );
  off.push(
    game.events.on('*', (p, type) => {
      for (const m of modules) if (m.onEvent) m.onEvent(type, p);
      if (hero.onEvent) hero.onEvent(type, p);
      if (type === 'stumble') chase.kick(1);
      if (type === 'crash') chase.kick(1.4);
      if (type === 'state') {
        if (p.to === 'title') chase.setMode('title');
        else if (p.to === 'intro' || p.to === 'run') chase.setMode('chase');
        else if (p.to === 'ending') chase.setMode('ending');
      }
    }),
  );

  const pose = { px: 0, py: 0, pz: 0, yaw: 0 };
  const f = {};
  let forcedHour = null;

  const world = {
    ctx,
    scene,
    get camera() {
      return chase.camera;
    },
    streamer,
    field,
    terrain,
    hero,
    modules,
    use,
    setAspect(a) {
      chase.setAspect(a);
    },
    forceHour(h) {
      forcedHour = h;
    },
    /** Drop the warm-up objects once everything has been compiled. */
    clearWarm() {
      scene.remove(warmGroup);
    },
    fx,
    /** Where the camera starts for a fresh world (call after game.newWorld). */
    snap() {
      game.lerpPose(pose);
      chase.snap(pose);
    },
    update(dt) {
      const r = game.runner;
      game.lerpPose(pose);
      let ground = pose.py;
      if (r.seg) {
        r.seg.frame(r.s, r.x, f);
        ground = f.py;
      }
      const hour = forcedHour !== null ? forcedHour : game.hour;
      field.setHour(hour);
      engine.exposure = field.uniforms.uExposure.value;
      const cam = chase.update(dt, pose, r, ground);
      field.update(dt, cam);
      // his painted shadow, and the lantern at his hip
      const L = field.uniforms.uSunDir.value;
      const flat = Math.hypot(L.x, L.z);
      const len = Math.min(9, (1.75 * flat) / Math.max(0.05, L.y));
      const night = field.uniforms.uNight.value;
      field.uniforms.uWalker.value.set(pose.px, pose.pz, 0.72 * (1 - 0.35 * night), len);
      field.uniforms.uWalker2.value.set(Math.max(0, pose.py - ground), 0.37, 0, 0);
      const glow = 0.35 + 0.65 * Math.min(1, r.carry / CFG.carryMax);
      streamer.update(pose.px, pose.pz, dt);
      sky.update(dt, cam);
      hero.update(dt, { pose, runner: r, state: game.state, ground, field });
      // the pool of light on the road is the lantern's own: it hangs from the cloak, so it swings as he runs
      field.uniforms.uHeroLamp.value.set(hero.lampWorld.x, hero.lampWorld.y, hero.lampWorld.z, glow * 1.8);
      for (const m of modules) if (m.frame) m.frame(dt, { pose, runner: r, ground });
    },
    render(overlays) {
      engine.render(scene, chase.camera, overlays);
    },
    dispose() {
      for (const o of off) o();
      streamer.clear();
    },
  };
  return world;
}
