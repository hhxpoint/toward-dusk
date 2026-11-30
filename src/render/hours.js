// The hours of the day as paint. Daytime keys are healing's own (src/valley/sky.js, Patch, MIT/CC0), keyed by the
// sun's elevation in degrees; this file adds what a run needs that the valley never had: blue hour, a moonlit night,
// a rose dawn and a morning. Every colour is LINEAR light, written as it should be seen (the final grade leaves
// values below 0.62 alone).
//
// The sun's azimuth is fixed: ahead and a little to the right of the road's main heading (north), so the runner
// heads into the evening light — "一路向晚". Time of day changes only the elevation and the colours, which keeps
// every baked mask (clouds, mountains) valid: nothing is ever re-baked.

const DAY = [
  // healing — sunset
  {
    e: 2,
    sun: [2.5, 0.95, 0.34],
    amb: [0.2, 0.24, 0.5],
    bounce: [0.08, 0.06, 0.04],
    zenith: [0.028, 0.085, 0.36],
    mid: [0.34, 0.33, 0.56],
    horizon: [1.12, 0.56, 0.24],
    glow: [2.2, 0.9, 0.3],
    fog: [0.6, 0.42, 0.42],
    fogSun: [1.8, 0.8, 0.3],
    haze: 0.00017,
    cloudLit: [1.6, 0.74, 0.4],
    cloudMid: [0.82, 0.4, 0.42],
    cloudShade: [0.27, 0.22, 0.45],
    cloudUnder: [0.16, 0.14, 0.34],
    exposure: 1.12,
    stars: 0,
    night: 0.12,
  },
  // healing — golden hour
  {
    e: 11,
    sun: [3.0, 1.9, 0.9],
    amb: [0.3, 0.36, 0.62],
    bounce: [0.12, 0.11, 0.05],
    zenith: [0.03, 0.14, 0.46],
    mid: [0.2, 0.4, 0.66],
    horizon: [1.0, 0.76, 0.44],
    glow: [1.6, 0.9, 0.35],
    fog: [0.66, 0.6, 0.58],
    fogSun: [1.5, 0.95, 0.5],
    haze: 0.0002,
    cloudLit: [1.5, 1.1, 0.7],
    cloudMid: [0.84, 0.64, 0.56],
    cloudShade: [0.34, 0.34, 0.52],
    cloudUnder: [0.22, 0.22, 0.42],
    exposure: 1,
    stars: 0,
    night: 0,
  },
  // healing — afternoon
  {
    e: 27,
    sun: [2.75, 2.4, 1.8],
    amb: [0.3, 0.45, 0.78],
    bounce: [0.1, 0.15, 0.05],
    zenith: [0.04, 0.26, 0.62],
    mid: [0.095, 0.4, 0.72],
    horizon: [0.46, 0.7, 0.82],
    glow: [0.7, 0.62, 0.42],
    fog: [0.42, 0.68, 0.84],
    fogSun: [0.85, 0.84, 0.78],
    haze: 0.00017,
    cloudLit: [1.26, 1.2, 1.08],
    cloudMid: [0.62, 0.74, 0.86],
    cloudShade: [0.37, 0.51, 0.7],
    cloudUnder: [0.3, 0.44, 0.64],
    exposure: 1,
    stars: 0,
    night: 0,
  },
  // healing — noon
  {
    e: 50,
    sun: [2.7, 2.55, 2.2],
    amb: [0.3, 0.47, 0.82],
    bounce: [0.1, 0.16, 0.05],
    zenith: [0.035, 0.25, 0.62],
    mid: [0.08, 0.39, 0.72],
    horizon: [0.38, 0.7, 0.84],
    glow: [0.5, 0.5, 0.45],
    fog: [0.4, 0.67, 0.85],
    fogSun: [0.66, 0.78, 0.9],
    haze: 0.00017,
    cloudLit: [1.24, 1.22, 1.16],
    cloudMid: [0.62, 0.74, 0.86],
    cloudShade: [0.37, 0.51, 0.7],
    cloudUnder: [0.3, 0.44, 0.64],
    exposure: 1,
    stars: 0,
    night: 0,
  },
];

// After sunset (new). The key light turns from the last of the sun into moonlight while it is at its weakest.
const EVENING = [
  {
    // night: moonlight, deep blue, stars
    e: -14,
    sun: [0.34, 0.42, 0.74],
    amb: [0.06, 0.09, 0.22],
    bounce: [0.015, 0.018, 0.03],
    zenith: [0.004, 0.012, 0.06],
    mid: [0.02, 0.04, 0.12],
    horizon: [0.07, 0.09, 0.2],
    glow: [0.16, 0.19, 0.32],
    fog: [0.06, 0.08, 0.17],
    fogSun: [0.11, 0.13, 0.24],
    haze: 0.00024,
    cloudLit: [0.34, 0.4, 0.6],
    cloudMid: [0.16, 0.2, 0.34],
    cloudShade: [0.07, 0.09, 0.18],
    cloudUnder: [0.05, 0.06, 0.13],
    exposure: 1.9,
    stars: 1,
    night: 1,
  },
  {
    // late blue hour: the sky goes to ink, the first stars, lanterns carry the road
    e: -8,
    sun: [0.3, 0.32, 0.56],
    amb: [0.09, 0.12, 0.28],
    bounce: [0.02, 0.02, 0.03],
    zenith: [0.008, 0.022, 0.1],
    mid: [0.05, 0.07, 0.2],
    horizon: [0.24, 0.16, 0.27],
    glow: [0.42, 0.22, 0.14],
    fog: [0.12, 0.13, 0.26],
    fogSun: [0.32, 0.2, 0.22],
    haze: 0.00021,
    cloudLit: [0.44, 0.38, 0.55],
    cloudMid: [0.25, 0.22, 0.38],
    cloudShade: [0.1, 0.1, 0.22],
    cloudUnder: [0.07, 0.07, 0.16],
    exposure: 1.6,
    stars: 0.65,
    night: 0.82,
  },
  {
    // afterglow: the sun just gone, the horizon still burning
    e: -3,
    sun: [0.95, 0.46, 0.3],
    amb: [0.16, 0.18, 0.37],
    bounce: [0.04, 0.035, 0.03],
    zenith: [0.018, 0.045, 0.18],
    mid: [0.17, 0.15, 0.32],
    horizon: [0.78, 0.38, 0.25],
    glow: [1.25, 0.5, 0.2],
    fog: [0.38, 0.29, 0.36],
    fogSun: [1.05, 0.5, 0.25],
    haze: 0.00019,
    cloudLit: [1.0, 0.52, 0.42],
    cloudMid: [0.52, 0.31, 0.42],
    cloudShade: [0.2, 0.17, 0.33],
    cloudUnder: [0.12, 0.1, 0.24],
    exposure: 1.25,
    stars: 0.12,
    night: 0.4,
  },
];

// Before sunrise and the early morning (new): cooler, rosier than the evening at the same elevation.
const MORNING = [
  {
    e: -14,
    ...EVENING[0],
  },
  {
    // predawn: lavender and rose under a fading ink sky
    e: -6,
    sun: [0.36, 0.34, 0.6],
    amb: [0.11, 0.13, 0.3],
    bounce: [0.025, 0.025, 0.035],
    zenith: [0.012, 0.03, 0.13],
    mid: [0.1, 0.1, 0.25],
    horizon: [0.46, 0.32, 0.4],
    glow: [0.6, 0.32, 0.3],
    fog: [0.2, 0.19, 0.3],
    fogSun: [0.5, 0.33, 0.36],
    haze: 0.00026,
    cloudLit: [0.62, 0.46, 0.56],
    cloudMid: [0.34, 0.28, 0.42],
    cloudShade: [0.14, 0.14, 0.27],
    cloudUnder: [0.1, 0.1, 0.2],
    exposure: 1.4,
    stars: 0.35,
    night: 0.6,
  },
  {
    // sunrise: rose-gold, a little mist
    e: 2,
    sun: [2.2, 1.05, 0.62],
    amb: [0.22, 0.27, 0.52],
    bounce: [0.08, 0.065, 0.05],
    zenith: [0.03, 0.1, 0.38],
    mid: [0.36, 0.36, 0.58],
    horizon: [1.05, 0.64, 0.5],
    glow: [1.9, 0.88, 0.55],
    fog: [0.62, 0.5, 0.52],
    fogSun: [1.6, 0.85, 0.52],
    haze: 0.00026,
    cloudLit: [1.45, 0.86, 0.7],
    cloudMid: [0.78, 0.5, 0.6],
    cloudShade: [0.3, 0.27, 0.48],
    cloudUnder: [0.2, 0.18, 0.38],
    exposure: 1.1,
    stars: 0,
    night: 0.1,
  },
  {
    // early morning: fresh, pale gold, more haze in the valleys
    e: 11,
    sun: [2.8, 2.05, 1.35],
    amb: [0.3, 0.4, 0.7],
    bounce: [0.11, 0.12, 0.06],
    zenith: [0.035, 0.18, 0.52],
    mid: [0.18, 0.42, 0.7],
    horizon: [0.82, 0.8, 0.68],
    glow: [1.2, 0.85, 0.5],
    fog: [0.6, 0.66, 0.72],
    fogSun: [1.2, 0.95, 0.68],
    haze: 0.00022,
    cloudLit: [1.4, 1.18, 0.9],
    cloudMid: [0.76, 0.72, 0.74],
    cloudShade: [0.36, 0.42, 0.6],
    cloudUnder: [0.26, 0.32, 0.52],
    exposure: 1,
    stars: 0,
    night: 0,
  },
];

const EVE_TABLE = [...EVENING, ...DAY];
const MORN_TABLE = [...MORNING, DAY[2], DAY[3]];

// hour -> sun elevation (degrees). Sunset near 19:10, night from about 21:00, dawn about 05:45.
const EVE_PATH = [
  [12, 55],
  [13.5, 50],
  [15, 40],
  [16, 31],
  [17, 21],
  [18, 11],
  [18.8, 4],
  [19.15, 1.5],
  [19.7, -3],
  [20.4, -8],
  [21.2, -14],
  [24, -18],
];
const MORN_PATH = [
  [0, -18],
  [3.8, -14],
  [4.7, -8],
  [5.3, -4],
  [5.8, 1],
  [6.3, 4],
  [7.3, 11],
  [8.6, 21],
  [9.6, 31],
  [10.8, 41],
  [12, 55],
];

function along(path, h) {
  if (h <= path[0][0]) return path[0][1];
  for (let i = 0; i < path.length - 1; i++) {
    const a = path[i];
    const b = path[i + 1];
    if (h <= b[0]) return a[1] + ((b[1] - a[1]) * (h - a[0])) / (b[0] - a[0]);
  }
  return path[path.length - 1][1];
}

/** Sun elevation in degrees at an hour (any real number; wraps every 24 h). */
export function elevationAt(hour) {
  const h = ((hour % 24) + 24) % 24;
  return h < 12 ? along(MORN_PATH, h) : along(EVE_PATH, h);
}

/** Heading of the light, fixed for a run: ahead (north = -Z) and to the right. */
export const SUN_AZ = (24 * Math.PI) / 180; // radians to the right of north
export const MOON_AZ = (-38 * Math.PI) / 180; // the moon stands ahead and to the left
export const MOON_EL = (34 * Math.PI) / 180;

const FIELDS = ['sun', 'amb', 'bounce', 'zenith', 'mid', 'horizon', 'glow', 'fog', 'fogSun', 'cloudLit', 'cloudMid', 'cloudShade', 'cloudUnder'];
const SCALARS = ['haze', 'exposure', 'stars', 'night'];

/** A reusable output record for sampleSky(). */
export function makeSkySample() {
  const o = { hour: 15, e: 40, day: 1, sunDir: [0, 1, 0], moonDir: [0, 1, 0], lightDir: [0, 1, 0], moonUp: 0, sunUp: 1, sunMix: 0 };
  for (const f of FIELDS) o[f] = [0, 0, 0];
  for (const s of SCALARS) o[s] = 0;
  return o;
}

function blendInto(table, e, out) {
  let a = table[0];
  let b = table[table.length - 1];
  for (let i = 0; i < table.length - 1; i++) {
    if (e >= table[i].e && e <= table[i + 1].e) {
      a = table[i];
      b = table[i + 1];
      break;
    }
  }
  if (e <= table[0].e) b = a;
  if (e >= b.e) a = b;
  let t = a === b ? 0 : (e - a.e) / (b.e - a.e);
  t = t * t * (3 - 2 * t); // ease between keys: no visible kink as the sky passes a key
  for (const f of FIELDS) {
    const x = a[f];
    const y = b[f];
    const o = out[f];
    o[0] = x[0] + (y[0] - x[0]) * t;
    o[1] = x[1] + (y[1] - x[1]) * t;
    o[2] = x[2] + (y[2] - x[2]) * t;
  }
  for (const s of SCALARS) out[s] = a[s] + (b[s] - a[s]) * t;
}

const _tmpA = makeSkySample();
const _tmpB = makeSkySample();

/**
 * Everything the sky, the land and the figures need for an hour. `hour` may exceed 24 (a second day).
 * Around noon and midnight the morning and evening tables meet; they are cross-faded there so nothing jumps.
 */
export function sampleSky(hour, out = makeSkySample()) {
  const h = ((hour % 24) + 24) % 24;
  const e = elevationAt(hour);
  out.hour = hour;
  out.day = Math.floor(hour / 24) + 1;
  out.e = e;
  // which table: evening after noon, morning before; cross-faded over noon. Both tables start from the same
  // night key, so midnight needs no fade.
  if (h > 11 && h < 13) {
    blendInto(MORN_TABLE, e, _tmpA);
    blendInto(EVE_TABLE, e, _tmpB);
    mix(_tmpA, _tmpB, smooth(11, 13, h), out);
  } else blendInto(h >= 13 ? EVE_TABLE : MORN_TABLE, e, out);

  // directions
  const el = (Math.max(e, -6) * Math.PI) / 180;
  const sx = Math.sin(SUN_AZ) * Math.cos(el);
  const sz = -Math.cos(SUN_AZ) * Math.cos(el);
  out.sunDir[0] = sx;
  out.sunDir[1] = Math.sin(el);
  out.sunDir[2] = sz;
  out.moonDir[0] = Math.sin(MOON_AZ) * Math.cos(MOON_EL);
  out.moonDir[1] = Math.sin(MOON_EL);
  out.moonDir[2] = -Math.cos(MOON_AZ) * Math.cos(MOON_EL);
  out.sunUp = smooth(-2.5, 1.5, e); // the disc is visible
  out.moonUp = smooth(-1, -7, e); // the moon has risen (and is the key light)
  // key light swaps from sun to moon while it is at its weakest (afterglow -> blue hour)
  const k = out.moonUp;
  let lx = out.sunDir[0] * (1 - k) + out.moonDir[0] * k;
  let ly = Math.max(0.06, out.sunDir[1] * (1 - k) + out.moonDir[1] * k);
  let lz = out.sunDir[2] * (1 - k) + out.moonDir[2] * k;
  const n = Math.hypot(lx, ly, lz);
  out.lightDir[0] = lx / n;
  out.lightDir[1] = ly / n;
  out.lightDir[2] = lz / n;
  // cloud masks are baked for two sun elevations (high A and low B); this is where between them we are
  out.sunMix = clamp01((50 - e) / (50 - 2));
  return out;
}

function mix(a, b, t, out) {
  for (const f of FIELDS) for (let i = 0; i < 3; i++) out[f][i] = a[f][i] + (b[f][i] - a[f][i]) * t;
  for (const s of SCALARS) out[s] = a[s] + (b[s] - a[s]) * t;
}

function smooth(e0, e1, x) {
  const t = clamp01((x - e0) / (e1 - e0));
  return t * t * (3 - 2 * t);
}

function clamp01(v) {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

/** Human label for an hour, for the postcard and the HUD (zh / en). */
export function hourLabel(hour, lang = 'zh') {
  const h = ((hour % 24) + 24) % 24;
  const hh = Math.floor(h);
  const mm = Math.floor((h - hh) * 60 / 10) * 10;
  const clock = `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
  const zh = h < 4.5 ? '深夜' : h < 6 ? '黎明' : h < 9 ? '清晨' : h < 11.5 ? '上午' : h < 13.5 ? '正午' : h < 17 ? '午后' : h < 18.6 ? '金色时刻' : h < 19.5 ? '日落' : h < 20.5 ? '蓝调' : '夜里';
  const en = h < 4.5 ? 'deep night' : h < 6 ? 'dawn' : h < 9 ? 'early morning' : h < 11.5 ? 'morning' : h < 13.5 ? 'noon' : h < 17 ? 'afternoon' : h < 18.6 ? 'golden hour' : h < 19.5 ? 'sunset' : h < 20.5 ? 'blue hour' : 'night';
  return { clock, name: lang === 'en' ? en : zh };
}
