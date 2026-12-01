// The far world's composition: where the clouds stand and where the great peaks rise, for a run that faces north,
// east and west (and looks back south from the title). Pure data, no GL.
//
// Bearings are degrees clockwise from north (north = -Z, east = +X). A cumulus is heaped from spheres exactly as
// healing heaps them (after healing / painted-valley clouds.js `heap` and `cumulus`, Patch, MIT); only the layout
// is new: one picture per heading — a great peak to one side, a cumulus tower on the other, fair-weather cumulus
// every ~25-30 degrees so even a narrow portrait view holds a cloud — and no two headings alike.

export const MAX_PER_CLOUD = 44;
export const MAX_CLOUDS = 16; // per band
export const EYE_Y = 70; // metres: where the clouds are seen from

export function mulberry(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const RAD = Math.PI / 180;
/** world (x, z) of a point `dist` metres away at `bearing` degrees */
export function at(bearing, dist) {
  return [Math.sin(bearing * RAD) * dist, -Math.cos(bearing * RAD) * dist];
}

function builder(seed) {
  const random = mulberry(seed);
  const clouds = [];
  /** A rounded mound of puffs, `w` across and `h` tall, its middle at (x, y, z): one head of a cloud. */
  const heap = (list, x, y, z, w, h, n) => {
    for (let i = 0; i < n; i++) {
      const a = random() * Math.PI * 2;
      const up = -0.15 + 1.15 * random();
      const out = Math.sqrt(Math.max(0, 1 - up * up)) * (0.35 + 0.65 * Math.sqrt(random()));
      const r = Math.min(w * 0.3, h * 0.62) * (0.72 + 0.5 * random());
      list.push([x + Math.cos(a) * out * (w * 0.5 - r * 0.6), y + up * (h - r * 0.7), z + Math.sin(a) * out * (w * 0.5 - r * 0.6) * 0.85, r]);
    }
  };
  /** A flat-based cumulus `width` across and `height` tall; `heads` more mounds heaped on it, leaning one way. */
  const cumulus = (bearing, dist, base, width, height, puffs, heads = 0) => {
    const [cx, cz] = at(bearing, dist);
    const list = [];
    const each = Math.max(4, Math.floor(puffs / (heads + 1.6)));
    const first = heads ? height * 0.42 : height;
    heap(list, cx, base + first * 0.1, cz, width, first, Math.round(each * 1.6));
    const lean = random() * Math.PI * 2;
    let x = cx;
    let z = cz;
    let y = base + first * 0.55;
    let w = width;
    for (let k = 0; k < heads; k++) {
      w *= 0.66 + 0.12 * random();
      const a = lean + (random() - 0.5) * 1.6;
      x += Math.cos(a) * w * 0.2;
      z += Math.sin(a) * w * 0.2;
      const h = ((height - first * 0.55) / heads) * 1.25;
      heap(list, x, y, z, w, h, each);
      y += h * 0.72;
    }
    clouds.push({ puffs: list.slice(0, MAX_PER_CLOUD), base, scale: width * 0.07 });
  };
  return { clouds, cumulus, random };
}

/**
 * The far band: towers and big heaps standing over the ranges, 15-21 km out. They drift very slowly, so each
 * heading's picture holds for a whole run.
 */
export function farClouds() {
  const { clouds, cumulus } = builder(4);
  // north, into the evening: healing's tower, a little right, near the sun's bearing (lit through at dusk)
  cumulus(15, 19700, 1500, 14500, 10800, 44, 3);
  cumulus(-41, 19900, 1450, 8200, 5200, 28, 2);
  // east: a tower left of the line, a lower heap right, behind the twin peaks
  cumulus(73, 18600, 1450, 11500, 8200, 38, 3);
  cumulus(124, 17200, 1400, 7600, 4200, 24, 2);
  // south (the title looks back this way): a broad heap and a leaning tower
  cumulus(160, 16800, 1500, 9000, 5600, 28, 2);
  cumulus(208, 19200, 1500, 12600, 9400, 40, 3);
  // west: a tower right of the line (towards north), a long low heap over the snowy wall
  cumulus(-66, 18800, 1450, 10400, 7800, 36, 3);
  cumulus(-112, 17600, 1420, 9200, 3600, 24, 1);
  return clouds;
}

/**
 * The near band: fair-weather cumulus 4-11 km out, one every ~27 degrees all round, drifting faster than the far
 * band (parallax). Bearings chosen so each lies clear of the towers it would otherwise hide.
 */
export function nearClouds() {
  const { clouds, cumulus, random } = builder(11);
  const list = [
    // bearing, dist, base, width, height, puffs, heads
    [-24, 6800, 1250, 2600, 1100, 10, 0],
    [4, 9800, 1320, 3200, 1300, 12, 1],
    [38, 5900, 1200, 1900, 820, 8, 0],
    [58, 9200, 1300, 3000, 1350, 10, 1],
    [94, 6400, 1240, 2300, 950, 9, 0],
    [118, 4300, 1180, 1500, 680, 7, 0],
    [143, 7400, 1260, 2600, 1150, 10, 1],
    [176, 5600, 1220, 2100, 900, 8, 0],
    [199, 9600, 1330, 3400, 1400, 12, 1],
    [232, 6200, 1230, 2200, 920, 8, 0],
    [258, 8600, 1300, 2900, 1250, 10, 1],
    [-79, 5200, 1210, 1800, 760, 8, 0],
    [-55, 10400, 1340, 3600, 1500, 12, 1],
    [-8, 4600, 1190, 1400, 600, 7, 0],
  ];
  for (const c of list) cumulus(c[0] + (random() - 0.5) * 4, c[1], c[2], c[3], c[4], c[5], c[6]);
  return clouds;
}

/**
 * Pack a band's clouds for the bake shader: the puffs as 16-bit fixed point in an RGBA8 data texture (two texels
 * each: x, z | y, r), and per cloud a bounding sphere and (first puff, count, base, billow scale) for uniforms.
 */
export function packClouds(clouds) {
  const puffs = [];
  const spheres = [];
  const info = [];
  for (const cloud of clouds.slice(0, MAX_CLOUDS)) {
    const first = puffs.length;
    let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
    for (const p of cloud.puffs) {
      puffs.push(p);
      x0 = Math.min(x0, p[0] - p[3]);
      y0 = Math.min(y0, p[1] - p[3]);
      z0 = Math.min(z0, p[2] - p[3]);
      x1 = Math.max(x1, p[0] + p[3]);
      y1 = Math.max(y1, p[1] + p[3]);
      z1 = Math.max(z1, p[2] + p[3]);
    }
    const cx = (x0 + x1) / 2;
    const cy = (y0 + y1) / 2;
    const cz = (z0 + z1) / 2;
    const r = Math.hypot(x1 - cx, y1 - cy, z1 - cz);
    // room for the billows to push out
    spheres.push([cx, cy, cz, r + cloud.scale * 4]);
    info.push([first, cloud.puffs.length, cloud.base, cloud.scale]);
  }
  const width = Math.max(64, nextPow2(puffs.length * 2));
  const data = new Uint8Array(width * 4);
  const enc = (v, o) => {
    const q = Math.max(0, Math.min(65535, Math.round(((v + 65536) / 131072) * 65535)));
    data[o] = q >> 8;
    data[o + 1] = q & 255;
  };
  puffs.forEach((p, i) => {
    const o = i * 8;
    enc(p[0], o);
    enc(p[2], o + 2);
    enc(p[1], o + 4);
    enc(p[3], o + 6);
  });
  return { data, width, spheres, info, count: spheres.length, puffCount: puffs.length };
}

function nextPow2(n) {
  let p = 1;
  while (p < n) p *= 2;
  return p;
}

/**
 * The great peaks, one composition per heading (bearing deg, distance km, scale, spread km^2). North: healing's
 * peak a little left; east: twin peaks right; south: a broad massif; west: a long snowy wall left of the line.
 */
export const PEAKS = [
  [-12, 18.5, 1.0, 7.5],
  [33, 20.5, 0.62, 8.0],
  [98, 18.2, 0.82, 4.6],
  [105.5, 19.0, 0.78, 4.2],
  [172, 20.0, 0.66, 16.0],
  [-96, 19.5, 0.62, 6.0],
  [-103, 18.6, 0.95, 5.0],
  [-111, 19.8, 0.7, 6.0],
  [-120, 20.6, 0.5, 7.0],
];
/** where each heading's bank of cloud lies, as bearings (deg): N, E, S, W — under a peak and one more length */
export const BANK = [
  [-12, 26],
  [102, 66],
  [168, 200],
  [-106, -60],
];

/** The moon's disc is drawn at this elevation (degrees) on hours.js MOON_AZ: low enough for a runner's view. */
export const MOON_SHOW_EL = 18;
