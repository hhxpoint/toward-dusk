// The sky's bake shaders: everything far is painted ONCE into recolourable masks, here. GLSL ES 1.00 throughout
// (constant loop bounds, no 3D textures, no MRT, RGBA8 targets only), so the same bake runs on WebGL1 phones,
// WeChat and desktop WebGL2 alike.
//
// The cloud heaps (sphere heaps + billows, ray-marched) and the far country (height map -> marched paint) are
// after healing / painted-valley (src/valley/clouds.js, backdrop.js; Patch, MIT). What is new: billows in a 2D
// atlas instead of a 3D texture, puffs in a data texture, a march G-buffer instead of MRT, masks for two sun
// elevations and the moon instead of a coloured cube, and a composition for four headings instead of one view.

export const BAKE_VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = position.xy * 0.5 + 0.5;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

// pack a 0..1 value into three bytes (and back)
const PACK = /* glsl */ `
vec3 pack3(float v) {
  vec3 e = fract(clamp(v, 0.0, 0.999999) * vec3(1.0, 255.0, 65025.0));
  e -= e.yzz * vec3(1.0 / 255.0, 1.0 / 255.0, 0.0);
  return e;
}
float unpack3(vec3 e) { return dot(e, vec3(1.0, 1.0 / 255.0, 1.0 / 65025.0)); }
vec3 hash33(vec3 p3) {
  p3 = fract(p3 * vec3(0.1031, 0.1030, 0.0973));
  p3 += dot(p3, p3.yxz + 33.33);
  return fract((p3.xxy + p3.yxx) * p3.zyx);
}
`;

// ---------------------------------------------------------------------------------------------------- billows
// 64 slices of a tiling 64^3 volume, each slice a 66x66 tile (one texel of wrap border all round), 8x8 tiles in a
// 528x528 atlas. R: round lumps at three sizes (healing's displacement channel); B: a smooth value fbm.
export const BILLOW_FRAG = /* glsl */ `
${PACK}
uniform float uZero; // always 0: keeps the compiler from unrolling loops (compile time on ANGLE/D3D)
varying vec2 vUv;

float lumps(vec3 x, float f) {
  vec3 p = x * f;
  vec3 i0 = floor(p);
  vec3 fr = p - i0;
  float best = 9.0;
  for (int n = 0; n < 27; n++) {
        if (float(n) > 26.5 + uZero) break;
        float fn = float(n);
        vec3 g = vec3(mod(fn, 3.0), mod(floor(fn / 3.0), 3.0), floor(fn / 9.0)) - 1.0;
        vec3 c = mod(i0 + g, f);
        vec3 e = g + hash33(c + f * 17.0) - fr;
        best = min(best, dot(e, e));
      }
  return sqrt(max(0.0, 1.0 - best * 1.5));
}

float lattice(vec3 c, float f) { return hash33(mod(c, f) + f * 3.7).x; }
float value(vec3 x, float f) {
  vec3 p = x * f;
  vec3 i = floor(p);
  vec3 u = p - i;
  u = u * u * (3.0 - 2.0 * u);
  float a = mix(lattice(i, f), lattice(i + vec3(1.0, 0.0, 0.0), f), u.x);
  float b = mix(lattice(i + vec3(0.0, 1.0, 0.0), f), lattice(i + vec3(1.0, 1.0, 0.0), f), u.x);
  float c = mix(lattice(i + vec3(0.0, 0.0, 1.0), f), lattice(i + vec3(1.0, 0.0, 1.0), f), u.x);
  float d = mix(lattice(i + vec3(0.0, 1.0, 1.0), f), lattice(i + vec3(1.0, 1.0, 1.0), f), u.x);
  return mix(mix(a, b, u.y), mix(c, d, u.y), u.z);
}

void main() {
  vec2 texel = floor(vUv * 528.0);
  vec2 tile = floor(texel / 66.0);
  float slice = tile.y * 8.0 + tile.x;
  vec2 k = texel - tile * 66.0;
  vec2 vol = mod(k - 1.0, 64.0);
  vec3 x = (vec3(vol, slice) + 0.5) / 64.0;
  float a = lumps(x, 3.0);
  float b = lumps(x, 6.0);
  float c = lumps(x, 12.0);
  float d = lumps(x, 24.0);
  float v = value(x, 4.0) * 0.57 + value(x, 8.0) * 0.29 + value(x, 16.0) * 0.14;
  gl_FragColor = vec4(min(1.0, a * 0.6 + b * 0.28 + c * 0.12), min(1.0, b * 0.55 + c * 0.3 + d * 0.15), v, min(1.0, c * 0.6 + d * 0.4));
}
`;

// ---------------------------------------------------------------------------------------------------- clouds
const CLOUD_LIB = (maxClouds, perCloud) => /* glsl */ `
${PACK}
uniform sampler2D tBillow;
uniform sampler2D tPuffs;
uniform float uPuffW;
uniform vec4 uClouds[${maxClouds}];    // bounding sphere: centre, radius
uniform vec4 uCloudInfo[${maxClouds}]; // first puff, how many, base (m), billow scale (m)
uniform int uCount;
uniform float uZero; // always 0: keeps the compiler from unrolling loops (compile time on ANGLE/D3D)
uniform vec2 uEl;                      // the strip's lowest and highest elevation, radians
uniform float uTexel;                  // the coverage ramp's width outside a cloud, as an angle
varying vec2 vUv;

// The billows, read so they have no creases where one texel meets the next (healing's billow(), from an atlas).
vec4 billow(vec3 q) {
  q = q * 64.0 + 0.5;
  vec3 i = floor(q);
  vec3 f = q - i;
  f = f * f * (3.0 - 2.0 * f);
  vec2 a = mod(i.xy - 1.0, 64.0) + 1.5 + f.xy;
  float z0 = mod(i.z - 1.0, 64.0);
  float z1 = mod(i.z, 64.0);
  vec2 o0 = vec2(mod(z0, 8.0), floor(z0 / 8.0)) * 66.0;
  vec2 o1 = vec2(mod(z1, 8.0), floor(z1 / 8.0)) * 66.0;
  return mix(texture2D(tBillow, (o0 + a) / 528.0), texture2D(tBillow, (o1 + a) / 528.0), f.z);
}

float smin(float a, float b, float k) {
  float h = max(k - abs(a - b), 0.0) / k;
  return min(a, b) - h * h * k * 0.25;
}

vec4 puffAt(float idx) {
  float u = (idx * 2.0 + 0.5) / uPuffW;
  vec4 a = floor(texture2D(tPuffs, vec2(u, 0.5)) * 255.0 + 0.5);
  vec4 b = floor(texture2D(tPuffs, vec2(u + 1.0 / uPuffW, 0.5)) * 255.0 + 0.5);
  return vec4(a.x * 256.0 + a.y, b.x * 256.0 + b.y, a.z * 256.0 + a.w, b.z * 256.0 + b.w) * (131072.0 / 65535.0) - 65536.0;
}

// Signed distance to the clouds' surface, about (healing's map()). fine: 1 as drawn, 0 for the big forms alone.
float map(vec3 p, float fine, out float base, out float scale) {
  float d = 1e9;
  base = 1200.0;
  scale = 300.0;
  for (int c = 0; c < ${maxClouds}; c++) {
    if (c >= uCount) break;
    vec4 cl = uClouds[c];
    float db = length(p - cl.xyz) - cl.w;
    if (db > 0.0) {
      d = min(d, db + 150.0);
      continue;
    }
    vec4 info = uCloudInfo[c];
    float dc = 1e9;
    for (int i = 0; i < ${perCloud}; i++) {
      if (float(i) >= info.y) break;
      vec4 s = puffAt(info.x + float(i));
      dc = smin(dc, length(p - s.xyz) - s.w, s.w * 0.55);
    }
    float sc = info.w;
    vec3 q = p / (sc * 7.5) + float(c) * 0.37;
    float lump = (0.55 - billow(q).r) * 2.4;
    if (fine > 0.0) lump += (0.55 - billow(q * 2.7 + 0.3).r) * 1.0 + (0.55 - billow(q * 7.3 + 0.7).r) * 0.36;
    dc += sc * lump;
    float under = info.z - p.y + sc * (0.55 * sin(p.x / (sc * 2.3) + float(c)) * sin(p.z / (sc * 1.9) + 1.7) + 0.3 * sin(p.x / (sc * 0.9) + p.z / (sc * 1.2)));
    float kk = sc * 1.3;
    float hh = max(kk - abs(dc - under), 0.0) / kk;
    dc = max(dc, under) + hh * hh * kk * 0.25;
    if (dc < d) {
      d = dc;
      base = info.z;
      scale = sc;
    }
  }
  return d;
}

const float TAU_ = 6.28318531;
vec3 rayDir() {
  float az = vUv.x * TAU_ - 3.14159265;
  float el = mix(uEl.x, uEl.y, vUv.y);
  return vec3(cos(az) * cos(el), sin(el), sin(az) * cos(el));
}
const vec3 EYE = vec3(0.0, 70.0, 0.0);
`;

/** Pass 1: march every ray once; keep where it struck (or nearly) as a 24-bit distance, and the coverage. */
export const CLOUD_MARCH_FRAG = (maxClouds, perCloud) => /* glsl */ `
${CLOUD_LIB(maxClouds, perCloud)}
void main() {
  vec3 rd = rayDir();
  gl_FragColor = vec4(0.0);
  if (rd.y < 0.012) return;
  vec3 ro = EYE;
  float t = (520.0 - ro.y) / rd.y;
  float tEnd = min((14500.0 - ro.y) / rd.y, 56000.0);
  float base, scale;
  float before = t;
  float near = 1e9;
  float tNear = t;
  bool hit = false;
  for (int i = 0; i < 260; i++) {
    if (t > tEnd) break;
    float d = map(ro + rd * t, 1.0, base, scale);
    if (d <= 0.0) { hit = true; break; }
    if (d < near * t) { near = d / t; tNear = t; }
    before = t;
    t += max(d * 0.5, 30.0);
  }
  float alpha = 0.0;
  if (hit) {
    float lo = before;
    float hi = t;
    for (int k = 0; k < 9; k++) {
      float mid = 0.5 * (lo + hi);
      if (map(ro + rd * mid, 1.0, base, scale) > 0.0) lo = mid; else hi = mid;
    }
    t = hi;
    alpha = 1.0;
  } else if (near < uTexel) {
    t = tNear;
    alpha = 1.0 - near / uTexel;
  }
  if (alpha <= 0.0) return;
  gl_FragColor = vec4(pack3(t / 65536.0), alpha);
}
`;

/**
 * Pass 2/3: the masks, from the march. MASK 0 -> (edge, height above base, fold, haze);
 * MASK 1 -> (light for sun A, light for sun B, light for the moon, broad shade).
 * The light/broad terms are healing's paint() (clouds.js), kept as numbers so the hour can colour them.
 */
export const CLOUD_MASK_FRAG = (maxClouds, perCloud) => /* glsl */ `
${CLOUD_LIB(maxClouds, perCloud)}
uniform sampler2D tMarch;
uniform vec3 uSunA, uSunB, uMoon, uSunM;

void main() {
  vec4 g = texture2D(tMarch, vUv);
  gl_FragColor = vec4(0.0);
  if (g.a <= 0.0) return;
  vec3 rd = rayDir();
  float t = unpack3(g.rgb) * 65536.0;
  vec3 p = EYE + rd * t;
  float base, scale, b2, s2;
  map(p, 1.0, base, scale);
  // the surface's normal, from four taps (one call site in a loop: quick to compile)
  vec3 Nf = vec3(0.0);
  for (int k = 0; k < 4; k++) {
    if (float(k) > 3.5 + uZero) break;
    vec3 o = k == 0 ? vec3(1.0, -1.0, -1.0) : k == 1 ? vec3(-1.0, -1.0, 1.0) : k == 2 ? vec3(-1.0, 1.0, -1.0) : vec3(1.0, 1.0, 1.0);
    Nf += o * map(p + o * scale * 0.65, 1.0, b2, s2);
  }
  Nf = normalize(Nf);
  float open = clamp(map(p + Nf * scale * 1.2, 1.0, b2, s2) / (scale * 1.2), 0.0, 1.0);
#if MASK == 0
  float fold = 1.0 - smoothstep(0.1, 0.18, open);
  float h = clamp((p.y - base) / (scale * 2.2), -1.5, 1.0);
  float haze = (1.0 - exp(-t / 46000.0)) * mix(1.0, 0.45, smoothstep(0.03, 0.35, rd.y));
  gl_FragColor = vec4(g.a, (h + 1.5) / 2.5, fold, haze);
#else
  vec3 Ns = vec3(0.0);
  for (int k = 0; k < 4; k++) {
    if (float(k) > 3.5 + uZero) break;
    vec3 o = k == 0 ? vec3(1.0, -1.0, -1.0) : k == 1 ? vec3(-1.0, -1.0, 1.0) : k == 2 ? vec3(-1.0, 1.0, -1.0) : vec3(1.0, 1.0, 1.0);
    Ns += o * map(p + o * scale * 1.2, 0.0, b2, s2);
  }
  Ns = normalize(Ns);
  vec3 N = normalize(Ns * 0.8 + Nf);
  float up = smoothstep(0.0, scale * 7.0, p.y - base);
  vec3 lit = vec3(0.0);
  float broad = 0.0;
  for (int k = 0; k < 4; k++) {
    if (float(k) > 3.5 + uZero) break;
    vec3 sun = k == 0 ? uSunA : k == 1 ? uSunB : k == 2 ? uMoon : uSunM;
    vec3 L = normalize(sun + vec3(0.0, 0.5, 0.0) - normalize(vec3(p.x, 0.0, p.z)) * 0.3);
    float shadow = clamp(-map(p + L * scale * 2.6, 0.0, b2, s2) / (scale * 0.8), 0.0, 1.0) * 0.5;
    shadow += clamp(-map(p + L * scale * 6.5, 0.0, b2, s2) / (scale * 1.4), 0.0, 1.0) * 0.7;
    float li = (dot(N, L) * 0.5 + 0.5) * exp(-shadow * 1.3) + 0.1 * up + 0.04 * (open - 0.5) + 0.1 * N.y;
    if (k == 0) lit.x = li;
    else if (k == 1) lit.y = li;
    else if (k == 2) lit.z = li;
    else broad = (dot(Ns, L) * 0.5 + 0.5) * exp(-shadow) + 0.25 * up + 0.1 * Ns.y + 0.34 * (billow(p / (scale * 16.0) + 0.3).b - 0.5);
  }
  gl_FragColor = vec4(clamp((lit + 0.2) / 1.5, 0.0, 1.0), clamp((broad + 0.4) / 2.0, 0.0, 1.0));
#endif
}
`;

// ---------------------------------------------------------------------------------------------------- far country
const SPAN = '86.0';

const BACK_NOISE = /* glsl */ `
uniform float uZero; // always 0: keeps the compiler from unrolling loops (compile time on ANGLE/D3D)
float hashB(vec2 p) {
  p = 50.0 * fract(p * 0.3183099 + vec2(0.71, 0.113));
  return fract(p.x * p.y * (p.x + p.y));
}
float noise(vec2 x) {
  vec2 p = floor(x);
  vec2 f = fract(x);
  vec2 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  float a = hashB(p);
  float b = hashB(p + vec2(1.0, 0.0));
  float c = hashB(p + vec2(0.0, 1.0));
  float d = hashB(p + vec2(1.0, 1.0));
  return a + (b - a) * u.x + (c - a) * u.y + (a - b - c + d) * u.x * u.y;
}
vec3 voro(vec2 x) {
  vec2 n = floor(x);
  vec2 f = x - n;
  float d1 = 8.0;
  float d2 = 8.0;
  vec2 id = n;
  for (int k = 0; k < 9; k++) {
    if (float(k) > 8.5 + uZero) break;
    float fk = float(k);
    vec2 g = vec2(mod(fk, 3.0), floor(fk / 3.0)) - 1.0;
    vec2 r = g + vec2(hashB(n + g), hashB(n + g + 17.3)) - f;
    float d = dot(r, r);
    if (d < d1) { d2 = d1; d1 = d; id = n + g; }
    else if (d < d2) d2 = d;
  }
  return vec3(sqrt(d2) - sqrt(d1), id);
}
float farmAt(vec2 q) { return smoothstep(0.42, 0.52, noise(q * 0.42 + 11.0)); }
vec3 fieldOf(vec2 q) { return voro(q * 1.9 + 0.6 * vec2(noise(q * 0.7), noise(q * 0.7 + 5.0))); }
vec2 treesAt(vec2 q) {
  float m = noise(q * 1.3 + 3.0) * 0.6 + noise(q * 4.3 + 9.0) * 0.4 + 0.07 * smoothstep(9.5, 12.5, length(q));
  vec3 c = voro(q * 9.0);
  float mass = max(step(0.66, m), step(0.61, m + (hashB(c.yz + 2.0) - 0.5) * 0.12) * step(0.1, c.x));
  vec3 f = fieldOf(q);
  vec3 b = voro(q * 12.0 + 3.0);
  float row = step(f.x, 0.05) * step(0.3, hashB(f.yz + 8.2)) * farmAt(q) * step(0.12, b.x) * step(0.3, hashB(b.yz + 1.0));
  vec3 one = voro(q * 4.5 + 7.0);
  float alone = step(0.8, hashB(one.yz + 5.0)) * step(0.3, one.x) * step(0.36, m);
  vec3 bu = voro(q * 15.0 + 1.0);
  float bush = step(0.95, hashB(bu.yz + 3.0)) * step(0.22, bu.x);
  float dome = max(mass * (0.4 + 0.6 * sqrt(clamp(c.x * 2.2, 0.0, 1.0))), alone * sqrt(clamp((one.x - 0.3) * 4.0, 0.0, 1.0)));
  dome = max(dome, row * 0.75 * sqrt(clamp((b.x - 0.12) * 3.5, 0.0, 1.0)));
  dome = max(dome, bush * 0.4 * sqrt(clamp((bu.x - 0.22) * 4.0, 0.0, 1.0)));
  return vec2(max(max(mass, alone), max(row, bush)), dome);
}
// bearing (radians clockwise from north) of a level direction (x, z)
float bearingOf(vec2 d) { return atan(d.x, -d.y); }
float angDiff(float a, float b) { return mod(a - b + 3.14159265, 6.28318531) - 3.14159265; }
`;

/** The height map of an 86 km square round the run's start, km, packed in two bytes (linear filtering stays exact). */
export const HEIGHT_FRAG = /* glsl */ `
${BACK_NOISE}
varying vec2 vUv;
uniform int uDetail;
uniform vec4 uPeaks[9];   // x km, z km, scale, spread
const mat2 M2 = mat2(0.8, -0.6, 0.6, 0.8);

float ridged(vec2 p, int oct) {
  float a = 0.0;
  float amp = 0.5;
  float w = 1.0;
  for (int i = 0; i < 10; i++) {
    if (i >= oct) break;
    float r = 1.0 - abs(2.0 * noise(p) - 1.0);
    r *= r;
    a += r * amp * w;
    w = clamp(r * 1.7, 0.0, 1.0);
    amp *= 0.5;
    p = M2 * p * 2.07 + 3.7;
  }
  return a;
}

void main() {
  vec2 p = (vUv - 0.5) * ${SPAN};
  float r = length(p);
  vec2 dir = p / max(r, 1e-3);
  // every heading has its own picture: the range swells towards each of them (four-fold, not front-loaded)
  float ahead = 0.8 + 0.2 * cos(4.0 * bearingOf(dir));
  float h = 0.0;
  for (int k = 0; k < 3; k++) {
    float fk = float(k);
    float at = 7.4 + 2.2 * fk + 1.3 * (noise(p * 0.19 + vec2(3.1 + 9.0 * fk, 7.7)) - 0.5) + 0.8 * (noise(p * 0.62 + vec2(5.0 * fk, 2.0)) - 0.5);
    float off = (r - at) / (1.0 + 0.35 * fk);
    float lump = smoothstep(0.2, 0.75, noise(p * (0.42 - 0.07 * fk) + vec2(1.9, 4.3 + 5.0 * fk)));
    float crest = (noise(p * (1.05 - 0.15 * fk) + vec2(7.3 + 4.0 * fk, 1.1)) - 0.5) * 0.34 + (noise(p * 2.3 + vec2(2.0, 9.0 * fk)) - 0.5) * 0.08;
    h = max(h, max((0.42 + 0.62 * fk) * (0.42 + 0.58 * lump) + crest, 0.0) * exp(-off * off));
  }
  vec2 wood = treesAt(p);
  h += 0.055 * wood.x * wood.y * (1.0 - smoothstep(1.45, 1.75, h)) * smoothstep(5.6, 7.0, r) * (1.0 - smoothstep(13.5, 15.0, r));
  vec2 q = p + 1.6 * vec2(noise(p * 0.11 + 3.0), noise(p * 0.11 + 9.0));
  float mass = smoothstep(0.34, 0.6, noise(p * 0.052 + 9.3));
  float band = smoothstep(12.0, 17.5, r) * (1.0 - 0.65 * smoothstep(21.0, 26.0, r));
  float m = ridged(q * 0.095 + vec2(11.3, 1.9), uDetail);
  h += pow(m, 1.25) * 4.4 * (0.22 + 0.78 * mass) * band * ahead;
  // the great peaks, one composition per heading
  for (int k = 0; k < 9; k++) {
    vec4 pk = uPeaks[k];
    vec2 e = p - pk.xy;
    h += exp(-dot(e, e) / pk.w) * (0.7 + 1.6 * m) * pk.z;
  }
  // and a further range, seen through the passes
  h += pow(ridged(p * 0.07 + vec2(31.0, 17.0), 7), 1.2) * 3.6 * smoothstep(25.5, 31.0, r);
  float v = clamp(h / 8.0, 0.0, 0.99999);
  float hi = floor(v * 255.0) / 255.0;
  gl_FragColor = vec4(hi, (v - hi) * 255.0, 0.0, 1.0);
}
`;

const BACK_LIB = /* glsl */ `
${PACK}
${BACK_NOISE}
varying vec2 vUv;
uniform sampler2D tHeight;
uniform float uTexel;  // one texel of the height map, km
uniform vec2 uSide;    // the level direction the sun comes from (fixed azimuth)
uniform vec2 uEl;      // the strip's lowest and highest elevation, radians
uniform float uEye;    // the eye's height, km
uniform vec4 uBankA, uBankB; // per heading N, E, S, W: bearings (rad) of the bank under the peak, and of another length
const float TAU_ = 6.28318531;

float height(vec2 p) {
  vec4 h = texture2D(tHeight, p / ${SPAN} + 0.5);
  return (h.r + h.g / 255.0) * 8.0;
}
float hash3(vec3 p) {
  p = fract(p * vec3(0.1031, 0.1030, 0.0973));
  p += dot(p, p.yxz + 33.33);
  return fract((p.x + p.y) * p.z);
}
vec4 voro3(vec3 x) {
  vec3 n = floor(x);
  vec3 f = x - n;
  float d1 = 8.0;
  float d2 = 8.0;
  vec3 id = n;
  for (int k = 0; k < 27; k++) {
    if (float(k) > 26.5 + uZero) break;
    float fk = float(k);
    vec3 g = vec3(mod(fk, 3.0), mod(floor(fk / 3.0), 3.0), floor(fk / 9.0)) - 1.0;
    vec3 c = n + g;
    vec3 r = g + vec3(hash3(c), hash3(c + 17.3), hash3(c + 41.7)) - f;
    float d = dot(r, r);
    if (d < d1) { d2 = d1; d1 = d; id = c; }
    else if (d < d2) d2 = d;
  }
  return vec4(sqrt(d2) - sqrt(d1), hash3(id + 3.1), hash3(id + 7.7), hash3(id + 12.9));
}

float lengthNear(float b, float c, float w0, float w1) { return 1.0 - smoothstep(w0, w1, abs(angDiff(b, c))); }

// The bank of cloud lying along the ranges' feet (healing's bankAt), in lengths placed for each heading.
float bankAt(float az, float el, out float lit) {
  vec2 round_ = vec2(cos(az), sin(az));
  float top = 0.158 + 0.02 * (noise(round_ * 2.3 + 3.0) - 0.5) * 2.0;
  float h1 = sqrt(abs(2.0 * noise(round_ * 9.0 + 1.7) - 1.0));
  float h2 = sqrt(abs(2.0 * noise(round_ * 27.0 + 5.1) - 1.0));
  float h3 = sqrt(abs(2.0 * noise(round_ * 71.0 + 9.4) - 1.0));
  top += 0.022 * h1 + 0.014 * h2 + 0.006 * h3;
  float b = bearingOf(round_);
  float peak = 0.0;
  float here = 0.0;
  for (int k = 0; k < 4; k++) {
    float pa = k == 0 ? uBankA.x : k == 1 ? uBankA.y : k == 2 ? uBankA.z : uBankA.w;
    float pb = k == 0 ? uBankB.x : k == 1 ? uBankB.y : k == 2 ? uBankB.z : uBankB.w;
    peak = max(peak, lengthNear(b, pa, 0.14, 0.36));
    here = max(here, lengthNear(b, pb, 0.18, 0.42));
  }
  here = max(here, peak);
  top += 0.014 * peak;
  // and here and there between the headings
  float between = smoothstep(0.42, 0.62, abs(angDiff(b, floor(b / 1.5707963 + 0.5) * 1.5707963)));
  here = max(here, smoothstep(0.5, 0.64, noise(round_ * 1.4 + 5.0)) * between);
  top -= (1.0 - here) * 0.26;
  float billow = mix(noise(vec2(round_.x * 38.0, el * 70.0)), noise(vec2(round_.y * 38.0 + 7.0, el * 70.0)), round_.x * round_.x);
  float heap = mix(noise(vec2(round_.x * 15.0 + 2.0, el * 34.0)), noise(vec2(round_.y * 15.0 + 9.0, el * 34.0)), round_.x * round_.x);
  float h4 = sqrt(abs(2.0 * mix(noise(vec2(round_.x * 21.0 + 4.0, el * 46.0)), noise(vec2(round_.y * 21.0 + 8.0, el * 46.0)), round_.x * round_.x) - 1.0));
  float down = top - el;
  lit = step(down - 0.034 * h4 - (billow - 0.5) * 0.02, 0.026) + step(0.6, h4 * (0.55 + 0.45 * heap)) * step(down, 0.09);
  lit = clamp(lit, 0.0, 1.0);
  return smoothstep(0.0, 0.0018, top - el + (billow - 0.5) * 0.008);
}

vec3 normalAt(vec2 p, float e) {
  return normalize(vec3(height(p - vec2(e, 0.0)) - height(p + vec2(e, 0.0)), 2.0 * e, height(p - vec2(0.0, e)) - height(p + vec2(0.0, e))));
}

vec3 rayDir(out float az, out float el) {
  az = vUv.x * TAU_ - 3.14159265;
  el = mix(uEl.x, uEl.y, vUv.y);
  return vec3(cos(az) * cos(el), sin(el), sin(az) * cos(el));
}
`;

/** Far-country pass 1: march the height map once; keep the distance struck. */
export const BACK_MARCH_FRAG = /* glsl */ `
${BACK_LIB}
void main() {
  float az, el;
  vec3 rd = rayDir(az, el);
  vec3 ro = vec3(0.0, uEye, 0.0);
  float flat_ = length(rd.xz);
  float t = 5.0 / flat_;
  float tMax = 41.5 / flat_;
  float before = t;
  bool hit = false;
  for (int i = 0; i < 520; i++) {
    vec3 p = ro + rd * t;
    float dy = p.y - height(p.xz);
    if (dy < 0.0) { hit = true; break; }
    if (t > tMax || (rd.y > 0.0 && p.y > 7.8)) break;
    before = t;
    t += max(0.0045 * t, 0.4 * dy);
  }
  if (!hit) {
    gl_FragColor = vec4(0.0);
    return;
  }
  float lo = before;
  float hi = t;
  for (int k = 0; k < 9; k++) {
    float mid = 0.5 * (lo + hi);
    vec3 q = ro + rd * mid;
    if (q.y - height(q.xz) > 0.0) lo = mid; else hi = mid;
  }
  gl_FragColor = vec4(pack3(hi / 64.0), 1.0);
}
`;

/**
 * Far-country passes 2-4 (healing's paint pass, one output per pass: OUT 0 light, 1 shade + lit, 2 air).
 * Stored as paint, not as a picture: the dome mixes these with each hour's light.
 */
export const BACK_PAINT_FRAG = /* glsl */ `
${BACK_LIB}
uniform sampler2D tMarch;
void main() {
  float az, el;
  vec3 rd = rayDir(az, el);
  vec3 ro = vec3(0.0, uEye, 0.0);
  float flat_ = length(rd.xz);
  vec4 g = texture2D(tMarch, vUv);
  float bankLit;
  float bank = bankAt(az, el, bankLit);
  if (g.a < 0.5) {
    if (rd.y < 0.0) {
      // below the horizon and nothing struck: the plain goes on under the haze
#if OUT == 0
      gl_FragColor = vec4(sqrt(vec3(0.2, 0.3, 0.15)), 1.0);
#elif OUT == 1
      gl_FragColor = vec4(sqrt(vec3(0.2, 0.3, 0.15)), 1.0);
#else
      gl_FragColor = vec4(1.0, 0.0, 0.0, 0.0);
#endif
    } else {
#if OUT == 0
      gl_FragColor = vec4(0.0, 0.0, 0.0, bank);
#elif OUT == 1
      gl_FragColor = vec4(0.0);
#else
      gl_FragColor = vec4(0.0, 0.0, bank, bank * bankLit);
#endif
    }
    return;
  }
  float t = unpack3(g.rgb) * 64.0;
  vec3 p = ro + rd * t;
  float alt = p.y;
  float r = length(p.xz);
  vec3 N = normalAt(p.xz, max(0.014 + 0.0022 * t, uTexel * 2.0));
  float crag = 1.0 - normalAt(p.xz, uTexel).y;

  vec2 vh = rd.xz / flat_;
  vec2 rt = vec2(-vh.y, vh.x);
  float side = clamp(dot(rt, uSide) * 3.0, -1.0, 1.0);
  vec2 lh = normalize(rt * side * 0.9 + uSide * 0.45);
  vec3 L = normalize(vec3(lh.x, 0.45, lh.y));

  float brush = noise(p.xz * 2.3 + 7.0);
  float treeline = 1.5 + 0.3 * brush;
  vec3 Nb = normalAt(p.xz, 0.09);
  float below = (1.0 - smoothstep(treeline - 0.1, treeline + 0.06, alt + crag * 0.3)) * (1.0 - smoothstep(0.5, 0.72, crag));
  float wooded = treesAt(p.xz).x * below;
  vec2 fall = N.xz / max(length(N.xz), 1e-3);
  float wx = fall.x * fall.x;
  float streak = mix(noise(vec2(p.x * 11.0, alt * 1.3 + 4.0)), noise(vec2(p.z * 11.0, alt * 1.3 + 4.0)), wx) * 0.6 + mix(noise(vec2(p.x * 3.7 + 9.0, alt * 0.6)), noise(vec2(p.z * 3.7 + 9.0, alt * 0.6)), wx) * 0.4;
  float meadow = (1.0 - smoothstep(1.9, 2.3, alt + (streak - 0.5) * 0.5)) * (1.0 - smoothstep(0.3, 0.55, crag));
  float rocky = (1.0 - wooded) * (1.0 - 0.9 * meadow);
  float thin = mix(1.0, 0.3, smoothstep(0.25, 2.6, alt));
  float lie = noise(vec2(az * 9.0, 1.0)) - 0.5;
  float mist = smoothstep(10.5, 14.5, r) * (1.0 - smoothstep(0.2, 0.85, alt + lie * 0.4)) * 0.2;
  mist = max(mist, smoothstep(25.0, 29.0, r) * (1.0 - smoothstep(0.6, 1.9, alt + lie * 0.6)) * 0.6);
  float front = bank * smoothstep(14.0, 15.0, r);
  float land = 1.0 - front;

#if OUT == 2
  gl_FragColor = vec4((1.0 - exp(-t * 1000.0 * thin * 0.3 * mix(mix(0.85, 3.0, smoothstep(7.4, 12.0, r)), 1.0, rocky) * 0.00015)) * land, mist * land, front, front * bankLit);
#else
  // the shadow one ridge throws on the next
  float sh = 1.0;
  float ts = 0.05;
  for (int i = 0; i < 40; i++) {
    vec3 q = p + L * ts;
    float dq = q.y - height(q.xz);
    sh = min(sh, 14.0 * dq / ts);
    if (sh < 0.0 || q.y > 7.8) break;
    ts += max(0.04, 0.09 * ts);
  }
  sh = clamp(sh, 0.0, 1.0);
  vec2 contour = vec2(-fall.y, fall.x);
  float hillLit = smoothstep(0.0, 0.22, dot(Nb, L)) * smoothstep(0.25, 0.5, sh);
  float thrown = treesAt(p.xz + L.xz * 0.07).x * below * (1.0 - wooded);

  vec3 fq = vec3(p.x, alt * 1.6, p.z);
  vec4 f1 = voro3(fq * 2.6);
  vec4 f2 = voro3(fq * 7.5 + 5.0);
  vec4 f3 = voro3(fq * 19.0 + 11.0);
  vec2 t1 = f1.yz - 0.5;
  vec2 t2 = f2.yz - 0.5;
  vec2 t3 = f3.yz - 0.5;
  vec3 Nf = normalize(N + (vec3(contour.x, 0.0, contour.y) * (t1.x * 1.0 + t2.x * 0.75 + t3.x * 0.4) + vec3(0.0, t1.y * 0.8 + t2.y * 0.6 + t3.y * 0.35, 0.0)) * rocky);
  float joint = ((1.0 - smoothstep(0.0, 0.05, f1.x)) * 0.8 + (1.0 - smoothstep(0.0, 0.08, f2.x)) * 0.36 + (1.0 - smoothstep(0.0, 0.1, f3.x)) * 0.1) * rocky;
  float tone = f1.w * 0.4 + f2.w * 0.35 + f3.w * 0.25;

  float ndl = dot(Nf, L);
  float crownTurn = dot(normalAt(p.xz, uTexel * 1.5), L);
  vec3 lobe = voro(p.xz * 26.0 + 2.0);
  float tscore = crownTurn * 0.9 + (hashB(lobe.yz + 6.0) - 0.5) * 0.5 + (lobe.x - 0.14) * 0.9;
  float hillTone = mix(hillLit * (1.0 - 0.9 * thrown), smoothstep(-0.02, 0.05, tscore) * smoothstep(0.3, 0.4, sh), wooded);
  float lit = mix(smoothstep(0.0, 0.12, ndl) * smoothstep(0.1, 0.5, sh), hillTone, max(wooded, meadow));

  float deep = smoothstep(2.6, 5.4, alt + (streak - 0.5) * 0.9 + 0.3 * noise(p.xz * 0.45 + 2.0));
  float snow = max(step(fract(f1.y * 7.31 + f1.w * 3.7), deep * 0.62) * (1.0 - 0.85 * smoothstep(0.5, 0.78, crag)), smoothstep(0.93, 1.0, deep));
  snow = max(snow, step(fract(f2.z * 5.17 + f2.w * 2.3), deep * 0.12)) * (1.0 - wooded) * step(0.02, deep);

  vec3 light = mix(vec3(0.38, 0.34, 0.26), vec3(0.68, 0.62, 0.47), tone);
  vec3 shade = mix(vec3(0.25, 0.27, 0.23), vec3(0.43, 0.43, 0.36), tone);
  float stain = smoothstep(0.4, 0.64, noise(p.xz * 1.7 + 11.0) * 0.6 + fract(f2.z * 9.1 + f2.w * 3.3) * 0.4) * (1.0 - smoothstep(2.3, 3.9, alt));
  light = mix(light, vec3(0.4, 0.4, 0.17), stain * 0.8);
  shade = mix(shade, vec3(0.2, 0.26, 0.15), stain * 0.7);
  light *= 1.0 - 0.55 * joint;
  shade *= 1.0 - 0.5 * joint;
  float v1 = noise(p.xz * 0.9 + 1.0);
  float v2 = noise(p.xz * 2.7 + 4.0);
  float s1 = noise(vec2(dot(p.xz, vec2(0.8, 0.6)) * 1.6, dot(p.xz, vec2(-0.6, 0.8)) * 11.0));
  float s2 = noise(vec2(dot(p.xz, vec2(0.96, -0.28)) * 2.2, dot(p.xz, vec2(0.28, 0.96)) * 17.0) + 5.0);
  float round_ = noise(vec2((alt + 0.08 * v1) * 24.0, v2 * 2.0));
  float v = v1 * 0.34 + v2 * 0.2 + s1 * 0.2 + s2 * 0.12 + round_ * 0.14;
  vec3 grassL = mix(vec3(0.17, 0.46, 0.14), vec3(0.27, 0.57, 0.13), smoothstep(0.36, 0.5, v));
  grassL = mix(grassL, vec3(0.42, 0.66, 0.15), smoothstep(0.54, 0.66, v));
  vec3 grassS = mix(vec3(0.08, 0.31, 0.16), vec3(0.13, 0.42, 0.17), smoothstep(0.36, 0.6, v));
  float farmed = farmAt(p.xz) * (1.0 - smoothstep(0.2, 0.4, 1.0 - Nb.y));
  vec3 fld = fieldOf(p.xz);
  float kind = hashB(fld.yz + 1.7);
  vec3 tint = kind < 0.25 ? vec3(1.3, 1.12, 0.9) : kind < 0.5 ? vec3(0.8, 0.92, 1.0) : kind < 0.62 ? vec3(1.75, 1.2, 1.1) : vec3(1.0);
  grassL = mix(grassL, grassL * tint, farmed);
  grassS = mix(grassS, grassS * mix(vec3(1.0), tint, 0.6), farmed);
  float hedge = (1.0 - smoothstep(0.02, 0.05, fld.x)) * step(0.3, hashB(fld.yz + 8.2)) * farmed;
  grassL = mix(grassL, vec3(0.07, 0.27, 0.11), hedge * 0.8);
  grassS = mix(grassS, vec3(0.04, 0.17, 0.11), hedge * 0.8);
  float way = 1.0 - smoothstep(0.004, 0.008, abs(noise(p.xz * 0.5 + 7.0) - 0.5));
  way = max(way, (1.0 - smoothstep(0.004, 0.0075, abs(noise(p.xz * 0.9 + 13.0) - 0.46))) * step(0.45, v1));
  grassL = mix(grassL, vec3(0.62, 0.71, 0.3), way * 0.75);
  grassS = mix(grassS, vec3(0.3, 0.5, 0.3), way * 0.6);
  vec3 d1 = voro(p.xz * 38.0);
  float dh = hashB(d1.yz + 9.0);
  float dab = step(0.2, d1.x);
  grassL = mix(grassL, grassL * vec3(0.72, 0.84, 0.9), dab * step(0.8, dh));
  grassL = mix(grassL, grassL * vec3(1.25, 1.12, 0.85), dab * step(dh, 0.14));
  grassL = mix(grassL, vec3(0.86, 0.82, 0.46), step(0.3, d1.x) * step(0.955, fract(dh * 7.13)));
  grassS *= 1.0 - 0.2 * dab * step(0.8, dh);
  light = mix(light, grassL, meadow * 0.96);
  shade = mix(shade, grassS, meadow * 0.96);
  vec3 cr = voro(p.xz * 9.0);
  float gap = (1.0 - smoothstep(0.0, 0.05, cr.x)) * 0.6;
  vec3 treeL = mix(vec3(0.055, 0.27, 0.12), vec3(0.11, 0.37, 0.13), smoothstep(0.3, 0.36, tscore));
  treeL = mix(treeL, vec3(0.24, 0.5, 0.15), smoothstep(0.62, 0.68, tscore));
  vec3 treeS = mix(vec3(0.022, 0.11, 0.095), vec3(0.045, 0.19, 0.115), smoothstep(-0.4, -0.3, tscore));
  light = mix(light, mix(treeL, vec3(0.03, 0.14, 0.09), gap), wooded);
  shade = mix(shade, mix(treeS, vec3(0.018, 0.085, 0.085), gap), wooded);
  light = mix(light, vec3(1.07, 1.06, 1.03) * (0.94 + 0.08 * tone), snow);
  shade = mix(shade, mix(vec3(0.6, 0.65, 0.72), vec3(0.7, 0.74, 0.8), tone), snow);
  light *= mix(1.0, mix(0.72, 1.05, smoothstep(0.25, 0.6, ndl)), rocky);
  shade *= mix(1.0, mix(0.78, 1.16, smoothstep(0.1, 0.5, dot(Nf, normalize(vec3(-L.x, 1.1, -L.z))))), rocky);
#if OUT == 0
  gl_FragColor = vec4(sqrt(min(light, 1.0)) * land, 1.0);
#else
  gl_FragColor = vec4(sqrt(min(shade, 1.0)) * land, lit * land);
#endif
#endif
}
`;
