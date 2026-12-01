// The sky dome: the hour's gradient, the sun, the moon and the stars, and everything far — two bands of heaped
// cumulus and the far country — looked up by view direction from masks painted once (bake.js) and coloured here
// every frame from the hour's palette (field.skyUniforms). Nothing is ever re-baked for the hour.
//
// Drawn after the opaque world with depth at the far plane, so only uncovered pixels are shaded (early-z).
// The gradient, the sun's glow and the decoding of the far country are after healing / painted-valley
// (src/valley/sky.js, Patch, MIT).
//
// createSky(ctx) -> { mesh, update(dt, camera), bake, pump(ms), ready }. The app pumps the bake behind the loading
// screen (src/app.js) until `ready`; until then the dome shows the bare gradient.

import { makeMaterial } from '../materials.js';
import { createSkyBake, CLOUD_EL, BACK_EL } from './bake.js';
import { createBirds } from './birds.js';
import { MOON_AZ } from '../hours.js';
import { MOON_SHOW_EL } from './layout.js';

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
uniform vec3 uCloudLit, uCloudMid, uCloudShadeC, uCloudUnder;
uniform vec3 uTrueSunDir, uMoonDir, uMoonShow;
uniform float uStars, uSunUp, uMoonUp, uSunMix;
uniform sampler2D tF0, tF1, tN0, tN1, tB0, tB1, tB2;
uniform vec4 uEls;     // cloud strip el0, el1; far-country strip el0, el1 (radians)
uniform vec2 uDrift;   // azimuth drift of the far and the near cloud band (turns)
uniform vec4 uSharp;   // cloud edge gain, far-country edge gain, one pixel as an angle, far-country rows
uniform float uBaked;  // 0 until the bake is done, then 1
uniform float uBeams;  // sunbeams at a low sun
varying vec3 vDir;

vec3 hash33s(vec3 p3) {
  p3 = fract(p3 * vec3(0.1031, 0.1030, 0.0973));
  p3 += dot(p3, p3.yxz + 33.33);
  return fract((p3.xxy + p3.yxx) * p3.zyx);
}

// Stars: one at most per cell of a 3D grid round the sphere (no pinch at the zenith), two sizes, twinkling;
// more of them high up and along a faint band of the milky way.
float starLayer(vec3 d, float K, float dens, float seed) {
  vec3 q = d * K;
  vec3 c = floor(q);
  vec3 h = hash33s(c + seed);
  vec3 h2 = hash33s(c + seed + 19.19);
  if (h2.x > dens) return 0.0;
  vec3 sp = normalize((c + 0.2 + 0.6 * h) / K);
  float ang = length(d - sp);
  float r = uSharp.z * mix(0.55, 1.25, h2.y * h2.y);
  float s = 1.0 - smoothstep(r * 0.35, r, ang);
  float tw = 0.65 + 0.35 * sin(uTime * (0.9 + 2.2 * h2.z) + h.x * 40.0);
  return s * tw * mix(0.35, 1.0, h2.y);
}

vec4 cloudLayer(sampler2D t0, sampler2D t1, vec2 uv, vec3 d, float sd, float md) {
  vec4 m0 = texture2D(t0, uv);
  float a = clamp((m0.r - 0.72) * uSharp.x + 0.5, 0.0, 1.0);
  if (a <= 0.0) return vec4(0.0);
  vec4 m1 = texture2D(t1, uv);
  // healing's paint() tail, from the masks: the light for this sun (between the two baked ones) or the moon
  float light = mix(mix(m1.r, m1.g, uSunMix), m1.b, uMoonUp) * 1.5 - 0.2;
  float broad = m1.a * 2.0 - 0.4;
  float hterm = m0.g * 2.5 - 1.5;
  vec3 inShade = mix(uCloudShadeC, uCloudMid, smoothstep(0.25, 0.85, broad)) * (1.0 - 0.07 * m0.b);
  vec3 cc = mix(inShade, uCloudLit, smoothstep(0.55, 0.6, light));
  cc = mix(uCloudUnder, cc, smoothstep(-0.2, 0.5, hterm + light));
  // towards a low sun the thin parts glow; at night the edges near the moon go silver
  float rim = 1.0 - smoothstep(0.72, 0.98, m0.r);
  cc += uGlow * (pow(sd, 40.0) * 0.6 * rim + pow(sd, 10.0) * 0.12 * (1.0 - smoothstep(0.3, 0.7, light)));
  cc += vec3(0.55, 0.62, 0.85) * uMoonUp * (pow(md, 60.0) * 1.4 * rim + pow(md, 12.0) * 0.12);
  cc = mix(cc, fogColorAt(d), m0.a);
  return vec4(cc, a);
}

void main() {
  vec3 d = normalize(vDir);
  float h = max(d.y, 0.0);
  vec3 col = mix(uHorizon, uMid, smoothstep(0.0, 0.3, pow(h, 0.8)));
  col = mix(col, uZenith, smoothstep(0.18, 0.85, h));
  float sd = max(dot(d, uTrueSunDir), 0.0);
  float md = max(dot(d, uMoonShow), 0.0);
  col += uGlow * (pow(sd, 6.0) * 0.05 + pow(sd, 90.0) * 0.3 + pow(sd, 1400.0) * 1.4) * (0.35 + 0.65 * uSunUp);
  col += uSunColor * smoothstep(0.99975, 0.99989, sd) * 8.0 * uSunUp;

  // the night: stars, a faint milky band, the moon (a soft disc with a little of its seas, and a halo)
  if (uStars > 0.001) {
    vec3 nb = normalize(vec3(0.42, 0.55, 0.72));
    float band = exp(-pow(dot(d, nb) / 0.2, 2.0));
    float cloud = noiseAt(vec2(atan(d.z, d.x) / 6.2831853 * 4.0, d.y * 1.7)).b;
    float milky = band * smoothstep(0.25, 0.75, cloud);
    float hi = smoothstep(0.02, 0.5, d.y);
    float st = starLayer(d, 70.0, 0.16 + 0.3 * hi + 0.35 * band, 3.1) * 1.4 + starLayer(d, 160.0, 0.1 + 0.35 * hi + 0.5 * band, 7.7) * 0.7;
    float fade = smoothstep(0.0, 0.12, d.y);
    col += vec3(0.85, 0.88, 1.0) * st * uStars * fade * 1.5;
    col += vec3(0.1, 0.12, 0.2) * milky * uStars * fade * 0.55;
  }
  if (uMoonUp > 0.001) {
    float ang = length(d - uMoonShow);
    float R = 0.026;
    float disc = 1.0 - smoothstep(R - uSharp.z * 1.2, R + uSharp.z * 0.6, ang);
    // its seas: a few soft grey patches fixed on the disc
    vec3 e = normalize(cross(uMoonShow, vec3(0.0, 1.0, 0.0)));
    vec3 n = cross(e, uMoonShow);
    vec2 q = vec2(dot(d - uMoonShow, e), dot(d - uMoonShow, n)) / R;
    float sea = smoothstep(0.45, 0.7, noiseAt(q * 0.11 + 0.31).b) * 0.22 + smoothstep(0.5, 0.75, noiseAt(q * 0.23 + 0.7).g) * 0.12;
    vec3 moon = vec3(1.25, 1.2, 1.05) * (1.0 - sea);
    col = mix(col, moon, disc * uMoonUp);
    col += vec3(0.32, 0.4, 0.66) * (exp(-ang * 9.0) * 0.32 + exp(-ang * 40.0) * 0.35) * uMoonUp * (1.0 - disc);
  }
  // sunbeams fanning from a low sun, faint
  if (uBeams > 0.001) {
    vec3 t1 = normalize(cross(uTrueSunDir, vec3(0.0, 1.0, 0.0)));
    vec3 t2 = cross(t1, uTrueSunDir);
    float an = atan(dot(d, t2), dot(d, t1));
    float ray = vnoiseW(vec2(an / 6.2831853 * 28.0, uTime * 0.03), 28.0) * 0.65 + vnoiseW(vec2(an / 6.2831853 * 64.0 + 3.0, 0.0), 64.0) * 0.35;
    float beam = smoothstep(0.5, 0.78, ray) * pow(sd, 5.0) * (1.0 - pow(sd, 300.0)) * smoothstep(-0.02, 0.06, d.y);
    col += uGlow * beam * uBeams * 0.16;
  }

  float done = 0.0;
  if (uBaked > 0.5) {
    float az = atan(d.z, d.x) / 6.2831853 + 0.5;
    float el = asin(clamp(d.y, -1.0, 1.0));
    // the far band of cloud, behind the mountains
    float cv = (el - uEls.x) / (uEls.y - uEls.x);
    if (cv > 0.0 && cv < 1.0) {
      vec4 c = cloudLayer(tF0, tF1, vec2(az - uDrift.x, cv), d, sd, md);
      col = mix(col, c.rgb, c.a * (1.0 - smoothstep(0.9, 1.0, cv)));
    }
    // the far country stands in front of them, mixed from its paint with this hour's light
    float v = (el - uEls.z) / (uEls.w - uEls.z);
    if (v < 1.0) {
      vec2 uv = vec2(az, max(v, 0.5 / uSharp.w));
      vec4 b0 = texture2D(tB0, uv);
      if (b0.a > 0.002) {
        vec4 b1 = texture2D(tB1, uv);
        vec4 b2 = texture2D(tB2, uv);
        float inv = 1.0 / b0.a;
        float bank = clamp(b2.b * inv, 0.0, 1.0);
        float w = inv / max(1.0 - bank, 1e-3);
        vec3 ambient = uSkyColor * 0.6 + dot(uSkyColor, vec3(0.38));
        vec3 inLight = b0.rgb * w;
        vec3 inShade = b1.rgb * w;
        float lit = clamp(b1.a * w, 0.0, 1.0);
        lit = mix(lit, smoothstep(0.42, 0.58, lit), 0.5);
        vec3 land = mix(inShade * inShade * ambient, inLight * inLight * (uSunColor * 0.42 + uSkyColor * 0.35), lit);
        vec3 air = fogColorAt(d);
        land = mix(land, air, 1.0 - pow(1.0 - clamp(b2.r * w, 0.0, 0.996), uFogDensity / 0.00015));
        land = mix(land, vec3(0.86, 0.92, 1.0) * (uSkyColor * 0.5 + uSunColor * 0.26), clamp(b2.g * w, 0.0, 1.0));
        vec3 bankShade = uCloudMid * 0.35 + uCloudShadeC * 0.65;
        float bl = clamp(b2.a * inv / max(bank, 1e-3), 0.0, 1.0) * (0.2 + 0.8 * smoothstep(0.04, 0.4, uTrueSunDir.y + uMoonUp * 0.3));
        vec3 cloud = mix(bankShade, uCloudLit, bl);
        land = mix(land, mix(cloud, air, 0.18), bank);
        float cov = clamp((b0.a - 0.5) * uSharp.y + 0.5, 0.0, 1.0);
        col = mix(col, land, cov);
        done = cov * (1.0 - bank);
      }
    }
    // the near band, in front of everything far, drifting faster
    if (cv > 0.0 && cv < 1.0) {
      vec4 c = cloudLayer(tN0, tN1, vec2(az - uDrift.y, cv), d, sd, md);
      col = mix(col, c.rgb, c.a * (1.0 - smoothstep(0.9, 1.0, cv)));
    }
  }
  // below the far country the sky is the haze the land dissolves into
  vec3 haze = fogColorAt(d);
  col = mix(col, haze, smoothstep(uEls.z + 0.012, uEls.z + 0.002, asin(clamp(d.y, -1.0, 1.0))));
  if (uBaked < 0.5) col = mix(col, haze, smoothstep(0.02, -0.04, d.y));
  gl_FragColor = outColor(col, mix(1.0, 0.4, done));
}
`;

export function createSky(ctx) {
  const THREE = ctx.THREE;
  const bake = createSkyBake(ctx);
  const tex = bake.textures;
  const RAD = Math.PI / 180;
  const moonShow = new THREE.Vector3(Math.sin(MOON_AZ) * Math.cos(MOON_SHOW_EL * RAD), Math.sin(MOON_SHOW_EL * RAD), -Math.cos(MOON_AZ) * Math.cos(MOON_SHOW_EL * RAD));
  const own = {
    tF0: { value: tex.far0.texture },
    tF1: { value: tex.far1.texture },
    tN0: { value: tex.near0.texture },
    tN1: { value: tex.near1.texture },
    tB0: { value: tex.back0.texture },
    tB1: { value: tex.back1.texture },
    tB2: { value: tex.back2.texture },
    uEls: { value: new THREE.Vector4(CLOUD_EL[0], CLOUD_EL[1], BACK_EL[0], BACK_EL[1]) },
    uDrift: { value: new THREE.Vector2(0, 0) },
    uSharp: { value: new THREE.Vector4(4, 2, 0.001, bake.sizes.backH) },
    uBaked: { value: 0 },
    uBeams: { value: 0 },
    uMoonShow: { value: moonShow },
  };
  const mat = makeMaterial(ctx, {
    vertexShader: VERT,
    fragmentShader: FRAG,
    uniforms: Object.assign({}, ctx.field.skyUniforms, own),
    side: THREE.BackSide,
    depthWrite: false,
    depthTest: true,
  });
  const mesh = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 4), mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = 1000; // after the opaque world: early-z rejects what the land already covers
  mesh.name = 'sky';
  const birds = createBirds(ctx, moonShow);
  mesh.add(birds.mesh);

  // drift: the far band about a degree a minute, the near band four times that (parallax as the sky moves)
  const DRIFT_FAR = 1 / 360 / 60;
  const DRIFT_NEAR = 4 / 360 / 60;
  const engine = ctx.engine;
  const sky = {
    mesh,
    bake,
    birds,
    get ready() {
      return bake.ready;
    },
    /** Link the bake's programs in parallel at boot (see bake.compileAsync). */
    compileAsync() {
      return bake.compileAsync();
    },
    /** Advance the bake (behind the loading screen). Returns true when it is done. */
    pump(ms = 8) {
      if (bake.ready) return true;
      const done = bake.pump(ms);
      if (done) own.uBaked.value = 1;
      return done;
    },
    update(dt, camera) {
      mesh.position.copy(camera.position);
      mesh.scale.setScalar(camera.far * 0.5);
      const dr = own.uDrift.value;
      dr.x = (dr.x + dt * DRIFT_FAR) % 1;
      dr.y = (dr.y + dt * DRIFT_NEAR) % 1;
      // how many screen pixels a strip texel covers: the gain that keeps a magnified edge one pixel wide
      const pxPerRad = Math.max(1, engine.height) / (camera.fov * RAD);
      const cloudTexPerRad = bake.sizes.cloudW / (Math.PI * 2);
      const backTexPerRad = bake.sizes.backW / (Math.PI * 2);
      const s = own.uSharp.value;
      s.x = Math.max(1.5, (3 * pxPerRad) / cloudTexPerRad);
      s.y = Math.max(1, pxPerRad / backTexPerRad);
      s.z = 1 / pxPerRad;
      // sunbeams while the sun is low and up
      const e = ctx.field.sample.e;
      own.uBeams.value = smooth(-1, 3, e) * (1 - smooth(10, 22, e));
      birds.update(dt, camera);
    },
  };
  ctx.sky = sky;
  return sky;
}

function smooth(a, b, x) {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}
