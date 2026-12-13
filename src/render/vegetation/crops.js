// The wheat: a standing crop in the fields of the wheat country, planted the way the grass is (tiles.js) — a moving
// window of tiles, each one instanced draw of a shared stalk template, the tile's land packed into a uniform array.
// A stalk stands only where the field's crop mask is (fields.js), and only inside it; the ground under it is the
// shade between the stems, and far off, past the last band, the ground's own paint becomes the gold of the ears.
//
//   A ears    — near: a stem and a leaf-shaped ear that nods
//   B stems   — the middle distance, wider and fewer
//   C haze    — far, two stalks to an instance, as wide as a pixel floor allows

import { makeMaterial, GLSL_SLOPE } from '../materials.js';
import { TileBand, glslTileLand } from './tiles.js';
import { GLSL_DABS, getPaint } from './paint.js';
import { GLSL_TREE_SHADE, BLADE_FRAG, bladeGeometry } from './grass.js';

export const CROP_BANDS = {
  A: { size: 8, gstep: 2, exact: true, rows: 6, sub: 1, fadeIn: null, fadeOut: [12, 18], density: 18, width: 0.05, height: 1.05 },
  B: { size: 16, gstep: 2, exact: true, rows: 5, sub: 1, fadeIn: [12, 18], fadeOut: [36, 48], density: 7, width: 0.09, height: 1.05 },
  C: { size: 32, gstep: 4, exact: false, rows: 4, sub: 2, fadeIn: [36, 48], fadeOut: [72, 92], density: 2.6, width: 0.17, height: 1.05 },
};

const TIERS = {
  high: { A: 1, B: 1, C: 1 },
  medium: { A: 0.6, B: 0.55, C: 0.6 },
  low: { A: 0.3, B: 0.35, C: 0 },
};

function stalkVert(band) {
  return /* glsl */ `
attribute vec4 aBlade;   // template x, z in the unit square; rank; r.x (width)
attribute vec4 aRand;    // growth threshold; r.z (height); r.w (yaw / phase)
uniform vec4 uFade;      // in from, in to (x < 0: none), out from, out to — metres from the camera
uniform vec4 uBand;      // density share, base width (m), base height (m), ear (0..1 of the stalk)
uniform float uPxAngle;  // 2 tan(vfov / 2) / screen height in pixels
uniform float uRows;
varying vec3 vWorld;
varying vec3 vCol;
varying vec4 vMisc;      // shade (sun reaching it), up (0 root .. 1 tip), backlight, -
${glslTileLand(band.size, band.gstep, band.exact)}
${GLSL_DABS}
${GLSL_SLOPE}
void main() {
  float side = position.x;
  float t = position.y;
  float sub = position.z;
  vec2 lp = tilePoint(aBlade.xy);
  vec4 r = fract(vec4(aBlade.w, aRand.y, aRand.z, aRand.w) + uTileSeed.z * vec4(1.0, 3.0, 7.0, 11.0) + sub * vec4(0.37, 0.61, 0.13, 0.71));
  vec2 xz = uTile.xy + lp * uTile.z + (sub > 0.5 ? (r.xy - 0.5) * 0.5 : vec2(0.0));
  vec2 p = xz - uWorldShift;
  float dist = distance(xz, uCamPos.xz);
  float keep = (uFade.y <= 0.0 ? 1.0 : smoothstep(uFade.x, uFade.y, dist)) * (1.0 - smoothstep(uFade.z, uFade.w, dist));
  float live = smoothstep(0.0, 0.18, keep - aBlade.z / uBand.x * 0.82);
  tileLand(xz - uTile.xy);
  // only in the field, and only where the sward would stand (the road and its verges are bare of crop)
  float field = smoothstep(0.3, 0.62, tCrop + (r.x - 0.5) * 0.16) * smoothstep(0.0, 0.22, tGrowth - aRand.x * 0.5);
  live *= field;
  if (live <= 0.0) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    return;
  }
  vec4 cl = hash42(floor((p + (r.zw - 0.5) * 0.6) / 0.9));
  float patchT = dabPatch(p);
  float h = uBand.z * mix(0.86, 1.12, r.y) * mix(0.5, 1.0, field) * mix(0.7, 1.0, live) * (0.94 + 0.12 * cl.r);
  float gy = tH;
  vec3 base = vec3(xz.x, gy, xz.y);

  // a stalk stands nearly upright, leans with the gusts and nods at the ear
  float yaw = (cl.b * 0.5 + r.z * 0.5) * TAU;
  vec2 L = vec2(cos(yaw), sin(yaw)) * mix(0.04, 0.26, r.w);
  float gust = gustAt(p);
  float U = uWind.z;
  L += uWind.xy * (U * mix(0.018, 0.08, gust));
  L += vec2(sin(uTime * 0.8 + r.x * 30.0), cos(uTime * 0.7 + r.y * 30.0)) * 0.02;
  float lean = length(L);
  vec2 dir = L / max(lean, 1e-4);
  lean = min(lean, 1.2);
  float theta0 = lean * 0.25;
  float A = lean - theta0;
  float phi = theta0 + A * t;
  float along = A > 1e-3 ? h * (cos(theta0) - cos(phi)) / A : h * t * sin(theta0);
  float rise = A > 1e-3 ? h * (sin(phi) - sin(theta0)) / A : h * t * cos(theta0);
  vec3 tangent = vec3(dir.x * sin(phi), cos(phi), dir.y * sin(phi));
  vec3 across = vec3(-dir.y, 0.0, dir.x);
  vec3 toCam = normalize(uCamPos - base);
  vec3 facing = cross(tangent, toCam);
  float fl = length(facing);
  if (fl > 1e-3) {
    facing /= fl;
    across = normalize(mix(across, facing * (dot(facing, across) < 0.0 ? -1.0 : 1.0), 0.72));
  }
  // the stem is thin, the ear a leaf-shaped head at the top
  float ear0 = 1.0 - uBand.w;
  float ear = smoothstep(ear0, ear0 + 0.06, t);
  float w = max(uBand.y * mix(0.8, 1.25, r.x), dist * uPxAngle * 1.2);
  w *= mix(0.32, 0.32 + 0.68 * sin(3.14159 * clamp((t - ear0) / uBand.w, 0.0, 1.0)), ear);
  w *= mix(0.5, 1.0, live);
  vec3 world = base + vec3(dir.x * along, rise, dir.y * along) + across * side * w * 0.5;
  vWorld = world;

  // straw-gold: the stem dark at the foot, the ear bright
  float dab = dabFine(p) * 0.5 + patchT;
  vec3 stem = mix(vec3(0.26, 0.24, 0.08), vec3(0.62, 0.5, 0.2), smoothstep(0.0, 0.75, t));
  vec3 head = mix(vec3(0.84, 0.64, 0.25), vec3(0.95, 0.78, 0.36), r.z);
  vec3 col = mix(stem, head, ear);
  col *= 0.92 + (cl.a - 0.5) * 0.16 + (dab - 0.5) * 0.22 + 0.1 * gust * min(U / 6.0, 1.0);
  vCol = col;
  // the sun reaches the ears; the stems stand in each other's shade
  float among = mix(0.5, 1.0, smoothstep(0.15, 0.85, t));
  vec3 N = normalize(vec3(-tGradH.x, 1.0, -tGradH.y));
  float rel = slopeRel(N);
  float shade = cloudAt(xz, p) * among * slopeSun(rel) * treeShadeAt(xz);
  vec3 V = normalize(uCamPos - world);
  float through = pow(max(dot(-V, normalize(vec3(uSunDir.x, 0.0, uSunDir.z))), 0.0), 3.0) * (1.0 - smoothstep(0.12, 0.45, uSunDir.y));
  float up = clamp(rise / (uBand.z * 0.85), 0.0, 1.0);
  vMisc = vec4(shade, up, through * t * t * shade, 0.0);
  gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
}
`;
}

export function createCrops(ctx, shade) {
  const THREE = ctx.THREE;
  const paint = getPaint(ctx);
  const q = ctx.quality || { name: 'high', grass: 1 };
  const tier = TIERS[q.name] || TIERS.medium;
  const defines = paint.vtf ? {} : { NO_VTF: '' };
  const shared = {
    tStrokes: { value: paint.strokes },
    uPxAngle: { value: 0.001 },
  };
  const bands = [];
  if (q.grass > 0)
    for (const name of ['A', 'B', 'C']) {
      const cfg = CROP_BANDS[name];
      const mult = tier[name];
      if (!mult) continue;
      const want = cfg.density * cfg.size * cfg.size;
      const { geo, count, cells } = bladeGeometry(THREE, cfg, want, 2027 + name.charCodeAt(0) * 17);
      const mat = makeMaterial(ctx, {
        vertexShader: '#define IN_VERTEX\n' + GLSL_TREE_SHADE + stalkVert(cfg),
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
          uBand: { value: new THREE.Vector4(1, cfg.width, cfg.height, name === 'C' ? 0.5 : 0.34) },
          uRows: { value: cfg.rows },
        },
      });
      const band = new TileBand(ctx, {
        name: 'wheat ' + name,
        size: cfg.size,
        gstep: cfg.gstep,
        fadeIn: cfg.fadeIn,
        fadeOut: cfg.fadeOut,
        geometry: geo,
        material: mat,
        count,
        cells,
        reach: 1.3,
        salt: 7 + name.charCodeAt(0),
        keep: (t) => t.cmax > 0.05,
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

  const frustum = new THREE.Frustum();
  const pv = new THREE.Matrix4();
  const camXZ = { x: 0, z: 0 };
  const stats = { draws: 0, stalks: 0, ms: 0 };

  return {
    name: 'crops',
    bands,
    stats,
    frame() {
      const t0 = ctx.platform && ctx.platform.now ? ctx.platform.now() : 0;
      const cam = ctx.camera;
      const hpx = Math.max(1, ctx.engine.height || 720);
      shared.uPxAngle.value = (2 * Math.tan(((cam.fov || 52) * Math.PI) / 360)) / hpx;
      cam.updateMatrixWorld();
      pv.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
      frustum.setFromProjectionMatrix(pv);
      camXZ.x = cam.position.x;
      camXZ.z = cam.position.z;
      let draws = 0;
      let stalks = 0;
      for (const b of bands) {
        b.material.uniforms.uBand.value.x = b.mult;
        b.update(camXZ, frustum, b.mult);
        draws += b.stats.draws;
        stalks += b.stats.instances * b.sub;
      }
      stats.draws = draws;
      stats.stalks = stalks;
      if (t0) stats.ms = ctx.platform.now() - t0;
    },
    reset() {
      for (const b of bands) b.clear();
    },
  };
}
