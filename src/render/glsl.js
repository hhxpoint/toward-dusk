// The shared shader library: one palette, one light, one haze, one finish, for every material in the game.
// GLSL ES 1.00 style (attribute / varying / texture2D / gl_FragColor): three r162 converts it to ES 3.00 on WebGL2,
// so the same source runs on WebGL1 (WeChat) and WebGL2 (desktop) alike.
//
// Derived from healing / painted-valley (src/lib/glsl.js, Patch, MIT): meadowGreen, meadowLight, applyFog,
// walkerShade and the frame's finish are theirs; the night light, the lantern pools, the world-shift wrap and the
// forward finish are new for the runner.
//
// Colour convention: every colour is LINEAR light, authored "as it should be seen". Materials output linear colour
// and an alpha id (see ALPHA below); the frame pass grades it (tiers A/B). In tier C (forward, no render target)
// the FORWARD define makes every material grade its own colour with finish() and write alpha 1.

export const ALPHA = {
  // the hero's parts: a line is drawn where two of these meet, or where one meets the world
  CLOAK: 0.03,
  HAT: 0.06,
  HAIR: 0.09,
  BOOTS: 0.12,
  TROUSERS: 0.15,
  SHIRT: 0.18,
  SKIN: 0.21,
  // cel props that the hero interacts with, inked like him (obstacles, power-ups, the swallow)
  PROP: 0.24,
  PICKUP: 0.27,
  FIGURE_MAX: 0.3, // below this: inked, never painted
  DONE: 0.4, // painted already: the brush leaves it alone (far land, houses, signs)
  PAINT: 1.0, // scenery the brush may paint
};

export const GLSL_COMMON = /* glsl */ `
#ifndef TD_COMMON
#define TD_COMMON
uniform float uTime;
uniform vec3 uCamPos;
uniform vec3 uSunDir;        // the key light: the sun by day, the moon by night (always above the horizon)
uniform vec3 uSunColor;
uniform vec3 uSkyColor;
uniform vec3 uBounceColor;
uniform vec3 uFogColor;
uniform vec3 uFogSunColor;
uniform float uFogDensity;
uniform float uFogFar;       // where the near world has dissolved completely into the sky (chunk horizon)
uniform float uNight;        // 0 by day .. 1 at night: lamps and fireflies come up
uniform float uExposure;
uniform vec4 uWind;          // direction x, z (unit), speed m/s, gust 0..1
uniform vec2 uWindScroll;    // how far the gust field has travelled, metres
uniform vec2 uWorldShift;    // a multiple of 2048 m, subtracted from world xz before any world-space pattern
uniform vec4 uWalker;        // ground under the hero x, z; darkness; shadow length (0 = no shadow)
uniform vec4 uWalker2;       // hero height above ground, brim radius, -, -
uniform vec4 uHeroLamp;      // the lantern at his hip: world x, y, z, strength (it lights the road at night)
uniform vec4 uLamps[4];      // the nearest lit roadside lanterns: x, y, z, strength
uniform float uCloudShade;   // how much a cloud's shadow darkens the land (0..1)
uniform vec4 uHat;          // the wanderer's hat brim as a disc: centre xyz, radius (0 when he is bare-headed)
uniform vec3 uHatN;         // its up
uniform sampler2D tNoise;    // 256x256 RGBA tiling value-noise fbm (one octave band per channel)

const float TAU = 6.28318531;
const vec3 LAMP_WARM = vec3(1.0, 0.62, 0.26);

// world xz with the large part taken off, so float hashes and noise stay precise on a long run
vec2 wxz(vec3 world) { return world.xz - uWorldShift; }

float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

vec4 hash42(vec2 p) {
  vec4 p4 = fract(vec4(p.xyxy) * vec4(0.1031, 0.1030, 0.0973, 0.1099));
  p4 += dot(p4, p4.wzxy + 33.33);
  return fract((p4.xxyz + p4.yzzw) * p4.zywx);
}

// Value noise, analytic (usable in vertex shaders without a texture). The lattice wraps every 'cells' cells, so a
// pattern of scale S metres repeats every S*cells metres: keep S*cells = 2048 (or a divisor of it) and the world
// shift (uWorldShift, whole 2048 m tiles) is seamless. RULE: every world-space pattern repeats at a power of two.
float vnoiseW(vec2 p, float cells) {
  vec2 i = floor(p);
  vec2 f = p - i;
  f = f * f * (3.0 - 2.0 * f);
  vec2 i0 = mod(i, cells);
  vec2 i1 = mod(i + 1.0, cells);
  return mix(mix(hash12(i0), hash12(vec2(i1.x, i0.y)), f.x), mix(hash12(vec2(i0.x, i1.y)), hash12(i1), f.x), f.y);
}
float vnoise(vec2 p) { return vnoiseW(p, 4096.0); }

// the noise texture: .r fine, .g medium, .b broad, .a another broad band; tiles every 256 texels
vec4 noiseAt(vec2 p) { return texture2D(tNoise, p); }

// 0 in a lull to 1 in a gust: two fields riding the wind (healing's gustAt, analytic so vertex shaders can use it)
float gustAt(vec2 xz) {
  float g = vnoiseW((xz - uWindScroll) / 64.0, 32.0) * 0.68 + vnoiseW((xz - uWindScroll * 0.62) / 16.0 + 0.37, 128.0) * 0.32;
  return smoothstep(0.3, 0.74, g);
}

// 1 in the open, less under a cloud's shadow: summer cumulus shadows the size of fields, drifting with the wind
float openAt(vec2 xz) {
  vec2 p = (xz - uWindScroll * 2.6) / 1024.0;
  float c = noiseAt(p).b * 0.7 + noiseAt(p * 2.7 + 0.19).a * 0.3;
  return 1.0 - uCloudShade * smoothstep(0.47, 0.6, c);
}

// The hero's shadow: his shape lying away from the sun (legs, then the bell of the cloak, then the shoulders) with
// the hat's brim as a disc at its end, a clean painted edge, and a little less weight toward the tip. It shrinks
// and fades while he is in the air.
float walkerShade(vec2 xz) {
  if (uWalker.w <= 0.0) return 1.0;
  float h = uWalker2.x;
  vec2 d = xz - uWalker.xy;
  vec2 away = -normalize(uSunDir.xz + vec2(1e-5));
  float along = clamp(dot(d, away), 0.0, uWalker.w);
  float s = along / uWalker.w; // 0 at his feet .. 1 at his hat
  float r = length(d - away * along);
  float grow = 1.0 + 0.25 * h;
  float wide = mix(0.14, 0.4, smoothstep(0.16, 0.4, s));
  wide = mix(wide, 0.22, smoothstep(0.8, 0.96, s)) * grow;
  float body = 1.0 - smoothstep(wide, wide + 0.12 * grow, r);
  float hat = 1.0 - smoothstep(uWalker2.y - 0.05, uWalker2.y + 0.05, length(d - away * uWalker.w * 1.03));
  float dark = uWalker.z * (1.0 - 0.55 * smoothstep(0.0, 2.6, h)) * mix(1.0, 0.72, s);
  return 1.0 - dark * max(body, hat);
}

// The brim's shadow, for the wanderer's own materials: does the way from this point to the sun pass through the
// brim's disc? With the sun high his face, neck and shoulders sit in it; as it sinks the shadow slides off him.
float brimShade(vec3 p) {
  if (uHat.w <= 0.0) return 0.0;
  float dn = dot(uSunDir, uHatN);
  if (dn < 0.06) return 0.0;
  float t = dot(uHat.xyz - p, uHatN) / dn;
  if (t <= 0.0) return 0.0;
  float r = length(p + uSunDir * t - uHat.xyz);
  return 1.0 - smoothstep(uHat.w - 0.03, uHat.w + 0.03, r);
}

float cloudAt(vec2 xz, vec2 wxzp) { return openAt(wxzp) * walkerShade(xz); }

// Warm light from his hip lantern and from lit roadside lanterns, for the night. Returns light to ADD (linear).
vec3 lampLight(vec3 world) {
  vec3 add = vec3(0.0);
  vec3 d = world - uHeroLamp.xyz;
  add += LAMP_WARM * uHeroLamp.w / (1.0 + dot(d, d) * 0.45);
  for (int i = 0; i < 4; i++) {
    vec4 l = uLamps[i];
    if (l.w <= 0.0) continue;
    vec3 e = world - l.xyz;
    add += LAMP_WARM * l.w / (1.0 + dot(e, e) * 0.16);
  }
  return add * uNight;
}

// Distance haze, warmer towards the sun, thinner up high; and past uFogFar the near world has become the sky.
vec3 fogColorAt(vec3 dir) {
  float toSun = pow(max(dot(dir, uSunDir), 0.0), 6.0);
  return mix(uFogColor, uFogSunColor, toSun);
}

vec3 applyFog(vec3 c, vec3 world) {
  vec3 d = world - uCamPos;
  float dist = length(d);
  float thin = mix(1.0, 0.3, smoothstep(250.0, 2400.0, world.y));
  float f = 1.0 - exp(-dist * uFogDensity * thin * 2.2);
  f = max(f, smoothstep(uFogFar * 0.62, uFogFar, dist));
  return mix(c, fogColorAt(d / max(dist, 1e-3)), clamp(f, 0.0, 1.0));
}

// Moonlight is not a spotlight: at night a paint keeps its hue and loses its chroma, and everything sits a little
// lower so the road and the lamps stay the brightest things on screen.
vec3 nightPaint(vec3 c) {
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  vec3 night = mix(vec3(l), vec3(0.55, 0.66, 1.0) * l * 1.15, 0.62);
  return mix(c, night, uNight * 0.72) * (1.0 - 0.18 * uNight);
}

// The meadow as it is painted: three greens chosen by tone (healing).
vec3 meadowGreen(float tone) {
  vec3 c = mix(vec3(0.05, 0.25, 0.07), vec3(0.15, 0.46, 0.085), smoothstep(0.2, 0.5, tone));
  c = mix(c, vec3(0.3, 0.57, 0.12), smoothstep(0.56, 0.9, tone));
  return nightPaint(c);
}

// The light a green gets: near-neutral sun, and a painter's blue in the shade (healing). At night the moon's
// key colour flows through uSunColor / uSkyColor, so nothing else needs to change.
vec3 meadowLight(float shade) {
  vec3 sun = mix(uSunColor, vec3(dot(uSunColor, vec3(0.333))), 0.3) * 0.42 + uSkyColor * 0.35;
  float lum = dot(uSkyColor, vec3(0.333));
  vec3 sky = mix(vec3(0.4, 0.74, 0.95), uSkyColor / max(lum, 0.01) * 0.62, 0.35) * (lum * 1.9 + 0.06);
  return mix(sky * 0.85, sun, smoothstep(0.25, 0.95, shade));
}

// Broad yellower / bluer patches and darker clover, as a painter lays a meadow in.
vec3 meadowTint(vec2 p) {
  float a = noiseAt(p / 512.0).a;
  float b = noiseAt(p / 32.0 + 0.23).r;
  float w = smoothstep(0.3, 0.7, a * 0.6 + b * 0.4);
  vec3 t = mix(vec3(0.8, 0.96, 1.1), vec3(1.2, 1.06, 0.76), w);
  float c = noiseAt(p / 16.0 + 0.61).g;
  return t * mix(vec3(1.0), vec3(0.72, 0.87, 0.96), smoothstep(0.6, 0.72, c));
}

// Cel light for things that are painted as solid forms (props, trunks, stones, houses): two lights, a clean turn.
// lit / shade are the two paints (shade mixed as it should look, not the lit one darkened).
vec3 celPaint(vec3 litPaint, vec3 shadePaint, vec3 N, float open) {
  float lit = smoothstep(0.0, 0.035, dot(N, uSunDir) + 0.06) * open;
  vec3 sun = uSunColor * 0.42 + uSkyColor * 0.3;
  float grey = dot(uSkyColor, vec3(0.333));
  vec3 sky = mix(uSkyColor, vec3(grey), 0.8) * 1.15 + 0.2 * (1.0 - uNight * 0.8);
  return mix(shadePaint * sky, litPaint * sun, lit);
}

// The shade paint a painter would mix for a lit paint (healing's measured rule of thumb).
vec3 shadeOf(vec3 lit) { return lit * vec3(0.55, 0.5, 0.7); }

// The third tone, added after the lit and the shade: where the form turns away from the eye the sky still
// reaches it. It is the paint's own hue, a little of the lit colour carried into the shade, so a round thing
// reads as round even when the whole of it is in shadow. V is the unit vector to the eye.
vec3 rimPaint(vec3 litPaint, vec3 shadePaint, vec3 N, vec3 V, float k) {
  float lit = smoothstep(0.0, 0.035, dot(N, uSunDir) + 0.06);
  float rim = smoothstep(0.5, 0.92, 1.0 - abs(dot(N, V))) * (1.0 - lit * 0.7);
  float grey = dot(uSkyColor, vec3(0.333));
  vec3 sky = mix(uSkyColor, vec3(grey), 0.8) * 1.15 + 0.2 * (1.0 - uNight * 0.8);
  return max(litPaint - shadePaint, 0.0) * sky * rim * k;
}

// The frame's finish, for tier C where there is no frame pass: vignette is skipped (no screen position here).
vec3 toSrgb(vec3 c) { return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); }
vec3 finish(vec3 c) {
  c *= uExposure;
  vec3 hi = max(c - 0.62, 0.0);
  c = min(c, 0.62) + 0.38 * (1.0 - exp(-hi / 0.38));
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  c = toSrgb(max(mix(vec3(l), c, 1.06), 0.0));
  return vec3(0.037, 0.040, 0.073) + c * vec3(0.961, 0.932, 0.852);
}

// Every material ends with this: linear colour + its alpha id, or the finished colour in tier C.
vec4 outColor(vec3 c, float id) {
#ifdef FORWARD
  return vec4(finish(c), 1.0);
#else
  return vec4(c, id);
#endif
}

// Additive light (motes, lamp glows, sparkles). Use with BLEND.ADD (materials.js): the alpha ids underneath are kept.
vec4 glowOut(vec3 c, float a) {
#ifdef FORWARD
  return vec4(toSrgb(min(c * uExposure * a, vec3(1.0))), 0.0);
#else
  return vec4(c * a, 0.0);
#endif
}

// Ordinary see-through paint (petals, smoke, water). Use with BLEND.MIX: colour blends, alpha ids are kept.
vec4 mixOut(vec3 c, float a) {
#ifdef FORWARD
  return vec4(finish(c), a);
#else
  return vec4(c, a);
#endif
}
#endif
`;

/** Prepend the common library (and the tier define) to a fragment or vertex shader body. */
export function withCommon(src) {
  return GLSL_COMMON + '\n' + src;
}
