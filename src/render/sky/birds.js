// Distant life: a few V-shaped flocks crossing the sky far away by day. One small mesh drawn at the far plane just
// after the dome (so the land hides them); each bird is two thin wing strokes beating in the vertex shader.

import { makeMaterial } from '../materials.js';

const FLOCKS = 3;
const PER = 9;

const VERT = /* glsl */ `
attribute vec4 aB;   // flock, slot in the V, arm (-1, 0, 1), phase
attribute vec3 aW;   // wing side (-1, 1), root 0 / tip 1, edge (-1, 1)
uniform vec4 uFlocks[${FLOCKS}];   // bearing, elevation (rad), heading in the sky (rad), visibility
uniform vec4 uFlockInfo[${FLOCKS}]; // birds, wingbeat (rad/s), span (rad), -
uniform float uPix;
varying vec3 vDirB;
void main() {
  vec4 F = aB.x < 0.5 ? uFlocks[0] : aB.x < 1.5 ? uFlocks[1] : uFlocks[2];
  vec4 I = aB.x < 0.5 ? uFlockInfo[0] : aB.x < 1.5 ? uFlockInfo[1] : uFlockInfo[2];
  if (F.w <= 0.0 || aB.y > I.x - 0.5) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    vDirB = vec3(0.0, 1.0, 0.0);
    return;
  }
  vec3 c = vec3(sin(F.x) * cos(F.y), sin(F.y), -cos(F.x) * cos(F.y));
  vec3 t1 = normalize(vec3(-c.z, 0.0, c.x));
  vec3 t2 = cross(t1, c);
  vec2 fw = vec2(cos(F.z), sin(F.z));
  vec2 sd = vec2(-fw.y, fw.x);
  float span = I.z * F.w;
  float rank = floor((aB.y + 1.0) * 0.5);
  vec2 jit = (vec2(fract(aB.w * 7.13), fract(aB.w * 3.71)) - 0.5) * span * 0.9;
  vec2 o = -fw * rank * span * 2.1 + sd * aB.z * rank * span * 1.7 + jit * step(0.5, rank);
  o += vec2(sin(uTime * 0.7 + aB.w * 9.0), cos(uTime * 0.5 + aB.w * 5.0)) * span * 0.18;
  float flap = sin(uTime * I.y * (0.9 + 0.2 * fract(aB.w * 5.3)) + aB.w * 6.2831853);
  vec2 tip = sd * aW.x * span - fw * 0.3 * span + vec2(0.0, span * (0.18 + 0.42 * flap));
  vec2 wp = o + tip * aW.y;
  vec2 wd = normalize(tip);
  vec2 wn = vec2(-wd.y, wd.x);
  wp += wn * aW.z * max(uPix * 0.75, span * 0.07) * mix(1.15, 0.55, aW.y);
  vec3 dir = normalize(c + t1 * wp.x + t2 * wp.y);
  vDirB = dir;
  vec4 p = projectionMatrix * vec4(mat3(viewMatrix) * dir, 1.0);
  gl_Position = p.xyww;
}
`;

const FRAG = /* glsl */ `
varying vec3 vDirB;
void main() {
  vec3 ink = uSkyColor * 0.22 + vec3(0.045, 0.045, 0.06);
  vec3 col = mix(ink, fogColorAt(normalize(vDirB)), 0.42);
  gl_FragColor = outColor(col, 0.4);
}
`;

export function createBirds(ctx) {
  const THREE = ctx.THREE;
  const pos = [];
  const aB = [];
  const aW = [];
  const index = [];
  let seed = 7;
  const rnd = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  for (let f = 0; f < FLOCKS; f++) {
    for (let k = 0; k < PER; k++) {
      const arm = k === 0 ? 0 : k % 2 ? -1 : 1;
      const ph = rnd();
      for (const side of [-1, 1]) {
        const v0 = pos.length / 3;
        for (const [along, edge] of [
          [0, -1],
          [0, 1],
          [1, -1],
          [1, 1],
        ]) {
          pos.push(0, 0, 0);
          aB.push(f, k, arm, ph);
          aW.push(side, along, edge);
        }
        index.push(v0, v0 + 2, v0 + 1, v0 + 1, v0 + 2, v0 + 3);
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('aB', new THREE.Float32BufferAttribute(aB, 4));
  geo.setAttribute('aW', new THREE.Float32BufferAttribute(aW, 3));
  geo.setIndex(index);
  const flocks = [];
  const info = [];
  for (let i = 0; i < FLOCKS; i++) {
    flocks.push(new THREE.Vector4(0, 0, 0, 0));
    info.push(new THREE.Vector4(0, 9, 0.004, 0));
  }
  const mat = makeMaterial(ctx, {
    vertexShader: VERT,
    fragmentShader: FRAG,
    uniforms: { uFlocks: { value: flocks }, uFlockInfo: { value: info }, uPix: { value: 0.001 } },
    side: THREE.DoubleSide,
    depthWrite: false,
    depthTest: true,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = 1001;
  mesh.name = 'birds';

  // flock state: travelling from (b0, e0) to (b1, e1) over dur seconds
  const st = [];
  for (let i = 0; i < FLOCKS; i++) st.push({ on: false, t: 0, dur: 1, b0: 0, e0: 0, b1: 0, e1: 0 });
  let wait = 4 + rnd() * 6;
  const RAD = Math.PI / 180;

  return {
    mesh,
    update(dt, camera) {
      const e = ctx.field.sample.e;
      const day = e > 1;
      const m = camera.matrixWorld.elements;
      const fb = Math.atan2(-m[8], m[10]); // the camera's bearing (clockwise from north)
      wait -= dt;
      if (wait <= 0) {
        wait = 14 + rnd() * 22;
        const free = st.find((s) => !s.on);
        if (free && day) {
          // cross the view from one side to the other, high or low, slowly (they are far)
          const dir = rnd() < 0.5 ? -1 : 1;
          const spread = (28 + rnd() * 18) * RAD;
          free.on = true;
          free.t = 0;
          free.dur = 38 + rnd() * 26;
          free.b0 = fb - dir * spread;
          free.b1 = fb + dir * (spread * (0.6 + rnd() * 0.6));
          free.e0 = (5 + rnd() * 9) * RAD;
          free.e1 = free.e0 + (rnd() - 0.4) * 6 * RAD;
          const i = st.indexOf(free);
          info[i].set(4 + Math.floor(rnd() * 6), 7 + rnd() * 3, (0.16 + rnd() * 0.08) * RAD, 0);
        }
      }
      for (let i = 0; i < FLOCKS; i++) {
        const s = st[i];
        const F = flocks[i];
        if (!s.on) {
          F.w = 0;
          continue;
        }
        s.t += dt;
        const k = s.t / s.dur;
        if (k >= 1) {
          s.on = false;
          F.w = 0;
          continue;
        }
        const b = s.b0 + (s.b1 - s.b0) * k;
        const el = s.e0 + (s.e1 - s.e0) * k;
        // heading in the sky's tangent plane (x right, y up): along the path
        const hx = (s.b1 - s.b0) * Math.cos(el);
        const hy = s.e1 - s.e0;
        F.set(b, el, Math.atan2(hy, hx), Math.min(1, k * 8, (1 - k) * 8) * (day ? 1 : 0));
      }
      mat.uniforms.uPix.value = ctx.sky ? ctx.sky.mesh.material.uniforms.uSharp.value.z : 0.001;
    },
  };
}
