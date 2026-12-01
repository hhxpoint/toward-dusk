// The roadside's paints: linear light, authored as they should be seen in the sun (the shader mixes the shade).
// House walls and roofs are healing / painted-valley's village.js palette (Patch, MIT/CC0); the rest sit beside the
// props' paints (src/render/props) so the roadside and what is on the road belong to one picture.

export const WALLS = [
  [0.95, 0.92, 0.82],
  [0.92, 0.86, 0.68],
  [0.93, 0.89, 0.76],
  [0.9, 0.76, 0.5],
  [0.9, 0.76, 0.68],
  [0.74, 0.72, 0.66],
];
export const ROOFS = [
  [0.86, 0.3, 0.1],
  [0.78, 0.2, 0.1],
  [0.92, 0.42, 0.13],
  [0.66, 0.2, 0.14],
  [0.84, 0.36, 0.2],
];
export const SLATE = [0.3, 0.34, 0.45];
export const SHUTTERS = [
  [0.2, 0.37, 0.27],
  [0.25, 0.36, 0.52],
  [0.52, 0.25, 0.17],
  [0.34, 0.5, 0.46],
  [0.62, 0.48, 0.22],
];
export const DOORS = [
  [0.44, 0.27, 0.15],
  [0.27, 0.45, 0.32],
  [0.3, 0.43, 0.62],
  [0.64, 0.25, 0.16],
  [0.55, 0.42, 0.25],
  [0.36, 0.5, 0.5],
];

export const C = {
  // wood (props' woods, a little lighter: paint, not cel)
  wood: [0.46, 0.31, 0.18],
  woodDark: [0.3, 0.2, 0.12],
  woodLight: [0.64, 0.48, 0.3],
  woodGrey: [0.54, 0.49, 0.42],
  woodPale: [0.76, 0.65, 0.46],
  bark: [0.34, 0.25, 0.17],
  cutWood: [0.86, 0.67, 0.42],
  // stone
  stone: [0.54, 0.51, 0.45],
  stoneLight: [0.64, 0.61, 0.54],
  stoneWarm: [0.62, 0.55, 0.45],
  stoneDark: [0.4, 0.39, 0.36],
  // plaster and trim
  trim: [0.93, 0.9, 0.82],
  sill: [0.78, 0.74, 0.66],
  brick: [0.62, 0.36, 0.26],
  chimney: [0.7, 0.5, 0.4],
  // growing things
  straw: [0.93, 0.77, 0.4],
  hay: [0.86, 0.68, 0.3],
  wheat: [0.95, 0.76, 0.34],
  leaf: [0.5, 0.5, 0.5], // leaves: the shader's own four paints, times 2x this
  leafWarm: [0.56, 0.52, 0.42],
  moss: [0.3, 0.45, 0.12],
  // animals
  wool: [0.93, 0.9, 0.8],
  woolGrey: [0.78, 0.76, 0.72],
  face: [0.16, 0.13, 0.12],
  faceLight: [0.42, 0.32, 0.26],
  catGinger: [0.88, 0.52, 0.2],
  catGrey: [0.56, 0.56, 0.58],
  catBlack: [0.12, 0.11, 0.12],
  catWhite: [0.92, 0.9, 0.86],
  // cloth
  linen: [0.94, 0.92, 0.86],
  sky: [0.55, 0.75, 0.92],
  blue: [0.32, 0.48, 0.8],
  red: [0.82, 0.24, 0.16],
  ochre: [0.9, 0.64, 0.24],
  green: [0.42, 0.64, 0.4],
  rose: [0.92, 0.55, 0.6],
  sacking: [0.74, 0.62, 0.42],
  // made things
  iron: [0.2, 0.19, 0.19],
  rope: [0.74, 0.62, 0.42],
  terracotta: [0.76, 0.38, 0.2],
  boatHull: [0.22, 0.45, 0.5],
  boatRed: [0.72, 0.22, 0.14],
  boatWhite: [0.9, 0.87, 0.78],
  flame: [1.0, 0.7, 0.35],
  // flowers
  fRed: [0.9, 0.16, 0.12],
  fPink: [0.98, 0.5, 0.62],
  fYellow: [0.98, 0.82, 0.22],
  fWhite: [0.97, 0.95, 0.9],
  fBlue: [0.42, 0.52, 0.95],
  fPurple: [0.66, 0.42, 0.86],
  fruitRed: [0.8, 0.12, 0.07],
  fruitGold: [0.94, 0.68, 0.14],
  fruitGreen: [0.62, 0.72, 0.2],
  lily: [0.24, 0.46, 0.16],
};

export const FLOWERS = [C.fRed, C.fPink, C.fYellow, C.fWhite, C.fBlue, C.fPurple];
export const LAUNDRY = [C.linen, C.linen, C.sky, C.blue, C.red, C.ochre, C.green, C.rose];

export function shadeBy(c, k) {
  return [c[0] * k, c[1] * k, c[2] * k];
}

export function mixC(a, b, t) {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}
