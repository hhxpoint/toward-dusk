// The painter's materials every plant (and the ground under them) shares: the brush-dab picture the meadow takes its
// tones from, the leaf-spray picture the crowns are cut to, a tiny seeded random, and the GLSL that reads them.
//
// Both pictures are after healing / painted-valley (Patch, MIT): strokes.js (brush dabs: broad patches, strokes, small
// dabs, drawn wrapped so the picture tiles) and trees.js (a spray of leaves, white on black).

import { Rng } from '../../core/rng.js';

/** mulberry32 as a plain function (fast, allocation free). */
export function mulberry(seed) {
  let s = seed >>> 0 || 1;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), s | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Integer hash of a lattice point to [0, 1). */
export function hash2(ix, iz, seed = 0) {
  let h = Math.imul(ix | 0, 374761393) + Math.imul(iz | 0, 668265263) + Math.imul(seed | 0, 2246822519);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

export { Rng };

function canvas2d(ctx, size) {
  const c = ctx.platform && ctx.platform.createCanvas ? ctx.platform.createCanvas(size, size) : null;
  if (!c) return null;
  c.width = size;
  c.height = size;
  const g = c.getContext('2d');
  return g ? { c, g } : null;
}

/**
 * The brush-dab picture (red = tone, 128 = none; green = a second, independent set of dabs used for species squares
 * and bark; blue = a third set). Tiles without a seam. Drawn on a 2D canvas when there is one, else rasterised in JS.
 */
function makeStrokes(ctx, size = 512) {
  const THREE = ctx.THREE;
  let tex;
  const cv0 = canvas2d(ctx, 4);
  if (cv0) {
    const red = (v, a) => `rgba(${v},${v},${v},${a})`;
    // three independent sets of dabs, one per channel (each drawn grey on its own canvas)
    const layers = [];
    for (let ch = 0; ch < 3; ch++) {
      const cc = canvas2d(ctx, size);
      if (!cc) break;
      const gg = cc.g;
      gg.fillStyle = 'rgb(128,128,128)';
      gg.fillRect(0, 0, size, size);
      const rnd = mulberry(8128 + ch * 977);
      const m = (x, y, rx, ry, turn, style) => {
        gg.fillStyle = style;
        for (const ox of [-size, 0, size])
          for (const oy of [-size, 0, size]) {
            if (x + ox < -rx - ry || x + ox > size + rx + ry || y + oy < -rx - ry || y + oy > size + rx + ry) continue;
            gg.beginPath();
            gg.ellipse(x + ox, y + oy, rx, ry, turn, 0, Math.PI * 2);
            gg.fill();
          }
      };
      for (let i = 0; i < 70; i++) m(rnd() * size, rnd() * size, 26 + rnd() * 44, 12 + rnd() * 20, rnd() * Math.PI, red(rnd() < 0.5 ? 86 : 172, 0.5));
      for (let i = 0; i < 420; i++) {
        const tone = rnd() < 0.52 ? 40 + rnd() * 60 : 160 + rnd() * 80;
        m(rnd() * size, rnd() * size, 7 + rnd() * 16, 2 + rnd() * 4, rnd() * Math.PI, red(Math.round(tone), 0.85));
      }
      for (let i = 0; i < 900; i++) {
        const tone = rnd() < 0.5 ? 30 + rnd() * 60 : 170 + rnd() * 85;
        m(rnd() * size, rnd() * size, 2 + rnd() * 4, 1 + rnd() * 2, rnd() * Math.PI, red(Math.round(tone), 1));
      }
      layers.push(gg.getImageData(0, 0, size, size).data);
    }
    const data = new Uint8Array(size * size * 4);
    for (let i = 0; i < size * size; i++) {
      data[i * 4] = layers[0] ? layers[0][i * 4] : 128;
      data[i * 4 + 1] = layers[1] ? layers[1][i * 4] : 128;
      data[i * 4 + 2] = layers[2] ? layers[2][i * 4] : 128;
      data[i * 4 + 3] = 255;
    }
    tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat, THREE.UnsignedByteType);
  } else {
    // no 2D canvas: a JS raster of the same three layers (fewer marks, same look)
    const data = new Uint8Array(size * size * 4).fill(128);
    for (let ch = 0; ch < 3; ch++) {
      const rnd = mulberry(8128 + ch * 977);
      const put = (x, y, rx, ry, turn, v, a) => {
        const ca = Math.cos(turn);
        const sa = Math.sin(turn);
        const R = Math.ceil(Math.max(rx, ry));
        for (let j = -R; j <= R; j++)
          for (let i = -R; i <= R; i++) {
            const u = (i * ca + j * sa) / rx;
            const w = (-i * sa + j * ca) / ry;
            if (u * u + w * w > 1) continue;
            const px = (((Math.round(x) + i) % size) + size) % size;
            const py = (((Math.round(y) + j) % size) + size) % size;
            const k = (py * size + px) * 4 + ch;
            data[k] = Math.round(data[k] + (v - data[k]) * a);
          }
      };
      for (let i = 0; i < 70; i++) put(rnd() * size, rnd() * size, 26 + rnd() * 44, 12 + rnd() * 20, rnd() * Math.PI, rnd() < 0.5 ? 86 : 172, 0.5);
      for (let i = 0; i < 420; i++) {
        const tone = rnd() < 0.52 ? 40 + rnd() * 60 : 160 + rnd() * 80;
        put(rnd() * size, rnd() * size, 7 + rnd() * 16, 2 + rnd() * 4, rnd() * Math.PI, tone, 0.85);
      }
      for (let i = 0; i < 900; i++) {
        const tone = rnd() < 0.5 ? 30 + rnd() * 60 : 170 + rnd() * 85;
        put(rnd() * size, rnd() * size, 2 + rnd() * 4, 1 + rnd() * 2, rnd() * Math.PI, tone, 1);
      }
    }
    for (let i = 0; i < size * size; i++) data[i * 4 + 3] = 255;
    tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat, THREE.UnsignedByteType);
  }
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

/**
 * A spray of leaves (healing's leafTexture): red = how light this leaf is painted (0.5..1), green = leaf coverage.
 * Kept as data (never sRGB). 256 px, mipmapped.
 */
function makeLeaf(ctx, size = 256) {
  const THREE = ctx.THREE;
  const TAU = Math.PI * 2;
  const cv = canvas2d(ctx, size);
  const random = mulberry(77);
  const leaves = [];
  for (let i = 0; i < 30; i++) {
    const a = (i / 30) * TAU * 2 + random() * 0.6;
    const d = 22 + random() * 78;
    leaves.push([128 + Math.cos(a) * d, 128 + Math.sin(a) * d, a + (random() - 0.5) * 1.5, 26 + random() * 22, random()]);
  }
  for (let i = 0; i < 8; i++) leaves.push([128 + (random() - 0.5) * 60, 128 + (random() - 0.5) * 60, random() * TAU, 28 + random() * 18, random()]);
  let data;
  if (cv) {
    const { g } = cv;
    g.fillStyle = '#000';
    g.fillRect(0, 0, size, size);
    const k = size / 256;
    for (const [x, y, ang, len, tone] of leaves) {
      const L = len * k;
      const wid = L * (0.34 + tone * 0.16);
      g.fillStyle = `rgb(${130 + Math.floor(tone * 125)},255,0)`;
      g.save();
      g.translate(x * k, y * k);
      g.rotate(ang);
      g.beginPath();
      g.moveTo(-L / 2, 0);
      g.quadraticCurveTo(-L * 0.05, -wid, L / 2, 0);
      g.quadraticCurveTo(-L * 0.05, wid, -L / 2, 0);
      g.fill();
      g.restore();
    }
    data = new Uint8Array(g.getImageData(0, 0, size, size).data);
  } else {
    data = new Uint8Array(size * size * 4);
    const k = size / 256;
    for (const [x, y, ang, len, tone] of leaves) {
      const L = (len * k) / 2;
      const W = L * (0.34 + tone * 0.16);
      const ca = Math.cos(ang);
      const sa = Math.sin(ang);
      const R = Math.ceil(L);
      for (let j = -R; j <= R; j++)
        for (let i = -R; i <= R; i++) {
          const u = (i * ca + j * sa) / L;
          const w = (-i * sa + j * ca) / W;
          if (Math.abs(u) > 1 || Math.abs(w) > 1 - u * u) continue;
          const px = Math.round(x * k + i);
          const py = Math.round(y * k + j);
          if (px < 0 || py < 0 || px >= size || py >= size) continue;
          const q = (py * size + px) * 4;
          data[q] = 130 + Math.floor(tone * 125);
          data[q + 1] = 255;
        }
    }
  }
  for (let i = 0; i < size * size; i++) data[i * 4 + 3] = 255;
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat, THREE.UnsignedByteType);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

/** The shared paint (made once per world context). */
export function getPaint(ctx) {
  if (ctx._vegPaint) return ctx._vegPaint;
  const caps = (ctx.engine && ctx.engine.caps) || {};
  const p = {
    strokes: makeStrokes(ctx, 512),
    leaf: makeLeaf(ctx, 256),
    vtf: caps.vertexTextures !== false,
  };
  ctx._vegPaint = p;
  return p;
}

/**
 * GLSL: the brush dabs (shared by blades and ground so the hand-off cannot be seen). Scales divide 2048 (rule 6).
 * In a vertex shader without vertex textures (NO_VTF) the dabs fall back to analytic value noise.
 */
export const GLSL_DABS = /* glsl */ `
uniform sampler2D tStrokes;
#if defined(NO_VTF) && defined(IN_VERTEX)
float strokesAt(vec2 p, float cells) { return vnoiseW(p * cells, cells) * 0.9 + 0.05; }
vec3 strokesRGB(vec2 p) { return vec3(strokesAt(p, 64.0), strokesAt(p + 0.31, 64.0), strokesAt(p + 0.57, 64.0)); }
#define STROKE(p, c) strokesAt(p, c)
vec3 tintAt(vec2 p) {
  float a = vnoiseW(p / 512.0 * 4.0, 16.0);
  float b = vnoiseW(p / 32.0 * 8.0 + 0.23, 512.0);
  float w = smoothstep(0.3, 0.7, a * 0.6 + b * 0.4);
  return mix(vec3(0.8, 0.96, 1.1), vec3(1.2, 1.06, 0.76), w);
}
#else
#define STROKE(p, c) texture2D(tStrokes, p).r
vec3 tintAt(vec2 p) { return meadowTint(p); }
#endif
// the tone the brush gives the meadow at p: a fine dab (8 m picture), strokes (32 m) and patches (128 m)
float dabFine(vec2 p) { return STROKE(p / 8.0, 64.0) - 0.5; }
float dabPatch(vec2 p) { return (STROKE(p.yx / 32.0 + 0.37, 16.0) - 0.5) * 0.7 + (STROKE(p / 128.0 + 0.11, 4.0) - 0.5) * 0.9; }
`;
