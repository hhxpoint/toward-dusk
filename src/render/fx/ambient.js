// The air of each place: what drifts, falls, flutters and glows in a box ahead of the camera.
//
//  meadow  dandelion seeds and petals on the gusts, butterflies in pairs
//  orchard blossom petals falling from the rows of trees
//  brook   seeds, dragonflies over the water
//  village a few petals and seeds
//  woods   leaves falling, soft shafts of light between the trunks
//  wheat   chaff blown off the ears
//  lake    dragonflies, a few seeds
//  ridge   seeds carried up from the valley
// ...and everywhere at dusk and at night: fireflies over the grass along the road.
//
// Counts are per 1.0 of quality.fluff; they are scaled by the hour (day things go at dusk, fireflies come up) and
// spawned at the far end of the box, so they fade in with distance rather than pop. Wind-borne fluff comes with the
// gusts — after healing / painted-valley (Patch, MIT): src/valley/dressing.js.

import { GK, PK, packRgb } from './shaders.js';

/** Behaviours (how a particle moves); shared with the effects. */
export const B = {
  FREE: 0, // gravity, drag toward the wind, a turn
  HOME: 1, // a streak flying into his hip lantern (the target moves with him)
  ARC: 2, // light along an arc to a fixed point (the stream into a roadside lantern)
  ORBIT: 3, // fireflies circling him (the firefly power)
  FOLLOW: 4, // keeps an offset from his feet (rings, flashes at his lantern)
  SWIRL: 5, // leaves and petals spiralling past him in the tailwind
  DRIFT: 6, // ambient fluff on the wind
  FALL: 7, // ambient blossom and leaves, swaying down
  FLUTTER: 8, // ambient butterflies, in pairs
  HOVER: 9, // ambient fireflies (and fireflies woken by a lantern)
  DART: 10, // ambient dragonflies: hover, dart, hover
  RAY: 11, // ambient shafts of light in the woods
};

const C = (r, g, b) => packRgb(r, g, b);

export const AMB = [
  {
    name: 'seed', glow: false, kind: PK.SEED, beh: B.DRIFT, life: [8, 15], size: [0.022, 0.03], alpha: 0.92,
    along: [-1, 40], lat: [0, 15], h: [0.3, 3.3], hPow: 2, near: [0.5, 1.6], far: [22, 34], gust: true,
    rise: [-0.02, 0.06], wind: [0.45, 0.9], cols: [C(0.95, 0.94, 0.88), C(0.97, 0.96, 0.9)], time: 'day',
  },
  {
    name: 'petal', glow: false, kind: PK.PETAL, beh: B.DRIFT, life: [7, 12], size: [0.024, 0.032], alpha: 0.95,
    along: [-1, 36], lat: [0, 14], h: [0.3, 2.4], hPow: 1.4, near: [0.5, 1.6], far: [20, 30], gust: true,
    rise: [-0.16, -0.05], wind: [0.4, 0.8],
    cols: [C(0.96, 0.66, 0.74), C(0.94, 0.9, 0.82), C(0.9, 0.7, 0.12), C(0.74, 0.62, 0.88), C(0.97, 0.78, 0.8)], time: 'day',
  },
  {
    name: 'blossom', glow: false, kind: PK.PETAL, beh: B.FALL, life: [8, 13], size: [0.022, 0.03], alpha: 0.96,
    along: [0, 36], lat: [0, 13], h: [2.0, 5.2], hPow: 1, near: [0.5, 1.6], far: [22, 32], gust: false,
    fall: [0.28, 0.48], sway: [0.35, 0.7], wind: [0.35, 0.6],
    cols: [C(0.98, 0.87, 0.89), C(0.97, 0.95, 0.92), C(0.95, 0.7, 0.78), C(0.99, 0.92, 0.93)], time: 'day',
  },
  {
    name: 'leaf', glow: false, kind: PK.LEAF, beh: B.FALL, life: [9, 15], size: [0.034, 0.05], alpha: 0.97,
    along: [0, 38], lat: [0, 13], h: [3.2, 8.5], hPow: 1, near: [0.5, 1.6], far: [24, 36], gust: false,
    fall: [0.5, 0.85], sway: [0.5, 1.0], wind: [0.25, 0.5],
    cols: [C(0.36, 0.52, 0.12), C(0.62, 0.62, 0.16), C(0.82, 0.55, 0.12), C(0.66, 0.27, 0.08), C(0.46, 0.3, 0.13), C(0.74, 0.66, 0.2)], time: 'any',
  },
  {
    name: 'chaff', glow: false, kind: PK.SLIVER, beh: B.DRIFT, life: [6, 10], size: [0.02, 0.03], alpha: 0.9,
    along: [-1, 34], lat: [0, 15], h: [0.25, 1.9], hPow: 1.6, near: [0.5, 1.6], far: [18, 28], gust: true,
    rise: [-0.06, 0.04], wind: [0.7, 1.15], spin: 7,
    cols: [C(0.93, 0.8, 0.44), C(0.86, 0.68, 0.32), C(0.97, 0.88, 0.58)], time: 'day',
  },
  {
    name: 'butterfly', glow: false, kind: PK.BUTTERFLY, beh: B.FLUTTER, life: [14, 26], size: [0.04, 0.05], alpha: 1,
    along: [4, 32], lat: [3.2, 12], h: [0.5, 1.7], hPow: 1, near: [1.0, 2.5], far: [24, 32], gust: false, pair: true,
    cols: [C(0.95, 0.94, 0.87), C(0.96, 0.85, 0.32), C(0.45, 0.6, 0.94), C(0.95, 0.55, 0.16)], time: 'sun',
  },
  {
    name: 'dragonfly', glow: false, kind: PK.DRAGONFLY, beh: B.DART, life: [14, 24], size: [0.05, 0.06], alpha: 1,
    along: [4, 30], lat: [3.6, 11], h: [0.35, 1.2], hPow: 1, near: [1.0, 2.5], far: [22, 30], gust: false, water: true,
    cols: [C(0.14, 0.42, 0.8), C(0.74, 0.17, 0.08), C(0.16, 0.54, 0.44)], time: 'sun',
  },
  {
    name: 'firefly', glow: true, kind: GK.FIREFLY, beh: B.HOVER, life: [24, 44], size: [0.15, 0.19], alpha: 2.3,
    along: [-2, 62], lat: [2.6, 19], h: [0.22, 1.6], hPow: 1.6, near: [0.8, 2.2], far: [46, 64], gust: false, grass: true,
    cols: [C(0.7, 1.0, 0.3), C(0.78, 1.0, 0.34), C(0.86, 1.0, 0.4)], time: 'night',
  },
  {
    name: 'ray', glow: true, kind: GK.RAY, beh: B.RAY, life: [9, 16], size: [6.5, 9.5], alpha: 0.075,
    along: [10, 46], lat: [3.5, 13], h: [4.5, 6.5], hPow: 1, near: [4, 9], far: [36, 50], gust: false,
    cols: [C(1.0, 0.92, 0.7)], time: 'sun',
  },
];

export const AMB_INDEX = Object.fromEntries(AMB.map((t, i) => [t.name, i]));

/** How many of each kind, per place, at 1.0 fluff (day kinds at full day, fireflies at full night). */
export const ZONE_AMB = {
  meadow: { seed: 64, petal: 26, butterfly: 6, firefly: 84 },
  orchard: { blossom: 74, seed: 10, butterfly: 6, firefly: 62 },
  brook: { seed: 34, petal: 10, dragonfly: 6, butterfly: 2, firefly: 92 },
  village: { petal: 22, seed: 16, butterfly: 2, firefly: 40 },
  woods: { leaf: 58, seed: 8, ray: 5, firefly: 96 },
  wheat: { chaff: 76, seed: 18, butterfly: 2, firefly: 52 },
  lake: { seed: 22, petal: 8, dragonfly: 8, firefly: 72 },
  ridge: { seed: 30, petal: 8, firefly: 30 },
};

function s(a, b, x) {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

/** The share of a kind the hour allows: 'day' thins at dusk, 'sun' needs daylight, 'night' comes up at dusk. */
export function hourShare(time, night) {
  if (time === 'night') return s(0.22, 0.72, night);
  if (time === 'sun') return 1 - s(0.08, 0.36, night);
  if (time === 'day') return 0.22 + 0.78 * (1 - s(0.3, 0.8, night));
  return 0.45 + 0.55 * (1 - s(0.3, 0.8, night));
}
