// The sky dome. FIRST VERSION: gradient, sun glow and disc, moon, stars — the painted clouds and far mountains are
// added by the sky module proper (masks baked once, recoloured per hour). Drawn after the opaque world with
// depth = far plane, so it only shades the pixels nothing else covered (early-z).

import { makeMaterial } from '../materials.js';

const VERT = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = position;
  vec4 p = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0);
  gl_Position = p.xyww;
}
`;

const FRAG = /* glsl */ `
uniform vec3 uZenith, uMid, uHorizon, uGlow;
uniform vec3 uTrueSunDir, uMoonDir;
uniform float uStars, uSunUp, uMoonUp;
varying vec3 vDir;

float starField(vec3 d) {
  // stars on a sphere: cells in (azimuth, elevation), one star per cell at most, twinkling slowly
  float az = atan(d.z, d.x);
  float el = asin(clamp(d.y, -1.0, 1.0));
  vec2 q = vec2(az * 60.0, el * 60.0);
  vec2 id = floor(q);
  vec2 f = fract(q) - 0.5;
  vec4 r = hash42(id + 13.7);
  float on = step(0.82, r.x);
  vec2 c = (r.yz - 0.5) * 0.7;
  float sz = mix(0.035, 0.11, r.w * r.w);
  float star = on * (1.0 - smoothstep(sz * 0.5, sz, length(f - c)));
  float tw = 0.7 + 0.3 * sin(uTime * (1.3 + r.w * 2.0) + r.x * 40.0);
  return star * tw * smoothstep(0.02, 0.2, d.y);
}

void main() {
  vec3 d = normalize(vDir);
  float h = max(d.y, 0.0);
  vec3 col = mix(uHorizon, uMid, smoothstep(0.0, 0.3, pow(h, 0.8)));
  col = mix(col, uZenith, smoothstep(0.18, 0.85, h));
  float sd = max(dot(d, uTrueSunDir), 0.0);
  col += uGlow * (pow(sd, 6.0) * 0.05 + pow(sd, 90.0) * 0.3 + pow(sd, 1400.0) * 1.4) * (0.35 + 0.65 * uSunUp);
  col += uSunColor * smoothstep(0.99975, 0.99992, sd) * 8.0 * uSunUp;
  // the moon: a pale disc with a soft halo
  float md = max(dot(d, uMoonDir), 0.0);
  vec3 moonCol = vec3(1.0, 0.97, 0.88);
  col += moonCol * smoothstep(0.99955, 0.99972, md) * 2.2 * uMoonUp;
  col += vec3(0.32, 0.38, 0.6) * pow(md, 260.0) * 0.6 * uMoonUp;
  col += vec3(0.95, 0.93, 1.0) * starField(d) * uStars * 1.6;
  // below the horizon the sky is the haze the land dissolves into
  vec3 haze = fogColorAt(d);
  col = mix(col, haze, smoothstep(0.02, -0.04, d.y));
  gl_FragColor = outColor(col, 1.0);
}
`;

export function createSky(ctx) {
  const THREE = ctx.THREE;
  const mat = makeMaterial(ctx, {
    vertexShader: VERT,
    fragmentShader: FRAG,
    uniforms: ctx.field.skyUniforms,
    side: THREE.BackSide,
    depthWrite: false,
    depthTest: true,
  });
  const mesh = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 4), mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = 1000; // after the opaque world: early-z rejects what the land already covers
  mesh.name = 'sky';
  return {
    mesh,
    update(dt, camera) {
      mesh.position.copy(camera.position);
      mesh.scale.setScalar(camera.far * 0.5);
    },
  };
}
