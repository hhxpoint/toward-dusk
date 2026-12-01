// The whole interface in ONE draw call: a dynamic batch of quads with one shader. Each quad picks what it is in the
// fragment shader — a sprite from the atlas (glyph + glow + halo channels), or a shape drawn analytically (soft
// rounded boxes, ring segments, discs and glows, brush lines, a paper card, the postcard photo, the loading veil).
// Shapes never need textures redrawn: fills, drains and fades are just numbers per vertex.
//
// Coordinates are CSS px from the top-left. Colours are sRGB 0..1 with straight alpha (as CSS); the shader writes
// premultiplied colour, blended ONE / ONE_MINUS_SRC_ALPHA (an alpha of 0 with colour adds: soft glows).
// Immediate mode: every frame the screens push what they show; nothing is retained.

export const MODE = { SPRITE: 0, RECT: 1, RING: 2, DISC: 3, LINE: 4, PHOTO: 5, PAPER: 6, VEIL: 7, FILL: 8 };

const STRIDE = 16; // x y mode | u v | r g b a | e0 e1 e2 e3 | p0 p1 p2

const VERT = /* glsl */ `
attribute vec4 aCol;
attribute vec4 aExt;
attribute vec3 aPar;
uniform vec2 uView;
varying vec2 vUv;
varying vec4 vCol;
varying vec4 vExt;
varying vec3 vPar;
varying float vMode;
void main() {
  vUv = uv;
  vCol = aCol;
  vExt = aExt;
  vPar = aPar;
  vMode = position.z;
  gl_Position = vec4(position.x / uView.x * 2.0 - 1.0, 1.0 - position.y / uView.y * 2.0, 0.0, 1.0);
}
`;

const FRAG = /* glsl */ `
uniform sampler2D tPage0;
uniform sampler2D tPage1;
uniform sampler2D tPage2;
uniform sampler2D tPhoto;
uniform float uAA;
varying vec2 vUv;
varying vec4 vCol;
varying vec4 vExt;
varying vec3 vPar;
varying float vMode;

float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = hash12(i);
  float b = hash12(i + vec2(1.0, 0.0));
  float c = hash12(i + vec2(0.0, 1.0));
  float d = hash12(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}
float sdBox(vec2 p, vec2 b, float r) {
  vec2 q = abs(p) - b + vec2(r);
  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
}
vec4 pageAt(float i, vec2 uv) {
  vec4 a = texture2D(tPage0, uv);
  vec4 b = texture2D(tPage1, uv);
  vec4 c = texture2D(tPage2, uv);
  return i < 0.5 ? a : (i < 1.5 ? b : c);
}

void main() {
  float m = vMode;
  vec4 o = vec4(0.0);
  if (m < 0.5) {
    // SPRITE. par: page, wide-glow gain, halo gain. ext: glow colour + opacity.
    vec4 t = pageAt(vPar.x, vUv);
    vec3 c = t.rgb * t.a;
    float glow = clamp(c.g * vPar.y, 0.0, 1.0);
    float halo = clamp(c.b * vPar.z, 0.0, 1.0);
    float sh = (1.0 - (1.0 - glow) * (1.0 - halo)) * vExt.a;
    o = vec4(vCol.rgb * c.r, c.r) + vec4(vExt.rgb * sh, sh) * (1.0 - c.r);
    o *= vCol.a;
  } else if (m < 1.5) {
    // RECT: soft rounded box. uv: local px from the centre. par: half w, half h, radius. ext: feather, outline
    // width (0 = filled), fill opacity inside an outline.
    float d = sdBox(vUv, vPar.xy, vPar.z);
    float a;
    if (vExt.y > 0.0) {
      float ring = abs(d + vExt.y * 0.5) - vExt.y * 0.5;
      a = 1.0 - smoothstep(-uAA, uAA, ring);
      a = max(a, (1.0 - smoothstep(-uAA, uAA, d)) * vExt.z);
    } else {
      float f = max(vExt.x, uAA);
      a = 1.0 - smoothstep(-f, f, d);
    }
    a *= vCol.a;
    o = vec4(vCol.rgb * a, a);
  } else if (m < 2.5) {
    // RING segment. uv: local px from the circle's centre. par: radius, thickness, feather.
    // ext: start (turns, clockwise from 12 o'clock), length (turns), end softness (turns), dashes.
    float r = length(vUv);
    float d = abs(r - vPar.x) - vPar.y * 0.5;
    float a = 1.0 - smoothstep(-vPar.z, vPar.z, d);
    float ang = atan(vUv.x, -vUv.y) / 6.2831853;
    float s = fract(ang - vExt.x);
    float fe = max(vExt.z, 0.0001);
    float seg = vExt.y >= 0.999 ? 1.0 : smoothstep(0.0, fe, s) * (1.0 - smoothstep(vExt.y - fe, vExt.y, s));
    if (vExt.y <= 0.0) seg = 0.0;
    if (vExt.w > 0.5) {
      float k = fract(s * vExt.w);
      seg *= smoothstep(0.08, 0.16, k) * (1.0 - smoothstep(0.54, 0.62, k));
    }
    a *= seg * vCol.a;
    o = vec4(vCol.rgb * a, a);
  } else if (m < 3.5) {
    // DISC / GLOW. par: radius, feather, kind (0 solid disc, 1 soft glow). ext.x: 1 = additive.
    float r = length(vUv);
    float a;
    if (vPar.z > 0.5) {
      float k = r / vPar.x;
      a = exp(-k * k * 3.2) * (1.0 - smoothstep(0.85, 1.0, k));
    } else {
      a = 1.0 - smoothstep(vPar.x - vPar.y, vPar.x + vPar.y, r);
    }
    a *= vCol.a;
    o = vec4(vCol.rgb * a, a * (1.0 - vExt.x));
  } else if (m < 4.5) {
    // LINE: a brush stroke along local x. par: half length, half width, taper. ext: roughness px, seed.
    float x = vUv.x / vPar.x;
    float w = vPar.y * (1.0 - vPar.z * x * x);
    float n = (vnoise(vec2(vUv.x * 0.08 + vExt.y, vExt.y * 3.1)) - 0.5) * vExt.x;
    float d = abs(vUv.y - n) - w;
    float a = 1.0 - smoothstep(-uAA, uAA, d);
    a *= 1.0 - smoothstep(0.9, 1.0, abs(x));
    a *= vCol.a;
    o = vec4(vCol.rgb * a, a);
  } else if (m < 5.5) {
    // PHOTO (the postcard picture). uv: photo texture coords. par: u0, v0, u1. ext: v1, fade-to-paper, vignette,
    // warmth.
    vec2 lo = vPar.xy;
    vec2 hi = vec2(vPar.z, vExt.x);
    vec2 q = (vUv - lo) / (hi - lo);
    vec3 c = texture2D(tPhoto, vUv).rgb;
    float l = dot(c, vec3(0.299, 0.587, 0.114));
    c = mix(c, vec3(l), 0.08);
    c = c * vec3(1.02, 1.0, 0.95) * 0.95 + vec3(0.04, 0.034, 0.024);
    vec2 dq = q - 0.5;
    c *= 1.0 - vExt.z * dot(dq, dq) * 1.5;
    c = mix(c, vec3(0.96, 0.93, 0.87), vExt.y);
    float g = hash12(gl_FragCoord.xy);
    c += (g - 0.5) * 0.018;
    o = vec4(c * vCol.a, vCol.a);
  } else if (m < 6.5) {
    // PAPER: a card with fibres and a faint deckle. uv: local px. par: half w, half h, radius. ext: grain, seed.
    float wob = (vnoise(vUv * 0.07 + vExt.y) - 0.5) * 1.4;
    float d = sdBox(vUv, vPar.xy, vPar.z) + wob;
    float a = 1.0 - smoothstep(-uAA, uAA, d);
    float g = vnoise(vUv * 0.55 + vExt.y) * 0.55 + vnoise(vUv * 0.13 + vExt.y * 1.7) * 0.45;
    float fib = vnoise(vec2(vUv.x * 0.04, vUv.y * 1.3) + vExt.y);
    float speck = step(0.9965, hash12(floor(vUv * 0.7) + vExt.y));
    vec3 c = vCol.rgb * (1.0 - vExt.x * (0.55 * g + 0.45 * fib - 0.5)) - speck * 0.05;
    float edge = smoothstep(-22.0, 0.0, d);
    c *= 1.0 - 0.05 * edge;
    a *= vCol.a;
    o = vec4(c * a, a);
  } else if (m < 7.5) {
    // VEIL: the loading paper over the whole screen. uv: 0..1 screen. ext.x: aspect (w/h).
    vec2 d = (vUv - vec2(0.5, 0.38)) * vec2(vExt.x, 1.0);
    float r = length(d) / (0.5 * length(vec2(vExt.x, 1.0)));
    vec3 c0 = vec3(0.992, 0.965, 0.910);
    vec3 c1 = vec3(0.953, 0.902, 0.812);
    vec3 c2 = vec3(0.914, 0.839, 0.714);
    vec3 c = r < 0.55 ? mix(c0, c1, r / 0.55) : mix(c1, c2, clamp((r - 0.55) / 0.6, 0.0, 1.0));
    float g = vnoise(gl_FragCoord.xy * 0.35) * 0.6 + vnoise(gl_FragCoord.xy * 0.06) * 0.4;
    c *= 0.985 + 0.03 * g;
    c += (hash12(gl_FragCoord.xy) - 0.5) / 255.0 * 1.5;
    o = vec4(c * vCol.a, vCol.a);
  } else {
    // FILL: a sprite's glyph channel as a mask, lit from the bottom up to a level. par: page, level, softness.
    // ext: v at the sprite's top, v at its bottom, inner warmth.
    vec4 t = pageAt(vPar.x, vUv);
    float mask = t.r * t.a;
    float h = 1.0 - (vUv.y - vExt.x) / (vExt.y - vExt.x);
    float fill = 1.0 - smoothstep(vPar.y - vPar.z, vPar.y + vPar.z, h);
    vec3 c = mix(vCol.rgb * vec3(1.0, 0.82, 0.6), vCol.rgb, clamp(h * 1.4, 0.0, 1.0));
    float a = mask * fill * vCol.a;
    o = vec4(c * a, a);
  }
  gl_FragColor = o;
}
`;

export function createBatch(THREE, maxQuads = 1200) {
  const data = new Float32Array(maxQuads * 4 * STRIDE);
  const ib = new THREE.InterleavedBuffer(data, STRIDE);
  ib.setUsage(THREE.DynamicDrawUsage);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.InterleavedBufferAttribute(ib, 3, 0));
  geo.setAttribute('uv', new THREE.InterleavedBufferAttribute(ib, 2, 3));
  geo.setAttribute('aCol', new THREE.InterleavedBufferAttribute(ib, 4, 5));
  geo.setAttribute('aExt', new THREE.InterleavedBufferAttribute(ib, 4, 9));
  geo.setAttribute('aPar', new THREE.InterleavedBufferAttribute(ib, 3, 13));
  const idx = new Uint16Array(maxQuads * 6);
  for (let q = 0; q < maxQuads; q++) {
    const v = q * 4;
    const i = q * 6;
    idx[i] = v;
    idx[i + 1] = v + 1;
    idx[i + 2] = v + 2;
    idx[i + 3] = v;
    idx[i + 4] = v + 2;
    idx[i + 5] = v + 3;
  }
  geo.setIndex(new THREE.BufferAttribute(idx, 1));
  geo.setDrawRange(0, 0);

  const blank = new THREE.DataTexture(new Uint8Array([0, 0, 0, 0]), 1, 1);
  blank.needsUpdate = true;
  const uniforms = {
    tPage0: { value: blank },
    tPage1: { value: blank },
    tPage2: { value: blank },
    tPhoto: { value: blank },
    uView: { value: new THREE.Vector2(1, 1) },
    uAA: { value: 0.6 },
  };
  const material = new THREE.ShaderMaterial({
    vertexShader: VERT,
    fragmentShader: FRAG,
    uniforms,
    transparent: true,
    depthTest: false,
    depthWrite: false,
    blending: THREE.CustomBlending,
    blendEquation: THREE.AddEquation,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
    blendSrcAlpha: THREE.OneFactor,
    blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
  });
  const mesh = new THREE.Mesh(geo, material);
  mesh.frustumCulled = false;
  mesh.matrixAutoUpdate = false;
  const scene = new THREE.Scene();
  scene.matrixAutoUpdate = false;
  scene.add(mesh);
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

  let n = 0; // quads this frame
  // pen state (set by the screens before drawing)
  let cr = 1;
  let cg = 1;
  let cb = 1;
  let ca = 1;
  let gr = 0;
  let gg = 0;
  let gb = 0;
  let ga = 0;
  let gw = 1.4;
  let gt = 1.2;
  let rot = 0;
  let rc = 1;
  let rs = 0;
  let rpx = 0;
  let rpy = 0;
  let galpha = 1;

  function vert(o, x, y, mode, u, v, e0, e1, e2, e3, p0, p1, p2) {
    if (rot !== 0) {
      const dx = x - rpx;
      const dy = y - rpy;
      x = rpx + dx * rc - dy * rs;
      y = rpy + dx * rs + dy * rc;
    }
    data[o] = x;
    data[o + 1] = y;
    data[o + 2] = mode;
    data[o + 3] = u;
    data[o + 4] = v;
    data[o + 5] = cr;
    data[o + 6] = cg;
    data[o + 7] = cb;
    data[o + 8] = ca * galpha;
    data[o + 9] = e0;
    data[o + 10] = e1;
    data[o + 11] = e2;
    data[o + 12] = e3;
    data[o + 13] = p0;
    data[o + 14] = p1;
    data[o + 15] = p2;
  }

  /** An axis-aligned quad (x0,y0)-(x1,y1) with uv (u0,v0)-(u1,v1) at its corners. */
  function quad(mode, x0, y0, x1, y1, u0, v0, u1, v1, e0, e1, e2, e3, p0, p1, p2) {
    if (n >= maxQuads || ca * galpha <= 0.002) return false;
    const o = n * 4 * STRIDE;
    vert(o, x0, y0, mode, u0, v0, e0, e1, e2, e3, p0, p1, p2);
    vert(o + STRIDE, x1, y0, mode, u1, v0, e0, e1, e2, e3, p0, p1, p2);
    vert(o + STRIDE * 2, x1, y1, mode, u1, v1, e0, e1, e2, e3, p0, p1, p2);
    vert(o + STRIDE * 3, x0, y1, mode, u0, v1, e0, e1, e2, e3, p0, p1, p2);
    n++;
    return true;
  }

  const B = {
    scene,
    camera,
    mesh,
    material,
    uniforms,
    MODE,
    get count() {
      return n;
    },
    setView(w, h, aa) {
      uniforms.uView.value.set(Math.max(1, w), Math.max(1, h));
      uniforms.uAA.value = aa;
    },
    setPages(t0, t1, t2) {
      uniforms.tPage0.value = t0 || blank;
      uniforms.tPage1.value = t1 || blank;
      uniforms.tPage2.value = t2 || blank;
    },
    setPhoto(t) {
      uniforms.tPhoto.value = t || blank;
    },
    begin() {
      n = 0;
      galpha = 1;
      rot = 0;
    },
    end() {
      geo.setDrawRange(0, n * 6);
      mesh.visible = n > 0;
      if (n > 0) {
        ib.addUpdateRange(0, n * 4 * STRIDE);
        ib.needsUpdate = true;
      }
    },
    /** Pen colour (sRGB 0..1) and opacity. */
    color(c, a = 1) {
      cr = c[0];
      cg = c[1];
      cb = c[2];
      ca = a;
      return B;
    },
    rgba(r, g, b, a) {
      cr = r;
      cg = g;
      cb = b;
      ca = a;
      return B;
    },
    /** Glow under sprites: colour, opacity, wide gain, halo gain. */
    glow(c, a, wide = 1.4, tight = 1.2) {
      gr = c[0];
      gg = c[1];
      gb = c[2];
      ga = a;
      gw = wide;
      gt = tight;
      return B;
    },
    /** A global opacity multiplier for what follows (a whole screen fading). */
    fade(a) {
      galpha = a;
      return B;
    },
    get fadeValue() {
      return galpha;
    },
    /** Rotate what follows about (px, py); angle 0 turns it off. */
    rotate(angle, px = 0, py = 0) {
      rot = angle;
      rc = Math.cos(angle);
      rs = Math.sin(angle);
      rpx = px;
      rpy = py;
      return B;
    },
    /** A text sprite anchored at the left end of its baseline (align 0.5 centres it, 1 right-aligns). k: CSS px per design px. */
    text(sp, x, y, k, align = 0) {
      if (!sp) return 0;
      const x0 = x - align * sp.adv * k + sp.ox * k;
      const y0 = y + sp.oy * k;
      quad(MODE.SPRITE, x0, y0, x0 + sp.w * k, y0 + sp.h * k, sp.u0, sp.v0, sp.u1, sp.v1, gr, gg, gb, ga, sp.page, gw, gt);
      return sp.adv * k;
    },
    /** A sprite centred on (cx, cy) (icons). */
    icon(sp, cx, cy, k) {
      if (!sp) return;
      const x0 = cx + sp.ox * k;
      const y0 = cy + sp.oy * k;
      quad(MODE.SPRITE, x0, y0, x0 + sp.w * k, y0 + sp.h * k, sp.u0, sp.v0, sp.u1, sp.v1, gr, gg, gb, ga, sp.page, gw, gt);
    },
    /** An icon's glyph channel lit from the bottom up to `level` (0..1). */
    fill(sp, cx, cy, k, level, soft = 0.04) {
      if (!sp) return;
      const x0 = cx + sp.ox * k;
      const y0 = cy + sp.oy * k;
      // the mask is drawn with a 1 dp pad: map level onto the mask's own height
      const pad = (sp.h - sp.ih) / 2 / sp.h;
      const vt = sp.v0 + (sp.v1 - sp.v0) * pad;
      const vb = sp.v1 - (sp.v1 - sp.v0) * pad;
      quad(MODE.FILL, x0, y0, x0 + sp.w * k, y0 + sp.h * k, sp.u0, sp.v0, sp.u1, sp.v1, vt, vb, 0, 0, sp.page, level, soft);
    },
    /** Filled soft rounded box centred on (cx, cy). */
    rect(cx, cy, hw, hh, r = 0, feather = 0) {
      const m = feather + 1;
      quad(MODE.RECT, cx - hw - m, cy - hh - m, cx + hw + m, cy + hh + m, -hw - m, -hh - m, hw + m, hh + m, feather, 0, 0, 0, hw, hh, Math.min(r, hw, hh));
    },
    /** Outline of a rounded box (width px), with an optional fill opacity inside. */
    outline(cx, cy, hw, hh, r, width, fillA = 0) {
      const m = width + 1;
      quad(MODE.RECT, cx - hw - m, cy - hh - m, cx + hw + m, cy + hh + m, -hw - m, -hh - m, hw + m, hh + m, 0, width, fillA, 0, hw, hh, Math.min(r, hw, hh));
    },
    /** A ring segment: start/len in turns clockwise from 12 o'clock; soft = end softness in turns. */
    ring(cx, cy, R, thick, start = 0, len = 1, soft = 0.02, dashes = 0, feather = 0.6) {
      const m = R + thick + feather + 1;
      quad(MODE.RING, cx - m, cy - m, cx + m, cy + m, -m, -m, m, m, start, len, soft, dashes, R, thick, feather);
    },
    /** The same ring segment but only the part inside a box (for big arcs: the sun-dial). */
    arc(cx, cy, R, thick, start, len, soft, bx0, by0, bx1, by1, feather = 0.6) {
      quad(MODE.RING, bx0, by0, bx1, by1, bx0 - cx, by0 - cy, bx1 - cx, by1 - cy, start, len, soft, 0, R, thick, feather);
    },
    /** A solid soft-edged disc. */
    disc(cx, cy, R, feather = 0.6) {
      const m = R + feather + 1;
      quad(MODE.DISC, cx - m, cy - m, cx + m, cy + m, -m, -m, m, m, 0, 0, 0, 0, R, feather, 0);
    },
    /** A soft glow (gaussian) of radius R; additive by default. */
    glowDisc(cx, cy, R, additive = 1) {
      quad(MODE.DISC, cx - R, cy - R, cx + R, cy + R, -R, -R, R, R, additive, 0, 0, 0, R, 0, 1);
    },
    /** An elliptical glow (rx, ry). */
    glowOval(cx, cy, rx, ry, additive = 1) {
      // local coordinates are scaled so the shader's circle becomes an ellipse
      quad(MODE.DISC, cx - rx, cy - ry, cx + rx, cy + ry, -rx, -rx, rx, rx, additive, 0, 0, 0, rx, 0, 1);
    },
    /** A brush line from (x0,y0) to (x1,y1), half width hw, tapering toward the ends. */
    line(x0, y0, x1, y1, hw, taper = 0.6, rough = 0, seed = 0) {
      const dx = x1 - x0;
      const dy = y1 - y0;
      const L = Math.hypot(dx, dy) / 2;
      if (L < 0.5) return;
      const cx = (x0 + x1) / 2;
      const cy = (y0 + y1) / 2;
      const prev = rot;
      const prc = rc;
      const prs = rs;
      const ppx = rpx;
      const ppy = rpy;
      const a = Math.atan2(dy, dx);
      // compose with any active rotation
      if (prev !== 0) {
        const ddx = cx - rpx;
        const ddy = cy - rpy;
        const ncx = rpx + ddx * rc - ddy * rs;
        const ncy = rpy + ddx * rs + ddy * rc;
        B.rotate(prev + a, ncx, ncy);
        const m = hw + Math.abs(rough) + 1.5;
        quad(MODE.LINE, ncx - L, ncy - m, ncx + L, ncy + m, -L, -m, L, m, rough, seed, 0, 0, L, hw, taper);
      } else {
        B.rotate(a, cx, cy);
        const m = hw + Math.abs(rough) + 1.5;
        quad(MODE.LINE, cx - L, cy - m, cx + L, cy + m, -L, -m, L, m, rough, seed, 0, 0, L, hw, taper);
      }
      rot = prev;
      rc = prc;
      rs = prs;
      rpx = ppx;
      rpy = ppy;
    },
    /** The postcard photo in the box, showing texture coords (u0,v0)-(u1,v1) (v up, as GL stores targets). */
    photo(x0, y0, x1, y1, u0, vTop, u1, vBottom, fade = 0, vignette = 0.5) {
      quad(MODE.PHOTO, x0, y0, x1, y1, u0, vTop, u1, vBottom, vTop, fade, vignette, 0, u0, vBottom, u1);
    },
    /** A paper card centred on (cx, cy). */
    paper(cx, cy, hw, hh, r = 3, grain = 0.06, seed = 0) {
      const m = 3;
      quad(MODE.PAPER, cx - hw - m, cy - hh - m, cx + hw + m, cy + hh + m, -hw - m, -hh - m, hw + m, hh + m, grain, seed, 0, 0, hw, hh, r);
    },
    /** The loading paper over the whole view. */
    veil(w, h) {
      quad(MODE.VEIL, 0, 0, w, h, 0, 0, 1, 1, w / Math.max(1, h), 0, 0, 0, 0, 0, 0);
    },
  };
  return B;
}
