// The roadside's three shaders (GLSL ES 1.00 style; makeMaterial prepends the shared library).
//
//  PAINT  one material for every solid thing beside the road, merged per stretch: houses (light, limewash, tiles and
//         windows after healing / painted-valley's village.js), stone (after its dressing.js), wood, straw, wool,
//         cloth, leaves. Moving parts (sails, water wheels, sheep heads, laundry) turn in the vertex shader.
//  WATER  brooks (a ribbon down the channel, flowing) and lakes (a calm sheet per chunk): the sky's gradient and
//         soft clouds held in it, a dark line along the banks, the bed showing where it is shallow, the sun's glitter,
//         the moon's path and the warm lanterns at night (after healing's water.js and stream.js).
//  SMOKE  chimney smoke: soft see-through puffs that rise, grow and drift off with the wind.
//
// Shader maths after healing / painted-valley (Patch, MIT).

export const PAINT_VERT = /* glsl */ `
attribute vec4 aPaint;   // rgb paint (as seen in the light), a: a number of the kind's own
attribute vec4 aInfo;    // kind + seed, up, run, v
attribute vec4 aMove;    // spin, wobble amplitude (<0: wind), wobble rate (<0: graze), axis heading (>=50: vertical)
attribute vec4 aPivot;   // pivot (mesh-local), phase
attribute float aGround; // ground height under the thing (world y)
varying vec4 vWorldG;
varying vec3 vN;
varying vec4 vPaint;
varying vec4 vInfo;

vec3 turnAbout(vec3 v, vec3 k, float a) {
  float c = cos(a);
  float s = sin(a);
  return v * c + cross(k, v) * s + k * dot(k, v) * (1.0 - c);
}

void main() {
  vec3 pos = position;
  vec3 nrm = normal;
  if (aMove.x != 0.0 || aMove.y != 0.0) {
    float ph = aPivot.w;
    float a = aMove.x * uTime;
    if (aMove.z < 0.0) {
      // grazing: the head goes down and stays a while, then comes up to look round
      a += aMove.y * smoothstep(-0.35, 0.35, sin(-aMove.z * uTime + ph));
    } else if (aMove.y < 0.0) {
      // the wind moves it: further in a gust, and it leans with the wind
      vec4 pw = modelMatrix * vec4(aPivot.xyz, 1.0);
      float gust = gustAt(wxz(pw.xyz));
      a += -aMove.y * ((0.35 + 0.9 * gust) * sin(aMove.z * uTime + ph) + 0.5 * gust);
    } else {
      a += aMove.y * sin(aMove.z * uTime + ph);
    }
    vec3 k = aMove.w > 50.0 ? vec3(0.0, 1.0, 0.0) : vec3(cos(aMove.w), 0.0, sin(aMove.w));
    pos = aPivot.xyz + turnAbout(pos - aPivot.xyz, k, a);
    nrm = turnAbout(nrm, k, a);
  }
  vec4 w = modelMatrix * vec4(pos, 1.0);
  vWorldG = vec4(w.xyz, aGround);
  vN = normalize(mat3(modelMatrix) * nrm);
  vPaint = aPaint;
  vInfo = aInfo;
  gl_Position = projectionMatrix * viewMatrix * w;
}
`;

export const PAINT_FRAG = /* glsl */ `
uniform float uPxScale;  // metres covered by one pixel, per metre from the eye
varying vec4 vWorldG;
varying vec3 vN;
varying vec4 vPaint;
varying vec4 vInfo;

const vec3 BANK = vec3(0.03, 0.1, 0.035);

// a stone's two paints and its light (healing dressing.js)
vec3 stoneLight(vec3 base, vec3 N, float n1, float n2, float open) {
  float lit = smoothstep(0.02, 0.2, dot(N, uSunDir) + (n1 - 0.5) * 0.28) * smoothstep(0.42, 0.78, open);
  vec3 light = base * (0.72 + 0.56 * (n2 * 0.6 + n1 * 0.4));
  vec3 shade = base * vec3(0.56, 0.64, 0.7) * (0.8 + 0.3 * n2);
  float lichen = smoothstep(0.52, 0.66, N.y * 0.45 + n1 * 0.7);
  light = mix(light, vec3(0.42, 0.47, 0.2), lichen * 0.6);
  shade = mix(shade, vec3(0.09, 0.19, 0.12), lichen * 0.6);
  return mix(shade * (uSkyColor * 1.25 + dot(uSkyColor, vec3(0.08)) + 0.04 * (1.0 - uNight)), light * (uSunColor * 0.36 + uSkyColor * 0.4), lit);
}

void main() {
  vec3 world = vWorldG.xyz;
  vec3 N = normalize(vN);
  float kind = floor(vInfo.x + 0.001);
  float seed = vInfo.x - kind;
  float up = vInfo.y;
  float run = vInfo.z;
  float v = vInfo.w;
  vec3 paint = vPaint.rgb;
  float prm = vPaint.a;
  vec2 p = wxz(world);
  float dist = distance(world, uCamPos);
  float px = dist * uPxScale;
  float fine = 1.0 - smoothstep(0.03, 0.09, px);
  float open = cloudAt(world.xz, p);
  vec3 col;
  vec3 emit = vec3(0.0);
  float id = 1.0;
  float night = smoothstep(0.25, 0.75, uNight);
  float lamps = smoothstep(0.08, 0.4, uNight); // lamps are lit while the sun is still going down

  if (kind > 0.5 && kind < 6.5) {
    // ---------------------------------------------------------------- houses: painted already (alpha 0.4)
    id = 0.4;
    float isRoof = step(2.5, kind) * step(kind, 3.5);
    float lit = smoothstep(0.02, 0.12, dot(N, uSunDir)) * smoothstep(0.4, 0.8, open);
    float dabs = noiseAt(vec2(run, v) / 7.0 + seed * 3.7).r - 0.5;
    float wash = noiseAt(vec2(run * 0.11 + seed * 5.0, v * 0.17)).g - 0.5;
    float shadeOnly = 1.0;
    float glass = 0.0;
    if (kind < 2.5) {
      // limewash gone uneven: warmer and darker where damp climbs, a stained foot, rain streaks under the eaves
      float isWall = step(kind, 1.5);
      float hl = prm * 25.5;
      paint *= 1.0 + dabs * 0.17 + wash * 0.16;
      paint *= mix(vec3(0.88, 0.85, 0.78), vec3(1.0), smoothstep(0.0, 1.3, v + wash * 0.8));
      paint = mix(paint, paint * vec3(0.6, 0.58, 0.53), (1.0 - smoothstep(0.1, 0.32, v + dabs * 0.25)) * isWall);
      float streak = noiseAt(vec2(run * 0.9 + seed * 7.0, v * 0.05)).g;
      paint *= 1.0 - 0.11 * smoothstep(0.52, 0.72, streak) * mix(1.0, smoothstep(0.45, 0.95, up), isWall);
      // a drawn line down each corner of the wall
      paint *= 1.0 - 0.2 * isWall * step(0.05, hl) * smoothstep(hl - 0.2, hl - 0.05, abs(run)) * (1.0 - smoothstep(0.1, 0.3, px));
      if (isWall > 0.5) {
        // a plinth of dressed stone along the foot of the wall
        float foot = v + dabs * 0.06;
        float pl = 1.0 - smoothstep(0.44, 0.48, foot);
        if (pl > 0.0) {
          float by = v / 0.23;
          float bc = floor(by);
          float bx = run / 0.5 + mod(bc, 2.0) * 0.5;
          float joint = max(1.0 - smoothstep(0.0, 0.09, fract(by)), 1.0 - smoothstep(0.0, 0.05, min(fract(bx), 1.0 - fract(bx))));
          vec3 stone = mix(vec3(0.5, 0.47, 0.42), vec3(0.63, 0.59, 0.5), hash12(vec2(floor(bx), bc) + seed * 17.0)) * (1.0 + dabs * 0.25);
          paint = mix(paint, mix(stone, stone * 0.45, joint * fine), pl);
        }
        // the plaster's lip throws a thin shadow on the stone under it
        paint *= 1.0 - 0.3 * smoothstep(0.48, 0.5, foot) * (1.0 - smoothstep(0.5, 0.6, foot));
        // limewash fallen away: the rubble shows through, with a darker edge where the plaster still stands
        float pn = noiseAt(vec2(run, v) / 1.7 + seed * 11.0).b + (noiseAt(vec2(run, v) / 0.6 + 3.1).r - 0.5) * 0.25;
        float high = smoothstep(0.5, 0.9, v) * fine;
        float hole = smoothstep(0.83, 0.86, pn) * high;
        if (hole > 0.0) {
          float ry = v / 0.16;
          float rc = floor(ry);
          float rx = run / 0.34 + hash12(vec2(rc, seed)) * 3.0;
          float rj = max(1.0 - smoothstep(0.0, 0.12, fract(ry)), 1.0 - smoothstep(0.0, 0.07, min(fract(rx), 1.0 - fract(rx))));
          vec3 rub = mix(vec3(0.46, 0.4, 0.34), vec3(0.6, 0.53, 0.44), hash12(vec2(floor(rx), rc) + seed * 5.0));
          paint = mix(paint, mix(rub, rub * 0.4, rj * fine), hole);
        }
        paint *= 1.0 - 0.22 * smoothstep(0.78, 0.83, pn) * (1.0 - smoothstep(0.83, 0.86, pn)) * high;
      }
      // the eaves throw a band of shadow along the top of a sunlit wall
      float top = up > 0.1 ? v / up : 1e3;
      shadeOnly = mix(1.0, 0.7, smoothstep(top - 0.8, top - 0.45, v) * lit * isWall);
    } else if (kind < 3.5) {
      // tiles in courses from the eaves: barrel tiles, crest and channel, every tile a touch its own red, each
      // course throwing a little shadow on the one below
      float cy = v / 0.33;
      float course = floor(cy);
      float fc = fract(cy);
      float fx = run / 0.34;
      float tile = hash12(vec2(floor(fx * 2.0), course) + seed * 91.0);
      float barrel = 0.8 + 0.2 * cos(fract(fx) * TAU);
      float lip = 0.72 + 0.28 * smoothstep(0.0, 0.3, fc);
      float tfine = 1.0 - smoothstep(0.025, 0.07, px);
      paint *= mix(1.0, (0.8 + 0.4 * tile) * barrel * lip, tfine);
      paint *= mix(0.86, 1.08, up) * (1.0 + dabs * 0.2 + wash * 0.3);
      paint = mix(paint, paint * vec3(1.14, 1.05, 0.84), smoothstep(0.45, 1.0, up) * 0.45);
      paint = mix(paint, vec3(0.3, 0.33, 0.14), smoothstep(0.12, 0.32, wash) * (1.0 - smoothstep(0.0, 0.5, up)) * 0.35);
      paint *= 1.0 - 0.35 * (1.0 - smoothstep(0.0, 0.05, up));
    } else if (kind < 4.5) {
      // brick and dressed stone (chimneys, the chapel's quoins): courses, joints
      float by = v / 0.15;
      float bc = floor(by);
      float bx = run / 0.3 + mod(bc, 2.0) * 0.5;
      float bid = floor(bx);
      float joint = max(1.0 - smoothstep(0.0, 0.1, fract(by)), 1.0 - smoothstep(0.0, 0.06, min(fract(bx), 1.0 - fract(bx))));
      paint *= 0.84 + 0.3 * hash12(vec2(bid, bc) + seed * 13.0) + dabs * 0.2;
      paint = mix(paint, vec3(0.72, 0.68, 0.6), joint * fine * 0.55);
    } else if (kind < 5.5) {
      // glass: dark, with a little sky in its upper half; mullions; at night a lit room, warm
      glass = 1.0;
      float u = run;
      float t = v;
      float bar = max(1.0 - smoothstep(0.03, 0.05, abs(u - 0.5)), 1.0 - smoothstep(0.025, 0.045, abs(t - 0.64)));
      bar *= 1.0 - smoothstep(0.02, 0.06, px);
      vec3 day = mix(vec3(0.07, 0.09, 0.14), vec3(0.24, 0.34, 0.48), smoothstep(0.05, 0.95, t) * 0.85);
      day += vec3(0.1, 0.12, 0.14) * (1.0 - smoothstep(0.0, 0.07, abs(u - t * 0.55 - 0.12))) * 0.7;
      float on = prm * smoothstep(0.02 + 0.4 * fract(seed * 13.7), 0.12 + 0.4 * fract(seed * 13.7), uNight);
      float flick = 0.9 + 0.1 * sin(uTime * 1.7 + seed * 40.0) * sin(uTime * 2.9 + seed * 17.0);
      vec3 room = LAMP_WARM * (1.25 + 0.9 * (1.0 - t)) * flick;
      // drawn curtains at the sides, a warmer, dimmer cloth
      float curtain = max(1.0 - smoothstep(0.12, 0.2, u), smoothstep(0.8, 0.88, u)) * step(0.5, fract(seed * 7.3));
      room *= 1.0 - 0.55 * curtain;
      paint = mix(day, day * 0.35, night);
      emit = room * on * (1.0 - bar * 0.85);
      paint = mix(paint, vec3(0.86, 0.82, 0.72) * 0.6, bar * (1.0 - on));
    } else {
      // a planked door, two ledges and a latch
      float u = run;
      float t = v;
      float pl = fract(u * 5.0);
      float gap = 1.0 - smoothstep(0.0, 0.09, min(pl, 1.0 - pl));
      paint *= 0.88 + 0.24 * hash12(vec2(floor(u * 5.0), seed * 7.0)) + dabs * 0.15;
      paint = mix(paint, paint * 0.45, gap * fine);
      float ledge = max(1.0 - smoothstep(0.02, 0.035, abs(t - 0.2)), 1.0 - smoothstep(0.02, 0.035, abs(t - 0.76)));
      paint = mix(paint, paint * 1.15, ledge * fine);
      float knob = 1.0 - smoothstep(0.02, 0.035, length(vec2(u - 0.84, (t - 0.47) * 0.5)));
      paint = mix(paint, vec3(0.06, 0.055, 0.05), knob);
    }
    // sunlight a little warm, shade the sky's grey-blue; a roof in shade keeps its red
    vec3 sun = uSunColor * 0.42 + uSkyColor * 0.3;
    vec3 sky = mix(uSkyColor, vec3(dot(uSkyColor, vec3(0.333))), 0.6) * vec3(0.8, 0.88, 0.92) + 0.13 * (1.0 - 0.82 * uNight);
    if (isRoof > 0.5) sky = mix(sky, vec3(dot(sky, vec3(0.333))) * vec3(1.12, 0.94, 0.98), 0.5);
    // a wall in shade takes some light back from the sunlit ground at its foot
    else if (kind < 2.5) sky += uBounceColor * 1.4 * (1.0 - smoothstep(0.0, 0.7, up)) * (1.0 - uNight);
    col = paint * mix(sky, sun, lit * (1.0 - glass * 0.6)) * shadeOnly;
    col += paint * lampLight(world) * (1.0 - glass);
    col += emit;
  } else {
    // ---------------------------------------------------------------- everything else: paint the brush may touch
    float n1 = noiseAt(vec2(run, v) * 0.31 + seed * 7.3).r;
    float n2 = noiseAt(vec2(run * 1.1 + v * 0.4, v * 1.1) + seed * 3.1).g;
    if (kind > 8.5 && kind < 10.5) {
      if (kind > 9.5) {
        // dry stone: irregular courses of flat stones, dark gaps between them, moss along the top
        float rowH = 0.19;
        float rv = v / rowH;
        float row = floor(rv);
        float fy = fract(rv);
        float h1 = hash12(vec2(row, seed * 17.0));
        float sl = 0.3 + 0.24 * h1;
        float sx = run / sl + h1 * 7.0;
        float fxs = fract(sx);
        float h2 = hash12(vec2(floor(sx), row + seed * 5.0));
        float e = min(min(fxs, 1.0 - fxs) * sl, min(fy, 1.0 - fy) * rowH * 1.3);
        float joint = (1.0 - smoothstep(0.01, 0.035, e + (h2 - 0.5) * 0.012)) * fine;
        paint *= (0.72 + 0.5 * h2) * (1.0 - 0.6 * joint);
        paint = mix(paint, vec3(0.2, 0.3, 0.1), smoothstep(0.86, 1.0, up) * smoothstep(0.45, 0.6, n1) * 0.7);
        n1 = mix(n1, h2, 0.5);
      }
      col = stoneLight(paint, N, n1, n2, open);
    } else if (kind > 10.5 && kind < 11.5) {
      // straw: warm, streaked along the stalks, darker underneath
      float st = noiseAt(vec2(run * 3.3 + seed * 5.0, v * 0.25)).r;
      paint *= (0.78 + 0.4 * st) * mix(0.72, 1.0, smoothstep(0.0, 0.25, up));
      col = celPaint(paint, paint * vec3(0.52, 0.45, 0.5), N, open);
    } else if (kind > 11.5 && kind < 12.5) {
      // wool: soft and lumpy; the turn is wide and wobbles with the lumps
      float lump = noiseAt(vec2(run, v) * 0.7 + seed * 3.0).r;
      float lit = smoothstep(-0.12, 0.3, dot(N, uSunDir) + (lump - 0.5) * 0.5) * smoothstep(0.35, 0.65, open);
      vec3 sun = uSunColor * 0.4 + uSkyColor * 0.32;
      vec3 sky = mix(uSkyColor, vec3(dot(uSkyColor, vec3(0.333))), 0.5) * 1.2 + 0.16 * (1.0 - 0.7 * uNight);
      col = mix(paint * vec3(0.66, 0.68, 0.8) * sky, paint * (0.92 + 0.16 * lump) * sun, lit);
    } else if (kind > 12.5 && kind < 13.5) {
      // cloth: folds, and stripes on some
      float stripe = step(0.5, fract(run * 2.6 + seed * 3.0)) * step(0.5, prm);
      paint = mix(paint, vec3(0.94, 0.92, 0.86), stripe * 0.85);
      paint *= 0.86 + 0.2 * noiseAt(vec2(run * 1.7, v * 0.3) + seed * 9.0).r;
      col = celPaint(paint, paint * vec3(0.55, 0.56, 0.72), N, open);
    } else if (kind > 13.5 && kind < 14.5) {
      // leaves: a crown of clumps, four paints picked by how a clump stands to the light (healing trees.js)
      float tone = dot(N, uSunDir) * 0.5 + 0.5 + (n1 - 0.5) * 0.45 + (N.y - 0.2) * 0.15;
      tone *= mix(0.68, 1.0, smoothstep(0.35, 0.75, open));
      vec3 c0 = vec3(0.06, 0.17, 0.08);
      vec3 c1 = vec3(0.14, 0.32, 0.09);
      vec3 c2 = vec3(0.27, 0.49, 0.12);
      vec3 c3 = vec3(0.47, 0.68, 0.18);
      vec3 leaf = mix(c0, c1, smoothstep(0.28, 0.34, tone));
      leaf = mix(leaf, c2, smoothstep(0.5, 0.56, tone));
      leaf = mix(leaf, c3, smoothstep(0.72, 0.78, tone));
      leaf *= paint * 2.0;
      col = leaf * (uSkyColor * 0.9 + uSunColor * (0.2 + 0.16 * smoothstep(0.5, 0.9, tone)));
    } else if (kind > 14.5 && kind < 15.5) {
      // flowers: bright, lit mostly from the front
      col = paint * (uSunColor * 0.36 * smoothstep(0.3, 0.7, open) + uSkyColor * 0.55 + 0.04);
    } else if (kind > 17.5 && kind < 18.5) {
      // end grain: rings round the heart, the bark at the rim
      float r = length(vec2(run, v));
      float ring = fract(r * 10.0 + n1 * 0.6);
      paint *= 0.86 + 0.18 * smoothstep(0.2, 0.5, ring) - 0.1 * (1.0 - smoothstep(0.0, 0.15, ring));
      paint = mix(paint, vec3(0.3, 0.2, 0.13), smoothstep(prm * 0.5 - 0.03, prm * 0.5, r) * step(0.01, prm));
      col = celPaint(paint, paint * vec3(0.55, 0.5, 0.6), N, open);
    } else if (kind > 18.5) {
      // wooden shingles in courses (huts, the boathouse)
      float cy = v / 0.24;
      float course = floor(cy);
      float sx = run / (0.2 + 0.12 * hash12(vec2(course, seed))) + course * 0.37;
      float h = hash12(vec2(floor(sx), course + seed * 3.0));
      float gap = (1.0 - smoothstep(0.0, 0.07, min(fract(sx), 1.0 - fract(sx)))) * fine;
      paint *= (0.75 + 0.45 * h) * (0.75 + 0.25 * smoothstep(0.0, 0.35, fract(cy))) * (1.0 - 0.45 * gap);
      paint *= mix(0.85, 1.05, up);
      col = celPaint(paint, paint * vec3(0.5, 0.5, 0.62), N, open);
    } else {
      // wood, timber, metal, glow and plain paint: two paints and a clean turn
      if (kind > 6.5 && kind < 7.5) {
        // boards: horizontal (prm < 0.5) or upright, a dark seam between, grain along
        float across = prm < 0.5 ? v : run;
        float along = prm < 0.5 ? run : v;
        float bf = fract(across / 0.21);
        float gap = (1.0 - smoothstep(0.0, 0.1, min(bf, 1.0 - bf))) * fine;
        float grain = noiseAt(vec2(along * 0.22, across * 2.6 + seed * 9.0)).r;
        paint *= (0.84 + 0.26 * hash12(vec2(floor(across / 0.21), seed * 31.0))) * (0.88 + 0.24 * grain) * (1.0 - 0.5 * gap);
      } else if (kind > 7.5 && kind < 8.5) {
        float grain = noiseAt(vec2(run * 1.6 + seed * 7.0, v * 0.12)).r;
        paint *= 0.82 + 0.32 * grain;
      } else if (kind > 15.5 && kind < 16.5) {
        paint *= 0.9 + 0.2 * n1;
      }
      col = celPaint(paint, paint * vec3(0.55, 0.5, 0.68), N, open);
      if (kind < 0.5 && prm > 0.5) {
        // the frame and sill of a lit window take the room's light (the same moment the room itself lights)
        emit = LAMP_WARM * 0.4 * smoothstep(0.02 + 0.4 * fract(seed * 13.7), 0.12 + 0.4 * fract(seed * 13.7), uNight);
      }
      if (kind > 16.5 && kind < 17.5) emit = LAMP_WARM * prm * 2.4 * lamps * (0.85 + 0.15 * sin(uTime * 7.0 + seed * 30.0));
    }
    // standing in grass: its foot goes dark into it
    float gy = vWorldG.w;
    if (gy > -1000.0) {
      float foot = 1.0 - smoothstep(0.0, 0.38, world.y - gy);
      col = mix(col, BANK * (uSkyColor + uSunColor * 0.25 * open), foot * 0.6);
    }
    col += paint * lampLight(world);
    col += emit;
  }
  col = applyFog(col, world);
  gl_FragColor = outColor(col, mix(id, 0.4, smoothstep(140.0, 200.0, dist)));
}
`;

// ------------------------------------------------------------------------------------------------------ water
export const WATER_VERT = /* glsl */ `
attribute vec4 aWater; // depth (water - ground, m), flow speed (m/s, 0: still), flow direction x, z
attribute vec3 aUv;    // across the ribbon (-1..1), metres along it, fade (0..1)
varying vec3 vWorld;
varying vec4 vWater;
varying vec3 vUv;
void main() {
  vec4 w = modelMatrix * vec4(position, 1.0);
  vWorld = w.xyz;
  vWater = aWater;
  vUv = aUv;
  gl_Position = projectionMatrix * viewMatrix * w;
}
`;

export const WATER_FRAG = /* glsl */ `
uniform vec3 uZenith, uMid, uHorizon, uGlow, uCloudLit, uCloudMid, uCloudShadeC;
uniform vec3 uTrueSunDir, uMoonDir;
uniform float uStars, uSunUp, uMoonUp;
varying vec3 vWorld;
varying vec4 vWater;
varying vec3 vUv;

const vec3 BANK = vec3(0.04, 0.11, 0.07);

vec3 skyAt(vec3 d) {
  float h = max(d.y, 0.0);
  vec3 col = mix(uHorizon, uMid, smoothstep(0.0, 0.3, pow(h, 0.8)));
  col = mix(col, uZenith, smoothstep(0.18, 0.85, h));
  float sd = max(dot(d, uTrueSunDir), 0.0);
  col += uGlow * (pow(sd, 6.0) * 0.06 + pow(sd, 50.0) * 0.28) * (0.3 + 0.7 * uSunUp);
  // heaped clouds as a painter puts them in a reflection: the shapes only, soft, lit on top
  vec2 q = d.xz / (d.y + 0.22) * 0.11 + uWindScroll / 2048.0;
  float c = noiseAt(q * 0.5).b * 0.6 + noiseAt(q * 1.4 + 0.31).a * 0.4;
  float a = smoothstep(0.47, 0.6, c) * smoothstep(0.04, 0.3, d.y);
  vec3 cl = mix(uCloudShadeC, mix(uCloudMid, uCloudLit, smoothstep(0.54, 0.7, c)), smoothstep(0.46, 0.56, c));
  col = mix(col, cl, a * 0.8);
  // a few stars at night
  vec2 sq = d.xz / (d.y + 0.05) * 40.0;
  vec4 sh = hash42(floor(sq) + 7.1);
  float star = step(0.93, sh.x) * (1.0 - smoothstep(0.08, 0.2, length(fract(sq) - 0.5 - (sh.yz - 0.5) * 0.6)));
  col += vec3(0.85, 0.88, 1.0) * star * uStars * 0.5 * smoothstep(0.05, 0.3, d.y);
  return col;
}

// a lamp's reflection: where the eye ray through this point heads for the lamp mirrored in the water's plane;
// tight across, long down the water (the ripples draw it out)
vec3 lampStreak(vec4 l, vec2 bp, float ep) {
  if (l.w <= 0.0) return vec3(0.0);
  vec3 toL = vec3(l.x, 2.0 * vWorld.y - l.y, l.z) - uCamPos;
  float hl = max(length(toL.xz), 1e-3);
  float dh = length(toL.xz / hl - bp);
  float dv = toL.y / hl - ep;
  return LAMP_WARM * l.w * exp(-dh * dh * 2500.0 - dv * dv * 60.0);
}

void main() {
  float depth = vWater.x;
  float a0 = smoothstep(0.0, 0.09, depth) * vUv.z;
  if (a0 < 0.004) discard;
  vec2 xz = wxz(vWorld);
  vec3 toEye = uCamPos - vWorld;
  float dist = length(toEye);
  vec3 V = toEye / dist;
  float speed = vWater.y;
  vec2 fdir = vWater.zw;
  float flowing = smoothstep(0.05, 0.3, speed);
  float gust = gustAt(xz);
  // the wind's small ripples (cat's paws in the gusts) on still water; quicker, pulled along the flow in a brook
  float U = uWind.z * mix(0.25 + 0.95 * gust, 0.6 + 0.4 * gust, flowing);
  vec2 drift = mod(uWind.xy * uTime * 0.45, 8.0);
  vec2 drift2 = mod(uWind.yx * uTime * vec2(-0.6, 0.6), 2.0);
  vec2 run = mod(fdir * uTime * speed, 8.0);
  vec2 r1 = noiseAt((xz - drift - run) / 8.0).rg - 0.5;
  vec2 r2 = noiseAt((xz.yx + drift2) / 2.0 + 0.4).ba - 0.5;
  float streak = noiseAt(vec2(vUv.x * 0.45, (vUv.y - uTime * speed * 1.2) / 36.0)).r - 0.5;
  float streak2 = noiseAt(vec2(vUv.x * 0.9 + 0.37, (vUv.y - uTime * speed * 1.6) / 18.0)).g - 0.5;
  vec2 side = vec2(-fdir.y, fdir.x);
  vec2 rip = (r1 + r2 * 0.6) * 0.032 * U;
  rip += (side * streak * 0.012 + fdir * streak * 0.034) * speed * 2.0;
  rip *= smoothstep(0.0, 0.3, depth) / (1.0 + dist * 0.012);
  vec3 Nw = normalize(vec3(rip.x, 1.0, rip.y));
  vec3 R = reflect(-V, Nw);
  R.y = abs(R.y);
  // it holds more of the sky's blue than a true mirror seen this low would: that is how it is painted
  vec3 mirror = mix(skyAt(normalize(R + vec3(0.0, 0.3, 0.0))), uMid * 1.05, 0.42);
  // what stands low on the far side is mirrored too: the banks, the hills
  float shore = 1.0 - smoothstep(0.015, 0.11, R.y + r1.x * 0.03);
  mirror = mix(mirror, BANK * (uSkyColor + uSunColor * 0.25), shore * 0.85);
  float fres = 0.03 + 0.97 * pow(1.0 - max(dot(Nw, V), 0.0), 5.0);
  float shade = cloudAt(vWorld.xz, xz);
  vec3 bed = mix(vec3(0.16, 0.22, 0.14), vec3(0.015, 0.065, 0.07), smoothstep(0.0, 1.4, depth)) * (uSkyColor + uSunColor * 0.3 * shade);
  vec3 col = mix(bed, mirror, clamp(fres * 1.15 + 0.24, 0.0, 1.0));
  // on still water, the gusts darken it in passing patches (cat's paws)
  col *= 1.0 - 0.13 * smoothstep(0.5, 0.85, gust) * (1.0 - flowing) * (1.0 - 0.6 * uNight);
  // the sun on it in sparks, and a sheen toward a low sun; by night the same key light is the moon's
  float g = max(dot(R, uSunDir), 0.0);
  col += uSunColor * (pow(g, 420.0) * 2.6 * (1.0 - 0.8 * uNight) + pow(g, 36.0) * 0.07 * (1.0 - uNight)) * shade;
  float sparkle = smoothstep(0.72, 0.9, noiseAt(xz / 1.0 + vec2(uTime * 0.07, -uTime * 0.05)).r + rip.x * 9.0);
  col += uSunColor * sparkle * pow(g, 14.0) * 0.6 * shade * (1.0 - uNight);
  // the moon's path: a column of broken light on the water under the moon (round dabs in the world: far off,
  // foreshortened, they lie down into strokes)
  vec2 tf = vWorld.xz - uCamPos.xz;
  float tl = max(length(tf), 1e-3);
  vec2 fd = tf / tl;
  vec2 mAz = normalize(uMoonDir.xz);
  float along = dot(fd, mAz);
  float off = length(fd - mAz * along);
  float width = 0.03 + 0.05 * smoothstep(40.0, 4.0, tl);
  float path = (1.0 - smoothstep(width * 0.35, width, off + r1.y * 0.012)) * smoothstep(0.0, 0.3, along);
  float dab = smoothstep(0.52, 0.74, noiseAt(xz / 1.4 + vec2(uTime * 0.035, -uTime * 0.02)).r + rip.y * 6.0);
  col += vec3(0.95, 0.93, 0.84) * path * (0.16 + 0.9 * dab) * uMoonUp * (1.0 - 0.6 * flowing);
  // the sun's path: the same column of broken light under the sun, warm, and widening as it sinks
  vec2 sAz = normalize(uTrueSunDir.xz);
  float sAlong = dot(fd, sAz);
  float sOff = length(fd - sAz * sAlong);
  float sWidth = 0.035 + 0.075 * smoothstep(70.0, 4.0, tl);
  float sPath = (1.0 - smoothstep(sWidth * 0.3, sWidth, sOff + r1.y * 0.014)) * smoothstep(0.0, 0.3, sAlong);
  float sDab = smoothstep(0.5, 0.72, noiseAt(xz / 1.7 + vec2(uTime * 0.04, -uTime * 0.025)).g + rip.y * 6.0);
  float low = 1.0 - smoothstep(0.06, 0.6, uTrueSunDir.y);
  col += uSunColor * sPath * (0.12 + 0.88 * sDab) * (0.2 + 0.8 * low) * 0.55 * shade * uSunUp * (1.0 - uNight) * (1.0 - 0.6 * flowing);
  // warm lanterns, and the one at his hip, drawn down the water in long broken streaks
  vec3 toP = vWorld - uCamPos;
  vec2 bp = toP.xz / max(length(toP.xz), 1e-3);
  float ep = toP.y / max(length(toP.xz), 1e-3);
  vec3 warm = lampStreak(uHeroLamp, bp, ep) * 0.6;
  for (int i = 0; i < 4; i++) warm += lampStreak(uLamps[i], bp, ep);
  float broken = 0.55 + 0.9 * smoothstep(0.4, 0.75, noiseAt(xz / 1.0 + vec2(0.0, uTime * 0.11)).g + rip.x * 6.0);
  col += warm * broken * uNight;
  // a dark line where the bank meets the water
  col = mix(BANK * (uSkyColor + uSunColor * 0.25), col, smoothstep(0.03, 0.26, depth));
  // white water: a line of white where it runs shallow and fast
  float riffle = smoothstep(0.24, 0.05, depth) * smoothstep(0.02, 0.12, depth) * (0.5 + 0.5 * sin(vUv.y * 2.6 - uTime * speed * 4.0 + vUv.x * 3.0));
  // streaks of light drawn out along the flow
  float lines = smoothstep(0.18, 0.32, streak + streak2 * 0.6) * (1.0 - smoothstep(0.32, 0.5, streak + streak2 * 0.6) * 0.4);
  riffle = max(riffle * 0.9, lines * 0.45) * flowing;
  col = mix(col, vec3(0.86, 0.9, 0.86) * (uSkyColor * 0.8 + uSunColor * 0.5), riffle * 0.3);
  col = applyFog(col, vWorld);
  gl_FragColor = mixOut(col, a0);
}
`;

// ------------------------------------------------------------------------------------------------------ smoke
export const SMOKE_VERT = /* glsl */ `
attribute vec4 aEmit;  // chimney top (world xyz), strength (0: unused)
attribute vec4 aSeed;  // phase, rate (1/s), size, a random
varying vec2 vQ;
varying vec3 vWorld;
varying float vA;
varying float vT;
void main() {
  float t = fract(uTime * aSeed.y + aSeed.x);
  float k = aEmit.w;
  vec3 at = aEmit.xyz;
  // it rises slower as it cools, and the wind takes it more as it goes
  float rise = 7.5 * (1.0 - (1.0 - t) * (1.0 - t)) * (0.85 + 0.3 * aSeed.w);
  vec2 off = uWind.xy * uWind.z * (t * 1.6 + t * t * 4.5) * (0.75 + 0.4 * aSeed.w);
  off += vec2(sin(uTime * 0.5 + aSeed.w * 30.0), cos(uTime * 0.41 + aSeed.x * 20.0)) * 0.45 * t;
  at += vec3(off.x, rise, off.y);
  float size = mix(0.35, 2.6, sqrt(t)) * aSeed.z * step(0.001, k);
  vec3 cr = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
  vec3 cu = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
  float spin = aSeed.w * 6.28 + t * 1.3;
  vec2 q = vec2(position.x * cos(spin) - position.y * sin(spin), position.x * sin(spin) + position.y * cos(spin));
  vec3 world = at + (cr * q.x + cu * q.y) * size;
  vQ = position.xy;
  vWorld = world;
  vA = smoothstep(0.0, 0.12, t) * (1.0 - smoothstep(0.45, 1.0, t)) * k;
  vT = t;
  gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
}
`;

export const SMOKE_FRAG = /* glsl */ `
varying vec2 vQ;
varying vec3 vWorld;
varying float vA;
varying float vT;
void main() {
  vec2 p = wxz(vWorld);
  float wisp = noiseAt(vQ * 0.16 + vec2(vT * 0.21, 0.37 + vT * 0.13)).g - 0.5;
  float r = length(vQ) + wisp * 0.55;
  float a = exp(-r * r * 2.6) * vA * mix(0.3, 0.16, uNight);
  if (a < 0.004) discard;
  float open = cloudAt(vWorld.xz, p);
  vec3 col = vec3(0.88, 0.87, 0.85);
  float lit = clamp(0.6 + 0.4 * (vQ.y * 0.7 + vQ.x * 0.3), 0.0, 1.0);
  col *= uSunColor * 0.3 * open * lit + uSkyColor * 0.66 + 0.03 * (1.0 - uNight);
  col = applyFog(col, vWorld);
  gl_FragColor = mixOut(col, a);
}
`;
