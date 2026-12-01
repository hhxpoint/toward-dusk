// The particle shaders: one vertex shader for every kind (camera-facing cards, streaks stretched along their motion
// as seen, flat rings, shafts along the light), and two fragment shaders — light (additive: sparks, the stream into a
// lantern, fireflies, rings, blooms, shafts) and paint (see-through: dust, petals, leaves, dandelion seeds, chaff,
// butterflies, dragonflies, wind lines, lantern paper). Shapes are drawn analytically: no textures.
//
// Wind-borne fluff (sign of the phase < 0) comes with the gusts and is gone in the lulls, and paint is lit like
// healing's seed fluff — after healing / painted-valley (Patch, MIT): src/valley/dressing.js.
//
// GLSL ES 1.00 style (attribute / varying / gl_FragColor); constant loop bounds; no derivatives.

import { GLSL_DIRT } from '../materials.js';

/** Kinds drawn by the light pool (additive). */
export const GK = { SPARK: 0, STREAK: 1, FIREFLY: 2, RING: 3, BLOOM: 4, RAY: 5 };
/** Kinds drawn by the paint pool (see-through). */
export const PK = { DUST: 0, PETAL: 1, LEAF: 2, SEED: 3, SLIVER: 4, BUTTERFLY: 5, DRAGONFLY: 6, WIND: 7, PAPER: 8 };

/** Pack a linear colour (each channel 0..1) into one float the vertex shader unpacks (8 bits a channel). */
export function packRgb(r, g, b) {
  const q = (v) => Math.max(0, Math.min(255, Math.round(v * 255)));
  return q(r) * 65536 + q(g) * 256 + q(b);
}

export const PARTICLE_VERT = /* glsl */ `
attribute vec4 aP;   // world position, size (half extent, m)
attribute vec4 aV;   // velocity (m/s) or heading; angle (rad) or seconds of motion a streak shows
attribute vec4 aK;   // kind, alpha, packed colour, phase (negative: wind-borne fluff)
uniform float uPx;      // metres per pixel at a depth of 1 m
uniform vec3 uCamVel;   // the camera's velocity: streaks show motion as seen
varying vec4 vQS;    // shape coordinates, streak length / width, brush guard
varying vec4 vK;     // kind, alpha, phase, size in pixels
varying vec4 vFog;   // the haze laid over it (colour * amount), and how much of it shows through
varying vec3 vCol;
#ifndef GLOW
varying vec3 vSky;   // light no shadow takes away: sky, lamps
varying vec3 vSun;   // light a cloud or his shadow takes away
varying vec3 vWorld;
#endif

vec3 unpackRgb(float v) {
  float r = floor(v / 65536.0);
  float g = floor((v - r * 65536.0) / 256.0);
  float b = v - r * 65536.0 - g * 256.0;
  return vec3(r, g, b) / 255.0;
}

vec2 rot2(vec2 q, float a) {
  float c = cos(a);
  float s = sin(a);
  return vec2(c * q.x - s * q.y, s * q.x + c * q.y);
}

void main() {
  float kind = aK.x;
  float alpha = aK.y;
  float ph = abs(aK.w);
  vec3 c = aP.xyz;
  float size = aP.w;
  vec2 q = position.xy;
#ifndef GLOW
  if (aK.w < 0.0) {
    // seed fluff and petals ride the gusts: more of them, a little higher, where the gust is
    float g = gustAt(wxz(c));
    alpha *= 0.3 + 0.7 * smoothstep(0.3, 0.8, g);
    c.y += g * 0.45;
  }
#endif
  vec4 vc = viewMatrix * vec4(c, 1.0);
  float depth = max(-vc.z, 0.05);
  float pxm = depth * uPx;
  // never smaller than a pixel or two, or it shimmers: grow it and thin it instead
  float s = max(size, pxm * MIN_PX);
  alpha *= size / s;
  float ratio = 1.0;
  float guard = 0.0;
  bool placed = false;
#ifdef GLOW
  if (kind > 2.5 && kind < 3.5) {
    // RING: lies flat around him
    vc = viewMatrix * vec4(c + vec3(q.x, 0.0, q.y) * size, 1.0);
    placed = true;
  } else if (kind > 4.5) {
    // RAY: a shaft along the light, turned to the eye about its own axis
    vec3 axis = normalize(-uSunDir);
    vec3 side = normalize(cross(axis, normalize(uCamPos - c)) + vec3(1e-5, 0.0, 0.0));
    vc = viewMatrix * vec4(c + side * q.x * aV.x + axis * q.y * size, 1.0);
    ratio = size / max(aV.x, 1e-3);
    placed = true;
  }
  guard = (kind < 2.5) ? 1.0 : 0.0;
#endif
  if (!placed) {
#ifdef GLOW
    bool streak = kind > 0.5 && kind < 1.5;
    bool heading = false;
#else
    bool streak = kind > 6.5 && kind < 7.5;
    bool heading = kind > 5.5 && kind < 6.5;
#endif
    if (streak) {
      // the way it moved over the last aV.w seconds, as the (moving) eye saw it
      vec3 rel = mat3(viewMatrix) * (aV.xyz - uCamVel) * aV.w;
      vec3 tail = vc.xyz - rel;
      float zt = max(-tail.z, 0.05);
      vec2 d = (vc.xy / depth - tail.xy / zt) * depth;
      float l = length(d);
      vec2 dir = l > 1e-6 ? d / l : vec2(1.0, 0.0);
      l = min(l, s * 60.0);
      float halfL = 0.5 * l + s;
      ratio = halfL / s;
      vc.xy += -0.5 * dir * l + dir * q.x * halfL + vec2(-dir.y, dir.x) * q.y * s;
    } else if (heading) {
      // a body that points where it is going (dragonflies)
      vec3 h1 = (viewMatrix * vec4(c + aV.xyz * 0.3, 1.0)).xyz;
      vec2 d = h1.xy / max(-h1.z, 0.05) - vc.xy / depth;
      float l = length(d);
      vec2 dir = l > 1e-6 ? d / l : vec2(1.0, 0.0);
      vc.xy += (dir * q.x + vec2(-dir.y, dir.x) * q.y) * s;
    } else {
      vec2 p = q;
#ifndef GLOW
      // petals, leaves, chaff and paper turn over as they fall
      if ((kind > 0.5 && kind < 2.5) || (kind > 3.5 && kind < 4.5) || kind > 7.5) p.y *= 0.26 + 0.74 * abs(sin(aV.w * 0.7 + ph * 6.283));
      // butterflies: the wings beat
      if (kind > 4.5 && kind < 5.5) p.x *= 0.16 + 0.84 * abs(cos(uTime * (12.0 + 7.0 * ph) + ph * 40.0));
#endif
      vc.xy += rot2(p, aV.w) * s;
    }
  }
  // nothing that drifts right past the lens may cover it
  alpha *= smoothstep(0.22, 0.75, depth);
  vec3 f0 = applyFog(vec3(0.0), c);
  vec3 f1 = applyFog(vec3(1.0), c);
  vFog = vec4(f0, clamp(f1.g - f0.g, 0.0, 1.0));
  vQS = vec4(q, ratio, guard);
  vK = vec4(kind, alpha, ph, s / pxm);
  vCol = unpackRgb(aK.z);
#ifdef GLOW
  if (kind > 4.5) vCol *= uSunColor * 0.4; // shafts are the sun's own light
#else
  // healing's fluff light: the sun on it (cloud shadows take it), the sky's light in it; thin things glow when the
  // low sun stands behind them; the lanterns warm whatever drifts near them at night
  float back = pow(max(dot(normalize(c - uCamPos), uSunDir), 0.0), 5.0);
  float thin = (kind > 0.5 && kind < 5.5) || kind > 7.5 ? 1.0 : 0.0;
  vSun = uSunColor * (0.33 + 0.34 * back * thin);
  vSky = uSkyColor * 0.55 + lampLight(c) * 0.85;
  vWorld = c;
#endif
  gl_Position = projectionMatrix * vc;
}
`;

export const GLOW_FRAG = /* glsl */ `
varying vec4 vQS;
varying vec4 vK;
varying vec4 vFog;
varying vec3 vCol;

void main() {
  float kind = vK.x;
  vec2 q = vQS.xy;
  float px = max(vK.w, 1.0);
  float r2 = dot(q, q);
  float g = 0.0;
  if (kind < 0.5) {
    // SPARK: a hot point in a soft halo
    float core = max(0.18, 1.25 / px);
    g = exp(-r2 / (core * core)) + 0.3 * exp(-r2 * 5.5);
    g *= 1.0 - smoothstep(0.6, 1.0, r2);
  } else if (kind < 1.5) {
    // STREAK: a capsule of light, brightest at the head
    float k = vQS.z;
    float x = q.x * k;
    float dx = max(abs(x) - (k - 1.0), 0.0);
    float d2 = dx * dx + q.y * q.y;
    float w = max(0.3, 1.1 / px);
    g = (exp(-d2 / (w * w)) + 0.22 * exp(-d2 * 3.0)) * mix(0.18, 1.0, smoothstep(-k, k * 0.8, x));
    g *= 1.0 - smoothstep(0.65, 1.0, d2);
  } else if (kind < 2.5) {
    // FIREFLY: a small warm-green body and a wide, faint glow
    float core = max(0.13, 1.1 / px);
    g = exp(-r2 / (core * core)) * 1.15 + 0.3 * exp(-r2 * 7.0) + 0.06 * exp(-r2 * 1.6);
    g *= 1.0 - smoothstep(0.55, 1.0, r2);
  } else if (kind < 3.5) {
    // RING: a thin bright band and a soft inner wash
    float r = sqrt(r2);
    float band = (r - 0.86) / 0.055;
    float wash = (r - 0.72) / 0.2;
    g = exp(-band * band) + 0.22 * exp(-wash * wash);
    g *= 1.0 - smoothstep(0.94, 1.0, r);
  } else if (kind < 4.5) {
    // BLOOM: light swelling in the air
    g = exp(-r2 * 4.2) * (1.0 - smoothstep(0.55, 1.0, r2)) + 0.5 * exp(-r2 * 16.0);
  } else {
    // RAY: a soft shaft, fading at both ends and to its edges, a little uneven along its length
    float across = 1.0 - smoothstep(0.15, 1.0, abs(q.x));
    float along = smoothstep(-1.0, -0.35, q.y) * (1.0 - smoothstep(0.2, 1.0, q.y));
    g = across * across * along * (0.8 + 0.2 * sin(q.y * 9.0 + vK.z * 20.0));
  }
  float a = g * vK.y;
  if (a < 0.0015) discard;
  vec3 col = vCol * vFog.w;
#ifdef FORWARD
  gl_FragColor = glowOut(col, a);
#else
  // the bright middle of a point of light is marked "painted already" (ALPHA.DONE, by a MIN blend on alpha that can
  // only lower PAINT): the brush must not smear a firefly away. Figure ids below it are untouched.
  gl_FragColor = vec4(col * a, mix(1.0, 0.4, vQS.w * step(0.28, a)));
#endif
}
`;

export const PAINT_FRAG = /* glsl */ `
${GLSL_DIRT}
varying vec4 vQS;
varying vec4 vK;
varying vec4 vFog;
varying vec3 vCol;
varying vec3 vSky;
varying vec3 vSun;
varying vec3 vWorld;

void main() {
  float kind = vK.x;
  vec2 q = vQS.xy;
  float ph = vK.z;
  float cov = 0.0;
  vec3 paint = vCol;
  if (kind < 0.5) {
    // DUST: a puff laid in with a few strokes; lit on top, a cooler shade beneath
    float r = length(q);
    float an = atan(q.y, q.x);
    float edge = 0.8 + 0.1 * sin(an * 3.0 + ph * 37.0) + 0.06 * sin(an * 5.0 - ph * 23.0);
    cov = (1.0 - smoothstep(edge * 0.42, edge, r)) * (0.78 + 0.22 * (1.0 - r));
    paint *= mix(vec3(0.8, 0.8, 0.88), vec3(1.06), smoothstep(-0.75, 0.55, q.y));
  } else if (kind < 1.5) {
    // PETAL: an oval with a notch at its tip, deeper in colour at the foot
    float d = length(vec2(q.x * 1.7, q.y + 0.06 * q.x * q.x));
    cov = 1.0 - smoothstep(0.78, 1.0, d);
    cov *= 1.0 - (1.0 - smoothstep(0.0, 0.14, abs(q.x))) * smoothstep(0.66, 0.9, q.y);
    paint *= mix(0.8, 1.05, smoothstep(-1.0, 0.45, q.y));
  } else if (kind < 2.5) {
    // LEAF: a pointed leaf with a vein, one half in the light
    float y = q.y;
    float w = 0.5 * (1.0 - y * y) * (1.0 + 0.3 * y);
    cov = (1.0 - smoothstep(w - 0.1, w + 0.02, abs(q.x))) * (1.0 - smoothstep(0.9, 1.0, abs(y)));
    float stalk = (1.0 - smoothstep(0.025, 0.06, abs(q.x))) * (1.0 - smoothstep(-0.8, -0.72, y)) * step(-1.0, y);
    cov = max(cov, stalk);
    float vein = 1.0 - smoothstep(0.0, 0.05, abs(q.x));
    paint *= mix(0.86, 1.06, step(0.0, q.x)) * (1.0 - 0.25 * vein);
  } else if (kind < 3.5) {
    // SEED: a dandelion seed, a pale tuft of hairs on a beak with the seed at its foot
    vec2 p = q - vec2(0.0, 0.32);
    float r = length(p);
    float an = atan(p.x, p.y);
    float hairs = 0.55 + 0.45 * pow(abs(cos(an * 7.0 + ph * 20.0)), 3.0);
    float tuft = (1.0 - smoothstep(0.2, 0.66, r)) * mix(1.0, hairs, smoothstep(0.12, 0.45, r)) * (0.55 + 0.45 * smoothstep(-0.4, 0.1, p.y));
    tuft = max(tuft, 1.0 - smoothstep(0.06, 0.2, r));
    float beak = (1.0 - smoothstep(0.012, 0.045, abs(q.x))) * step(-0.72, q.y) * step(q.y, 0.3);
    float seed = 1.0 - smoothstep(0.55, 1.0, length((q - vec2(0.0, -0.82)) * vec2(13.0, 6.0)));
    cov = max(tuft * 0.92, max(beak * 0.55, seed));
    paint = mix(paint, vec3(0.42, 0.3, 0.18), seed * (1.0 - tuft));
  } else if (kind < 4.5) {
    // SLIVER: chaff, a blade of grass, a scrap of straw
    cov = 1.0 - smoothstep(0.7, 1.0, length(vec2(q.x * 4.2, q.y)));
    paint *= mix(0.84, 1.06, q.x * 0.5 + 0.5);
  } else if (kind < 5.5) {
    // BUTTERFLY: fore and hind wings either side of a dark body; dark tips on some
    vec2 p = vec2(abs(q.x), q.y);
    float fore = length((p - vec2(0.45, 0.2)) * vec2(1.05, 1.3));
    float hind = length((p - vec2(0.32, -0.33)) * vec2(1.25, 1.45));
    float wing = max(1.0 - smoothstep(0.4, 0.5, fore), 1.0 - smoothstep(0.28, 0.37, hind));
    float body = (1.0 - smoothstep(0.04, 0.08, p.x)) * (1.0 - smoothstep(0.42, 0.55, abs(q.y)));
    cov = max(wing, body);
    float tip = (1.0 - smoothstep(0.1, 0.2, length(p - vec2(0.75, 0.43)))) * step(0.5, fract(ph * 7.0));
    paint = mix(paint, paint * 0.25, tip * 0.8);
    paint = mix(paint, vec3(0.14, 0.11, 0.09), body * (1.0 - wing));
  } else if (kind < 6.5) {
    // DRAGONFLY: a long thin body, a head, two pairs of glassy wings
    float body = (1.0 - smoothstep(0.035, 0.065, abs(q.y))) * step(-0.95, q.x) * step(q.x, 0.6);
    float head = 1.0 - smoothstep(0.07, 0.11, length(q - vec2(0.66, 0.0)));
    vec2 w1 = vec2(q.x - 0.3, abs(q.y) - 0.47);
    vec2 w2 = vec2(q.x - 0.08, abs(q.y) - 0.45);
    float wings = max(1.0 - smoothstep(0.75, 1.0, length(w1 * vec2(8.5, 2.1))), 1.0 - smoothstep(0.75, 1.0, length(w2 * vec2(7.5, 2.1))));
    float solid = max(body, head);
    cov = max(solid, wings * 0.42);
    paint = mix(vec3(0.92, 0.95, 1.0), paint, solid);
  } else if (kind < 7.5) {
    // WIND: a soft line of moving air, thin at both ends
    float k = vQS.z;
    float x = q.x * k;
    float dx = max(abs(x) - (k - 1.0), 0.0);
    float d = length(vec2(dx, q.y));
    cov = (1.0 - smoothstep(0.25, 1.0, d)) * smoothstep(-1.0, -0.15, q.x) * (1.0 - smoothstep(0.45, 1.0, q.x));
  } else {
    // PAPER: a scrap of lantern paper, warm and a little uneven
    vec2 p = abs(q);
    float an = atan(q.y, q.x);
    float d = max(p.x, p.y * 1.12) + 0.05 * sin(an * 5.0 + ph * 30.0);
    cov = 1.0 - smoothstep(0.66, 0.84, d);
    paint *= mix(0.84, 1.08, q.y * 0.5 + 0.5);
  }
  float a = cov * vK.y;
  if (a < 0.004) discard;
  float open = cloudAt(vWorld.xz, wxz(vWorld));
  vec3 col;
  if (kind < 0.5) col = paint * (dirtLight(open) * 1.08 + vSky * 0.25);  // the road's own dust, lit like the road
  else col = paint * (vSky + vSun * open);
  col = col * vFog.w + vFog.rgb;
  gl_FragColor = mixOut(col, a);
}
`;

// A soft, cool darkening of the frame's edges for a moment after a stumble (never red, never a flash).
export const VIGNETTE_VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = position.xy * 0.5 + 0.5;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

export const VIGNETTE_FRAG = /* glsl */ `
uniform float uPulse;
uniform float uAspect;
varying vec2 vUv;
void main() {
  vec2 d = (vUv - 0.5) * vec2(max(uAspect, 1.0), max(1.0 / uAspect, 1.0));
  float k = smoothstep(0.22, 0.95, length(d) * 1.25);
  float a = uPulse * k * k * 0.5;
  if (a < 0.002) discard;
  gl_FragColor = mixOut(vec3(0.035, 0.04, 0.075), a);
}
`;
