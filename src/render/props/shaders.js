// The props' three shaders. Everything the runner touches is drawn on the cel layer (two hand-mixed paints, a clean
// turn, an inked silhouette in tier A); the light he gathers and the flames he lights are additive glows.
//
//  CEL   one material for every static thing on a stretch (obstacles, bridges, lanterns, signposts, dead ends),
//        merged into one mesh per stretch: paints, sway and lamp windows ride in vertex attributes, the place names
//        on the signposts come from one small canvas atlas.
//  MOTE  every light mote in the world: one instanced quad each, one draw. Bob, shimmer and the flight into his hip
//        lantern are computed here from uTime, so the CPU only writes a mote when it is taken.
//  GLOW  lantern flames, halos, the ring of light when a lantern catches, fireflies round lit lanterns and the halos
//        of the power-ups: one instanced draw; per-lantern state comes from a small uniform array.
//
// The stone and lantern paints follow healing / painted-valley (dressing.js, lanterns.js; Patch, MIT/CC0); the light
// rule is the glsl.js celPaint shared with the hero.

export const GLOW_SLOTS = 24; // uniform vec4 uGlow[]: 0..15 roadside lanterns, 16..23 power-ups
export const LAMP_SLOTS = 16;
export const POWER_SLOT0 = 16;

export const CEL_VERT = /* glsl */ `
attribute vec3 aLit;
attribute vec3 aShade;
attribute vec4 aMisc;   // x sway weight, y sway phase, z lantern slot + 1 (0 none, on the road: -(1 + its half-length along the road)), w emissive amount
                       // (on the road: the height of the ground under it)
attribute vec2 aUv;     // place-name atlas uv (x < 0: no lettering); on the road: the offset from the vertex to the thing's own centre
uniform vec4 uGlow[${GLOW_SLOTS}];
uniform vec4 uHit;      // the last thing he knocked: x, y (its foot), z, when
uniform vec4 uHitDir;   // push direction x, z; strength
uniform float uSpin;    // power-ups: their leaves orbit (radians per second), 0 for the world's props
varying vec3 vWorld;
varying vec3 vN;
varying vec3 vLit;
varying vec3 vShade;
varying vec3 vEmit;
varying vec2 vUv;
varying float vOnRoad;
varying float vKeep;    // how much of it the lens still lets through (1: all)
varying float vFoot;    // height above the ground under it (1e4: no contact shadow)
void main() {
  vec3 pos = position;
  vec3 nrm = normal;
  // power-ups: some parts (leaves of the wind swirl, the fluff of the dandelion) turn round the object's own axis
  if (uSpin != 0.0 && aMisc.x < 0.0) {
    float a = uTime * uSpin * (-aMisc.x) + aMisc.y;
    float c = cos(a);
    float s = sin(a);
    pos.xz = mat2(c, -s, s, c) * pos.xz;
    nrm.xz = mat2(c, -s, s, c) * nrm.xz;
    pos.y += sin(uTime * 2.3 + aMisc.y * 3.0) * 0.035;
  }
  vec4 w = modelMatrix * vec4(pos, 1.0);
  vec2 base = w.xz;
  // cloth, leaves and willow strands move with the wind and its gusts (weight grows toward their free ends)
  if (aMisc.x > 0.0) {
    float g = gustAt(wxz(w.xyz));
    float ph = aMisc.y + uTime * (1.9 + 1.1 * g);
    vec2 wd = uWind.xy;
    float a = aMisc.x * (0.05 + 0.13 * g);
    w.xz += wd * (sin(ph) * 0.55 + 0.45 * g) * a + vec2(-wd.y, wd.x) * sin(ph * 1.63 + 1.3) * a * 0.45;
    w.y += sin(ph * 1.31 + 0.7) * a * 0.2;
  }
  // a knock: whatever he bumped into shivers for a moment
  float ht = uTime - uHit.w;
  if (ht < 0.9 && ht >= 0.0) {
    float near = 1.0 - smoothstep(0.7, 2.6, distance(w.xz, uHit.xz));
    float up = smoothstep(0.0, 1.0, w.y - uHit.y);
    w.xz += uHitDir.xy * (sin(ht * 31.0) * exp(-ht * 6.5) * uHitDir.z * near * up);
  }
  vWorld = w.xyz;
  vN = normalize(mat3(modelMatrix) * nrm);
  vLit = aLit;
  vShade = aShade;
  vUv = aUv;
  vOnRoad = step(aMisc.z, -0.5);
  vFoot = aUv.x < 0.0 ? w.y - aUv.y : 1e4;
  vKeep = 1.0;
  if (vOnRoad > 0.5) {
    // a thing he has already passed slides under the camera: the whole of it thins out there rather than fill the
    // lens or hide his feet. The end nearest the camera sets the pace (not each fragment), so it never shows its
    // inside and it is whole until it is well behind him.
    vFoot = w.y - aMisc.w;
    vec4 c = viewMatrix * vec4(base.x + aUv.x, aMisc.w, base.y + aUv.y, 1.0);
    float d = -c.z + aMisc.z + 1.0; // the depth of its end nearest the lens
    // ...but only once he is past it (a swing of the camera at a junction must not thin what still lies ahead)
    float past = smoothstep(0.3, 1.1, -(viewMatrix * vec4(uHeroLamp.xyz, 1.0)).z - d);
    vKeep = mix(1.0, smoothstep(2.2, 4.4, d), past);
  }
  vEmit = vec3(0.0);
  if (aMisc.w > 0.0 && vOnRoad < 0.5) {
    if (aMisc.z > 0.5) {
      // a lantern's window: its glow lives in the lantern's slot (catch, flicker, dim)
      vec4 st = uGlow[int(aMisc.z + 0.5) - 1];
      vEmit = vec3(1.0, 0.66, 0.3) * st.x * aMisc.w;
    } else {
      vEmit = aLit * aMisc.w;
    }
  }
  gl_Position = projectionMatrix * viewMatrix * w;
}
`;

export const CEL_FRAG = /* glsl */ `
uniform float uId;
uniform sampler2D tSigns;
varying vec3 vWorld;
varying vec3 vN;
varying vec3 vLit;
varying vec3 vShade;
varying vec3 vEmit;
varying vec2 vUv;
varying float vOnRoad;
varying float vKeep;
varying float vFoot;
// an ordered 4x4 screen (the dots of a printed page), for dissolving a thing that has passed under the camera
float bayer2(vec2 a) { a = floor(a); return fract(a.x / 2.0 + a.y * a.y * 0.75); }
float bayer4(vec2 a) { return bayer2(0.5 * a) * 0.25 + bayer2(a); }
void main() {
  // a thing he has already passed slides under the camera: let it thin out there rather than fill the lens
  if (vKeep < 0.999 && vKeep <= bayer4(gl_FragCoord.xy)) discard;
  vec3 N = normalize(vN);
  vec3 V = uCamPos - vWorld;
  if (dot(N, V) < 0.0) N = -N;
  vec3 lit = vLit;
  vec3 sh = vShade;
  if (vUv.x >= 0.0 && vOnRoad < 0.5) {
    // lettering painted on the board: dark brown paint, lit like the board
    float ink = texture2D(tSigns, vUv).a;
    lit = mix(lit, vec3(0.075, 0.05, 0.04), ink);
    sh = mix(sh, vec3(0.045, 0.032, 0.035), ink);
  }
  vec2 p = wxz(vWorld);
  // the brush: a little unevenness in the paint, more on the lit side
  float dab = noiseAt(p / 2.0 + vec2(vWorld.y * 0.21, -vWorld.y * 0.13)).r - 0.5;
  lit *= 1.0 + dab * 0.16;
  sh *= 1.0 + dab * 0.08;
  // under the moon the paints lose their chroma as the meadow does; a lamp still finds their own colour
  vec3 litN = nightPaint(lit);
  vec3 shN = nightPaint(sh);
  float open = cloudAt(vWorld.xz, p);
  vec3 col = celPaint(litN, shN, N, open);
  vec3 Vn = normalize(V);
  float edge = 1.0 - clamp(dot(N, Vn), 0.0, 1.0);
  // he runs toward the evening sun, so most of what he meets shows its shaded side: the sun behind a thing
  // catches its rim in a clean warm line (a painter's contre-jour), and the warm ground bounces light up under it
  float back = smoothstep(-0.15, 0.65, dot(-Vn, uSunDir)) * open * (1.0 - uNight);
  float rimS = smoothstep(0.55, 0.8, edge) * back;
  col += lit * uSunColor * rimS * 0.5;
  col += shN * uBounceColor * (0.6 - 0.4 * N.y) * 1.6;
  // night: the moon's cool light still finds the edges, so the road's things keep their shapes
  float rim = pow(edge, 3.0);
  col += shN * vec3(0.16, 0.2, 0.34) * rim * uNight;
  col += lit * lampLight(vWorld);
  // the painted contact shadow at the foot of things standing on the road or the grass
  float foot = 1.0 - smoothstep(0.0, 0.3, vFoot);
  col *= 1.0 - 0.42 * foot * foot;
  col += vEmit;
  gl_FragColor = outColor(applyFog(col, vWorld), uId);
}
`;

// One instanced quad per mote: (x, y, z, seed) and the time it was taken (-2 none here, -1 waiting).
export const MOTE_VERT = /* glsl */ `
attribute vec4 aMote;
attribute float aTake;
varying vec2 vQ;
varying vec3 vTint;
varying float vA;
varying float vStar;
void main() {
  vec3 c = aMote.xyz;
  float seed = aMote.w;
  float size = 0.5 + 0.16 * uNight;
  float a = 1.0;
  float alive = step(-1.5, aTake);
  // hang and breathe
  c.y += sin(uTime * 2.1 + seed * 6.2832) * 0.075;
  c.x += sin(uTime * 0.9 + seed * 17.0) * 0.025;
  vTint = mix(vec3(1.0, 0.74, 0.34), vec3(1.0, 0.82, 0.46), fract(seed * 7.13));
  if (aTake >= 0.0) {
    // taken: it swells and flies into the little lantern at his hip
    float t = clamp((uTime - aTake) / 0.32, 0.0, 1.0);
    float e = t * t * (3.0 - 2.0 * t);
    float bump = sin(t * 3.14159);
    c = mix(c, uHeroLamp.xyz, e) + vec3(0.0, bump * 0.32, 0.0);
    size *= (1.0 + bump * 0.95) * mix(1.0, 0.3, e);
    a = 1.0 + bump * 0.7;
    alive *= step(t, 0.999);
  }
  vec4 v = viewMatrix * vec4(c, 1.0);
  float dist = -v.z;
  // haze: far motes fade into the air like everything else
  float f = 1.0 - exp(-dist * uFogDensity * 2.2);
  f = max(f, smoothstep(uFogFar * 0.55, uFogFar * 0.95, dist));
  a *= (1.0 - f) * smoothstep(0.6, 1.6, dist);
  // never smaller than a couple of pixels (no shimmering crawl in the distance)
  size = max(size, dist * 0.0055);
  v.xy += position.xy * size * alive;
  vQ = position.xy;
  vA = a * (0.88 + 0.12 * sin(uTime * 5.3 + seed * 40.0));
  vStar = smoothstep(0.55, 1.0, sin(uTime * 1.3 + seed * 23.0));
  gl_Position = projectionMatrix * v;
}
`;

export const MOTE_FRAG = /* glsl */ `
varying vec2 vQ;
varying vec3 vTint;
varying float vA;
varying float vStar;
void main() {
  float r = length(vQ);
  if (r > 1.0) discard;
  // a block of light, not a fog: a clean warm-white core, a gold glow, and a soft halo that widens at night
  float core = 1.0 - smoothstep(0.12, 0.17, r);
  float glow = exp(-r * r * 14.0);
  float halo = exp(-r * r * 3.6) * (0.16 + 0.22 * uNight) * (1.0 - r);
  // now and then a little four-pointed glint
  vec2 q = abs(vQ);
  float star = (exp(-q.x * 34.0) * exp(-q.y * 4.5) + exp(-q.y * 34.0) * exp(-q.x * 4.5)) * vStar * 0.55 * (1.0 - r);
  vec3 col = vec3(1.0, 0.95, 0.82) * core * 2.4 + vTint * (glow * 1.5 + halo + star);
  float day = 1.0 - uNight;
  col *= 1.0 + 0.25 * uNight - 0.12 * day * (1.0 - core);
  gl_FragColor = glowOut(col, vA);
}
`;

// One instanced quad per glow: aCenter (x, y, z, slot), aKind (kind, size, seed, -), aTint.
// kinds: 0 a lantern's flame glow, 1 its halo, 2 the ring when it catches, 3 a firefly round it,
//        4 a power-up's halo, 5 a firefly in the jar
export const GLOW_VERT = /* glsl */ `
attribute vec4 aCenter;
attribute vec4 aKind;
attribute vec3 aTint;
uniform vec4 uGlow[${GLOW_SLOTS}];
varying vec2 vQ;
varying vec3 vCol;
varying float vSoft;
varying float vRing;
void main() {
  vec4 st = uGlow[int(aCenter.w + 0.5)];
  float kind = aKind.x;
  float size = aKind.y;
  float seed = aKind.z;
  vec3 c = aCenter.xyz;
  float a = 0.0;
  vSoft = 1.0;
  vRing = 0.0;
  float night = uNight;
  if (kind < -0.5) {
    // an unused quad
    a = 0.0;
  } else if (kind < 0.5) {
    // the flame seen through the windows: a small bright glow, always there while lit
    a = st.x * (0.55 + 0.45 * night) * 0.9;
    size *= 0.85 + 0.25 * min(st.x, 2.0);
    vSoft = 0.0;
  } else if (kind < 1.5) {
    // the lantern's halo: faint by day, wide and warm at night; it blooms when the flame catches
    a = st.x * (0.1 + 0.42 * night);
    size *= (0.55 + 0.6 * night) * st.y;
  } else if (kind < 2.5) {
    // the ring of light that goes out once when it catches
    float t = st.z;
    a = (t > 0.0 && t < 1.0) ? (1.0 - t) * (1.0 - t) * (0.7 + 0.5 * night) : 0.0;
    size *= 0.4 + 2.6 * sqrt(max(t, 0.0));
    vRing = 1.0;
  } else if (kind < 3.5) {
    // fireflies come out round a lit lantern after dark
    float t = uTime * (0.33 + 0.1 * fract(seed * 3.7)) + seed * 6.2832;
    float rad = 0.55 + 1.1 * fract(seed * 5.3);
    c += vec3(cos(t) * rad, 0.25 + 0.75 * fract(seed * 9.1) + sin(uTime * 1.2 + seed * 11.0) * 0.22, sin(t * 0.87) * rad);
    float blink = 0.55 + 0.45 * sin(uTime * (2.0 + fract(seed * 13.0) * 2.0) + seed * 20.0);
    a = smoothstep(0.35, 0.85, night) * step(0.3, st.x) * min(st.x, 1.0) * blink * 0.9;
    vSoft = 0.0;
  } else if (kind < 4.5) {
    // a power-up's halo: its own colour, a little stronger at night, gone when it is taken (bobs with it)
    c.y += sin(uTime * 1.7 + aCenter.w) * 0.12;
    a = st.w * (0.28 + 0.4 * night) * (0.9 + 0.1 * sin(uTime * 2.6 + seed));
    size *= 0.85 + 0.35 * st.z;
  } else {
    // fireflies in the jar: they wander inside it
    c.y += sin(uTime * 1.7 + aCenter.w) * 0.12;
    float t = uTime * (0.9 + fract(seed * 3.1)) + seed * 6.2832;
    c += vec3(cos(t) * 0.09, sin(t * 1.37 + seed) * 0.11, sin(t * 0.83) * 0.09);
    a = st.w * (0.75 + 0.25 * sin(uTime * 4.0 + seed * 9.0));
    vSoft = 0.0;
  }
  vec4 v = viewMatrix * vec4(c, 1.0);
  float dist = -v.z;
  float f = 1.0 - exp(-dist * uFogDensity * 2.2);
  f = max(f, smoothstep(uFogFar * 0.6, uFogFar, dist));
  a *= 1.0 - f;
  // things on the far side of the camera's near plane, or switched off, collapse
  float on = step(0.002, a);
  // jar fireflies sit just in front of the glass, so they are never hidden by it
  if (kind > 4.5) v.z += 0.22;
  size = max(size, dist * 0.004);
  v.xy += position.xy * size * on;
  vQ = position.xy;
  vCol = aTint * a;
  gl_Position = projectionMatrix * v;
}
`;

export const GLOW_FRAG = /* glsl */ `
varying vec2 vQ;
varying vec3 vCol;
varying float vSoft;
varying float vRing;
void main() {
  float r = length(vQ);
  if (r > 1.0) discard;
  float k;
  if (vRing > 0.5) {
    // a soft ring
    k = exp(-pow((r - 0.72) / 0.13, 2.0)) * 0.9 + exp(-r * r * 4.0) * 0.25;
  } else if (vSoft > 0.5) {
    // a halo: wide and soft, no visible edge
    k = exp(-r * r * 4.2) * (1.0 - r * r);
  } else {
    // a flame or a firefly: a bright heart and a short glow
    k = (1.0 - smoothstep(0.1, 0.22, r)) * 1.4 + exp(-r * r * 10.0) * 0.8 + exp(-r * r * 3.0) * 0.15 * (1.0 - r);
  }
  gl_FragColor = glowOut(vCol * k, 1.0);
}
`;
