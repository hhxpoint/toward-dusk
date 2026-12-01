// Effects: the light he gathers, the light he gives, and the air he runs through.
//
//  - collect: a warm swell where the mote hung, quick sparkles drifting up, a streak into the lantern at his hip
//  - a roadside lantern: just before he passes one with enough light, light flows from his lantern to it along an
//    arc; when it lights, a soft bloom and embers rising (and, at night, fireflies waking in the grass)
//  - landing dust, slide dust and grass flicks, a puff and leaves on a stumble, a soft burst of petals at the end,
//    paper-lantern sparks when the shield breaks, dandelion seeds trailing a glide, leaves and wind lines swirling
//    past in the tailwind, fireflies circling him with the firefly power, a ring of light at every pickup
//  - the air of each place (./ambient.js): seeds, petals, blossom, leaves, chaff, butterflies, dragonflies, shafts of
//    light in the woods, and fireflies at dusk and at night
//  - a soft, cool vignette for a moment after a stumble
//
// Two draws: light (additive) and paint (see-through), one instanced quad each, simulated on the CPU from flat
// typed arrays (./pool.js). Nothing is allocated per frame. A world module: onEvent(type, payload), frame(dt, info).

import { CFG } from '../../core/config.js';
import { ZONES } from '../../core/zones.js';
import { Rng } from '../../core/rng.js';
import { CHUNK } from '../world/stream.js';
import { makeMaterial, blendPresets } from '../materials.js';
import { createPool, F, STRIDE } from './pool.js';
import { GK, PK, packRgb, VIGNETTE_VERT, VIGNETTE_FRAG } from './shaders.js';
import { AMB, AMB_INDEX, ZONE_AMB, B, hourShare } from './ambient.js';

const TAU = Math.PI * 2;
const LANTERN_Y = 1.12; // the light of a roadside lantern above the road, unless the entity says otherwise (lampY)
const LEAD = 0.95; // seconds before he passes a lantern that the light starts to flow into it
const MAX_EVENTS = 96;

// what the events were (queued: they arrive from the simulation before this frame's pose is known)
const EV = { COLLECT: 1, LIT: 2, DIM: 3, LAND: 4, JUMP: 5, SLIDE: 6, STUMBLE: 7, CRASH: 8, POWER: 9, POWER_END: 10, HAT: 11, BRUSH: 12, TURN: 13 };
const POWER = { glide: 1, magnet: 2, shield: 3, wind: 4 };

const C = packRgb;
const COL = {
  gold: C(1.0, 0.84, 0.5),
  streak: C(1.0, 0.9, 0.64),
  flash: C(1.0, 0.86, 0.56),
  stream: C(1.0, 0.78, 0.42),
  glitter: C(1.0, 0.93, 0.7),
  lamp: C(1.0, 0.66, 0.3),
  ember: C(1.0, 0.76, 0.38),
  paperSpark: C(1.0, 0.6, 0.27),
  dim: C(0.85, 0.7, 0.52),
  firefly: C(0.72, 1.0, 0.34),
  hatSpark: C(1.0, 0.95, 0.78),
  wind: C(0.96, 0.98, 1.0),
  seed: C(0.96, 0.95, 0.9),
};
const RING = [0, C(0.95, 0.95, 0.9), C(0.74, 1.0, 0.42), C(1.0, 0.62, 0.3), C(0.64, 0.86, 1.0)];
const DUST = {
  dirt: C(0.6, 0.53, 0.41),
  cobble: C(0.56, 0.55, 0.52),
  stone: C(0.62, 0.6, 0.56),
  planks: C(0.58, 0.5, 0.38),
  leaf: C(0.5, 0.42, 0.3),
};
const PETALS = [C(0.96, 0.66, 0.74), C(0.95, 0.92, 0.85), C(0.98, 0.84, 0.86), C(0.92, 0.72, 0.16), C(0.78, 0.66, 0.9)];
const BLOSSOM = [C(0.98, 0.87, 0.89), C(0.97, 0.95, 0.92), C(0.95, 0.7, 0.78)];
const LEAVES = [C(0.36, 0.54, 0.13), C(0.5, 0.62, 0.16), C(0.66, 0.66, 0.18), C(0.3, 0.46, 0.12)];
const AUTUMN = [C(0.82, 0.55, 0.12), C(0.66, 0.27, 0.08), C(0.46, 0.3, 0.13), C(0.74, 0.66, 0.2)];
const GRASS = [C(0.3, 0.56, 0.12), C(0.44, 0.63, 0.17), C(0.56, 0.62, 0.2), C(0.24, 0.44, 0.1)];
const EARTH = [C(0.46, 0.37, 0.24), C(0.38, 0.3, 0.2)];
const CHAFF = [C(0.93, 0.8, 0.44), C(0.86, 0.68, 0.32)];
const PEBBLE = [C(0.5, 0.48, 0.45), C(0.42, 0.4, 0.38)];
const PAPER = [C(0.96, 0.5, 0.26), C(0.98, 0.72, 0.42), C(0.92, 0.38, 0.22)];
const FIREFLY_COLS = AMB[AMB_INDEX.firefly].cols;

function sstep(a, b, x) {
  const t = x <= a ? 0 : x >= b ? 1 : (x - a) / (b - a);
  return t * t * (3 - 2 * t);
}

export function createFX(ctx) {
  const THREE = ctx.THREE;
  const { game, field, engine } = ctx;
  const U = field.uniforms;
  const fluff = ctx.quality && ctx.quality.fluff !== undefined ? ctx.quality.fluff : 1;
  const evK = 0.55 + 0.45 * Math.min(1, fluff); // effects thin a little on weaker tiers; the air thins more
  const rng = new Rng(0x7d5f1);
  const rnd = () => rng.next();
  const range = (a, b) => a + (b - a) * rng.next();
  const pick = (arr) => arr[Math.floor(rng.next() * arr.length)];

  // ------------------------------------------------------------------ the two pools and the vignette
  const shared = { uPx: { value: 0.001 }, uCamVel: { value: new THREE.Vector3() } };
  const light = createPool(ctx, { capacity: Math.round(220 + 300 * fluff), glow: true, renderOrder: 9, name: 'fx light', uniforms: shared });
  const paint = createPool(ctx, { capacity: Math.round(280 + 420 * fluff), glow: false, renderOrder: 8, name: 'fx paint', uniforms: shared });
  ctx.fxGroup.add(paint.mesh);
  ctx.fxGroup.add(light.mesh);
  if (ctx.warm) {
    ctx.warm(paint.warmMesh);
    ctx.warm(light.warmMesh);
  }
  const vigMat = makeMaterial(ctx, {
    vertexShader: VIGNETTE_VERT,
    fragmentShader: VIGNETTE_FRAG,
    uniforms: { uPulse: { value: 0 }, uAspect: { value: 1 } },
    ...blendPresets(THREE).MIX,
    depthTest: false,
  });
  const vigGeo = new THREE.BufferGeometry();
  vigGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
  const vig = new THREE.Mesh(vigGeo, vigMat);
  vig.name = 'fx vignette';
  vig.frustumCulled = false;
  vig.matrixAutoUpdate = false;
  vig.renderOrder = 5000;
  vig.visible = false;
  ctx.fxGroup.add(vig);
  if (ctx.warm) ctx.warm(new THREE.Mesh(vigGeo, vigMat));
  let vigPulse = 0;
  let vigTarget = 0;

  // ------------------------------------------------------------------ the eye and the hero, refreshed every frame
  const cam = ctx.camera;
  const camDir = new THREE.Vector3();
  const camPrev = new THREE.Vector3();
  let camKnown = false;
  let cx = 0;
  let cy = 0;
  let cz = 0;
  let cfx = 0;
  let cfz = -1;
  let crx = 1;
  let crz = 0;
  let camSpeed = 0;
  let hx = 0; // his feet
  let hy = 0;
  let hz = 0;
  let hfx = 0; // his heading
  let hfz = -1;
  let hrx = 1;
  let hrz = 0;
  let ground = 0; // the road under him
  let speed = 0;
  let lx = 0; // the lantern at his hip
  let ly = 0;
  let lz = 0;
  let windX = 0;
  let windZ = 0;
  let night = 0;
  let time = 0;
  let surface = 'dirt';
  let zone = 'meadow';
  let frameNo = 0;
  const f = {}; // seg.frame() scratch
  const p4 = [0, 0, 0, 0];

  // ------------------------------------------------------------------ the land, from the chunk grids
  function gridAt(x, z) {
    const s = ctx.streamer;
    if (!s) return null;
    const ch = s.chunks.get(Math.floor(x / CHUNK) * 100003 + Math.floor(z / CHUNK));
    return ch && ch.grid ? ch.grid : null;
  }
  function groundAt(x, z, fallback) {
    const g = gridAt(x, z);
    return g ? g.heightAt(x, z) : fallback;
  }
  function growthAt(x, z) {
    const g = gridAt(x, z);
    if (!g) return 1;
    g.paintAt(x, z, p4);
    return p4[0];
  }
  function waterAt(x, z) {
    const g = gridAt(x, z);
    if (!g || !g.water) return -Infinity;
    const n = g.n;
    const i = Math.min(n, Math.max(0, Math.round((x - g.x0) / g.step)));
    const j = Math.min(n, Math.max(0, Math.round((z - g.z0) / g.step)));
    return g.water[j * (n + 1) + i];
  }

  // ------------------------------------------------------------------ spawning
  /** A new particle; returns its offset in pool.data or -1. Callers set what differs from these defaults. */
  function emit(pool, beh, kind, x, y, z, vx, vy, vz, life, s0, s1, a0, col) {
    const o = pool.spawn();
    if (o < 0) return -1;
    const d = pool.data;
    d[o + F.X] = x;
    d[o + F.Y] = y;
    d[o + F.Z] = z;
    d[o + F.VX] = vx;
    d[o + F.VY] = vy;
    d[o + F.VZ] = vz;
    d[o + F.LIFE] = life;
    d[o + F.S0] = s0;
    d[o + F.S1] = s1;
    d[o + F.KIND] = kind;
    d[o + F.BEH] = beh;
    d[o + F.A0] = a0;
    d[o + F.COL] = col;
    d[o + F.PH] = rnd();
    d[o + F.ANG] = rnd() * TAU;
    d[o + F.FIN] = 0.04;
    d[o + F.FOUT] = life * 0.6;
    return o;
  }

  /** Something that falls from his height comes to rest on the road (and fades there) instead of sinking. */
  function settle(d, o, y) {
    d[o + F.P6] = y;
    d[o + F.P7] = 1;
  }

  function spark(x, y, z, vx, vy, vz, life, size, a0, col, twinkle) {
    const o = emit(light, B.FREE, GK.SPARK, x, y, z, vx, vy, vz, life, size, size * 0.55, a0, col);
    if (o >= 0) {
      const d = light.data;
      d[o + F.FLAG] = twinkle ? 1 : 0;
      d[o + F.FOUT] = life * 0.7;
    }
    return o;
  }

  function bloom(x, y, z, s0, s1, life, a0, col, delay) {
    const o = emit(light, B.FREE, GK.BLOOM, x, y, z, 0, 0, 0, life + (delay || 0), s0, s1, a0, col);
    if (o >= 0) {
      const d = light.data;
      d[o + F.DELAY] = delay || 0;
      d[o + F.FIN] = Math.min(0.12, life * 0.25);
      d[o + F.FOUT] = life * 0.75;
    }
    return o;
  }

  function puff(x, y, z, vx, vy, vz, life, s0, s1, a0, col) {
    const o = emit(paint, B.FREE, PK.DUST, x, y, z, vx, vy, vz, life, s0, s1, a0, col);
    if (o >= 0) {
      const d = paint.data;
      d[o + F.DRAG] = 3.2;
      d[o + F.GRAV] = 0.12;
      d[o + F.WIND] = 0.35;
      d[o + F.FIN] = 0.05;
      d[o + F.FOUT] = life * 0.75;
      d[o + F.ANGV] = (rnd() - 0.5) * 0.6;
    }
    return o;
  }

  /** A petal, leaf, scrap or blade thrown into the air: it tumbles, flutters down and settles on the road. */
  function flake(kind, x, y, z, vx, vy, vz, life, size, col, grav, drag, flutter) {
    const o = emit(paint, B.FREE, kind, x, y, z, vx, vy, vz, life, size, size, 1, col);
    if (o >= 0) {
      const d = paint.data;
      d[o + F.GRAV] = grav;
      d[o + F.DRAG] = drag;
      d[o + F.WIND] = 0.5;
      d[o + F.ANGV] = (rnd() - 0.5) * 14;
      d[o + F.FIN] = 0.03;
      d[o + F.FOUT] = Math.min(0.9, life * 0.4);
      d[o + F.P4] = 3.5 + rnd() * 2.5;
      d[o + F.P5] = flutter;
      settle(d, o, ground + 0.02);
    }
    return o;
  }

  function ring(power, delay, s0, s1, a0) {
    const o = emit(light, B.FOLLOW, GK.RING, hx, hy + 0.95, hz, 0, 0, 0, 0.62 + delay, s0, s1, a0, RING[power] || RING[1]);
    if (o >= 0) {
      const d = light.data;
      d[o + F.DELAY] = delay;
      d[o + F.P0] = 0;
      d[o + F.P1] = 0.95;
      d[o + F.P2] = 0;
      d[o + F.FIN] = 0.05;
      d[o + F.FOUT] = 0.5;
    }
  }

  // ------------------------------------------------------------------ effects for the game's events
  function collect(e) {
    const seg = game.track && game.track.segments.get(e.seg);
    if (!seg) return;
    seg.frame(e.s, e.x, f);
    const x = f.px;
    const y = f.py + (e.y || 0);
    const z = f.pz;
    // the mote swells softly where it hung, and is gone
    bloom(x, y, z, 0.2, 0.55, 0.3, 0.85, COL.gold, 0);
    // warm, quick sparkles with a tiny upward drift
    const n = Math.round(7 * evK);
    for (let i = 0; i < n; i++) {
      const a = rnd() * TAU;
      const up = rnd() * 2 - 1;
      const sp = range(0.5, 1.6);
      const h = Math.sqrt(1 - up * up);
      const o = spark(x, y, z, Math.cos(a) * h * sp, up * sp + 0.5, Math.sin(a) * h * sp, range(0.3, 0.55), range(0.022, 0.038), 2.1, COL.gold, true);
      if (o >= 0) {
        light.data[o + F.DRAG] = 4;
        light.data[o + F.GRAV] = 0.45;
      }
    }
    // a streak flying into the lantern at his hip, with two sparks in its wake
    const dist = Math.hypot(lx - x, ly - y, lz - z);
    const life = Math.min(0.55, 0.2 + dist * 0.03);
    const bow = (rnd() - 0.5) * 0.7;
    for (let k = 0; k < 3; k++) {
      const o = emit(light, B.HOME, k === 0 ? GK.STREAK : GK.SPARK, x, y, z, 0, 0, 0, life + k * 0.045, k === 0 ? 0.038 : 0.026, k === 0 ? 0.03 : 0.018, k === 0 ? 2.6 : 1.6, COL.streak);
      if (o < 0) break;
      const d = light.data;
      d[o + F.P0] = x;
      d[o + F.P1] = y;
      d[o + F.P2] = z;
      d[o + F.P3] = 0.3 + dist * 0.06;
      d[o + F.P4] = bow;
      d[o + F.P5] = k === 0 ? 1 : 0; // the head flashes when it arrives
      d[o + F.ANG] = 0.045; // seconds of motion the streak shows
      d[o + F.FIN] = 0.02;
      d[o + F.FOUT] = 0.06;
    }
  }

  // light flowing from his lantern into a roadside one: up to two at once
  const streams = [];
  for (let i = 0; i < 2; i++) streams.push({ on: false, id: -1, x: 0, y: 0, z: 0, t: 0, tPass: 1, n: 0, sent: 0, lit: false });

  function streamFor(id) {
    for (let i = 0; i < streams.length; i++) if (streams[i].on && streams[i].id === id) return streams[i];
    return null;
  }

  function lanternPoint(e, seg) {
    seg.frame(e.s, e.x, f);
    f.py += typeof e.lampY === 'number' ? e.lampY : LANTERN_Y;
    // once lit, the props module publishes the lamp itself: trust its height
    const L = U.uLamps.value;
    for (let i = 0; i < L.length; i++) {
      const l = L[i];
      if (l.w > 0 && Math.abs(l.x - f.px) < 1.2 && Math.abs(l.z - f.pz) < 1.2 && Math.abs(l.y - f.py) < 1.6) f.py = l.y;
    }
    return f;
  }

  function startStream(e, seg, tPass, quick) {
    let s = null;
    for (let i = 0; i < streams.length; i++) if (!streams[i].on) s = streams[i];
    if (!s) s = streams[0];
    lanternPoint(e, seg);
    s.on = true;
    s.id = e.id;
    s.x = f.px;
    s.y = f.py;
    s.z = f.pz;
    s.t = 0;
    s.tPass = Math.max(0.2, tPass);
    s.n = Math.round((quick ? 14 : 26) * evK);
    s.sent = 0;
    s.lit = false;
    // the lantern gathers the light as it arrives
    bloom(s.x, s.y, s.z, 0.12, 0.42, 0.55, 0.7, COL.lamp, Math.max(0, s.tPass - 0.42));
    return s;
  }

  function streamParticle(s) {
    const jx = (rnd() - 0.5) * 0.08;
    const jy = (rnd() - 0.5) * 0.08;
    const jz = (rnd() - 0.5) * 0.08;
    const left = s.tPass - s.t;
    const flight = Math.max(0.2, Math.min(0.75, left - 0.02 + (rnd() - 0.6) * 0.08));
    const dist = Math.hypot(s.x - lx, s.z - lz);
    const head = rnd() < 0.62;
    const o = emit(light, B.ARC, head ? GK.STREAK : GK.SPARK, lx + jx, ly + jy, lz + jz, 0, 0, 0, flight, head ? range(0.032, 0.046) : range(0.02, 0.032), 0.02, head ? 2.5 : 1.8, head ? COL.stream : COL.glitter);
    if (o < 0) return;
    const d = light.data;
    d[o + F.P0] = lx + jx;
    d[o + F.P1] = ly + jy;
    d[o + F.P2] = lz + jz;
    d[o + F.P3] = s.x + jx * 2;
    d[o + F.P4] = s.y + jy;
    d[o + F.P5] = s.z + jz * 2;
    d[o + F.P6] = 0.7 + dist * 0.12 + rnd() * 0.45;
    d[o + F.P7] = (rnd() - 0.5) * 0.9;
    d[o + F.ANG] = 0.05;
    d[o + F.FIN] = 0.04;
    d[o + F.FOUT] = 0.05;
    d[o + F.FLAG] = 1; // sheds glitter on the way
  }

  function lanternLit(e) {
    const seg = game.track && game.track.segments.get(e.seg);
    if (!seg) return;
    let s = streamFor(e.id);
    if (!s) {
      // not foreseen (he gathered the last of the light right at it): the light leaps across at once
      s = startStream(e, seg, 0.3, true);
      for (let i = 0; i < s.n; i++) {
        s.t = (i / s.n) * 0.12;
        streamParticle(s);
      }
      s.sent = s.n;
      s.t = 0.12;
    } else {
      // refine the lamp's height now the props module shows it lit
      lanternPoint(e, seg);
      s.y = f.py;
    }
    s.lit = true;
    const delay = Math.max(0, s.tPass - s.t - 0.05);
    // the lantern takes the light: a soft bloom, and embers going up
    bloom(s.x, s.y, s.z, 0.35, 1.5, 1.15, 1.25, COL.lamp, delay);
    bloom(s.x, s.y, s.z, 0.1, 0.5, 0.45, 1.4, COL.flash, delay);
    const n = Math.round(9 * evK);
    for (let i = 0; i < n; i++) {
      const o = spark(s.x + (rnd() - 0.5) * 0.3, s.y + (rnd() - 0.3) * 0.25, s.z + (rnd() - 0.5) * 0.3, (rnd() - 0.5) * 0.5, range(0.35, 0.9), (rnd() - 0.5) * 0.5, range(1.1, 1.9), range(0.02, 0.034), 1.8, COL.ember, true);
      if (o >= 0) {
        const d = light.data;
        d[o + F.DELAY] = delay + rnd() * 0.35;
        d[o + F.LIFE] += d[o + F.DELAY];
        d[o + F.DRAG] = 0.8;
        d[o + F.GRAV] = 0.25;
        d[o + F.WIND] = 0.3;
        d[o + F.P5] = 0.8; // a little sway
        d[o + F.P4] = 3;
      }
    }
    // at dusk and at night the light wakes the fireflies in the grass around it
    const wake = Math.round(7 * evK * sstep(0.2, 0.7, night));
    for (let i = 0; i < wake; i++) {
      const a = rnd() * TAU;
      const r = range(0.8, 3.2);
      const x = s.x + Math.cos(a) * r;
      const z = s.z + Math.sin(a) * r;
      const gy = groundAt(x, z, s.y - LANTERN_Y);
      const o = emit(light, B.HOVER, GK.FIREFLY, x, gy + 0.1, z, 0, 0, 0, range(5, 9), range(0.14, 0.18), range(0.14, 0.18), 2.2, pick(FIREFLY_COLS));
      if (o < 0) break;
      const d = light.data;
      d[o + F.P0] = x;
      d[o + F.P1] = z;
      d[o + F.P2] = range(0.4, 1.5);
      d[o + F.P3] = gy;
      d[o + F.P4] = 1 / range(2.2, 3.8);
      d[o + F.P5] = rnd();
      d[o + F.P6] = 1; // rises from the grass
      d[o + F.DELAY] = delay + rnd() * 0.6;
      d[o + F.LIFE] += d[o + F.DELAY];
      d[o + F.FIN] = 0.6;
      d[o + F.FOUT] = 1.6;
    }
  }

  function lanternDim(e) {
    // not enough light: a few faint sparks reach out from his lantern and give up halfway
    const seg = game.track && game.track.segments.get(e.seg);
    if (!seg) return;
    lanternPoint(e, seg);
    const dx = f.px - lx;
    const dz = f.pz - lz;
    const l = Math.max(0.5, Math.hypot(dx, dz));
    const n = Math.round(5 * evK);
    for (let i = 0; i < n; i++) {
      const sp = range(1.6, 2.6);
      const o = spark(lx, ly, lz, (dx / l) * sp + hfx * speed * 0.8, range(0.2, 0.7), (dz / l) * sp + hfz * speed * 0.8, range(0.3, 0.45), range(0.016, 0.024), 0.9, COL.dim, true);
      if (o >= 0) light.data[o + F.DRAG] = 2.5;
    }
  }

  function dustAt(x, y, z, n, strength, alpha) {
    const col = DUST[surface] || DUST.dirt;
    for (let i = 0; i < n; i++) {
      const a = rnd() * TAU;
      const r0 = range(0.1, 0.3);
      const sp = (0.5 + 1.5 * strength) * range(0.55, 1);
      puff(x + Math.cos(a) * r0, y + range(0.04, 0.12), z + Math.sin(a) * r0, Math.cos(a) * sp, range(0.2, 0.55), Math.sin(a) * sp, range(0.55, 0.95), range(0.1, 0.16), range(0.34, 0.55) * (0.8 + 0.4 * strength), alpha * range(0.75, 1), col);
    }
  }

  /** Bits the feet throw up: grass on soft ground, leaves in the woods, chaff in the wheat, grit on stone. */
  function kick(n, up, outward) {
    for (let i = 0; i < n; i++) {
      const side = rnd() < 0.5 ? -1 : 1;
      const sx = hrx * side * range(0.3, 1.0) * outward;
      const sz = hrz * side * range(0.3, 1.0) * outward;
      const vb = -range(0, 1.2);
      const vx = sx + hfx * vb;
      const vz = sz + hfz * vb;
      const vy = range(0.7, 1.0) * up;
      const x = hx + hrx * (rnd() - 0.5) * 0.5;
      const z = hz + hrz * (rnd() - 0.5) * 0.5;
      if (surface === 'leaf') flake(PK.LEAF, x, ground + 0.08, z, vx, vy, vz, range(0.9, 1.4), range(0.03, 0.042), pick(AUTUMN), -5, 1.4, 2.5);
      else if (zone === 'wheat') flake(PK.SLIVER, x, ground + 0.08, z, vx, vy, vz, range(0.6, 1.0), range(0.022, 0.03), pick(CHAFF), -6, 1, 1);
      else if (surface === 'cobble' || surface === 'stone') flake(PK.SLIVER, x, ground + 0.05, z, vx * 0.6, vy * 0.6, vz * 0.6, range(0.4, 0.6), range(0.012, 0.018), pick(PEBBLE), -9, 0.4, 0);
      else if (surface === 'planks') continue;
      else flake(PK.SLIVER, x, ground + 0.06, z, vx, vy, vz, range(0.55, 0.85), range(0.028, 0.04), rnd() < 0.8 ? pick(GRASS) : pick(EARTH), -7.5, 0.7, 0.5);
    }
  }

  function land(air) {
    if (air < 0.2) return;
    const k = Math.min(1, (air - 0.15) / 0.55);
    if (surface === 'planks') {
      dustAt(hx, ground, hz, Math.round((2 + 2 * k) * evK), k * 0.6, 0.35);
      return;
    }
    dustAt(hx, ground, hz, Math.round((3 + 5 * k) * evK), k, 0.52 + 0.18 * k);
    if (k > 0.5) kick(Math.round(3 * evK), 2.2, 0.8);
  }

  function slideStart() {
    if (surface !== 'planks') dustAt(hx + hfx * 0.4, ground, hz + hfz * 0.4, Math.round(5 * evK), 0.7, 0.5);
    kick(Math.round(6 * evK), 2.6, 1.2);
  }

  function stumble() {
    dustAt(hx, ground, hz, Math.round(4 * evK), 0.6, 0.5);
    const n = Math.round(6 * evK);
    const cols = zone === 'woods' ? AUTUMN : zone === 'orchard' ? BLOSSOM : LEAVES;
    const kind = zone === 'orchard' ? PK.PETAL : PK.LEAF;
    for (let i = 0; i < n; i++) {
      const a = rnd() * TAU;
      const sp = range(0.4, 1.3);
      flake(kind, hx + Math.cos(a) * 0.2, ground + range(0.3, 1.0), hz + Math.sin(a) * 0.2, Math.cos(a) * sp, range(1.6, 2.8), Math.sin(a) * sp, range(1.4, 2.2), range(0.032, 0.046), pick(cols), -3.2, 1.6, 2.2);
    }
    vigTarget = 1;
  }

  function crash() {
    // no violence: a soft burst of petals, settling around him
    const n = Math.round(36 * evK);
    for (let i = 0; i < n; i++) {
      const a = rnd() * TAU;
      const up = range(0.15, 1);
      const sp = range(1.1, 2.9);
      const h = Math.sqrt(1 - up * up * 0.6);
      flake(PK.PETAL, hx + Math.cos(a) * 0.15, hy + range(0.7, 1.4), hz + Math.sin(a) * 0.15, Math.cos(a) * h * sp + hfx * speed * 0.25, up * sp + 0.6, Math.sin(a) * h * sp + hfz * speed * 0.25, range(2.6, 4.2), range(0.026, 0.038), pick(PETALS), -1.1, 1.7, 1.8);
    }
    dustAt(hx, ground, hz, Math.round(5 * evK), 0.8, 0.45);
  }

  function shieldBreak() {
    // the paper lantern at his waist bursts into sparks and scraps of paper
    const x = hx - hrx * 0.3;
    const y = hy + 0.95;
    const z = hz - hrz * 0.3;
    bloom(x, y, z, 0.15, 0.85, 0.5, 1.2, COL.paperSpark, 0);
    const n = Math.round(18 * evK);
    for (let i = 0; i < n; i++) {
      const a = rnd() * TAU;
      const up = rnd() * 1.6 - 0.5;
      const sp = range(1.2, 3.2);
      const o = spark(x, y, z, Math.cos(a) * sp + hfx * speed * 0.5, up * sp + 0.8, Math.sin(a) * sp + hfz * speed * 0.5, range(0.5, 1.0), range(0.02, 0.036), 2.2, COL.paperSpark, true);
      if (o >= 0) {
        light.data[o + F.DRAG] = 1.6;
        light.data[o + F.GRAV] = -2.6;
      }
    }
    const m = Math.round(8 * evK);
    for (let i = 0; i < m; i++) {
      const a = rnd() * TAU;
      const sp = range(0.8, 2.0);
      flake(PK.PAPER, x, y, z, Math.cos(a) * sp + hfx * speed * 0.4, range(0.8, 1.8), Math.sin(a) * sp + hfz * speed * 0.4, range(1.6, 2.4), range(0.026, 0.04), pick(PAPER), -1.8, 2, 1.6);
    }
  }

  function seeds(n, x, y, z, spread, sp, up) {
    for (let i = 0; i < n; i++) {
      const a = rnd() * TAU;
      const u = rnd() * 2 - 1;
      const h = Math.sqrt(1 - u * u);
      const s = range(0.3, 1) * sp;
      const o = emit(paint, B.FREE, PK.SEED, x + Math.cos(a) * h * spread, y + u * spread * 0.6, z + Math.sin(a) * h * spread, Math.cos(a) * h * s, u * s * 0.5 + up, Math.sin(a) * h * s, range(2.4, 4.2), range(0.024, 0.032), range(0.024, 0.032), 0.95, COL.seed);
      if (o < 0) return;
      const d = paint.data;
      d[o + F.DRAG] = 1.2;
      d[o + F.WIND] = 0.9;
      d[o + F.GRAV] = 0.05;
      d[o + F.FOUT] = 1.2;
      d[o + F.ANGV] = (rnd() - 0.5) * 1.5;
      d[o + F.P4] = 2.5;
      d[o + F.P5] = 0.6;
    }
  }

  function powerUp(code) {
    ring(code, 0, 0.3, 2.3, 1.7);
    ring(code, 0.1, 0.25, 1.6, 1.0);
    const col = RING[code] || RING[1];
    const n = Math.round(12 * evK);
    for (let i = 0; i < n; i++) {
      const a = (i / n) * TAU + rnd() * 0.3;
      const sp = range(2.2, 3.4);
      const o = spark(hx, hy + 0.95, hz, Math.cos(a) * sp + hfx * speed, range(-0.2, 0.4), Math.sin(a) * sp + hfz * speed, range(0.45, 0.7), range(0.022, 0.032), 1.9, col, true);
      if (o >= 0) light.data[o + F.DRAG] = 2.6;
    }
    if (code === POWER.glide) seeds(Math.round(22 * evK), hx, hy + 2.3, hz, 0.4, 1.4, 0.4);
    else if (code === POWER.magnet) magnetOn();
    else if (code === POWER.wind) for (let i = 0; i < Math.round(10 * evK); i++) swirlBit(true);
  }

  function magnetOn() {
    const n = Math.round(14 * evK);
    for (let i = 0; i < n; i++) {
      const o = emit(light, B.ORBIT, GK.FIREFLY, hx, hy + 1, hz, 0, 0, 0, CFG.magnetTime + 2, range(0.14, 0.18), range(0.14, 0.18), 2.4, pick(FIREFLY_COLS));
      if (o < 0) return;
      const d = light.data;
      d[o + F.P0] = rnd() * TAU;
      d[o + F.P1] = (rnd() < 0.5 ? -1 : 1) * range(1.8, 3.2);
      d[o + F.P2] = range(0.6, 1.3);
      d[o + F.P3] = range(0.35, 1.8);
      d[o + F.P4] = range(0.1, 0.25);
      d[o + F.P5] = range(1.2, 2.6);
      d[o + F.P6] = 1 / range(1.2, 2.2); // blinks faster than the wild ones
      d[o + F.FIN] = 0.3;
      d[o + F.FOUT] = 0.8;
    }
  }

  function magnetOff() {
    // they scatter into the evening
    const d = light.data;
    for (let i = 0; i < light.count; i++) {
      const o = i * STRIDE;
      if (d[o + F.BEH] !== B.ORBIT) continue;
      const ox = d[o + F.X] - hx;
      const oz = d[o + F.Z] - hz;
      const l = Math.max(0.2, Math.hypot(ox, oz));
      d[o + F.BEH] = B.FREE;
      d[o + F.VX] = (ox / l) * range(1, 2) + hfx * speed * 0.6;
      d[o + F.VY] = range(0.3, 1);
      d[o + F.VZ] = (oz / l) * range(1, 2) + hfz * speed * 0.6;
      d[o + F.DRAG] = 1.2;
      d[o + F.LIFE] = d[o + F.AGE] + range(0.7, 1.3);
      d[o + F.FOUT] = 0.7;
    }
  }

  /** A leaf or petal caught in the tailwind, spiralling past him and away ahead. */
  function swirlBit(burst) {
    const cols = zone === 'woods' ? AUTUMN : zone === 'orchard' ? BLOSSOM : rnd() < 0.5 ? LEAVES : PETALS;
    const kind = cols === LEAVES || cols === AUTUMN ? PK.LEAF : PK.PETAL;
    const o = emit(paint, B.SWIRL, kind, hx, hy, hz, 0, 0, 0, range(1.0, 1.6), range(0.03, 0.042), range(0.03, 0.042), 1, pick(cols));
    if (o < 0) return;
    const d = paint.data;
    d[o + F.P0] = burst ? range(-1.5, 1.5) : range(-6.5, -3.5); // along his heading (behind him)
    d[o + F.P1] = range(0.7, 2.2); // radius
    d[o + F.P2] = rnd() * TAU;
    d[o + F.P3] = range(0.6, 1.8); // height of the spiral's axis
    d[o + F.P4] = (rnd() < 0.5 ? -1 : 1) * range(2.4, 4.2);
    d[o + F.P5] = range(3.5, 7); // overtaking speed
    d[o + F.ANGV] = (rnd() - 0.5) * 16;
    d[o + F.FIN] = 0.12;
    d[o + F.FOUT] = 0.45;
  }

  function windLine() {
    const along = range(1.5, 13);
    const lat = (rnd() < 0.5 ? -1 : 1) * range(0.9, 5.5);
    const up = range(-0.7, 2.4);
    const x = cx + cfx * along + crx * lat;
    const z = cz + cfz * along + crz * lat;
    const y = Math.max(cy + up, ground + 0.25);
    const v = speed * 1.22 + range(2, 4.5);
    const o = emit(paint, B.FREE, PK.WIND, x, y, z, hfx * v + crx * (rnd() - 0.5) * 0.8, (rnd() - 0.5) * 0.4, hfz * v + crz * (rnd() - 0.5) * 0.8, range(0.45, 0.8), range(0.01, 0.017), range(0.01, 0.017), 0.34 * (1 - 0.65 * night), COL.wind);
    if (o < 0) return;
    const d = paint.data;
    d[o + F.ANG] = 0.17; // seconds of motion each line shows
    d[o + F.FIN] = 0.15;
    d[o + F.FOUT] = 0.3;
  }

  function hatBack() {
    for (let i = 0; i < Math.round(6 * evK); i++) {
      const a = rnd() * TAU;
      const o = spark(hx + Math.cos(a) * 0.3, hy + 1.85 + rnd() * 0.2, hz + Math.sin(a) * 0.3, Math.cos(a) * 0.4 + hfx * speed * 0.9, range(0.1, 0.5), Math.sin(a) * 0.4 + hfz * speed * 0.9, range(0.4, 0.7), range(0.018, 0.028), 1.4, COL.hatSpark, true);
      if (o >= 0) light.data[o + F.DRAG] = 1.5;
    }
  }

  function brush() {
    const cols = zone === 'woods' ? AUTUMN : zone === 'orchard' ? BLOSSOM : LEAVES;
    for (let i = 0; i < Math.round(4 * evK); i++) {
      const a = rnd() * TAU;
      flake(zone === 'orchard' ? PK.PETAL : PK.LEAF, hx + hfx * 0.6, hy + range(0.3, 1.2), hz + hfz * 0.6, Math.cos(a) * 0.8 + hfx * speed * 0.5, range(1, 2), Math.sin(a) * 0.8 + hfz * speed * 0.5, range(1.2, 1.8), range(0.03, 0.042), pick(cols), -2.8, 1.6, 2);
    }
  }

  // ------------------------------------------------------------------ the event queue
  const evType = new Int8Array(MAX_EVENTS);
  const evNum = new Float32Array(MAX_EVENTS);
  const evRef = new Array(MAX_EVENTS).fill(null);
  let evN = 0;
  function queue(type, ref, num) {
    if (evN >= MAX_EVENTS) return;
    evType[evN] = type;
    evRef[evN] = ref;
    evNum[evN] = num;
    evN++;
  }

  function runEvents() {
    for (let i = 0; i < evN; i++) {
      const ref = evRef[i];
      const num = evNum[i];
      evRef[i] = null;
      switch (evType[i]) {
        case EV.COLLECT:
          collect(ref);
          break;
        case EV.LIT:
          lanternLit(ref);
          break;
        case EV.DIM:
          lanternDim(ref);
          break;
        case EV.LAND:
          land(num);
          break;
        case EV.JUMP:
          if (surface !== 'planks') dustAt(hx - hfx * 0.2, ground, hz - hfz * 0.2, Math.round(2 * evK), 0.15, 0.34);
          break;
        case EV.SLIDE:
          slideStart();
          break;
        case EV.STUMBLE:
          stumble();
          break;
        case EV.CRASH:
          crash();
          break;
        case EV.POWER:
          powerUp(num);
          break;
        case EV.POWER_END: {
          const code = num % 10;
          if (num >= 10 && code === POWER.shield) shieldBreak();
          else if (code === POWER.magnet) magnetOff();
          else if (code === POWER.glide) seeds(Math.round(14 * evK), hx, hy + 2.3, hz, 0.35, 1.2, 0.3);
          break;
        }
        case EV.HAT:
          hatBack();
          break;
        case EV.BRUSH:
          brush();
          break;
        default:
          break;
      }
    }
    evN = 0;
  }

  // ------------------------------------------------------------------ things that go on while a state lasts
  let slideAcc = 0;
  let glideAcc = 0;
  let windAcc = 0;
  let swirlAcc = 0;

  function ongoing(dt, r) {
    const running = game.state === 'run' || game.state === 'intro';
    if (!running || !r || !r.alive) return;
    // a sliding body raises a low trail of dust, and flicks grass
    if (r.sliding && r.grounded) {
      slideAcc += dt * 20 * evK;
      while (slideAcc >= 1) {
        slideAcc -= 1;
        if (surface !== 'planks') {
          const a = rnd() * TAU;
          puff(hx + Math.cos(a) * 0.2 + hfx * 0.3, ground + 0.06, hz + Math.sin(a) * 0.2 + hfz * 0.3, hrx * (rnd() - 0.5) * 1.6, range(0.05, 0.3), hrz * (rnd() - 0.5) * 1.6, range(0.5, 0.8), 0.1, range(0.3, 0.46), 0.42, DUST[surface] || DUST.dirt);
        }
        if (rnd() < 0.3) kick(1, 2.2, 1.1);
      }
    } else slideAcc = 0;
    // the dandelion lets its seeds go as it carries him
    if (r.power === 'glide') {
      glideAcc += dt * 13 * evK;
      while (glideAcc >= 1) {
        glideAcc -= 1;
        seeds(1, hx - hfx * 0.2, hy + 2.35, hz - hfz * 0.2, 0.38, 0.5, 0.1);
      }
    } else glideAcc = 0;
    // the tailwind: lines of moving air and leaves overtaking him
    if (r.power === 'wind') {
      windAcc += dt * 26 * evK;
      while (windAcc >= 1) {
        windAcc -= 1;
        windLine();
      }
      swirlAcc += dt * 11 * evK;
      while (swirlAcc >= 1) {
        swirlAcc -= 1;
        swirlBit(false);
      }
    } else windAcc = swirlAcc = 0;
    // light flowing into the next lantern, foreseen so it shows while the lantern is still in the picture
    if (r.seg && r.carry >= CFG.lanternCost) {
      const ents = game.entities.get(r.seg.id);
      if (ents && ents.length) {
        const reach = Math.max(6, r.speed * LEAD);
        let lo = 0;
        let hi = ents.length;
        while (lo < hi) {
          const m = (lo + hi) >> 1;
          if (ents[m].s <= r.s) lo = m + 1;
          else hi = m;
        }
        for (let i = lo; i < ents.length; i++) {
          const e = ents[i];
          if (e.s - r.s > reach) break;
          if (e.kind !== 'lantern' || e.lit || e.passed) continue;
          if (!streamFor(e.id)) startStream(e, r.seg, (e.s - r.s) / Math.max(1, r.speed), false);
          break;
        }
      }
    }
  }

  function runStreams(dt) {
    for (let i = 0; i < streams.length; i++) {
      const s = streams[i];
      if (!s.on) continue;
      s.t += dt;
      if (s.sent < s.n) {
        const win = Math.max(0.1, s.tPass * 0.55);
        const want = Math.min(s.n, Math.floor((s.n * s.t) / win) + 1);
        while (s.sent < want) {
          streamParticle(s);
          s.sent++;
        }
      }
      if (s.t > s.tPass + 2.5) s.on = false;
    }
  }

  // ------------------------------------------------------------------ the air of the place
  const ambCount = new Int32Array(AMB.length);
  let prefill = true;

  function ambientTargets(ti) {
    const t = AMB[ti];
    const za = ZONE_AMB[zone] || ZONE_AMB.meadow;
    const base = za[t.name] || 0;
    if (!base) return 0;
    let n = base * fluff * hourShare(t.time, night);
    if (t.name === 'ray') n *= fluff >= 1 ? 1 : 0; // the shafts are wide: desktop only
    return Math.round(n);
  }

  function spawnAmbient(ti, fill) {
    const t = AMB[ti];
    const pool = t.glow ? light : paint;
    const slow = camSpeed < 4;
    let x = 0;
    let z = 0;
    let gy = ground;
    let water = -Infinity;
    for (let tries = 0; tries < 5; tries++) {
      const a0 = t.along[0];
      const a1 = t.along[1];
      const along = fill || slow ? a0 + (a1 - a0) * rnd() : a1 - (a1 - a0) * 0.28 * rnd();
      const side = rnd() < 0.5 ? -1 : 1;
      let lat = side * (t.lat[0] + (t.lat[1] - t.lat[0]) * Math.pow(rnd(), 1.3));
      if (t.grass && rnd() < 0.1) lat = (rnd() - 0.5) * 5; // a few drift over the road
      x = cx + cfx * along + crx * lat;
      z = cz + cfz * along + crz * lat;
      if (t.grass && tries < 4 && growthAt(x, z) < 0.3) continue;
      if (t.water) {
        water = waterAt(x, z);
        if (water === -Infinity && tries < 4) continue;
      }
      break;
    }
    gy = groundAt(x, z, ground);
    const base = water > gy ? water : gy;
    const hy = t.h[0] + (t.h[1] - t.h[0]) * Math.pow(rnd(), t.hPow);
    const life = t.life[0] + (t.life[1] - t.life[0]) * rnd();
    const size = t.size[0] + (t.size[1] - t.size[0]) * rnd();
    const col = t.cols[Math.floor(rnd() * t.cols.length)];
    const count = t.pair ? 2 : 1;
    let first = -1;
    for (let k = 0; k < count; k++) {
      const o = emit(pool, t.beh, t.kind, x, base + hy, z, 0, 0, 0, life, size, size, t.alpha, col);
      if (o < 0) return;
      const d = pool.data;
      ambCount[ti]++;
      d[o + F.TY] = ti + 1;
      d[o + F.FLAG] = t.gust ? 1 : 0;
      d[o + F.FIN] = fill ? 0.01 : 1.2;
      d[o + F.FOUT] = Math.min(2, life * 0.25);
      if (fill) d[o + F.AGE] = rnd() * life * 0.6;
      d[o + F.VIS] = 0;
      switch (t.beh) {
        case B.DRIFT:
          d[o + F.P0] = t.rise[0] + (t.rise[1] - t.rise[0]) * rnd();
          d[o + F.P1] = gy;
          d[o + F.WIND] = t.wind[0] + (t.wind[1] - t.wind[0]) * rnd();
          d[o + F.ANGV] = (rnd() - 0.5) * (t.spin || 2);
          d[o + F.VX] = windX * d[o + F.WIND];
          d[o + F.VZ] = windZ * d[o + F.WIND];
          break;
        case B.FALL:
          d[o + F.P0] = t.fall[0] + (t.fall[1] - t.fall[0]) * rnd();
          d[o + F.P1] = gy;
          d[o + F.P2] = t.sway[0] + (t.sway[1] - t.sway[0]) * rnd();
          d[o + F.P3] = range(1.6, 2.8);
          {
            const a = rnd() * TAU;
            d[o + F.P4] = Math.cos(a);
            d[o + F.P5] = Math.sin(a);
          }
          d[o + F.WIND] = t.wind[0] + (t.wind[1] - t.wind[0]) * rnd();
          d[o + F.ANGV] = (rnd() - 0.5) * 3;
          break;
        case B.FLUTTER:
          if (k === 0) first = o;
          d[o + F.P0] = x;
          d[o + F.P1] = z;
          d[o + F.P2] = k === 0 ? rnd() * TAU : pool.data[first + F.P2];
          d[o + F.P3] = hy;
          d[o + F.P4] = k === 0 ? rnd() * TAU : pool.data[first + F.P4] + Math.PI + (rnd() - 0.5);
          d[o + F.P5] = k === 0 ? (rnd() - 0.5) * 0.8 : pool.data[first + F.P5];
          d[o + F.P6] = gy;
          d[o + F.P7] = k === 0 ? rnd() : pool.data[first + F.P7];
          if (k === 1) {
            d[o + F.AGE] = pool.data[first + F.AGE];
            d[o + F.LIFE] = pool.data[first + F.LIFE];
          }
          break;
        case B.HOVER:
          d[o + F.P0] = x;
          d[o + F.P1] = z;
          d[o + F.P2] = hy;
          d[o + F.P3] = gy;
          d[o + F.P4] = 1 / range(2.4, 4.8);
          d[o + F.P5] = rnd();
          d[o + F.P6] = 0;
          break;
        case B.DART:
          d[o + F.P0] = x;
          d[o + F.P1] = z;
          d[o + F.P2] = base + hy;
          d[o + F.P3] = range(0.3, 1.8);
          d[o + F.P6] = -1;
          {
            const a = rnd() * TAU;
            d[o + F.VX] = Math.cos(a);
            d[o + F.VZ] = Math.sin(a);
          }
          break;
        case B.RAY:
          d[o + F.Y] = gy + hy;
          d[o + F.P0] = range(0.7, 1.5); // half width
          break;
        default:
          break;
      }
    }
  }

  function runAmbient() {
    const fill = prefill;
    prefill = false;
    for (let ti = 0; ti < AMB.length; ti++) {
      const want = ambientTargets(ti);
      let need = want - ambCount[ti];
      if (need <= 0) continue;
      if (!fill) need = Math.min(need, Math.max(1, Math.ceil(want / 30)));
      const per = AMB[ti].pair ? 2 : 1;
      for (let k = 0; k < need; k += per) spawnAmbient(ti, fill);
    }
  }

  // ------------------------------------------------------------------ the simulation
  function die(pool, d, o) {
    const ty = d[o + F.TY];
    if (ty > 0) ambCount[ty - 1]--;
    const beh = d[o + F.BEH];
    if (beh === B.HOME && d[o + F.P5] > 0) {
      // the streak reaches his lantern: a small flash that stays with it
      const q = emit(light, B.FOLLOW, GK.SPARK, lx, ly, lz, 0, 0, 0, 0.2, 0.07, 0.12, 1.5, COL.flash);
      if (q >= 0) {
        light.data[q + F.P0] = lx - hx;
        light.data[q + F.P1] = ly - hy;
        light.data[q + F.P2] = lz - hz;
        light.data[q + F.FOUT] = 0.16;
      }
    } else if (beh === B.ARC && d[o + F.KIND] === GK.STREAK) {
      // a drop of light settling into the lantern
      const q = spark(d[o + F.P3], d[o + F.P4], d[o + F.P5], (rnd() - 0.5) * 0.4, range(0.1, 0.4), (rnd() - 0.5) * 0.4, range(0.25, 0.45), range(0.018, 0.026), 1.6, COL.glitter, true);
      if (q >= 0) light.data[q + F.DRAG] = 2;
    }
  }

  function step(pool, dt) {
    const d = pool.data;
    for (let i = pool.count - 1; i >= 0; i--) {
      const o = i * STRIDE;
      const age = (d[o + F.AGE] += dt);
      if (age >= d[o + F.LIFE]) {
        die(pool, d, o);
        pool.kill(i);
        continue;
      }
      const beh = d[o + F.BEH];
      const px = d[o + F.X];
      const py = d[o + F.Y];
      const pz = d[o + F.Z];
      const ph = d[o + F.PH];
      switch (beh) {
        case B.FREE: {
          const k = Math.min(1, d[o + F.DRAG] * dt);
          const wk = d[o + F.WIND];
          let vx = d[o + F.VX];
          let vy = d[o + F.VY];
          let vz = d[o + F.VZ];
          vx += (windX * wk - vx) * k;
          vy += -vy * k + d[o + F.GRAV] * dt;
          vz += (windZ * wk - vz) * k;
          const fl = d[o + F.P5];
          if (fl > 0) {
            const w = d[o + F.P4];
            vx += Math.sin(age * w + ph * 31) * fl * dt * w;
            vz += Math.cos(age * w * 0.8 + ph * 17) * fl * dt * w;
          }
          let nx = px + vx * dt;
          let ny = py + vy * dt;
          let nz = pz + vz * dt;
          if (d[o + F.P7] > 0 && ny < d[o + F.P6]) {
            // come to rest on the road and fade there
            ny = d[o + F.P6];
            vx = vy = vz = 0;
            nx = px;
            nz = pz;
            d[o + F.ANGV] = 0;
            d[o + F.P7] = 0;
            d[o + F.P5] = 0;
            d[o + F.LIFE] = Math.min(d[o + F.LIFE], age + 0.9);
            d[o + F.FOUT] = 0.9;
          }
          d[o + F.VX] = vx;
          d[o + F.VY] = vy;
          d[o + F.VZ] = vz;
          d[o + F.X] = nx;
          d[o + F.Y] = ny;
          d[o + F.Z] = nz;
          d[o + F.ANG] += d[o + F.ANGV] * dt;
          break;
        }
        case B.HOME:
        case B.ARC: {
          const life = d[o + F.LIFE];
          const t = Math.min(1, age / life);
          const e = t * t * (3 - 2 * t);
          const sx = d[o + F.P0];
          const sy = d[o + F.P1];
          const sz = d[o + F.P2];
          let tx;
          let ty;
          let tz;
          let up;
          let bow;
          let bx;
          let bz;
          if (beh === B.HOME) {
            tx = lx;
            ty = ly;
            tz = lz;
            up = d[o + F.P3];
            bow = d[o + F.P4];
            bx = hrx;
            bz = hrz;
          } else {
            tx = d[o + F.P3];
            ty = d[o + F.P4];
            tz = d[o + F.P5];
            up = d[o + F.P6];
            bow = d[o + F.P7];
            const ddx = tx - sx;
            const ddz = tz - sz;
            const l = Math.max(0.01, Math.hypot(ddx, ddz));
            bx = -ddz / l;
            bz = ddx / l;
          }
          const mx = (sx + tx) * 0.5 + bx * bow;
          const my = Math.max(sy, ty) + up;
          const mz = (sz + tz) * 0.5 + bz * bow;
          const u = 1 - e;
          const nx = u * u * sx + 2 * u * e * mx + e * e * tx;
          const ny = u * u * sy + 2 * u * e * my + e * e * ty;
          const nz = u * u * sz + 2 * u * e * mz + e * e * tz;
          if (dt > 0) {
            d[o + F.VX] = (nx - px) / dt;
            d[o + F.VY] = (ny - py) / dt;
            d[o + F.VZ] = (nz - pz) / dt;
          }
          d[o + F.X] = nx;
          d[o + F.Y] = ny;
          d[o + F.Z] = nz;
          // the stream sheds glitter on its way
          if (d[o + F.FLAG] > 0 && rnd() < dt * 7) {
            const q = spark(nx, ny, nz, (rnd() - 0.5) * 0.3, range(0.05, 0.3), (rnd() - 0.5) * 0.3, range(0.25, 0.5), range(0.012, 0.02), 1.3, COL.glitter, true);
            if (q >= 0) light.data[q + F.DRAG] = 1.5;
          }
          break;
        }
        case B.ORBIT: {
          const ang = d[o + F.P0] + d[o + F.P1] * age * 0.5;
          const r = d[o + F.P2] + Math.sin(age * 1.7 + ph * 9) * 0.15;
          const nx = hx + Math.cos(ang) * r;
          const ny = hy + d[o + F.P3] + Math.sin(age * d[o + F.P5] + ph * 13) * d[o + F.P4];
          const nz = hz + Math.sin(ang) * r;
          if (dt > 0) {
            d[o + F.VX] = (nx - px) / dt;
            d[o + F.VY] = (ny - py) / dt;
            d[o + F.VZ] = (nz - pz) / dt;
          }
          d[o + F.X] = nx;
          d[o + F.Y] = ny;
          d[o + F.Z] = nz;
          break;
        }
        case B.FOLLOW:
          d[o + F.X] = hx + d[o + F.P0];
          d[o + F.Y] = hy + d[o + F.P1];
          d[o + F.Z] = hz + d[o + F.P2];
          break;
        case B.SWIRL: {
          const th = d[o + F.P2] + d[o + F.P4] * age;
          const al = d[o + F.P0] + d[o + F.P5] * age;
          const r = d[o + F.P1];
          const c = Math.cos(th) * r;
          d[o + F.X] = hx + hfx * al + hrx * c;
          d[o + F.Y] = hy + d[o + F.P3] + Math.sin(th) * r * 0.7;
          d[o + F.Z] = hz + hfz * al + hrz * c;
          d[o + F.ANG] += d[o + F.ANGV] * dt;
          break;
        }
        case B.DRIFT: {
          const wk = d[o + F.WIND];
          const k = Math.min(1, dt * 1.5);
          const a = ph * 40;
          let vx = d[o + F.VX];
          let vy = d[o + F.VY];
          let vz = d[o + F.VZ];
          vx += (windX * wk + Math.sin(age * 0.7 + a) * 0.35 - vx) * k;
          vy += (d[o + F.P0] + Math.sin(age * 1.1 + a * 0.43) * 0.2 - vy) * k;
          vz += (windZ * wk + Math.cos(age * 0.6 + a * 0.57) * 0.35 - vz) * k;
          let ny = py + vy * dt;
          if (((frameNo + i) & 7) === 0) d[o + F.P1] = groundAt(px, pz, d[o + F.P1]);
          const floor = d[o + F.P1] + 0.18;
          if (ny < floor) {
            ny = floor;
            if (vy < 0) vy = 0;
          }
          d[o + F.VX] = vx;
          d[o + F.VY] = vy;
          d[o + F.VZ] = vz;
          d[o + F.X] = px + vx * dt;
          d[o + F.Y] = ny;
          d[o + F.Z] = pz + vz * dt;
          d[o + F.ANG] += d[o + F.ANGV] * dt;
          break;
        }
        case B.FALL: {
          if (d[o + F.P7] > 0) break; // resting on the ground
          const sw = Math.sin(age * d[o + F.P3] + ph * 20);
          const wk = d[o + F.WIND];
          const vx = windX * wk + d[o + F.P4] * sw * d[o + F.P2];
          const vz = windZ * wk + d[o + F.P5] * sw * d[o + F.P2];
          const vy = -d[o + F.P0] * (0.6 + 0.4 * Math.abs(Math.cos(age * d[o + F.P3] + ph * 20)));
          if (((frameNo + i) & 7) === 0) d[o + F.P1] = groundAt(px, pz, d[o + F.P1]);
          let ny = py + vy * dt;
          if (ny < d[o + F.P1] + 0.03) {
            ny = d[o + F.P1] + 0.03;
            d[o + F.P7] = 1;
            d[o + F.LIFE] = Math.min(d[o + F.LIFE], age + 1.4);
            d[o + F.FOUT] = 1.4;
          }
          d[o + F.VX] = vx;
          d[o + F.VY] = vy;
          d[o + F.VZ] = vz;
          d[o + F.X] = px + vx * dt;
          d[o + F.Y] = ny;
          d[o + F.Z] = pz + vz * dt;
          d[o + F.ANG] += (d[o + F.ANGV] + sw * 2.2) * dt;
          break;
        }
        case B.FLUTTER: {
          // the pair's centre wanders; each of the two circles it, bobbing
          const turn = d[o + F.P5] + Math.sin(age * 0.53 + d[o + F.P7] * 40) * 0.9;
          d[o + F.P2] += turn * dt;
          d[o + F.P0] += Math.cos(d[o + F.P2]) * 0.85 * dt + windX * 0.15 * dt;
          d[o + F.P1] += Math.sin(d[o + F.P2]) * 0.85 * dt + windZ * 0.15 * dt;
          if (((frameNo + i) & 7) === 0) d[o + F.P6] = groundAt(d[o + F.P0], d[o + F.P1], d[o + F.P6]);
          const oa = age * 2.3 + d[o + F.P4];
          const r = 0.3 + 0.12 * Math.sin(age * 0.9 + d[o + F.P4]);
          const nx = d[o + F.P0] + Math.cos(oa) * r;
          const nz = d[o + F.P1] + Math.sin(oa) * r;
          const ny = d[o + F.P6] + d[o + F.P3] + Math.sin(age * 1.3 + d[o + F.P7] * 13) * 0.3 + Math.sin(age * 3.4 + d[o + F.P4]) * 0.1;
          d[o + F.X] = nx;
          d[o + F.Y] = ny;
          d[o + F.Z] = nz;
          d[o + F.ANG] = Math.sin(age * 4.1 + d[o + F.P4]) * 0.25;
          break;
        }
        case B.HOVER: {
          const a = ph * 11;
          let lift = 1;
          if (d[o + F.P6] > 0) {
            const t = Math.min(1, Math.max(0, (age - d[o + F.DELAY]) / 1.6));
            lift = t * (2 - t);
          }
          d[o + F.P0] += windX * 0.04 * dt;
          d[o + F.P1] += windZ * 0.04 * dt;
          d[o + F.X] = d[o + F.P0] + Math.sin(age * 0.31 + a) * 0.9 + Math.sin(age * 0.83 + a * 0.5) * 0.25;
          d[o + F.Z] = d[o + F.P1] + Math.cos(age * 0.27 + a * 0.7) * 0.9 + Math.cos(age * 0.71 + a * 0.3) * 0.25;
          d[o + F.Y] = d[o + F.P3] + 0.08 + (d[o + F.P2] - 0.08) * lift + Math.sin(age * 0.47 + a * 0.8) * 0.2 * lift;
          break;
        }
        case B.DART: {
          if (d[o + F.P6] < 0) {
            d[o + F.P3] -= dt;
            d[o + F.X] = d[o + F.P0] + Math.sin(age * 9 + ph * 30) * 0.025;
            d[o + F.Y] = d[o + F.P2] + Math.sin(age * 6.3 + ph * 20) * 0.035;
            d[o + F.Z] = d[o + F.P1] + Math.cos(age * 7.7 + ph * 10) * 0.025;
            if (d[o + F.P3] <= 0) {
              // dart: a quick straight flight to a new place to hang in the air
              const a = rnd() * TAU;
              const r = range(0.8, 2.6);
              d[o + F.P4] = d[o + F.X];
              d[o + F.P5] = d[o + F.Z];
              d[o + F.P7] = d[o + F.Y];
              d[o + F.P0] = d[o + F.X] + Math.cos(a) * r;
              d[o + F.P1] = d[o + F.Z] + Math.sin(a) * r;
              const gy = groundAt(d[o + F.P0], d[o + F.P1], d[o + F.Y] - 0.8);
              const wy = waterAt(d[o + F.P0], d[o + F.P1]);
              const base = wy > gy ? wy : gy;
              d[o + F.P2] = Math.max(base + 0.3, Math.min(base + 1.3, d[o + F.Y] + (rnd() - 0.5) * 0.6));
              d[o + F.VX] = Math.cos(a);
              d[o + F.VY] = 0;
              d[o + F.VZ] = Math.sin(a);
              d[o + F.P6] = 0;
            }
          } else {
            d[o + F.P6] += dt / 0.24;
            const t = Math.min(1, d[o + F.P6]);
            const e = t * t * (3 - 2 * t);
            d[o + F.X] = d[o + F.P4] + (d[o + F.P0] - d[o + F.P4]) * e;
            d[o + F.Y] = d[o + F.P7] + (d[o + F.P2] - d[o + F.P7]) * e;
            d[o + F.Z] = d[o + F.P5] + (d[o + F.P1] - d[o + F.P5]) * e;
            if (t >= 1) {
              d[o + F.P6] = -1;
              d[o + F.P3] = range(0.5, 2.6);
            }
          }
          break;
        }
        default:
          break;
      }
      // the air of the place lives in a box ahead of the eye: what falls out of it fades and is laid in again ahead
      const ty = d[o + F.TY];
      if (ty > 0) {
        const t = AMB[ty - 1];
        const ox = d[o + F.X] - cx;
        const oz = d[o + F.Z] - cz;
        const along = ox * cfx + oz * cfz;
        const lat = ox * crx + oz * crz;
        const dist = Math.hypot(ox, d[o + F.Y] - cy, oz);
        d[o + F.VIS] = sstep(t.near[0], t.near[1], dist) * (1 - sstep(t.far[0], t.far[1], dist));
        const out = along < t.along[0] - 4 || along > t.along[1] + 14 || Math.abs(lat) > t.lat[1] + 6;
        if (out) {
          if (d[o + F.VIS] < 0.02) {
            die(pool, d, o);
            pool.kill(i);
            continue;
          }
          const left = d[o + F.LIFE] - age;
          if (left > 0.5) {
            d[o + F.LIFE] = age + 0.5;
            d[o + F.FOUT] = 0.5;
          }
        }
      }
    }
  }

  function draw(pool) {
    const d = pool.data;
    const isLight = pool === light;
    pool.begin();
    for (let i = 0; i < pool.count; i++) {
      const o = i * STRIDE;
      const age = d[o + F.AGE];
      const delay = d[o + F.DELAY];
      if (age < delay) continue;
      const life = d[o + F.LIFE];
      const t0 = age - delay;
      const span = Math.max(1e-3, life - delay);
      const t = Math.min(1, t0 / span);
      let a = d[o + F.A0];
      const fin = d[o + F.FIN];
      if (fin > 0 && t0 < fin) a *= t0 / fin;
      const fout = d[o + F.FOUT];
      const rem = life - age;
      if (fout > 0 && rem < fout) a *= Math.max(0, rem / fout);
      const kind = d[o + F.KIND];
      const ph = d[o + F.PH];
      const e = 1 - (1 - t) * (1 - t);
      const size = d[o + F.S0] + (d[o + F.S1] - d[o + F.S0]) * e;
      if (d[o + F.TY] > 0) a *= d[o + F.VIS];
      if (isLight) {
        if (kind === GK.SPARK && d[o + F.FLAG] > 0) a *= 0.62 + 0.38 * Math.sin(age * 29 + ph * 50);
        else if (kind === GK.FIREFLY) {
          // a slow glow, then a long dim rest: each its own rhythm
          const rate = d[o + F.BEH] === B.ORBIT ? d[o + F.P6] : d[o + F.P4];
          const cyc = age * rate + d[o + F.P5] + ph;
          const fr = cyc - Math.floor(cyc);
          const on = sstep(0.0, 0.14, fr) * (1 - sstep(0.3, 0.62, fr));
          a *= 0.07 + 0.93 * on;
          // by day the power's fireflies must still read
          if (d[o + F.BEH] === B.ORBIT) a *= 1 + 0.6 * (1 - night);
        } else if (kind === GK.RING) a *= 1 - t * t;
        else if (kind === GK.RAY) a *= 0.75 + 0.25 * Math.sin(age * 0.45 + ph * 9);
      }
      if (a < 0.002) continue;
      const gust = !isLight && d[o + F.FLAG] > 0;
      if (kind === GK.RAY && isLight) {
        pool.put(d[o + F.X], d[o + F.Y], d[o + F.Z], size, d[o + F.P0], 0, 0, 0, kind, a, d[o + F.COL], ph);
      } else {
        pool.put(d[o + F.X], d[o + F.Y], d[o + F.Z], size, d[o + F.VX], d[o + F.VY], d[o + F.VZ], d[o + F.ANG], kind, a, d[o + F.COL], gust ? -Math.max(ph, 0.001) : ph);
      }
    }
    return pool.end();
  }

  function clearAll() {
    light.clear();
    paint.clear();
    ambCount.fill(0);
    for (let i = 0; i < streams.length; i++) streams[i].on = false;
    for (let i = 0; i < evN; i++) evRef[i] = null;
    evN = 0;
    prefill = true;
    vigPulse = vigTarget = 0;
  }

  // ------------------------------------------------------------------ the module
  const stats = { light: 0, paint: 0, draws: 0 };
  return {
    name: 'fx',
    stats,
    onEvent(type, p) {
      switch (type) {
        case 'collect':
          queue(EV.COLLECT, p, 0);
          break;
        case 'lanternLit':
          queue(EV.LIT, p, 0);
          break;
        case 'lanternDim':
          queue(EV.DIM, p, 0);
          break;
        case 'land':
          queue(EV.LAND, null, p && p.air ? p.air : 0);
          break;
        case 'jump':
          queue(EV.JUMP, null, 0);
          break;
        case 'slide':
          queue(EV.SLIDE, null, 0);
          break;
        case 'stumble':
          queue(EV.STUMBLE, null, 0);
          break;
        case 'crash':
          queue(EV.CRASH, null, 0);
          break;
        case 'power':
          if (p && POWER[p.power]) queue(EV.POWER, null, POWER[p.power]);
          break;
        case 'powerEnd':
          if (p && POWER[p.power]) queue(EV.POWER_END, null, POWER[p.power] + (p.broken ? 10 : 0));
          break;
        case 'hatBack':
          queue(EV.HAT, null, 0);
          break;
        case 'brush':
          queue(EV.BRUSH, null, 0);
          break;
        case 'world':
        case 'worldEnd':
          clearAll();
          break;
        default:
          break;
      }
    },
    frame(dt, info) {
      frameNo++;
      const st = game.state;
      const sdt = st === 'pause' ? 0 : Math.min(dt, 0.05);
      time += sdt;
      // the eye
      cam.getWorldDirection(camDir);
      const fl = Math.hypot(camDir.x, camDir.z);
      if (fl > 1e-4) {
        cfx = camDir.x / fl;
        cfz = camDir.z / fl;
      }
      crx = -cfz;
      crz = cfx;
      const p = cam.position;
      const jump = !camKnown || Math.hypot(p.x - camPrev.x, p.y - camPrev.y, p.z - camPrev.z) > 30;
      const cv = shared.uCamVel.value;
      if (jump) {
        cv.set(0, 0, 0);
        camSpeed = 0;
        if (camKnown) {
          // the world jumped (a new run): the air starts afresh around the new place
          for (let ti = 0; ti < AMB.length; ti++) ambCount[ti] = 0;
          killAmbient(light);
          killAmbient(paint);
          prefill = true;
        }
      } else if (dt > 0) {
        const k = Math.min(1, dt * 12);
        cv.x += ((p.x - camPrev.x) / dt - cv.x) * k;
        cv.y += ((p.y - camPrev.y) / dt - cv.y) * k;
        cv.z += ((p.z - camPrev.z) / dt - cv.z) * k;
        camSpeed = Math.hypot(cv.x, cv.z);
      }
      camPrev.copy(p);
      camKnown = true;
      cx = p.x;
      cy = p.y;
      cz = p.z;
      shared.uPx.value = (2 * Math.tan((cam.fov * Math.PI) / 360)) / Math.max(1, engine.height);
      // the hero
      const pose = info && info.pose;
      if (pose) {
        hx = pose.px;
        hy = pose.py;
        hz = pose.pz;
        hfx = -Math.sin(pose.yaw);
        hfz = -Math.cos(pose.yaw);
        hrx = -hfz;
        hrz = hfx;
      }
      ground = info && typeof info.ground === 'number' ? info.ground : hy;
      const r = info && info.runner;
      speed = r && (st === 'run' || st === 'intro') ? r.speed : 0;
      const L = U.uHeroLamp.value;
      lx = L.x;
      ly = L.y;
      lz = L.z;
      const w = U.uWind.value;
      windX = w.x * w.z;
      windZ = w.y * w.z;
      night = U.uNight.value;
      zone = game.zone || 'meadow';
      surface = (ZONES[zone] && ZONES[zone].surface) || 'dirt';

      runEvents();
      if (sdt > 0) {
        ongoing(sdt, r);
        runStreams(sdt);
        runAmbient();
        step(light, sdt);
        step(paint, sdt);
      } else if (prefill) runAmbient();
      stats.light = draw(light);
      stats.paint = draw(paint);

      // the vignette after a stumble: in quickly, out slowly
      if (vigTarget > 0) {
        vigPulse += (1 - vigPulse) * Math.min(1, sdt * 14);
        if (vigPulse > 0.95) vigTarget = 0;
      } else vigPulse = Math.max(0, vigPulse - sdt * 1.5);
      vigMat.uniforms.uPulse.value = vigPulse * vigPulse * (3 - 2 * vigPulse);
      vigMat.uniforms.uAspect.value = cam.aspect || 1;
      vig.visible = vigPulse > 0.004;
      stats.draws = (stats.light > 0 ? 1 : 0) + (stats.paint > 0 ? 1 : 0) + (vig.visible ? 1 : 0);
    },
    reset() {
      clearAll();
    },
    dispose() {
      light.dispose();
      paint.dispose();
      vigGeo.dispose();
      vigMat.dispose();
    },
  };

  function killAmbient(pool) {
    const d = pool.data;
    for (let i = pool.count - 1; i >= 0; i--) if (d[i * STRIDE + F.TY] > 0) pool.kill(i);
  }
}
