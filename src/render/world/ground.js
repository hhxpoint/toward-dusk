// The land under everything: one mesh per 64 m chunk, heights and paint masks from the terrain function, painted in
// healing's meadow palette (three greens by tone, brush dabs at three sizes, warm/cool tint patches, a blue shade,
// soft cloud shadows, the hero's painted shadow). It also leaves the chunk's height/paint grid on the chunk for the
// grass, trees and props to read without sampling the terrain again.

import { makeMaterial, GLSL_SLOPE, GLSL_DIRT } from '../materials.js';
import { makeSample } from './terrain.js';
import { CHUNK } from './stream.js';

const STEP = 2; // metres between ground vertices
const N = CHUNK / STEP; // cells per side

const VERT = /* glsl */ `
attribute vec4 aPaint; // growth, flowers, dry, wet
varying vec3 vWorld;
varying vec3 vN;
varying vec4 vPaint;
void main() {
  vec4 w = modelMatrix * vec4(position, 1.0);
  vWorld = w.xyz;
  vN = normalize(normal);
  vPaint = aPaint;
  gl_Position = projectionMatrix * viewMatrix * w;
}
`;

const FRAG = /* glsl */ `
${GLSL_SLOPE}
${GLSL_DIRT}
varying vec3 vWorld;
varying vec3 vN;
varying vec4 vPaint;
uniform float uUnderBlades; // how much near ground is darkened where blades stand on it (0 when there is no grass)
void main() {
  vec2 p = wxz(vWorld);
  float dist = distance(vWorld, uCamPos);
  vec3 N = normalize(vN);
  float rel = slopeRel(N);
  // brush dabs shared with the blades: three sizes, light ones leaning yellow, dark ones blue
  float dab = (noiseAt(p / 8.0).r - 0.5) * 0.55 + (noiseAt(p / 32.0 + 0.17).g - 0.5) * 0.5 + (noiseAt(p / 128.0 + 0.41).b - 0.5) * 0.45;
  float tone = 0.58 + dab + (rel - 0.5) * 0.6;
  vec3 green = meadowGreen(tone) * mix(vec3(1.0), meadowTint(p), 0.5);
  green *= mix(vec3(0.9, 1.0, 1.1), vec3(1.1, 1.03, 0.84), clamp(0.5 + dab * 0.98, 0.0, 1.0));
  green = mix(green, vec3(0.44, 0.47, 0.17), vPaint.z * 0.45);
  // under the blades, near the eye, the ground is the shade between them
  green *= mix(1.0, 0.78, uUnderBlades * (1.0 - smoothstep(30.0, 80.0, dist)) * smoothstep(0.3, 0.8, vPaint.x));
  // far meadow: flowers become dust of colour
  green = mix(green, vec3(0.88, 0.76, 0.7), vPaint.y * 0.3 * smoothstep(30.0, 110.0, dist));
  vec3 dirt = dirtPaint(p);
  // the dark litter where grass thins at a path's rim
  float g = vPaint.x;
  vec3 litter = mix(vec3(0.026, 0.085, 0.03), vec3(0.018, 0.06, 0.034), noiseAt(p / 2.0).r) * (0.7 + 0.6 * noiseAt(p / 4.0 + 0.5).g);
  vec3 rim = mix(dirt, litter * 3.2, smoothstep(0.05, 0.4, g) * (1.0 - smoothstep(0.4, 0.8, g)) * 0.55);
  float wet = vPaint.w;
  dirt = mix(rim, dirt * vec3(0.62, 0.6, 0.66), wet * 0.6);
  green = mix(green, green * vec3(0.78, 0.86, 0.9), wet * 0.4);
  float shade = cloudAt(vWorld.xz, p) * slopeSun(rel);
  float isGreen = smoothstep(0.08, 0.4, g);
  vec3 col = mix(dirt * dirtLight(shade), green * meadowLight(shade), isGreen);
  col += mix(dirt, green, isGreen) * lampLight(vWorld);
  col = applyFog(col, vWorld);
  float id = mix(1.0, 0.4, smoothstep(140.0, 200.0, dist));
  gl_FragColor = outColor(col, id);
}
`;

export function createGround(ctx) {
  const THREE = ctx.THREE;
  const mat = makeMaterial(ctx, {
    vertexShader: VERT,
    fragmentShader: FRAG,
    uniforms: { uUnderBlades: { value: ctx.engine.quality.grass > 0 ? 1 : 0 } },
  });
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
  const S = makeSample();

  return {
    name: 'ground',
    material: mat,
    *buildChunk(ch) {
      const terrain = ctx.terrain;
      // heights with a one-cell border, for normals that agree across chunk edges
      const M = N + 3;
      const H = new Float32Array(M * M);
      const paint = new Float32Array((N + 1) * (N + 1) * 4);
      const water = new Float32Array((N + 1) * (N + 1));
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
          }
        }
        yield;
      }
      const pos = new Float32Array((N + 1) * (N + 1) * 3);
      const nor = new Float32Array((N + 1) * (N + 1) * 3);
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
      geo.setIndex(index);
      geo.computeBoundingSphere();
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(ch.x0, 0, ch.z0);
      mesh.matrixAutoUpdate = false;
      mesh.updateMatrix();
      mesh.name = 'ground';
      ch.group.add(mesh);
      // the grid the other modules read (heights at vertices; paint masks; water level, -Infinity if dry)
      ch.grid = {
        n: N,
        step: STEP,
        x0: ch.x0,
        z0: ch.z0,
        heights: pos, // stride 3, y at [k*3+1]
        paint,
        water,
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
      };
      return { dispose() {} };
    },
  };
}
