// The land under everything: one mesh per 128 m chunk, heights and paint masks from the terrain function, painted in
// healing's meadow palette (vegetation-ground.md §7, after healing / painted-valley (Patch, MIT)): three greens by
// tone, chosen by the SAME brush dabs the blades take their tone from (so the hand-off from blades to paint cannot
// be seen), warm/cool tint patches, a blue shade, soft cloud shadows, the trees' painted shade, the hero's shadow.
// Far off it is a meadow as a painter lays one in: slow tone fields, soft patches, dashes, long strokes along the lie
// of the land and fwidth-gated dabs (desktop). By place: a forest floor of leaf litter and moss in the woods, golden
// stubble ground in the wheat, stones breaking through on the ridge.
//
// It leaves the chunk's height/paint grid on the chunk for the grass, trees and props to read without sampling the
// terrain again, plus (for the plants) the share of each place at every point and the wheat-crop mask.

import { makeMaterial, GLSL_SLOPE, GLSL_DIRT, blendPresets } from '../materials.js';
import { makeSample } from './terrain.js';
import { CHUNK } from './stream.js';
import { CFG } from '../../core/config.js';
import { ZONE_IDS } from '../../core/zones.js';
import { GLSL_DABS, getPaint } from '../vegetation/paint.js';
import { getShade } from '../vegetation/shade.js';
import { fieldAt } from '../vegetation/fields.js';

const STEP = 2; // metres between ground vertices
const N = CHUNK / STEP; // cells per side
const ZSTEP = 8; // metres between the place-share lattice points
const ZN = CHUNK / ZSTEP;
const NZ = ZONE_IDS.length;
const Z = Object.fromEntries(ZONE_IDS.map((id, i) => [id, i]));
const REACH = 170;
const W0 = 1 / Math.pow(REACH, 3);
const HALF = CFG.pathHalf;

const VERT = /* glsl */ `
attribute vec4 aPaint; // growth, flowers, dry, wet
attribute vec4 aZone;  // woods, wheat crop, village, ridge
varying vec3 vWorld;
varying vec3 vN;
varying vec4 vPaint;
varying vec4 vZone;
void main() {
  vec4 w = modelMatrix * vec4(position, 1.0);
  vWorld = w.xyz;
  vN = normalize(normal);
  vPaint = aPaint;
  vZone = aZone;
  gl_Position = projectionMatrix * viewMatrix * w;
}
`;

const FRAG = /* glsl */ `
${GLSL_SLOPE}
${GLSL_DIRT}
${GLSL_DABS}
uniform sampler2D tTreeShade;
uniform vec4 uShadeInfo;
uniform vec2 uBlades;   // how much near ground is darkened where blades stand on it; where the last blades end (m)
varying vec3 vWorld;
varying vec3 vN;
varying vec4 vPaint;
varying vec4 vZone;

float treeShade(vec2 p) {
  if (uShadeInfo.y < 0.5) return 1.0;
  float s = texture2D(tTreeShade, p * uShadeInfo.x).r;
  // sun flecks through the leaves, drifting a little with the wind
  float fleck = smoothstep(0.6, 0.68, noiseAt(p / 6.0 + uWindScroll * 0.0004).g * 0.7 + noiseAt(p / 2.0 + 0.3).r * 0.3);
  s *= 1.0 - fleck * 0.75 * smoothstep(0.5, 0.9, s);
  return 1.0 - s * 0.72;
}

#ifdef FAR_PAINT
// cells: how far a point is from the edge of its cell, and two numbers that are the cell's own (healing's paintCells)
vec3 paintCells(vec2 x) {
  vec2 n = floor(x);
  vec2 f = x - n;
  float d1 = 8.0;
  float d2 = 8.0;
  vec2 id = n;
  for (int j = -1; j <= 1; j++) {
    for (int i = -1; i <= 1; i++) {
      vec2 c = vec2(float(i), float(j));
      vec2 r = c + hash42(n + c).xy - f;
      float d = dot(r, r);
      if (d < d1) { d2 = d1; d1 = d; id = n + c; }
      else if (d < d2) d2 = d;
    }
  }
  vec4 h = hash42(id + 0.37);
  return vec3(sqrt(d2) - sqrt(d1), h.z, h.w);
}
// long thin strokes following the lie of the land, a constant few pixels thick (healing's landStrokes)
vec3 landStrokes(vec3 g, vec2 p, float dist, float x, float w) {
  float far = smoothstep(70.0, 170.0, dist);
  float line = 1.0 - smoothstep(1.5, 3.2, abs(fract(x) - 0.5) / max(w, 1e-5));
  float id = floor(x);
  float here = smoothstep(0.45, 0.53, noiseAt(p / 512.0 + id * 0.37).b);
  float k = line * here * far;
  return fract(id * 0.618) < 0.62 ? mix(g, vec3(0.5, 0.64, 0.22), k * 0.6) : g * mix(vec3(1.0), vec3(0.62, 0.8, 0.86), k);
}
// dabs laid in the world, kept to the sizes a brush makes on screen (a few to a few dozen pixels)
vec3 worldDabs(vec3 g, vec2 p, float dist) {
  float k = smoothstep(55.0, 120.0, dist);
  if (k <= 0.0) return g;
  float px = max(fwidth(p.x), fwidth(p.y));
  // coarse clumps of rough grass, gathered into masses
  vec2 qc = p / 4.0;
  float pc = px / 4.0;
  float coarse = k * (1.0 - smoothstep(0.3, 0.7, pc)) * smoothstep(0.016, 0.03, pc);
  if (coarse > 0.0) {
    vec3 t = paintCells(qc * vec2(1.0, 1.0));
    float mass = smoothstep(0.48, 0.56, noiseAt(p / 64.0 + 0.7).a);
    g *= mix(vec3(1.0), vec3(0.66, 0.84, 0.9), smoothstep(0.1, 0.2, t.x) * step(t.y, 0.34 * mass + 0.06) * coarse);
  }
  // fine dabs: a darker tuft, a fleck of sun, a few flowers
  vec2 qf = p / 1.25;
  float pf = px / 1.25;
  float fine = k * (1.0 - smoothstep(0.3, 0.7, pf)) * smoothstep(0.05, 0.09, pf);
  if (fine > 0.0) {
    vec3 c = paintCells(qf);
    float dab = smoothstep(0.1, 0.22, c.x) * fine;
    g *= mix(vec3(1.0), vec3(0.74, 0.86, 0.92), dab * step(0.8, c.y));
    g *= mix(vec3(1.0), vec3(1.24, 1.12, 0.84), dab * step(c.y, 0.15));
    g = mix(g, c.z > 0.985 ? vec3(0.88, 0.86, 0.78) : vec3(0.86, 0.8, 0.4), smoothstep(0.3, 0.42, c.x) * fine * step(0.965, c.z) * 0.6 * (0.3 + vPaint.y));
  }
  return g;
}
#endif

void main() {
  vec2 p = wxz(vWorld);
  float dist = distance(vWorld, uCamPos);
  vec3 N = normalize(vN);
  float rel = slopeRel(N);
  float woods = vZone.x;
  float crop = vZone.y;
  float village = vZone.z;
  float ridge = vZone.w;
  // the brush's tone, exactly as the blades take theirs (grass.js): dabs at 8, 32 and 128 m and the slope
  float patchT = dabPatch(p);
  float dab = dabFine(p) * 0.5 + patchT;
  float nearK = 1.0 - smoothstep(40.0, 110.0, dist);
  float tone = 0.58 + dab * 0.7 * mix(0.55, 1.0, nearK) + (rel - 0.5) * mix(0.6, 0.45, smoothstep(150.0, 400.0, dist));
  vec3 green = meadowGreen(tone) * mix(vec3(1.0), meadowTint(p), 0.5);
  float dry = smoothstep(0.3, 0.7, vPaint.z);
  green = mix(green, vec3(0.44, 0.47, 0.17), dry * 0.45);
  // a straw-dry land (the wheat country): the sward goes gold in streaks, as the blades do
  green = mix(green, vec3(0.6, 0.5, 0.22) * (0.9 + 0.2 * noiseAt(p / 16.0).g), smoothstep(0.55, 0.9, vPaint.z) * 0.55);
  // far off: one slow change of green, soft sunlit and deeper patches, and the far meadow lighter and yellower
  float farK = 1.0 - nearK;
  float slow = (noiseAt(p / 2048.0 + 0.2).a - 0.5) * 0.5 * farK;
  green *= (1.0 + slow * 0.5) * mix(vec3(0.9, 1.0, 1.1), vec3(1.1, 1.03, 0.84), clamp(0.5 + slow * 1.4, 0.0, 1.0));
  float v = noiseAt(p / 1024.0 + 0.2).b * 0.58 + noiseAt(p / 256.0 + 0.61).b * 0.42;
  green *= mix(vec3(1.0), vec3(1.22, 1.12, 0.78), smoothstep(0.5, 0.62, v) * farK * 0.4);
  green *= mix(vec3(1.0), vec3(0.78, 0.92, 1.06), (1.0 - smoothstep(0.36, 0.48, v)) * farK * 0.4);
  // darker tufts standing in the middle distance
  float tuft = noiseAt(p / 4.0).g * 0.6 + noiseAt(p / 1.0 + 0.2).r * 0.4;
  green *= mix(1.0, 0.8, smoothstep(0.52, 0.62, tuft) * smoothstep(9.0, 30.0, dist) * (1.0 - smoothstep(50.0, 130.0, dist)));
  green *= mix(vec3(1.0), vec3(1.12, 1.08, 0.92), farK);
  // flowers become dust of colour: one kind to an 8 m square near by, the colour of them all far off
  float drift = smoothstep(0.42, 0.7, noiseAt(p / 32.0).g);
  float away = smoothstep(30.0, 110.0, dist);
  float dust = vPaint.y * (0.16 + 0.84 * drift) * smoothstep(0.5, 0.62, mix(noiseAt(p / 0.5).a, 0.54, away) + 0.2 * drift);
  float kn = hash12(floor(p / 8.0) + 0.5) * 3.999;
  vec3 heads = kn < 1.0 ? vec3(0.8, 0.8, 0.74) : kn < 2.0 ? vec3(0.85, 0.62, 0.02) : kn < 3.0 ? vec3(0.86, 0.34, 0.55) : vec3(0.93, 0.88, 0.8);
  heads = mix(heads, vec3(0.88, 0.76, 0.7), smoothstep(60.0, 180.0, dist));
  green = mix(green, heads, dust * 0.5 * smoothstep(20.0, 34.0, dist) * (1.0 - smoothstep(90.0, 190.0, dist)));
#ifdef FAR_PAINT
  float sx = (vWorld.y + 7.0 * noiseAt(p / 256.0 + 0.4).g) / 5.5;
  green = landStrokes(green, p, dist, sx, fwidth(sx));
  float sy = (p.x * 0.6 + p.y * 0.8 + 70.0 * noiseAt(p / 512.0 + 0.7).a) / 32.0;
  green = landStrokes(green, p, dist, sy, fwidth(sy));
  green = worldDabs(green, p, dist);
#endif
  // the wheat country's ground between the stalks: straw-gold earth, the shade under the ears near by
  vec3 stubble = mix(vec3(0.5, 0.39, 0.16), vec3(0.62, 0.5, 0.22), noiseAt(p / 4.0).r) * (0.85 + 0.3 * noiseAt(p / 1.0 + 0.4).g);
  stubble *= mix(0.62, 1.0, smoothstep(10.0, 60.0, dist));
  green = mix(green, stubble, smoothstep(0.1, 0.6, crop));
  // far off, where the last stalks have thinned out, the field itself is the gold of the ears, rippling in the gusts
  float canopy = smoothstep(46.0, 86.0, dist) * smoothstep(0.35, 0.75, crop);
  vec3 gold = mix(vec3(0.8, 0.62, 0.24), vec3(0.92, 0.75, 0.33), noiseAt(p / 6.0).r) * (0.94 + 0.12 * gustAt(p) * min(uWind.z / 6.0, 1.0));
  green = mix(green, gold, canopy);
  // the forest floor: last year's leaves, moss in patches, darker under the canopy
  float leafN = noiseAt(p / 2.0 + 0.13).r * 0.6 + noiseAt(p / 0.5).g * 0.4;
  vec3 litter = mix(vec3(0.2, 0.12, 0.05), vec3(0.32, 0.2, 0.08), smoothstep(0.35, 0.65, leafN));
  litter = mix(litter, vec3(0.42, 0.26, 0.08), step(0.72, leafN) * 0.6);
  vec3 moss = meadowGreen(0.42 + dab * 0.6) * vec3(0.9, 1.0, 0.85);
  vec3 floorC = mix(litter, moss, smoothstep(0.45, 0.6, noiseAt(p / 16.0 + 0.5).b + dab * 0.4));
  green = mix(green, floorC, smoothstep(0.25, 0.75, woods) * mix(0.92, 0.6, farK));
  // the ridge: grey stones breaking through the short turf
  float stone = smoothstep(0.62, 0.66, noiseAt(p / 8.0 + 0.71).b + noiseAt(p / 2.0).r * 0.25) * ridge;
  green = mix(green, vec3(0.42, 0.41, 0.38) * (0.85 + 0.3 * noiseAt(p / 1.0).g), stone * 0.85);
  // the escarpment under the ridge road: where the land falls away steeply the turf gives way to bare rock in beds,
  // with grass still clinging to the ledges
  float cliff = smoothstep(0.9, 0.68, N.y);
  if (cliff > 0.0) {
    float bed = noiseAt(vec2(vWorld.y * 0.55 + noiseAt(p / 24.0).r * 1.4, 0.37)).g;
    vec3 rock = mix(vec3(0.3, 0.29, 0.3), vec3(0.5, 0.45, 0.39), bed);
    rock *= 0.8 + 0.34 * noiseAt(p / 2.0 + vWorld.y * 0.3).r;
    float ledge = smoothstep(0.55, 0.75, noiseAt(p / 6.0 + 0.3).b) * (1.0 - smoothstep(0.8, 0.62, N.y));
    green = mix(green, rock, cliff * (1.0 - ledge * 0.55));
  }
  // the village: shorter, tended grass, a touch lighter
  green *= mix(vec3(1.0), vec3(1.05, 1.06, 0.96), village * 0.6);
  // under the blades, near the eye, the ground is the shade between them
  float under = uBlades.x * (1.0 - smoothstep(8.0, uBlades.y, dist)) * smoothstep(0.3, 0.8, vPaint.x) * (1.0 - smoothstep(0.3, 0.8, crop));
  green *= mix(1.0, 0.78, under);

  vec3 dirt = dirtPaint(p);
  // the dark litter where grass thins at a path's rim
  float g = vPaint.x;
  vec3 rimLitter = mix(vec3(0.026, 0.085, 0.03), vec3(0.018, 0.06, 0.034), noiseAt(p / 2.0).r) * (0.7 + 0.6 * noiseAt(p / 4.0 + 0.5).g);
  vec3 rim = mix(dirt, rimLitter * 3.2, smoothstep(0.05, 0.4, g) * (1.0 - smoothstep(0.4, 0.8, g)) * 0.55);
  float wet = vPaint.w;
  dirt = mix(rim, dirt * vec3(0.62, 0.6, 0.66), wet * 0.6);
  green = mix(green, green * vec3(0.78, 0.86, 0.9), wet * 0.4);
  float shade = cloudAt(vWorld.xz, p) * slopeSun(rel) * treeShade(p);
  float isGreen = max(smoothstep(0.08, 0.4, g), cliff);
  vec3 col = mix(dirt * dirtLight(shade), green * meadowLight(shade), isGreen);
  col += mix(dirt, green, isGreen) * lampLight(vWorld);
  col = applyFog(col, vWorld);
  float id = mix(1.0, 0.4, smoothstep(140.0, 200.0, dist));
  gl_FragColor = outColor(col, id);
}
`;

// The valley mist under the ridge road: one soft sheet per chunk, lying below the crest. It only shows where the
// land has dropped under it, thins out toward the rock so the cliff still reads, and breaks into wisps over the
// valley floor.
const MIST_VERT = /* glsl */ `
attribute vec2 aMist; // depth of the land under the sheet (m), the ridge's share here
varying vec3 vWorld;
varying vec2 vMist;
void main() {
  vec4 w = modelMatrix * vec4(position, 1.0);
  vWorld = w.xyz;
  vMist = aMist;
  gl_Position = projectionMatrix * viewMatrix * w;
}
`;

const MIST_FRAG = /* glsl */ `
uniform vec3 uCloudLit, uCloudShadeC, uGlow;
varying vec3 vWorld;
varying vec2 vMist;
void main() {
  float depth = vMist.x;
  if (depth <= 0.0) discard;
  vec2 p = wxz(vWorld);
  float w = noiseAt(p / 64.0 + uWindScroll * 0.0006).r * 0.6 + noiseAt(p / 32.0 + 0.4).g * 0.4;
  float wisp = smoothstep(0.34, 0.58, w);
  // thin where the land has only just dropped under it, a broken sea of cloud over the valley floor
  float a = vMist.y * smoothstep(3.0, 26.0, depth) * mix(0.14, 0.72, wisp);
  vec3 col = mix(uFogColor, uCloudLit, 0.3 + 0.3 * wisp);
  col = mix(col, uCloudShadeC, (1.0 - wisp) * 0.22);
  vec3 dir = normalize(vWorld - uCamPos);
  col += uGlow * pow(max(dot(dir, uSunDir), 0.0), 5.0) * 0.35;
  gl_FragColor = mixOut(applyFog(col, vWorld), a);
}
`;

export function createGround(ctx) {  const THREE = ctx.THREE;
  const paint = getPaint(ctx);
  const shade = getShade(ctx);
  const q = ctx.engine.quality;
  const far = ctx.engine.tier === 'A' && q.name === 'high' && ctx.engine.caps.derivatives;
  const bladesEnd = q.grass > 0 ? (q.name === 'low' ? 52 : 95) : 0;
  const mat = makeMaterial(ctx, {
    vertexShader: VERT,
    fragmentShader: FRAG,
    derivatives: far,
    defines: far ? { FAR_PAINT: '' } : {},
    uniforms: {
      uBlades: { value: new THREE.Vector2(q.grass > 0 ? 1 : 0, Math.max(30, bladesEnd)) },
      tStrokes: { value: paint.strokes },
      ...shade.uniforms,
    },
  });
  const sky = ctx.field.skyUniforms;
  const mistMat = makeMaterial(ctx, {
    vertexShader: MIST_VERT,
    fragmentShader: MIST_FRAG,
    uniforms: { uCloudLit: sky.uCloudLit, uCloudShadeC: sky.uCloudShadeC, uGlow: sky.uGlow },
    side: THREE.DoubleSide,
    ...blendPresets(THREE).MIX,
  });
  {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([0, 0, 0, 0.01, 0, 0, 0, 0, 0.01]), 3));
    g.setAttribute('aMist', new THREE.BufferAttribute(new Float32Array([0, 0, 0, 0, 0, 0]), 2));
    ctx.warm(new THREE.Mesh(g, mistMat));
  }
  // one index buffer for every chunk
  const indices = [];
  for (let j = 0; j < N; j++)
    for (let i = 0; i < N; i++) {
      const a = j * (N + 1) + i;
      const b = a + 1;
      const c = a + (N + 1);
      const d = c + 1;
      // alternate the diagonal for a less regular look
      if ((i + j) % 2) indices.push(a, c, b, b, c, d);
      else indices.push(a, c, d, a, d, b);
    }
  const index = new THREE.BufferAttribute(new Uint16Array(indices), 1);
  index.userData = { shared: true };
  const S = makeSample();
  const F = {};
  const zw = new Float32Array(NZ);

  // the share of each place at (x, z): the same 1/d^3 weighting the terrain blends its paint with
  function zoneShares(x, z, out, o) {
    const roads = ctx.roads;
    const n = roads.within(x, z, REACH);
    const hits = roads.hits;
    zw.fill(0);
    let tot = W0;
    zw[0] = W0;
    for (let i = 0; i < n; i++) {
      const h = hits[i];
      const d = h.dist;
      const w = (1 / Math.pow(Math.max(d, 0.5), 3)) * (1 - sstep(REACH * 0.7, REACH, d));
      const k = Z[h.seg.zone];
      zw[k === undefined ? 0 : k] += w;
      tot += w;
    }
    for (let k = 0; k < NZ; k++) out[o + k] = zw[k] / tot;
  }

  return {
    name: 'ground',
    material: mat,
    *buildChunk(ch) {
      const terrain = ctx.terrain;
      const seed = terrain.seed;
      // the place shares on a coarse lattice
      const ZL = new Float32Array((ZN + 1) * (ZN + 1) * NZ);
      for (let j = 0; j <= ZN; j++) {
        for (let i = 0; i <= ZN; i++) zoneShares(ch.x0 + i * ZSTEP, ch.z0 + j * ZSTEP, ZL, (j * (ZN + 1) + i) * NZ);
        if (j % 4 === 3) yield;
      }
      // heights with a one-cell border, for normals that agree across chunk edges
      const M = N + 3;
      const H = new Float32Array(M * M);
      const V = (N + 1) * (N + 1);
      const paint = new Float32Array(V * 4);
      const water = new Float32Array(V);
      const mist = new Float32Array(V);
      const dist = new Float32Array(V);
      const crop = new Float32Array(V);
      const zone = new Float32Array(V * 4);
      const zl = new Float32Array(NZ);
      for (let j = 0; j < M; j++) {
        for (let i = 0; i < M; i++) {
          const x = ch.x0 + (i - 1) * STEP;
          const z = ch.z0 + (j - 1) * STEP;
          const s = terrain.sample(x, z, S);
          H[j * M + i] = s.y;
          if (i >= 1 && j >= 1 && i <= N + 1 && j <= N + 1) {
            const k = (j - 1) * (N + 1) + (i - 1);
            paint[k * 4] = s.growth;
            paint[k * 4 + 1] = s.flowers;
            paint[k * 4 + 2] = s.dry;
            paint[k * 4 + 3] = s.wet;
            water[k] = s.water;
            mist[k] = s.mist;
            dist[k] = s.dist;
            lattice(ZL, (i - 1) * STEP, (j - 1) * STEP, zl);
            // wheat stands in its fields, never near the road, never on blocked or bare ground
            fieldAt(x, z, seed, F);
            let c = F.crop * sstep(0.3, 0.6, zl[Z.wheat]) * sstep(HALF + 2.4, HALF + 4.2, s.dist) * sstep(0.6, 0.9, s.growth);
            if (s.blocked) c = 0;
            crop[k] = c;
            zone[k * 4] = zl[Z.woods];
            zone[k * 4 + 1] = c;
            zone[k * 4 + 2] = zl[Z.village];
            zone[k * 4 + 3] = zl[Z.ridge];
          }
        }
        if (j % 3 === 2) yield;
      }
      const pos = new Float32Array(V * 3);
      const nor = new Float32Array(V * 3);
      for (let j = 0; j <= N; j++)
        for (let i = 0; i <= N; i++) {
          const k = j * (N + 1) + i;
          const hy = H[(j + 1) * M + (i + 1)];
          pos[k * 3] = i * STEP;
          pos[k * 3 + 1] = hy;
          pos[k * 3 + 2] = j * STEP;
          const dx = H[(j + 1) * M + (i + 2)] - H[(j + 1) * M + i];
          const dz = H[(j + 2) * M + (i + 1)] - H[j * M + (i + 1)];
          const nx = -dx;
          const ny = 2 * STEP;
          const nz = -dz;
          const l = Math.hypot(nx, ny, nz);
          nor[k * 3] = nx / l;
          nor[k * 3 + 1] = ny / l;
          nor[k * 3 + 2] = nz / l;
        }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
      geo.setAttribute('aPaint', new THREE.BufferAttribute(paint, 4));
      geo.setAttribute('aZone', new THREE.BufferAttribute(zone, 4));
      geo.setIndex(index);
      geo.computeBoundingSphere();
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(ch.x0, 0, ch.z0);
      mesh.matrixAutoUpdate = false;
      mesh.updateMatrix();
      mesh.name = 'ground';
      ch.group.add(mesh);
      // the valley mist under the ridge road: a coarse sheet at the height the terrain hands back, kept only where
      // the land has dropped under it
      {
        const MS = 4;
        const MV = N / MS + 1;
        const mp = [];
        const ma = [];
        const mi = [];
        const vid = new Int32Array(MV * MV).fill(-1);
        const vert = (ci, cj) => {
          const id = cj * MV + ci;
          if (vid[id] < 0) {
            const k = cj * MS * (N + 1) + ci * MS;
            vid[id] = mp.length / 3;
            mp.push(ci * MS * STEP, mist[k], cj * MS * STEP);
            ma.push(mist[k] - pos[k * 3 + 1], zone[k * 4 + 3]);
          }
          return vid[id];
        };
        for (let cj = 0; cj < MV - 1; cj++)
          for (let ci = 0; ci < MV - 1; ci++) {
            let deep = 0;
            let share = 0;
            for (let b = 0; b < 4; b++) {
              const k = (cj + (b >> 1)) * MS * (N + 1) + (ci + (b & 1)) * MS;
              deep = Math.max(deep, mist[k] - pos[k * 3 + 1]);
              share = Math.max(share, zone[k * 4 + 3]);
            }
            if (deep <= 0.05 || share < 0.03) continue;
            const a = vert(ci, cj);
            const b = vert(ci + 1, cj);
            const c = vert(ci, cj + 1);
            const d = vert(ci + 1, cj + 1);
            mi.push(a, c, b, b, c, d);
          }
        if (mi.length) {
          const mg = new THREE.BufferGeometry();
          mg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(mp), 3));
          mg.setAttribute('aMist', new THREE.BufferAttribute(new Float32Array(ma), 2));
          mg.setIndex(mi);
          mg.computeBoundingSphere();
          const mm = new THREE.Mesh(mg, mistMat);
          mm.position.set(ch.x0, 0, ch.z0);
          mm.matrixAutoUpdate = false;
          mm.updateMatrix();
          mm.name = 'mist';
          mm.renderOrder = 6;
          ch.group.add(mm);
        }
      }
      shade.touchRegion(ch.x0, ch.z0);
      // the grid the other modules read (heights at vertices; paint masks; water level, -Infinity if dry)
      ch.grid = {
        n: N,
        step: STEP,
        x0: ch.x0,
        z0: ch.z0,
        heights: pos, // stride 3, y at [k*3+1]
        paint, // growth, flowers, dry, wet per vertex
        water,
        mist, // height of the valley mist's sheet here (-1e9: none)
        dist, // metres to the nearest road's centre line
        crop, // wheat standing (0..1)
        zone, // woods, crop, village, ridge per vertex
        heightAt(x, z) {
          const fx = Math.min(N - 1e-6, Math.max(0, (x - ch.x0) / STEP));
          const fz = Math.min(N - 1e-6, Math.max(0, (z - ch.z0) / STEP));
          const i = Math.floor(fx);
          const j = Math.floor(fz);
          const tx = fx - i;
          const tz = fz - j;
          const a = pos[(j * (N + 1) + i) * 3 + 1];
          const b = pos[(j * (N + 1) + i + 1) * 3 + 1];
          const c = pos[((j + 1) * (N + 1) + i) * 3 + 1];
          const d = pos[((j + 1) * (N + 1) + i + 1) * 3 + 1];
          return a + (b - a) * tx + (c - a) * tz + (a - b - c + d) * tx * tz;
        },
        paintAt(x, z, out) {
          const fx = Math.min(N, Math.max(0, Math.round((x - ch.x0) / STEP)));
          const fz = Math.min(N, Math.max(0, Math.round((z - ch.z0) / STEP)));
          const k = (fz * (N + 1) + fx) * 4;
          out[0] = paint[k];
          out[1] = paint[k + 1];
          out[2] = paint[k + 2];
          out[3] = paint[k + 3];
          return out;
        },
        /** Share of each place (ZONE_IDS order) at (x, z), into out (length 8). */
        zonesAt(x, z, out) {
          return lattice(ZL, x - ch.x0, z - ch.z0, out);
        },
        distAt(x, z) {
          const fx = Math.min(N, Math.max(0, Math.round((x - ch.x0) / STEP)));
          const fz = Math.min(N, Math.max(0, Math.round((z - ch.z0) / STEP)));
          return dist[fz * (N + 1) + fx];
        },
      };
      return { dispose() {} };
    },
  };
}

/** Bilinear place shares from the 8 m lattice at chunk-local (lx, lz). */
function lattice(ZL, lx, lz, out) {
  const fx = Math.min(ZN - 1e-6, Math.max(0, lx / ZSTEP));
  const fz = Math.min(ZN - 1e-6, Math.max(0, lz / ZSTEP));
  const i = Math.floor(fx);
  const j = Math.floor(fz);
  const tx = fx - i;
  const tz = fz - j;
  const a = (j * (ZN + 1) + i) * NZ;
  const b = a + NZ;
  const c = a + (ZN + 1) * NZ;
  const d = c + NZ;
  for (let k = 0; k < NZ; k++) out[k] = (ZL[a + k] * (1 - tx) + ZL[b + k] * tx) * (1 - tz) + (ZL[c + k] * (1 - tx) + ZL[d + k] * tx) * tz;
  return out;
}

function sstep(a, b, x) {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

export { ZONE_IDS };
