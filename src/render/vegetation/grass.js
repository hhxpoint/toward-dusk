// Grass: healing's blades (src/lib/blades.js, after healing / painted-valley (Patch, MIT)) re-planted for a runner.
// Three bands by distance from the chase camera (vegetation-ground.md §14.3):
//   A strokes  — near, long single blades with rows enough to bend like a whip
//   B sward    — the middle distance, wider blades, fewer rows
//   C tufts    — far, two blades to an instance, widest, flower-tipped; beyond them only the ground's paint
// Each blade: rest lean + wind (gust field + flutter + idle sway) integrated as an arc of constant length, a taper
// to a point, 68 % turned to the camera; healing's tone formula (dabs shared with the ground, rare strokes, gust
// sheen, the foreground a tone deeper) picks one of three greens. Rim blades at the road's edge are short and lean
// away from the lanes; the hero (and his wake) pushes them aside; dry land turns them to straw; a low sun behind
// them lights their tips. A pixel-width floor keeps them from shimmering without MSAA.

import { makeMaterial } from '../materials.js';
import { GLSL_SLOPE } from '../materials.js';
import { TileBand, glslTileLand } from './tiles.js';
import { GLSL_DABS, getPaint, mulberry } from './paint.js';

export const BANDS = {
  A: { size: 8, gstep: 2, exact: true, rows: 5, sub: 1, fadeIn: null, fadeOut: [12, 18], density: 100, width: 0.036, tops: 0 },
  B: { size: 16, gstep: 2, exact: true, rows: 4, sub: 1, fadeIn: [12, 18], fadeOut: [38, 50], density: 28, width: 0.075, tops: 0.08 },
  C: { size: 32, gstep: 4, exact: false, rows: 3, sub: 2, fadeIn: [38, 50], fadeOut: [75, 95], density: 3.2, width: 0.15, tops: 0.4 },
};

// per tier: density multipliers per band, and which bands exist
const TIERS = {
  high: { A: 1, B: 1, C: 1 },
  medium: { A: 0.5, B: 0.48, C: 0.9 },
  low: { A: 0.26, B: 0.3, C: 0 },
};

export const GLSL_PUSH = /* glsl */ `
uniform vec4 uPush[4]; // xyz, radius (w <= 0: none)
vec2 pushAt(vec2 xz, float gy, float h) {
  vec2 L = vec2(0.0);
  for (int i = 0; i < 4; i++) {
    vec4 p = uPush[i];
    if (p.w <= 0.0) continue;
    vec2 d = xz - p.xz;
    float dd = length(d);
    float k = (1.0 - smoothstep(p.w * 0.7, p.w * 1.9, dd)) * (1.0 - smoothstep(gy + h * 0.5, gy + h + 0.12, p.y - p.w));
    L += d / max(dd, 1e-3) * k * 0.95;
  }
  return L;
}
`;

function bladeVert(band) {
  return /* glsl */ `
attribute vec4 aBlade;   // template x, z in the unit square; rank; r.x (width)
attribute vec4 aRand;    // growth threshold; r.z (height); r.w (yaw / phase); q.z (lean, rare strokes)
uniform vec4 uFade;      // in from, in to (x < 0: none), out from, out to — metres from the camera
uniform vec4 uBand;      // density share, base width (m), base height (m), tops
uniform float uPxAngle;  // 2 tan(vfov / 2) / screen height in pixels
uniform float uRows;
varying vec3 vWorld;
varying vec3 vCol;
varying vec4 vMisc;      // shade (sun reaching it), up (0 root .. 1 tip), backlight, crop
${glslTileLand(band.size, band.gstep, band.exact)}
${GLSL_DABS}
${GLSL_SLOPE}
${GLSL_PUSH}
float stalkRow(float t) {
  // most of a seed stalk's rows sit in its head
  float k = t;
  if (uRows > 4.5) k = t < 0.125 ? 0.0 : t < 0.375 ? 0.62 : t < 0.625 ? 0.8 : t < 0.875 ? 0.9 : 1.0;
  return k;
}
void main() {
  float side = position.x;
  float t = position.y;
  float sub = position.z;
  vec2 lp = tilePoint(aBlade.xy);
  // the second blade of a far tuft stands a hand's width off
  vec4 r = fract(vec4(aBlade.w, aRand.y, aRand.z, aRand.w) + uTileSeed.z * vec4(1.0, 3.0, 7.0, 11.0) + sub * vec4(0.37, 0.61, 0.13, 0.71));
  vec2 xz = uTile.xy + lp * uTile.z + (sub > 0.5 ? (r.xy - 0.5) * 0.32 : vec2(0.0));
  vec2 p = xz - uWorldShift;
  float dist = distance(xz, uCamPos.xz);
  float keep = (uFade.y <= 0.0 ? 1.0 : smoothstep(uFade.x, uFade.y, dist)) * (1.0 - smoothstep(uFade.z, uFade.w, dist));
  float live = smoothstep(0.0, 0.18, keep - aBlade.z / uBand.x * 0.82);
  tileLand(xz - uTile.xy);
  float growth = tGrowth;
  float qg = fract(aRand.x + uTileSeed.z * 5.0);
  live *= smoothstep(0.0, 0.22, growth - qg * 0.78);
  // in a wheat field the crop stands instead (crops.js): only a few blades at its foot
  live *= 1.0 - smoothstep(0.35, 0.8, tCrop) * step(0.12, r.y);
  if (live <= 0.0) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    return;
  }
  float tops = uBand.w;
  // clumps: one random per 0.44 m cell, the edge broken blade by blade
  vec4 cl = hash42(floor((p + (r.zw - 0.5) * 0.34) / 0.44));
  float dry = smoothstep(0.3, 0.7, tDry + (r.w - 0.5) * 0.5 + (cl.g - 0.5) * 0.26);
  bool stalk = uRows > 4.5 && fract(r.w * 7.13) < 0.008 + 0.03 * tDry;
  float patchT = dabPatch(p);
  float h = uBand.z * mix(0.5, 1.0, cl.r) * mix(0.7, 1.22, r.y) * mix(0.7, 1.0, growth) * (1.0 + 0.7 * tWet) * mix(0.55, 1.0, live);
  if (stalk) h *= 1.5;
  h *= mix(1.32, 0.78, clamp(0.5 + patchT * 1.5, 0.0, 1.0));
  h *= 1.0 + 0.3 * tops;
  // (runner) the rim of the road: short grass that never stands in a lane
  h *= mix(0.4, 1.0, smoothstep(0.15, 0.75, growth));
  float gy = tH;
  vec3 base = vec3(xz.x, gy, xz.y);

  // which way it leans, and how far
  float yaw = (cl.b * 0.45 + r.z * 0.55) * TAU;
  vec2 L = vec2(cos(yaw), sin(yaw)) * mix(0.22, 0.85, r.w) * (stalk ? 0.3 : 1.0);
  float gust = gustAt(p);
  float U = uWind.z;
  float flutter = sin(r.z * 40.0 + uTime * (5.0 + 4.0 * r.y)) * (0.028 + 0.013 * U);
  L += uWind.xy * (U * mix(0.028, 0.105, gust) + flutter * 0.6) + vec2(-uWind.y, uWind.x) * flutter * 0.5;
  L += vec2(sin(uTime * 0.7 + r.x * 30.0), cos(uTime * 0.6 + r.y * 30.0)) * 0.03;
  // (runner) rim blades lean out, away from the lanes (growth rises away from the road)
  float gl = length(tGradG);
  L += (gl > 1e-4 ? tGradG / gl : vec2(0.0)) * (1.0 - smoothstep(0.3, 0.95, growth)) * 0.75;
  L += pushAt(xz, gy, h);
  float lean = length(L);
  vec2 dir = L / max(lean, 1e-4);
  lean = min(lean, 1.5);
  float theta0 = lean * 0.25;
  float A = lean - theta0;
  float s = stalk ? stalkRow(t) : t;
  float phi = theta0 + A * s;
  float along = A > 1e-3 ? h * (cos(theta0) - cos(phi)) / A : h * s * sin(theta0);
  float rise = A > 1e-3 ? h * (sin(phi) - sin(theta0)) / A : h * s * cos(theta0);
  vec3 tangent = vec3(dir.x * sin(phi), cos(phi), dir.y * sin(phi));
  vec3 across = vec3(-dir.y, 0.0, dir.x);
  vec3 toCam = normalize(uCamPos - base);
  vec3 facing = cross(tangent, toCam);
  float fl = length(facing);
  if (fl > 1e-3) {
    facing /= fl;
    across = normalize(mix(across, facing * (dot(facing, across) < 0.0 ? -1.0 : 1.0), 0.68));
  }
  // width: never thinner than ~1.2 px, so blades don't shimmer without MSAA
  float w = max(uBand.y * mix(0.72, 1.3, r.x), dist * uPxAngle * 1.2);
  if (stalk) w *= s < 0.6 ? 0.3 : 0.3 + 0.6 * sin(3.14159 * (s - 0.6) / 0.4);
  else w *= min(1.0, (1.0 - s) * 3.2) * (0.72 + 0.28 * (1.0 - s));
  w *= mix(0.5, 1.0, live);
  vec3 world = base + vec3(dir.x * along, rise, dir.y * along) + across * side * w * 0.5;
  vWorld = world;

  float up = clamp(rise / (uBand.z * 0.85), 0.0, 1.0);
  float sc = mix(s, 1.0, tops);
  up = max(up, tops * 1.2);
  vec3 N = normalize(vec3(-tGradH.x, 1.0, -tGradH.y));
  float rel = slopeRel(N);
  float dab = dabFine(p) * 0.5 + patchT;
  float tone = 0.58 + dab * 0.7 + (cl.a - 0.5) * 0.08 + (sc - 0.6) * 0.1 + 0.1 * gust * min(U / 6.0, 1.0);
  float qz = fract(r.w * 13.7);
  tone += qz < 0.045 ? -0.26 : qz > 0.965 ? 0.18 : 0.0;
  tone += (rel - 0.5) * 0.6;
  tone -= 0.2 * (1.0 - smoothstep(1.5, 9.0, dist));
  vec3 col = meadowGreen(tone) * mix(vec3(1.0), tintAt(p), 0.5);
  // where the sward thins (under the trees of the woods) it is also a shade deeper and cooler
  col *= mix(vec3(1.0), vec3(0.7, 0.8, 0.76), smoothstep(0.78, 0.46, growth));
  col = mix(col, vec3(0.44, 0.47, 0.17), dry * 0.45);
  // a straw-dry field: more of them turn
  col = mix(col, vec3(0.62, 0.52, 0.22) * (0.85 + 0.3 * cl.a), smoothstep(0.55, 0.9, tDry) * smoothstep(0.3, 0.8, s + r.w * 0.4) * 0.75);
  if (stalk) col = mix(col, mix(vec3(0.46, 0.52, 0.18), vec3(0.4, 0.46, 0.2), step(0.72, cl.g)), smoothstep(0.7, 0.8, s));
  // far off, a few tufts carry the colour of the flowers among them
  if (tops > 0.35 && fract(r.w * 31.7) < tFlowers * 0.12) col = mix(col, mix(vec3(0.82, 0.8, 0.72), vec3(0.85, 0.62, 0.05), step(0.5, cl.b)), smoothstep(0.4, 1.0, s));
  vCol = col;
  // a low sun lights the tall clumps and leaves the short ones behind them in shade
  float among = mix(mix(0.45, 1.0, smoothstep(0.15, 0.75, cl.r)), 1.0, clamp(uSunDir.y * 2.5, 0.0, 1.0));
  float shade = cloudAt(xz, p) * among * slopeSun(rel) * treeShadeAt(xz);
  // seen against a low sun, the tips glow
  vec3 V = normalize(uCamPos - world);
  float through = pow(max(dot(-V, normalize(vec3(uSunDir.x, 0.0, uSunDir.z))), 0.0), 3.0) * (1.0 - smoothstep(0.12, 0.45, uSunDir.y));
  vMisc = vec4(shade, up, through * s * s * shade, 0.0);
  gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
}
`;
}

export const BLADE_FRAG = /* glsl */ `
varying vec3 vWorld;
varying vec3 vCol;
varying vec4 vMisc;
void main() {
  vec3 c = vCol * meadowLight(vMisc.x) * mix(0.84, 1.0, vMisc.y);
  // backlit tips at golden hour
  c += vCol * vec3(1.1, 1.15, 0.45) * uSunColor * vMisc.z * 0.55;
  c += vCol * lampLight(vWorld) * 0.8;
  gl_FragColor = outColor(applyFog(c, vWorld), 1.0);
}
`;

/** The template: blade strips in the unit square, shuffled so a prefix is an even thinning. */
export function bladeGeometry(THREE, band, count, seed) {
  const random = mulberry(seed);
  const positions = [];
  const indices = [];
  for (let b = 0; b < band.sub; b++) {
    const first = positions.length / 3;
    for (let j = 0; j < band.rows; j++) {
      const t = j / (band.rows - 1);
      positions.push(-1, t, b, 1, t, b);
      if (j < band.rows - 1) {
        const a = first + j * 2;
        indices.push(a, a + 1, a + 3, a, a + 3, a + 2);
      }
    }
  }
  // jittered grid in the unit square, shuffled
  const n = Math.max(1, Math.round(Math.sqrt(count)));
  const total = n * n;
  const order = new Uint32Array(total);
  for (let i = 0; i < total; i++) order[i] = i;
  for (let i = total - 1; i > 0; i--) {
    const k = Math.floor(random() * (i + 1));
    const tmp = order[i];
    order[i] = order[k];
    order[k] = tmp;
  }
  const blade = new Float32Array(total * 4);
  const rand = new Float32Array(total * 4);
  for (let r = 0; r < total; r++) {
    const c = order[r];
    const ci = c % n;
    const cj = Math.floor(c / n);
    blade[r * 4] = (ci + random()) / n;
    blade[r * 4 + 1] = (cj + random()) / n;
    blade[r * 4 + 2] = (r + 0.5) / total;
    blade[r * 4 + 3] = random();
    rand[r * 4] = random();
    rand[r * 4 + 1] = random();
    rand[r * 4 + 2] = random();
    rand[r * 4 + 3] = random();
  }
  const geo = new THREE.InstancedBufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setIndex(indices);
  geo.setAttribute('aBlade', new THREE.InstancedBufferAttribute(blade, 4));
  geo.setAttribute('aRand', new THREE.InstancedBufferAttribute(rand, 4));
  geo.instanceCount = total;
  geo.userData.shared = true;
  return { geo, count: total, cells: n };
}

/** GLSL: tree shade on the land (set by shade.js; 1 = open). */
export const GLSL_TREE_SHADE = /* glsl */ `
uniform sampler2D tTreeShade;
uniform vec4 uShadeInfo; // 1 / extent, on (0/1), dapple strength, -
float treeShadeAt(vec2 xz) {
  if (uShadeInfo.y < 0.5) return 1.0;
#if defined(NO_VTF) && defined(IN_VERTEX)
  return 1.0;
#else
  float s = texture2D(tTreeShade, (xz - uWorldShift) * uShadeInfo.x).r;
  return 1.0 - s * 0.72;
#endif
}
`;

export function createGrass(ctx, shade) {
  const THREE = ctx.THREE;
  const paint = getPaint(ctx);
  const q = ctx.quality || { name: 'high', grass: 1 };
  const tier = TIERS[q.name] || TIERS.medium;
  const defines = paint.vtf ? {} : { NO_VTF: '' };
  const pushers = [];
  for (let i = 0; i < 4; i++) pushers.push(new THREE.Vector4(0, -999, 0, 0));
  const shared = {
    tStrokes: { value: paint.strokes },
    uPush: { value: pushers },
    uPxAngle: { value: 0.001 },
  };
  const bands = [];
  for (const name of ['A', 'B', 'C']) {
    const cfg = BANDS[name];
    const mult = tier[name];
    if (!mult || q.grass <= 0) continue;
    const want = cfg.density * cfg.size * cfg.size;
    const { geo, count, cells } = bladeGeometry(THREE, cfg, want, 1013 + name.charCodeAt(0) * 31);
    const mat = makeMaterial(ctx, {
      vertexShader: '#define IN_VERTEX\n' + GLSL_TREE_SHADE + bladeVert(cfg),
      fragmentShader: BLADE_FRAG,
      side: THREE.DoubleSide,
      defines,
      uniforms: {
        ...shared,
        ...shade.uniforms,
        uTile: { value: new THREE.Vector4() },
        uTileSeed: { value: new THREE.Vector4() },
        uGrid: { value: new Float32Array(Math.ceil(((cfg.size / cfg.gstep + 1) ** 2) / 2) * 4) },
        uFade: { value: new THREE.Vector4(cfg.fadeIn ? cfg.fadeIn[0] : -1, cfg.fadeIn ? cfg.fadeIn[1] : -1, cfg.fadeOut[0], cfg.fadeOut[1]) },
        uBand: { value: new THREE.Vector4(1, cfg.width, 0.5, cfg.tops) },
        uRows: { value: cfg.rows },
      },
    });
    const band = new TileBand(ctx, {
      name: 'grass ' + name,
      size: cfg.size,
      gstep: cfg.gstep,
      fadeIn: cfg.fadeIn,
      fadeOut: cfg.fadeOut,
      geometry: geo,
      material: mat,
      count,
      cells,
      reach: 0.9,
      salt: name.charCodeAt(0),
    });
    band.mult = mult;
    band.sub = cfg.sub;
    bands.push(band);
    // warm-up: one tiny instanced draw of this material
    const wg = new THREE.InstancedBufferGeometry();
    for (const k of ['position', 'aBlade', 'aRand']) wg.setAttribute(k, geo.getAttribute(k));
    wg.setIndex(geo.getIndex());
    wg.instanceCount = 1;
    ctx.warm(new THREE.Mesh(wg, mat));
  }

  // the hero's pushers: his feet, a short wake, a landing ring
  const wake = [];
  for (let i = 0; i < 24; i++) wake.push({ x: 0, y: -999, z: 0, t: 0 });
  let wakeI = 0;
  let wakeT = 0;
  let landT = 9;
  let time = 0;
  const frustum = new THREE.Frustum();
  const pv = new THREE.Matrix4();
  const camXZ = { x: 0, z: 0 };
  const stats = { draws: 0, blades: 0, ms: 0 };

  function pickWake(age) {
    // the wake sample closest to `age` seconds ago
    let best = null;
    let bd = 1e9;
    for (const w of wake) {
      const d = Math.abs(time - w.t - age);
      if (w.y > -900 && d < bd) {
        bd = d;
        best = w;
      }
    }
    return best;
  }

  return {
    name: 'grass',
    bands,
    stats,
    onEvent(type) {
      if (type === 'land') landT = 0;
      if (type === 'world') for (const w of wake) w.y = -999;
    },
    frame(dt, info) {
      const t0 = ctx.platform && ctx.platform.now ? ctx.platform.now() : 0;
      time += dt;
      landT += dt;
      const cam = ctx.camera;
      const pose = info && info.pose;
      const r = info && info.runner;
      // pushers
      if (pose) {
        wakeT += dt;
        if (wakeT > 0.05) {
          wakeT = 0;
          const w = wake[wakeI];
          wakeI = (wakeI + 1) % wake.length;
          w.x = pose.px;
          w.y = pose.py;
          w.z = pose.pz;
          w.t = time;
        }
        const sliding = r && r.sliding;
        pushers[0].set(pose.px, pose.py + (sliding ? 0.15 : 0.22), pose.pz, sliding ? 0.42 : 0.26);
        const w1 = pickWake(0.25);
        const w2 = pickWake(0.55);
        if (w1) pushers[1].set(w1.x, w1.y + 0.2, w1.z, 0.2);
        if (w2) pushers[2].set(w2.x, w2.y + 0.2, w2.z, 0.14);
        // landing: a ring that spreads and settles
        const lk = landT < 0.6 ? 1 - landT / 0.6 : 0;
        pushers[3].set(pose.px, pose.py + 0.1, pose.pz, 0.55 * lk);
      }
      // pixel angle for the width floor
      const hpx = Math.max(1, ctx.engine.height || 720);
      shared.uPxAngle.value = (2 * Math.tan(((cam.fov || 52) * Math.PI) / 360)) / hpx;
      cam.updateMatrixWorld();
      pv.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
      frustum.setFromProjectionMatrix(pv);
      camXZ.x = cam.position.x;
      camXZ.z = cam.position.z;
      let draws = 0;
      let blades = 0;
      for (const b of bands) {
        b.material.uniforms.uBand.value.x = b.mult;
        b.update(camXZ, frustum, b.mult);
        draws += b.stats.draws;
        blades += b.stats.instances * b.sub;
      }
      stats.draws = draws;
      stats.blades = blades;
      if (t0) stats.ms = ctx.platform.now() - t0;
    },
    reset() {
      for (const b of bands) b.clear();
    },
  };
}
