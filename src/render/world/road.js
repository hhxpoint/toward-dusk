// The road surface: a ribbon along each stretch (cut where a brook or a missing plank crosses it) and a square at
// each junction. Five paints, by place: dirt track (wheel ruts, a thin grass crown), cobbles (village), boardwalk
// planks (lake), flagstones (ridge), leaf-strewn earth (woods). Always the lightest value in the frame, so the
// lanes read at every hour.

import { CFG } from '../../core/config.js';
import { ZONES } from '../../core/zones.js';
import { makeMaterial, GLSL_DIRT } from '../materials.js';

const SURF = { dirt: 0, cobble: 1, planks: 2, stone: 3, leaf: 4 };
const EDGE = 0.3; // the surface runs this far past the walkable edge, onto the shoulder

const VERT = /* glsl */ `
attribute vec2 aRoad; // (lateral x, along s) in metres
varying vec3 vWorld;
varying vec2 vRoad;
varying vec3 vN;
void main() {
  vec4 w = modelMatrix * vec4(position, 1.0);
  vWorld = w.xyz;
  vRoad = aRoad;
  vN = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * w;
}
`;

const FRAG = /* glsl */ `
${GLSL_DIRT}
uniform float uHalf;
varying vec3 vWorld;
varying vec2 vRoad;
varying vec3 vN;

float cellEdge(vec2 q, out vec2 id) {
  // cobbles: jittered cells in a running bond; distance to the cell's own edge
  q.x += step(1.0, mod(floor(q.y), 2.0)) * 0.5;
  id = floor(q);
  vec2 f = fract(q) - 0.5;
  vec4 r = hash42(id);
  f += (r.xy - 0.5) * 0.12;
  vec2 e = 0.5 - abs(f) - (r.zw - 0.5) * 0.06;
  return min(e.x, e.y);
}

void main() {
  vec2 p = wxz(vWorld);
  float x = vRoad.x;
  float s = vRoad.y;
  float ax = abs(x);
  float dist = distance(vWorld, uCamPos);
  vec3 albedo;
  float relief = 0.0; // -1 deep joint .. +1 raised face (only shading)
#if SURFACE == 0
  // dirt track: two worn wheel ruts, a thin crown of grass between them
  albedo = dirtPaint(p);
  float rut = smoothstep(0.55, 0.15, abs(ax - 1.05));
  albedo *= 1.0 - 0.07 * rut;
  float crown = smoothstep(0.42, 0.1, ax) * smoothstep(0.42, 0.6, noiseAt(p / 2.0).g + noiseAt(vec2(s, x) / 6.0).r * 0.35);
  albedo = mix(albedo, meadowGreen(0.5 + (noiseAt(p / 1.0).r - 0.5) * 0.6) * 0.95, crown * 0.75);
#elif SURFACE == 1
  vec2 id;
  float e = cellEdge(vec2(x, s) / vec2(0.46, 0.34), id);
  float joint = 1.0 - smoothstep(0.03, 0.09, e);
  vec4 r = hash42(id + 7.3);
  albedo = mix(vec3(0.56, 0.5, 0.42), vec3(0.62, 0.55, 0.45), r.x) * (0.9 + 0.18 * r.y);
  albedo = mix(albedo, vec3(0.36, 0.33, 0.28), joint * 0.7);
  relief = -joint;
#elif SURFACE == 2
  // planks across the walk, grey-warm weathered wood, dark gaps between
  float plank = fract(s / 0.42);
  float gap = 1.0 - smoothstep(0.035, 0.09, min(plank, 1.0 - plank));
  float id = floor(s / 0.42);
  vec4 r = hash42(vec2(id, 3.1));
  albedo = mix(vec3(0.5, 0.39, 0.27), vec3(0.58, 0.47, 0.34), r.x) * (0.88 + 0.2 * noiseAt(vec2(x * 0.15, s * 3.0) / 8.0).r);
  // the two beams under the planks show at the edges as a darker band
  albedo *= 1.0 - 0.18 * smoothstep(uHalf - 0.25, uHalf + 0.1, ax);
  albedo = mix(albedo, vec3(0.16, 0.12, 0.1), gap * 0.85);
  relief = -gap;
#elif SURFACE == 3
  vec2 id;
  float e = cellEdge(vec2(x, s) / vec2(1.25, 0.95), id);
  float joint = 1.0 - smoothstep(0.02, 0.05, e);
  vec4 r = hash42(id + 1.9);
  albedo = mix(vec3(0.6, 0.57, 0.5), vec3(0.66, 0.6, 0.52), r.x) * (0.9 + 0.14 * r.y);
  albedo = mix(albedo, vec3(0.3, 0.33, 0.24), joint * 0.75);
  relief = -joint;
#else
  albedo = dirtPaint(p) * vec3(0.95, 0.9, 0.86);
  // fallen leaves in drifts at the edges and a few in the middle
  float drift = smoothstep(0.8, 3.2, ax) * 0.8 + 0.2;
  float leaf = step(0.62 - drift * 0.18, noiseAt(p / 0.6).r) * step(0.5, noiseAt(p / 1.7 + 0.3).g);
  vec3 leafCol = mix(vec3(0.62, 0.36, 0.12), vec3(0.72, 0.56, 0.2), noiseAt(p / 0.9 + 0.7).b);
  albedo = mix(albedo, leafCol, leaf * 0.8);
#endif
  // the shoulder: the surface thins to the earth beneath at its very edge
  float edge = smoothstep(uHalf - 0.1, uHalf + ${EDGE.toFixed(2)}, ax + (noiseAt(p / 2.2).r - 0.5) * 0.5);
  albedo = mix(albedo, dirtPaint(p), edge * 0.6);
  float shade = cloudAt(vWorld.xz, p);
  vec3 light = dirtLight(shade) * (1.0 + 0.12 * relief);
  vec3 col = albedo * light + albedo * lampLight(vWorld);
  col = applyFog(col, vWorld);
  gl_FragColor = outColor(col, mix(1.0, 0.4, smoothstep(140.0, 200.0, dist)));
}
`;

export function createRoad(ctx) {
  const THREE = ctx.THREE;
  const mats = {};
  for (const [name, n] of Object.entries(SURF)) {
    mats[name] = makeMaterial(ctx, {
      vertexShader: VERT,
      fragmentShader: FRAG,
      defines: { SURFACE: n },
      uniforms: { uHalf: { value: CFG.pathHalf } },
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -4,
    });
  }
  const f = {};

  function ribbon(seg, s0, s1, gaps, surface) {
    const xs = [];
    const half = CFG.pathHalf + EDGE;
    const cols = 8;
    for (let i = 0; i <= cols; i++) xs.push(-half + (2 * half * i) / cols);
    const pos = [];
    const nor = [];
    const road = [];
    const idx = [];
    const step = 2;
    let rows = 0;
    let lastS = null;
    const push = (s) => {
      for (const x of xs) {
        seg.frame(s, x, f);
        pos.push(f.px, f.py + 0.02, f.pz);
        // normal tilted by the grade
        const g = f.grade;
        const l = Math.hypot(g, 1);
        nor.push(-f.tx * g / l, 1 / l, -f.tz * g / l);
        road.push(x, s);
      }
      rows++;
    };
    const inGap = (s) => gaps.some((g) => s > g[0] && s < g[1]);
    // walk along s, cutting the strip at gaps (each gap edge gets its own row so the cut is clean)
    const stops = [];
    for (let s = s0; s < s1; s += step) stops.push(s);
    stops.push(s1);
    for (const g of gaps) stops.push(g[0], g[1]);
    stops.sort((a, b) => a - b);
    const uniq = stops.filter((s, i) => s >= s0 && s <= s1 && (i === 0 || s - stops[i - 1] > 0.01));
    let prevRow = -1;
    for (const s of uniq) {
      const row = rows;
      push(s);
      if (prevRow >= 0) {
        const mid = (lastS + s) / 2;
        if (!inGap(mid)) {
          for (let i = 0; i < cols; i++) {
            const a = prevRow * (cols + 1) + i;
            const b = a + 1;
            const c = row * (cols + 1) + i;
            const d = c + 1;
            idx.push(a, b, c, b, d, c); // counter-clockwise seen from above (front faces up)
          }
        }
      }
      prevRow = row;
      lastS = s;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    geo.setAttribute('aRoad', new THREE.Float32BufferAttribute(road, 2));
    geo.setIndex(idx);
    geo.computeBoundingSphere();
    const mesh = new THREE.Mesh(geo, mats[surface]);
    mesh.name = `road ${seg.id}`;
    return mesh;
  }

  function square(seg, surface) {
    // the junction at the far end of `seg`: flat, level, a little bigger than the meeting of the two roads
    const h = CFG.junctionHalf + EDGE;
    const n = 6;
    const pos = [];
    const nor = [];
    const road = [];
    const idx = [];
    for (let j = 0; j <= n; j++)
      for (let i = 0; i <= n; i++) {
        const x = -h + (2 * h * i) / n;
        const a = -h + (2 * h * j) / n;
        seg.frame(seg.L + a, x, f);
        pos.push(f.px, f.py + 0.02, f.pz);
        nor.push(0, 1, 0);
        road.push(x, seg.L + a);
      }
    for (let j = 0; j < n; j++)
      for (let i = 0; i < n; i++) {
        const a = j * (n + 1) + i;
        idx.push(a, a + 1, a + n + 1, a + 1, a + n + 2, a + n + 1); // front faces up
      }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    geo.setAttribute('aRoad', new THREE.Float32BufferAttribute(road, 2));
    geo.setIndex(idx);
    geo.computeBoundingSphere();
    const mesh = new THREE.Mesh(geo, mats[surface]);
    mesh.name = `junction ${seg.id}`;
    return mesh;
  }

  return {
    name: 'road',
    materials: mats,
    buildSegment(seg) {
      const surface = (ZONES[seg.zone] && ZONES[seg.zone].surface) || 'dirt';
      const ents = ctx.game.entities.get(seg.id) || [];
      const gaps = ents.filter((e) => e.kind === 'gap').map((e) => [e.s, e.s1]);
      const group = new THREE.Group();
      group.name = `road group ${seg.id}`;
      const s0 = seg.first ? seg.sMin : CFG.junctionHalf;
      group.add(ribbon(seg, s0, seg.L - CFG.junctionHalf, gaps, surface));
      group.add(square(seg, surface));
      ctx.worldGroup.add(group);
      return group;
    },
  };
}
