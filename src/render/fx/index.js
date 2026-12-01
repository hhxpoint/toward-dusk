// Effects: the light he picks up flying to the lantern at his hip, the light from his lamp into a roadside stone
// lantern, dust from his boots, seeds and feathers, fireflies at night. One Points cloud, one draw call: particles
// are plain CPU state written into four attributes each frame; the fragment is a soft round glow, added.
//
// Anything that must read the hour or the fog uses the shared field uniforms. Nothing here allocates per frame.

import { makeMaterial, blendPresets } from '../materials.js';

const MAX = 340;

const VERT = /* glsl */ `
uniform float uScale;   // screen pixels per world metre at one metre
attribute vec3 aCol;
attribute float aSize;
attribute float aFade;
varying vec3 vCol;
varying float vFade;

void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  float d = max(0.15, -mv.z);
  gl_PointSize = aSize * uScale / d;
  vCol = aCol;
  // far sparks dissolve into the haze instead of glowing through it
  float dist = length(position - uCamPos);
  vFade = aFade * (1.0 - smoothstep(uFogFar * 0.55, uFogFar, dist) * 0.92);
}
`;

const FRAG = /* glsl */ `
varying vec3 vCol;
varying float vFade;

void main() {
  vec2 p = gl_PointCoord * 2.0 - 1.0;
  float r2 = dot(p, p);
  if (r2 > 1.0) discard;
  float a = 1.0 - r2;
  a *= a;
  gl_FragColor = glowOut(vCol, a * vFade);
}
`;

export function createFX(ctx) {
  const { THREE, engine, field } = ctx;
  const group = ctx.fxGroup;

  const pos = new Float32Array(MAX * 3);
  const col = new Float32Array(MAX * 3);
  const siz = new Float32Array(MAX);
  const fade = new Float32Array(MAX);

  // CPU-side state
  const vx = new Float32Array(MAX);
  const vy = new Float32Array(MAX);
  const vz = new Float32Array(MAX);
  const life = new Float32Array(MAX);
  const total = new Float32Array(MAX);
  const kind = new Uint8Array(MAX); // 1 seek, 2 dust, 3 spark, 4 firefly
  const tx = new Float32Array(MAX);
  const ty = new Float32Array(MAX);
  const tz = new Float32Array(MAX);
  const drag = new Float32Array(MAX);
  const base = new Float32Array(MAX);
  const swirl = new Float32Array(MAX);

  const geo = new THREE.BufferGeometry();
  const posAttr = new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage);
  const colAttr = new THREE.BufferAttribute(col, 3).setUsage(THREE.DynamicDrawUsage);
  const sizeAttr = new THREE.BufferAttribute(siz, 1).setUsage(THREE.DynamicDrawUsage);
  const fadeAttr = new THREE.BufferAttribute(fade, 1).setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute('position', posAttr);
  geo.setAttribute('aCol', colAttr);
  geo.setAttribute('aSize', sizeAttr);
  geo.setAttribute('aFade', fadeAttr);
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0, 0), 5000);

  const uniforms = { uScale: { value: 500 } };
  const mat = makeMaterial(ctx, {
    vertexShader: VERT,
    fragmentShader: FRAG,
    uniforms,
    ...blendPresets(THREE).ADD,
  });

  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false;
  points.name = 'fx-particles';
  group.add(points);
  ctx.warm(points.clone());

  let head = 0;
  let clock = 0;
  const framePos = { px: 0, py: 0, pz: 0, tx: 0, tz: 0, nx: 0, nz: 0, yaw: 0, grade: 0 };
  const P = [0, 0, 0];

  function slot() {
    // round-robin: the oldest spark is recycled rather than dropping a new one
    const i = head;
    head = (head + 1) % MAX;
    return i;
  }

  function emit(x, y, z, o) {
    const i = slot();
    pos[i * 3] = x;
    pos[i * 3 + 1] = y;
    pos[i * 3 + 2] = z;
    vx[i] = o.vx || 0;
    vy[i] = o.vy || 0;
    vz[i] = o.vz || 0;
    life[i] = o.life || 0.6;
    total[i] = life[i];
    kind[i] = o.kind || 3;
    tx[i] = o.tx || 0;
    ty[i] = o.ty || 0;
    tz[i] = o.tz || 0;
    drag[i] = o.drag === undefined ? 2.0 : o.drag;
    base[i] = o.size || 0.16;
    swirl[i] = o.swirl || 0;
    const c = o.col || [1.0, 0.86, 0.55];
    // a little variation so a burst does not look printed
    const k = 0.8 + 0.4 * Math.random();
    col[i * 3] = c[0] * k;
    col[i * 3 + 1] = c[1] * k;
    col[i * 3 + 2] = c[2] * k;
  }

  /** World position of a gameplay entity (its stretch knows where it is). */
  function place(e, out, lift) {
    if (!e || !e.seg || !e.seg.frame) return false;
    e.seg.frame(e.s, e.x || 0, framePos);
    out[0] = framePos.px;
    out[1] = framePos.py + (lift === undefined ? 0.65 : lift);
    out[2] = framePos.pz;
    return true;
  }

  function runnerPose(out) {
    const r = ctx.game.runner;
    if (!r || !r.seg) return false;
    r.seg.frame(r.s, r.x, framePos);
    out[0] = framePos.px;
    out[1] = framePos.py + (r.y || 0);
    out[2] = framePos.pz;
    return true;
  }
  const RP = [0, 0, 0];

  // ------------------------------------------------------------------ emitters
  function sparkCollect(e) {
    if (!place(e, P, 0.55) || !runnerPose(RP)) return;
    for (let k = 0; k < 5; k++) {
      emit(P[0] + (Math.random() - 0.5) * 0.18, P[1] + (Math.random() - 0.5) * 0.18, P[2] + (Math.random() - 0.5) * 0.18, {
        kind: 1,
        life: 0.42 + Math.random() * 0.16,
        vx: (Math.random() - 0.5) * 1.2,
        vy: 0.8 + Math.random() * 0.6,
        vz: (Math.random() - 0.5) * 1.2,
        tx: RP[0] + 0.2,
        ty: RP[1] + 0.92,
        tz: RP[2],
        size: 0.13 + Math.random() * 0.05,
        col: [1.0, 0.9, 0.62],
        drag: 1.2,
      });
    }
  }

  function streamToLantern(e) {
    if (!place(e, P, 1.1) || !runnerPose(RP)) return;
    for (let k = 0; k < 14; k++) {
      emit(RP[0] + (Math.random() - 0.5) * 0.3, RP[1] + 0.95 + Math.random() * 0.3, RP[2] + (Math.random() - 0.5) * 0.3, {
        kind: 1,
        life: 0.55 + (k / 14) * 0.4,
        vx: (Math.random() - 0.5) * 1.6,
        vy: 1.4 + Math.random() * 1.2,
        vz: (Math.random() - 0.5) * 1.6,
        tx: P[0],
        ty: P[1],
        tz: P[2],
        size: 0.16 + Math.random() * 0.06,
        col: [1.0, 0.68, 0.3],
        drag: 0.9,
      });
    }
  }

  function bloom(x, y, z, n, c, speed, size) {
    for (let k = 0; k < n; k++) {
      const a = Math.random() * Math.PI * 2;
      const u = Math.random() * 2 - 1;
      const r = Math.sqrt(1 - u * u);
      const s = speed * (0.5 + Math.random() * 0.9);
      emit(x, y, z, {
        kind: 3,
        life: 0.35 + Math.random() * 0.5,
        vx: Math.cos(a) * r * s,
        vy: Math.abs(u) * s * 0.9 + 0.4,
        vz: Math.sin(a) * r * s,
        size: (size || 0.12) * (0.7 + Math.random() * 0.8),
        col: c,
        drag: 2.4,
      });
    }
  }

  function dust(x, y, z, n, spread) {
    for (let k = 0; k < n; k++) {
      emit(x + (Math.random() - 0.5) * spread, y + Math.random() * 0.12, z + (Math.random() - 0.5) * spread, {
        kind: 2,
        life: 0.45 + Math.random() * 0.35,
        vx: (Math.random() - 0.5) * 1.6,
        vy: 0.5 + Math.random() * 0.7,
        vz: (Math.random() - 0.5) * 1.6,
        size: 0.1 + Math.random() * 0.12,
        col: [0.62, 0.54, 0.4],
        drag: 3.4,
      });
    }
  }

  return {
    name: 'fx',

    onEvent(type, p) {
      const r = ctx.game.runner;
      if (!r) return;

      if (type === 'collect' && p) sparkCollect(p);
      else if (type === 'lanternLit' && p) {
        streamToLantern(p);
        if (place(p, P, 1.2)) bloom(P[0], P[1], P[2], 12, [1.0, 0.72, 0.36], 1.5, 0.13);
      } else if (type === 'lanternDim' && p) {
        if (place(p, P, 1.2)) bloom(P[0], P[1], P[2], 4, [0.55, 0.45, 0.3], 0.5, 0.08);
      } else if (type === 'stumble') {
        if (runnerPose(RP)) dust(RP[0], RP[1], RP[2], 10, 0.7);
        if (p && p.e && place(p.e, P, 0.2)) bloom(P[0], P[1], P[2], 6, [0.9, 0.82, 0.6], 1.0, 0.1);
      } else if (type === 'crash') {
        if (runnerPose(RP)) dust(RP[0], RP[1], RP[2], 16, 1.0);
      } else if (type === 'hatBack') {
        if (!runnerPose(RP)) return;
        for (let k = 0; k < 7; k++)
          emit(RP[0] + (Math.random() - 0.5) * 0.6, RP[1] + 1.6 + Math.random() * 0.5, RP[2] + (Math.random() - 0.5) * 0.6, {
            kind: 3,
            life: 0.7 + Math.random() * 0.4,
            vx: (Math.random() - 0.5) * 1.2,
            vy: -0.4 - Math.random() * 0.5,
            vz: (Math.random() - 0.5) * 1.2,
            size: 0.09,
            col: [1.0, 0.95, 0.85],
            drag: 1.6,
          });
      } else if (type === 'power' && p) {
        if (!runnerPose(RP)) return;
        if (p.power === 'glide') bloom(RP[0], RP[1] + 1.8, RP[2], 18, [1.0, 0.98, 0.92], 0.9, 0.1);
        else if (p.power === 'shield') bloom(RP[0], RP[1] + 1.0, RP[2], 8, [1.0, 0.5, 0.3], 0.6, 0.1);
        else if (p.power === 'magnet') bloom(RP[0], RP[1] + 1.0, RP[2], 10, [1.0, 0.9, 0.5], 1.1, 0.1);
      } else if (type === 'powerEnd' && p && p.broken) {
        if (runnerPose(RP)) bloom(RP[0], RP[1] + 1.0, RP[2], 16, [1.0, 0.55, 0.3], 2.2, 0.12);
      } else if (type === 'land' && p && p.air > 0.35) {
        if (runnerPose(RP)) dust(RP[0], RP[1], RP[2], 5, 0.4);
      }
    },

    frame(dt, info) {
      clock += dt;
      const pose = info.pose;
      const runner = info.runner;
      const night = field.uniforms.uNight.value;
      // screen pixels per world metre at 1 m (Points size is in pixels)
      const fov = (ctx.camera.fov * Math.PI) / 180;
      uniforms.uScale.value = engine.height / (2 * Math.tan(fov * 0.5));

      // fireflies: a slow, sparse swarm around him once the light is low
      if (night > 0.25 && dt > 0) {
        const rate = 6.0 * night * dt;
        if (Math.random() < rate) {
          const a = Math.random() * Math.PI * 2;
          const rad = 2.5 + Math.random() * 6.5;
          emit(pose.px + Math.cos(a) * rad, pose.py + 0.5 + Math.random() * 2.6, pose.pz + Math.sin(a) * rad, {
            kind: 4,
            life: 3.5 + Math.random() * 4,
            vx: (Math.random() - 0.5) * 0.35,
            vy: (Math.random() - 0.5) * 0.22,
            vz: (Math.random() - 0.5) * 0.35,
            size: 0.1,
            col: [0.95, 1.0, 0.55],
            drag: 0.5,
            swirl: Math.random() * 6.28,
          });
        }
      }

      const running = runner && (runner.speed || 0) > 1;
      for (let i = 0; i < MAX; i++) {
        if (life[i] <= 0) {
          siz[i] = 0;
          fade[i] = 0;
          continue;
        }
        life[i] -= dt;
        const k = i * 3;
        const t = Math.max(0, life[i] / total[i]);
        const kindI = kind[i];

        if (kindI === 1) {
          // seek: pulled to its target, decelerating as it arrives
          const dx = tx[i] - pos[k];
          const dy = ty[i] - pos[k + 1];
          const dz = tz[i] - pos[k + 2];
          const d = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1e-4;
          const pull = 26 / (0.4 + d);
          vx[i] += (dx / d) * pull * dt;
          vy[i] += (dy / d) * pull * dt;
          vz[i] += (dz / d) * pull * dt;
        } else if (kindI === 4) {
          // firefly: a slow wander, brighter and dimmer
          swirl[i] += dt * (1.1 + 0.4 * Math.sin(clock * 0.7 + i));
          vx[i] += Math.cos(swirl[i]) * dt * 0.55;
          vz[i] += Math.sin(swirl[i]) * dt * 0.55;
          vy[i] += Math.sin(clock * 1.3 + i * 2.1) * dt * 0.25;
        } else if (kindI === 2) {
          vy[i] -= 2.2 * dt * t; // dust settles as it fades
        } else {
          vy[i] -= 1.1 * dt; // sparks and seeds fall a little
        }

        const dr = 1 - Math.min(0.95, drag[i] * dt);
        vx[i] *= dr;
        vy[i] *= dr;
        vz[i] *= dr;
        pos[k] += vx[i] * dt;
        pos[k + 1] += vy[i] * dt;
        pos[k + 2] += vz[i] * dt;

        // size and fade: bloom in fast, fade out
        const grow = Math.min(1, (1 - t) * 6);
        siz[i] = base[i] * grow;
        let f = Math.min(1, t * 2.2);
        if (kindI === 4) f *= 0.55 + 0.45 * Math.sin(clock * 2.6 + i * 1.7);
        fade[i] = f;

        if (life[i] <= 0) {
          siz[i] = 0;
          fade[i] = 0;
        }
      }

      // a boot-fall of dust now and then on a long run (cheap, and it sells the speed)
      if (running && Math.random() < dt * 3.2) dust(pose.px, pose.py + 0.05, pose.pz + 0.25, 1, 0.25);

      posAttr.needsUpdate = true;
      colAttr.needsUpdate = true;
      sizeAttr.needsUpdate = true;
      fadeAttr.needsUpdate = true;
    },
  };
}
