// The props' paints: linear light, authored as they should be seen, each a pair [lit, shade] — the shade mixed as a
// painter would mix it (cooler, a little bluer), not the lit paint darkened. Stone paints follow healing /
// painted-valley's dressing.js (Patch, MIT/CC0); the rest are new, chosen to read against the road (the lightest
// value in the frame) at every hour.

export const PAINT = {
  // wood
  wood: [[0.46, 0.3, 0.17], [0.2, 0.13, 0.13]],
  woodDark: [[0.32, 0.2, 0.12], [0.13, 0.085, 0.09]],
  woodLight: [[0.64, 0.47, 0.28], [0.3, 0.21, 0.2]],
  woodPale: [[0.78, 0.66, 0.46], [0.38, 0.32, 0.33]],
  woodGrey: [[0.52, 0.47, 0.4], [0.23, 0.22, 0.25]],
  bark: [[0.33, 0.235, 0.16], [0.13, 0.095, 0.1]],
  barkGrey: [[0.42, 0.38, 0.32], [0.17, 0.16, 0.18]],
  cutWood: [[0.86, 0.66, 0.4], [0.44, 0.31, 0.27]],
  ring: [[0.62, 0.42, 0.22], [0.3, 0.19, 0.16]],
  // stone (healing's dressing.js paints)
  stone: [[0.54, 0.51, 0.45], [0.28, 0.31, 0.32]],
  stoneLight: [[0.62, 0.59, 0.52], [0.32, 0.34, 0.36]],
  stoneWarm: [[0.6, 0.54, 0.44], [0.3, 0.28, 0.3]],
  stoneDark: [[0.4, 0.39, 0.36], [0.2, 0.22, 0.25]],
  lichen: [[0.42, 0.47, 0.2], [0.09, 0.19, 0.12]],
  moss: [[0.3, 0.45, 0.12], [0.07, 0.17, 0.09]],
  // growing things
  leaf: [[0.2, 0.44, 0.11], [0.05, 0.16, 0.1]],
  leafLight: [[0.4, 0.62, 0.16], [0.11, 0.25, 0.12]],
  leafDark: [[0.11, 0.3, 0.09], [0.03, 0.11, 0.08]],
  hedge: [[0.14, 0.37, 0.1], [0.035, 0.13, 0.09]],
  willow: [[0.46, 0.62, 0.22], [0.14, 0.27, 0.16]],
  reed: [[0.56, 0.6, 0.28], [0.22, 0.27, 0.18]],
  hay: [[0.9, 0.68, 0.26], [0.6, 0.38, 0.16]],
  hayDark: [[0.7, 0.48, 0.16], [0.42, 0.25, 0.12]],
  straw: [[0.95, 0.78, 0.36], [0.64, 0.45, 0.22]],
  wheat: [[0.96, 0.74, 0.28], [0.64, 0.42, 0.17]],
  // fruit and flowers
  apple: [[0.78, 0.1, 0.06], [0.38, 0.04, 0.07]],
  appleGold: [[0.92, 0.66, 0.12], [0.5, 0.3, 0.1]],
  orange: [[0.98, 0.46, 0.06], [0.52, 0.2, 0.08]],
  pear: [[0.7, 0.75, 0.2], [0.33, 0.37, 0.15]],
  rose: [[0.96, 0.34, 0.46], [0.5, 0.13, 0.3]],
  roseWhite: [[0.97, 0.92, 0.86], [0.52, 0.5, 0.62]],
  blossom: [[0.98, 0.74, 0.8], [0.55, 0.38, 0.52]],
  flowerYellow: [[0.98, 0.82, 0.2], [0.55, 0.4, 0.14]],
  flowerRed: [[0.86, 0.12, 0.1], [0.42, 0.05, 0.08]],
  flowerBlue: [[0.38, 0.5, 0.92], [0.17, 0.22, 0.52]],
  // cloth
  linen: [[0.92, 0.9, 0.84], [0.5, 0.53, 0.66]],
  linenBlue: [[0.38, 0.55, 0.85], [0.16, 0.25, 0.5]],
  clothRed: [[0.82, 0.24, 0.14], [0.4, 0.1, 0.12]],
  clothOchre: [[0.88, 0.62, 0.22], [0.46, 0.3, 0.18]],
  clothGreen: [[0.42, 0.66, 0.42], [0.17, 0.3, 0.26]],
  clothSky: [[0.55, 0.75, 0.92], [0.25, 0.36, 0.55]],
  sacking: [[0.74, 0.62, 0.42], [0.36, 0.3, 0.3]],
  // made things
  cartRed: [[0.64, 0.18, 0.09], [0.29, 0.07, 0.09]],
  cartBlue: [[0.24, 0.4, 0.62], [0.1, 0.16, 0.32]],
  cartGreen: [[0.26, 0.46, 0.3], [0.09, 0.19, 0.17]],
  iron: [[0.2, 0.19, 0.19], [0.085, 0.085, 0.11]],
  rope: [[0.74, 0.62, 0.42], [0.36, 0.29, 0.26]],
  terracotta: [[0.74, 0.37, 0.2], [0.35, 0.16, 0.14]],
  whitewash: [[0.9, 0.87, 0.78], [0.47, 0.48, 0.58]],
  plaster: [[0.85, 0.78, 0.64], [0.43, 0.4, 0.45]],
  paintWhite: [[0.92, 0.9, 0.84], [0.48, 0.5, 0.62]],
  paintRed: [[0.8, 0.16, 0.1], [0.38, 0.06, 0.09]],
  boatHull: [[0.22, 0.45, 0.48], [0.08, 0.19, 0.24]],
  boatStripe: [[0.88, 0.84, 0.72], [0.45, 0.44, 0.52]],
  boatRed: [[0.7, 0.2, 0.12], [0.33, 0.08, 0.1]],
  net: [[0.58, 0.52, 0.4], [0.26, 0.24, 0.25]],
  float: [[0.92, 0.55, 0.15], [0.48, 0.24, 0.12]],
  // earth
  earth: [[0.42, 0.29, 0.17], [0.17, 0.115, 0.1]],
  earthDark: [[0.25, 0.17, 0.11], [0.1, 0.07, 0.07]],
  mud: [[0.16, 0.12, 0.085], [0.07, 0.055, 0.055]],
  rockFace: [[0.46, 0.43, 0.4], [0.2, 0.2, 0.23]],
  void: [[0.02, 0.02, 0.025], [0.01, 0.01, 0.015]],
  // the lantern's window when no flame is in it
  window: [[0.06, 0.055, 0.07], [0.035, 0.035, 0.05]],
  // signposts
  board: [[0.86, 0.77, 0.58], [0.44, 0.39, 0.4]],
};

// Props are mostly seen from their shaded side (he runs toward the evening sun): give every shade paint a little
// more colour than a plain darkening, so a crate stays wooden and a haystack golden in its own shadow.
for (const k of Object.keys(PAINT)) {
  const sh = PAINT[k][1];
  const l = (sh[0] + sh[1] + sh[2]) / 3;
  PAINT[k][1] = [l + (sh[0] - l) * 1.3, l + (sh[1] - l) * 1.3, l + (sh[2] - l) * 1.3].map((v) => Math.max(0.004, v * 1.08));
}

/** The colours of the places, for the signposts' arrow tips. */
export const ZONE_COLOR = {
  meadow: [[0.46, 0.66, 0.26], [0.18, 0.3, 0.16]],
  orchard: [[0.86, 0.36, 0.18], [0.42, 0.14, 0.12]],
  brook: [[0.32, 0.56, 0.82], [0.13, 0.25, 0.45]],
  village: [[0.8, 0.4, 0.26], [0.38, 0.17, 0.16]],
  woods: [[0.2, 0.42, 0.2], [0.07, 0.17, 0.12]],
  wheat: [[0.94, 0.72, 0.26], [0.5, 0.34, 0.18]],
  lake: [[0.24, 0.6, 0.64], [0.09, 0.26, 0.32]],
  ridge: [[0.56, 0.52, 0.64], [0.25, 0.24, 0.34]],
};

/** A paint multiplied by k (both tones). */
export function tone(p, k) {
  return [
    [p[0][0] * k, p[0][1] * k, p[0][2] * k],
    [p[1][0] * k, p[1][1] * k, p[1][2] * k],
  ];
}

/** Mix two paints. */
export function mixP(a, b, t) {
  const m = (x, y) => [x[0] + (y[0] - x[0]) * t, x[1] + (y[1] - x[1]) * t, x[2] + (y[2] - x[2]) * t];
  return [m(a[0], b[0]), m(a[1], b[1])];
}
