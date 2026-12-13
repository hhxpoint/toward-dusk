// The road surface: a ribbon along each stretch (cut where a brook or a missing plank crosses it) and a square at
// each junction. Five paints, by place: dirt track (wheel ruts, a thin grass crown), cobbles (village), boardwalk
// planks (lake), flagstones (ridge), leaf-strewn earth (woods). Always the lightest value in the frame, so the
// lanes read at every hour.

import { CFG } from '../../core/config.js';
import { ZONES } from '../../core/zones.js';
import { makeMaterial, GLSL_DIRT } from '../materials.js';
import { ALPHA } from '../glsl.js';
import { makeSample } from './terrain.js';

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

// Stones lying in the earth: each half-metre cell holds at most one, turned and stretched its own way, lighter
// on the side that faces the sun and with the small shadow it throws on the other. x: the stone, y: its sun side
// (0..1), z: its shadow, w: its own tone. They thin out with distance, where they would only shimmer.
vec4 stones(vec2 p, float dist) {
  float near = 1.0 - smoothstep(14.0, 30.0, dist);
  if (near <= 0.0) return vec4(0.0);
  vec2 q = p / 0.5;
  vec4 r = hash42(floor(q) + 3.7);
  if (r.z > 0.24 * near) return vec4(0.0);
  float ang = r.w * 6.2831853;
  vec2 d = fract(q) - 0.5 - (r.xy - 0.5) * 0.6;
  d = vec2(d.x * cos(ang) - d.y * sin(ang), d.x * sin(ang) + d.y * cos(ang));
  d.x /= 1.0 + 0.6 * fract(r.w * 7.31);
  float k = fract(r.z * 13.7);
  float rad = 0.035 + 0.075 * k * k;
  d /= rad;
  vec2 away = -normalize(uSunDir.xz + vec2(1e-5));
  float body = 1.0 - smoothstep(0.82, 1.0, length(d));
  float shadow = (1.0 - smoothstep(0.95, 1.5, length(d - away * 0.6))) * (1.0 - body);
  return vec4(body, clamp(0.5 - 0.5 * dot(d, away), 0.0, 1.0), shadow, fract(r.x * 91.7));
}

void main() {
  vec2 p = wxz(vWorld);
  float x = vRoad.x;
  float s = vRoad.y;
  float ax = abs(x);
  float dist = distance(vWorld, uCamPos);
  vec3 albedo;
  float relief = 0.0; // -1 deep joint .. +1 raised face (only shading)
  float crown = 0.0; // the grass that grows down the middle of the dirt track
#if SURFACE == 0
  // dirt track: two worn wheel ruts, a ragged crown of short grass between them (patchy, so the earth shows through)
  albedo = dirtPaint(p);
  float rut = smoothstep(0.55, 0.15, abs(ax - 1.05));
  albedo *= 1.0 - 0.07 * rut;
  float ragged = (noiseAt(vec2(s, x) / 6.0).r - 0.5) * 0.55 + (noiseAt(p / 1.3).g - 0.5) * 0.4;
  float hw = 0.5 + ragged;
  float patchy = smoothstep(0.36, 0.6, noiseAt(p / 2.0).g + noiseAt(p / 7.0 + 0.3).r * 0.4);
  crown = smoothstep(hw, hw - 0.34, ax) * patchy;
  albedo = mix(albedo, meadowGreen(0.5 + (noiseAt(p / 1.0).r - 0.5) * 0.6) * 0.95, crown * 0.66);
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
#if SURFACE == 0 || SURFACE == 4
  // stones in the earth: not in the grass of the crown
  vec4 st = stones(p, dist);
  albedo = mix(albedo, albedo * 0.66, st.z * 0.65);
  albedo = mix(albedo, mix(vec3(0.4, 0.36, 0.29), vec3(0.6, 0.55, 0.45), st.y) * (0.82 + 0.36 * st.w), st.x * (1.0 - crown));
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

const TRIM_VERT = /* glsl */ `
attribute vec3 aLit;
attribute vec3 aShade;
attribute float aWet;
varying vec3 vWorld;
varying vec3 vN;
varying vec3 vLit;
varying vec3 vShade;
varying float vWet;
void main() {
  vec4 w = modelMatrix * vec4(position, 1.0);
  vWorld = w.xyz;
  vN = normalize(mat3(modelMatrix) * normal);
  vLit = aLit;
  vShade = aShade;
  vWet = aWet;
  gl_Position = projectionMatrix * viewMatrix * w;
}
`;

// the boardwalk's furniture: a kerb along each edge, posts standing in the lake, a rope between them
const TRIM_FRAG = /* glsl */ `
varying vec3 vWorld;
varying vec3 vN;
varying vec3 vLit;
varying vec3 vShade;
varying float vWet;
void main() {
  vec3 N = normalize(vN);
  vec3 V = normalize(uCamPos - vWorld);
  if (dot(N, V) < 0.0) N = -N;
  vec2 p = wxz(vWorld);
  vec3 col = celPaint(vLit, vShade, N, cloudAt(vWorld.xz, p));
  col += rimPaint(vLit, vShade, N, V, 0.3);
  col *= 1.0 - 0.42 * vWet;
  col += vLit * lampLight(vWorld);
  gl_FragColor = outColor(applyFog(col, vWorld), ${ALPHA.PROP.toFixed(3)});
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
  const trimMat = makeMaterial(ctx, { vertexShader: TRIM_VERT, fragmentShader: TRIM_FRAG, side: THREE.DoubleSide });
  // compile it behind the loading screen: the lake is far down the road
  {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 0.1, 0, 0, 0, 0, 0.1], 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute([0, 1, 0, 0, 1, 0, 0, 1, 0], 3));
    g.setAttribute('aLit', new THREE.Float32BufferAttribute([0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5], 3));
    g.setAttribute('aShade', new THREE.Float32BufferAttribute([0.3, 0.3, 0.3, 0.3, 0.3, 0.3, 0.3, 0.3, 0.3], 3));
    g.setAttribute('aWet', new THREE.Float32BufferAttribute([0, 0, 0], 1));
    ctx.warm(new THREE.Mesh(g, trimMat));
  }

  // The boardwalk's furniture, only where the deck stands over water: a kerb beam along each edge, a post every
  // few metres standing in the lake, and a rope slung between the posts.
  function pierTrim(seg, s0, s1, gaps, mat) {
    const smp = makeSample();
    const pos = [];
    const nor = [];
    const lit = [];
    const shade = [];
    const wet = [];
    const idx = [];
    const push = (x, y, z, nx, ny, nz, paint, w) => {
      pos.push(x, y, z);
      nor.push(nx, ny, nz);
      lit.push(paint[0][0], paint[0][1], paint[0][2]);
      shade.push(paint[1][0], paint[1][1], paint[1][2]);
      wet.push(w);
      return pos.length / 3 - 1;
    };
    const quad = (a, b, c, d) => idx.push(a, b, c, b, d, c);
    const KERB = [[0.6, 0.49, 0.36], [0.33, 0.26, 0.23]];
    const POST = [[0.55, 0.43, 0.31], [0.29, 0.22, 0.2]];
    const ROPE = [[0.78, 0.68, 0.5], [0.44, 0.36, 0.3]];
    const xk = CFG.pathHalf + 0.12; // the kerb's middle, just outside the walkable planks
    const kw = 0.09;
    const kh = 0.08;
    const step = 1.0;
    const pitch = 3.4;
    // the water under the deck at s, or null where the deck runs over land
    const waterAt = (s) => {
      seg.frame(s, 0, f);
      ctx.terrain.sample(f.px, f.pz, smp);
      if (!(smp.water > -1e9) || smp.y > smp.water - 0.02 || f.py - smp.water < 0.2) return null;
      return smp.water;
    };
    const inGap = (s) => gaps.some((g) => s > g[0] - 0.1 && s < g[1] + 0.1);

    const post = (s, side, wy) => {
      seg.frame(s, side * xk, f);
      const cx = f.px;
      const cz = f.pz;
      const deck = f.py + 0.02;
      const top = deck + 0.56;
      const R = 0.085;
      let prev = null;
      // dark and wet at the waterline, dry above the deck
      for (const [y, w] of [[wy - 0.35, 1], [wy + 0.1, 0.75], [deck, 0], [top, 0]]) {
        const cur = [];
        for (let k = 0; k < 8; k++) {
          const a = (k / 8) * Math.PI * 2;
          const nx = Math.cos(a);
          const nz = Math.sin(a);
          cur.push(push(cx + nx * R, y, cz + nz * R, nx, 0, nz, POST, w));
        }
        if (prev) for (let k = 0; k < 8; k++) quad(prev[k], prev[(k + 1) % 8], cur[(k + 1) % 8], cur[k]);
        prev = cur;
      }
      const c = push(cx, top, cz, 0, 1, 0, POST, 0);
      for (let k = 0; k < 8; k++) idx.push(c, prev[k], prev[(k + 1) % 8]);
      return { x: cx, y: top - 0.1, z: cz, s };
    };
    const rope = (a, b) => {
      const N = 6;
      const R = 0.026;
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const dz = b.z - a.z;
      let prev = null;
      for (let i = 0; i <= N; i++) {
        const t = i / N;
        const x = a.x + dx * t;
        const z = a.z + dz * t;
        const y = a.y + dy * t - 0.13 * 4 * t * (1 - t);
        // the rope's own direction at t, and two axes across it
        const uy = dy - 0.13 * 4 * (1 - 2 * t);
        const ul = Math.hypot(dx, uy, dz) || 1;
        let sx = -dz / ul;
        let sz = dx / ul;
        const sl = Math.hypot(sx, sz) || 1;
        sx /= sl;
        sz /= sl;
        const vx = -sz * (uy / ul);
        const vy = sz * (dx / ul) - sx * (dz / ul);
        const vz = sx * (uy / ul);
        const cur = [];
        for (let k = 0; k < 4; k++) {
          const ang = (k / 4) * Math.PI * 2 + Math.PI / 4;
          const ca = Math.cos(ang);
          const sa = Math.sin(ang);
          const nx = sx * ca + vx * sa;
          const ny = vy * sa;
          const nz = sz * ca + vz * sa;
          cur.push(push(x + nx * R, y + ny * R, z + nz * R, nx, ny, nz, ROPE, 0));
        }
        if (prev) for (let k = 0; k < 4; k++) quad(prev[k], prev[(k + 1) % 4], cur[(k + 1) % 4], cur[k]);
        prev = cur;
      }
    };

    for (const side of [-1, 1]) {
      // the kerb
      let ring = null;
      const n = Math.max(1, Math.round((s1 - s0) / step));
      for (let i = 0; i <= n; i++) {
        const s = s0 + ((s1 - s0) * i) / n;
        if (waterAt(s) === null || inGap(s)) {
          ring = null;
          continue;
        }
        seg.frame(s, side * xk, f);
        const ox = f.nx * side;
        const oz = f.nz * side;
        const y0 = f.py + 0.02;
        const y1 = y0 + kh;
        const ix = f.px - ox * kw;
        const iz = f.pz - oz * kw;
        const ex = f.px + ox * kw;
        const ez = f.pz + oz * kw;
        const r = [
          push(ix, y0, iz, -ox, 0, -oz, KERB, 0),
          push(ix, y1, iz, -ox, 0, -oz, KERB, 0),
          push(ix, y1, iz, 0, 1, 0, KERB, 0),
          push(ex, y1, ez, 0, 1, 0, KERB, 0),
          push(ex, y1, ez, ox, 0, oz, KERB, 0),
          push(ex, y0, ez, ox, 0, oz, KERB, 0),
        ];
        if (ring) for (let k = 0; k < 6; k += 2) quad(ring[k], ring[k + 1], r[k + 1], r[k]);
        ring = r;
      }
      // the posts, and the rope from each to the one before it
      let last = null;
      for (let s = s0 + pitch * 0.5; s < s1; s += pitch) {
        const wy = waterAt(s);
        if (wy === null || inGap(s)) {
          last = null;
          continue;
        }
        const p = post(s, side, wy);
        if (last && p.s - last.s < pitch * 1.5 && !inGap((p.s + last.s) / 2)) rope(last, p);
        last = p;
      }
    }
    if (!idx.length) return null;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    geo.setAttribute('aLit', new THREE.Float32BufferAttribute(lit, 3));
    geo.setAttribute('aShade', new THREE.Float32BufferAttribute(shade, 3));
    geo.setAttribute('aWet', new THREE.Float32BufferAttribute(wet, 1));
    geo.setIndex(idx);
    geo.computeBoundingSphere();
    const mesh = new THREE.Mesh(geo, mat);
    mesh.name = `pier trim ${seg.id}`;
    return mesh;
  }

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
      if (surface === 'planks') {
        const trim = pierTrim(seg, s0, seg.L - CFG.junctionHalf, gaps, trimMat);
        if (trim) group.add(trim);
      }
      ctx.worldGroup.add(group);
      return group;
    },
  };
}
