// The app icon, drawn in code (no image files in the repository): a straw hat carried over a warm low sun, on warm
// paper. Pure JS: a small signed-distance painter with supersampling in linear light, PNG via node:zlib, and an ICO.
//
//   node tools/make-icon.mjs [outDir]        -> <outDir>/icon.png (256), icon.ico (16..256), default dist/icon/
//
// Used by tools/build-desktop.mjs (window icon + resources/app/icon.png) and tools/build-web.mjs (favicon, touch
// icon, manifest icons). Small sizes are drawn, not shrunk: fewer details and a heavier line, so 16 px still reads.

import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(fileURLToPath(new URL('..', import.meta.url)));

// ----------------------------------------------------------------------------------------------- colour & maths
const lin = (c) => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
const srgb = (c) => (c <= 0.0031308 ? c * 12.92 : 1.055 * Math.pow(c, 1 / 2.4) - 0.055);
/** '#rrggbb' -> linear [r, g, b] */
const hex = (h) => [1, 3, 5].map((i) => lin(parseInt(h.slice(i, i + 2), 16) / 255));
const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const smooth = (a, b, x) => {
  const t = clamp((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
const len = (x, y) => Math.sqrt(x * x + y * y);

/** Signed distance to an ellipse (iq's approximation: good enough for even line widths at 3:1). */
function sdEllipse(px, py, rx, ry) {
  const k0 = len(px / rx, py / ry);
  const k1 = len(px / (rx * rx), py / (ry * ry));
  return k1 > 1e-9 ? (k0 * (k0 - 1)) / k1 : -Math.min(rx, ry);
}
function sdRoundBox(px, py, hx, hy, r) {
  const qx = Math.abs(px) - hx + r;
  const qy = Math.abs(py) - hy + r;
  return len(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
}
const hash = (x, y) => {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return s - Math.floor(s);
};

// ----------------------------------------------------------------------------------------------- the picture
// Authored on a 256-unit square (y down). Paint is linear light; values are picked as they should be seen.
const C = {
  skyTop: hex('#fbf3e3'),
  skyMid: hex('#f9e4c3'),
  skyLow: hex('#f7cf9b'),
  glow: hex('#fbd59a'),
  halo: hex('#f9d39a'),
  sun: hex('#f5a552'),
  sunCore: hex('#f8bd66'),
  ridge: hex('#d8b4ad'),
  ridgeLit: hex('#e6c3b0'),
  hill: hex('#a9b985'),
  hillLit: hex('#c3cc92'),
  hillDeep: hex('#8ea271'),
  road: hex('#f6e8cf'),
  roadEdge: hex('#dcc29d'),
  brim: hex('#f6e09a'),
  brimLit: hex('#fbecb6'),
  brimUnder: hex('#c9a066'),
  crown: hex('#e3c17f'),
  crownShade: hex('#c7a36c'),
  band: hex('#5373b5'),
  bandShade: hex('#3d5796'),
  ink: hex('#5a3d37'),
  bird: hex('#3f4a77'),
  mote: hex('#fff4d2'),
  cardEdge: hex('#e3cdaf'),
};

const HAT = { x: 128, y: 100, tilt: (-8 * Math.PI) / 180 };

/**
 * One sample of the icon at (x, y) in 256 units. `px` is the size of an output pixel in those units, `full` drops
 * the card (a full-bleed square for touch / maskable icons). Returns premultiplied linear [r, g, b, a].
 */
function sample(x, y, px, full) {
  const detail = px <= 2.7 ? 2 : px <= 6.5 ? 1 : 0; // >= 96 px, >= 40 px, smaller
  // the card: a rounded square of paper with a soft shadow under it
  const margin = full ? 0 : detail === 0 ? px * 0.5 : 8;
  const half = 128 - margin;
  const radius = full ? 0 : detail === 0 ? 40 : 54;
  const dCard = sdRoundBox(x - 128, y - 128, half, half, radius);
  if (!full && dCard > 0) {
    if (detail === 0) return [0, 0, 0, 0];
    const dShadow = sdRoundBox(x - 128, y - 131, half, half, radius);
    const a = 0.26 * (1 - smooth(-2, 7, dShadow));
    const ink = hex('#3a2a24');
    return [ink[0] * a, ink[1] * a, ink[2] * a, a];
  }

  // sky: warm paper toward an apricot horizon, warmed again around the sun
  const sunX = 128;
  const sunY = 150;
  const sunR = detail === 0 ? 66 : 60;
  let col = y < 100 ? mix(C.skyTop, C.skyMid, smooth(0, 100, y)) : mix(C.skyMid, C.skyLow, smooth(100, 182, y));
  const dSun = len(x - sunX, y - sunY);
  col = mix(col, C.glow, 0.5 * Math.pow(clamp(1 - (dSun - sunR) / 80), 2));
  if (detail > 0 && dSun < sunR + 13) col = mix(col, C.halo, 0.65); // a flat painted ring round the disc
  if (dSun < sunR) col = mix(C.sun, C.sunCore, smooth(sunR * 1.1, sunR * 0.2, len(x - sunX + 14, y - sunY + 18)));

  // far ridge in the evening haze, then the near hills: the sun sits low on the ridge
  const ridgeY = 181 + 5 * Math.sin(x * 0.031 + 0.9) + 3 * Math.sin(x * 0.083 + 2.1) - 7 * Math.exp(-(((x - 204) / 28) ** 2));
  if (y > ridgeY) col = y < ridgeY + 2.5 && detail > 0 ? C.ridgeLit : C.ridge;
  const hillY = 200 + 7 * Math.sin(x * 0.025 - 0.7) + 3.5 * Math.sin(x * 0.064 + 0.8);
  if (y > hillY) col = y < hillY + (detail === 0 ? 6 : 3.5) ? C.hillLit : mix(C.hill, C.hillDeep, smooth(hillY + 6, 252, y));

  // the road: the lightest ground in the picture, from our feet toward the sun
  if (detail > 0 && y > hillY - 1) {
    const t = clamp((y - 196) / 56);
    const cx = 136 - 22 * t + 9 * Math.sin(t * 5.2);
    const hw = 1.5 + 44 * t * t + 5 * t;
    const d = Math.abs(x - cx) - hw;
    if (d < 0) col = d > -1.5 - 2 * t ? C.roadEdge : mix(C.road, C.roadEdge, 0.25 * t);
  }

  // motes of light along the road (detail only)
  if (detail === 2) {
    for (const [mx, my, mr] of [
      [133, 212, 2.2],
      [121, 226, 2.8],
      [108, 243, 3.4],
    ]) {
      const d = len(x - mx, y - my);
      col = mix(col, C.mote, clamp(1 - (d - mr) / (mr * 2.4)) ** 2 * 0.85);
      if (d < mr) col = C.mote;
    }
  }

  // the hat, carried by the wind across the sun
  {
    const c = Math.cos(HAT.tilt);
    const s = Math.sin(HAT.tilt);
    const scale = detail === 0 ? 1.12 : 1;
    const hx = ((x - HAT.x) * c + (y - HAT.y) * s) / scale;
    const hy = (-(x - HAT.x) * s + (y - HAT.y) * c) / scale;
    const inkW = Math.max(3.2, px * (detail === 0 ? 1.25 : 1.05)) / scale;
    // healing's hat: a low domed crown a third as wide as a wide brim that falls gently away from it. Seen from a
    // little above, the ring where the crown meets the brim is a flat ellipse, and the brim's edge a wider one.
    const BASE_Y = 7;
    const dBrimTop = sdEllipse(hx, hy - 15, 98, 22);
    const dBrimUnder = sdEllipse(hx, hy - 19.5, 98, 22); // the rim's thickness, just below the top
    const dBase = sdEllipse(hx, hy - BASE_Y, 36, 7.5);
    const dCrown = Math.min(Math.max(sdEllipse(hx, hy - BASE_Y, 36, 41), hy - BASE_Y), dBase);
    const dHat = Math.min(dBrimTop, dBrimUnder, dCrown);
    if (dHat < inkW) {
      // the front arc of the base ring: the band's lower edge
      const front = BASE_Y + 7.5 * Math.sqrt(Math.max(0, 1 - (hx / 36) ** 2));
      let hc;
      if (dCrown < 0) {
        if (hy > front - 10.5) hc = hy > front - 3.2 ? C.bandShade : C.band;
        else hc = sdEllipse(hx - 10, hy - BASE_Y + 9, 36, 41) < 0 ? C.crown : C.crownShade;
      } else if (dBrimTop < 0) {
        hc = mix(C.brim, C.brimLit, smooth(16, -26, hy + hx * 0.2) * (detail ? 1 : 0.5));
      } else {
        hc = C.brimUnder;
      }
      if (dHat > 0) hc = C.ink;
      // a fine line where the crown (band) stands on the brim
      else if (detail > 0 && dCrown < 0 && dCrown > -inkW * 0.6 && hy > BASE_Y - 2) hc = C.ink;
      col = hc;
    }
  }

  // the swallow bringing the hat back (large sizes only)
  if (detail === 2) {
    const bx = x - 203;
    const by = y - 46;
    const wing = (sx) => {
      // a swept, pointed crescent from the shoulder out to the tip
      const u = (bx * sx + 2) / 24;
      if (u < 0 || u > 1) return false;
      const centre = -8.5 * Math.sin(u * Math.PI * 0.8) + 7 * u * u;
      const thick = 2.9 * (1 - u) ** 0.8 + 0.35;
      return Math.abs(by - centre) < thick;
    };
    const body = sdEllipse(bx, by - 0.5, 5.2, 2.9) < 0;
    // the long forked tail, streaming back and down
    const ty = by - 2;
    const tail = ty > 0 && ty < 13 && Math.abs(Math.abs(bx + ty * 0.1) - ty * 0.3) < 1.25 - ty * 0.07;
    if (body || tail || wing(1) || wing(-1)) col = C.bird;
  }

  // the card's edge
  if (!full && dCard > -Math.max(1.4, px * 0.7)) col = mix(col, C.cardEdge, 0.85);
  return [col[0], col[1], col[2], 1];
}

/**
 * Render the icon at `size` px. Returns { width, height, data } with straight-alpha sRGB RGBA bytes.
 * variant: 'card' (rounded paper card with a shadow, transparent around) | 'full' (opaque full-bleed square).
 */
export function renderIcon(size, variant = 'card') {
  const full = variant === 'full';
  const px = 256 / size;
  const n = size >= 128 ? 4 : size >= 48 ? 6 : 8; // subsamples per axis
  const data = Buffer.alloc(size * size * 4);
  for (let j = 0; j < size; j++) {
    for (let i = 0; i < size; i++) {
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;
      for (let v = 0; v < n; v++) {
        for (let u = 0; u < n; u++) {
          const s = sample((i + (u + 0.5) / n) * px, (j + (v + 0.5) / n) * px, px, full);
          r += s[0];
          g += s[1];
          b += s[2];
          a += s[3];
        }
      }
      const k = n * n;
      a /= k;
      const o = (j * size + i) * 4;
      if (a <= 0) continue;
      // paper grain: a breath of unevenness on the large sizes
      const grain = size >= 96 ? (hash(i * 0.5, j * 0.5) - 0.5) * 0.03 + (hash(Math.floor(i / 3), Math.floor(j / 7)) - 0.5) * 0.015 : 0;
      data[o] = Math.round(clamp(srgb(r / k / a) + grain) * 255);
      data[o + 1] = Math.round(clamp(srgb(g / k / a) + grain) * 255);
      data[o + 2] = Math.round(clamp(srgb(b / k / a) + grain * 0.8) * 255);
      data[o + 3] = Math.round(a * 255);
    }
  }
  return { width: size, height: size, data };
}

// ----------------------------------------------------------------------------------------------- PNG
const CRC = new Int32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c;
});
function crc32(buf) {
  let c = -1;
  for (let i = 0; i < buf.length; i++) c = CRC[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ -1) >>> 0;
}
function chunk(type, body) {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(body.length, 0);
  head.write(type, 4, 'latin1');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), body])), 0);
  return Buffer.concat([head, body, crc]);
}

/** Encode straight-alpha RGBA bytes as a PNG (colour type 6, per-row adaptive filters, zlib level 9). */
export function encodePng({ width, height, data }) {
  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  const cand = [0, 1, 2, 3, 4].map(() => Buffer.alloc(stride));
  for (let y = 0; y < height; y++) {
    const row = data.subarray(y * stride, (y + 1) * stride);
    const up = y > 0 ? data.subarray((y - 1) * stride, y * stride) : Buffer.alloc(stride);
    let best = 0;
    let bestCost = Infinity;
    for (let f = 0; f < 5; f++) {
      const out = cand[f];
      let cost = 0;
      for (let i = 0; i < stride; i++) {
        const a = i >= 4 ? row[i - 4] : 0;
        const b = up[i];
        const c = i >= 4 ? up[i - 4] : 0;
        let p;
        if (f === 0) p = 0;
        else if (f === 1) p = a;
        else if (f === 2) p = b;
        else if (f === 3) p = (a + b) >> 1;
        else {
          const pa = Math.abs(b - c);
          const pb = Math.abs(a - c);
          const pc = Math.abs(a + b - 2 * c);
          p = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
        }
        const v = (row[i] - p) & 0xff;
        out[i] = v;
        cost += v < 128 ? v : 256 - v;
      }
      if (cost < bestCost) {
        bestCost = cost;
        best = f;
      }
    }
    raw[y * (stride + 1)] = best;
    cand[best].copy(raw, y * (stride + 1) + 1);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

// ----------------------------------------------------------------------------------------------- ICO
/** A 32-bit BMP (DIB) entry: BITMAPINFOHEADER, bottom-up BGRA rows, an all-clear AND mask. */
function dibEntry({ width, height, data }) {
  const head = Buffer.alloc(40);
  head.writeUInt32LE(40, 0);
  head.writeInt32LE(width, 4);
  head.writeInt32LE(height * 2, 8); // XOR + AND masks
  head.writeUInt16LE(1, 12);
  head.writeUInt16LE(32, 14);
  const xor = Buffer.alloc(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const s = (y * width + x) * 4;
      const d = ((height - 1 - y) * width + x) * 4;
      xor[d] = data[s + 2];
      xor[d + 1] = data[s + 1];
      xor[d + 2] = data[s];
      xor[d + 3] = data[s + 3];
    }
  }
  const maskStride = Math.ceil(width / 32) * 4;
  return Buffer.concat([head, xor, Buffer.alloc(maskStride * height)]);
}

/** An .ico holding every image: PNG-compressed from 64 px up, classic BMP below (read by everything). */
export function encodeIco(images) {
  const entries = images.map((img) => ({ img, body: img.width >= 64 ? encodePng(img) : dibEntry(img) }));
  const dir = Buffer.alloc(6 + 16 * entries.length);
  dir.writeUInt16LE(0, 0);
  dir.writeUInt16LE(1, 2);
  dir.writeUInt16LE(entries.length, 4);
  let offset = dir.length;
  entries.forEach(({ img, body }, i) => {
    const e = 6 + 16 * i;
    dir[e] = img.width >= 256 ? 0 : img.width;
    dir[e + 1] = img.height >= 256 ? 0 : img.height;
    dir[e + 2] = 0;
    dir[e + 3] = 0;
    dir.writeUInt16LE(1, e + 4);
    dir.writeUInt16LE(32, e + 6);
    dir.writeUInt32LE(body.length, e + 8);
    dir.writeUInt32LE(offset, e + 12);
    offset += body.length;
  });
  return Buffer.concat([dir, ...entries.map((e) => e.body)]);
}

export const ICO_SIZES = [16, 20, 24, 32, 40, 48, 64, 128, 256];

/** Write icon.png (256) and icon.ico into `dir`; returns the paths. */
export function writeIcons(dir = path.join(ROOT, 'dist', 'icon')) {
  fs.mkdirSync(dir, { recursive: true });
  const png = path.join(dir, 'icon.png');
  const ico = path.join(dir, 'icon.ico');
  fs.writeFileSync(png, encodePng(renderIcon(256)));
  fs.writeFileSync(ico, encodeIco(ICO_SIZES.map((s) => renderIcon(s))));
  return { png, ico };
}

const isMain = process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url;
if (isMain) {
  const t0 = Date.now();
  const out = writeIcons(process.argv[2] ? path.resolve(process.argv[2]) : undefined);
  for (const f of [out.png, out.ico]) console.log(`${path.relative(ROOT, f).split(path.sep).join('/')}  ${(fs.statSync(f).size / 1024).toFixed(1)} KB`);
  console.log(`(${Date.now() - t0} ms)`);
}
