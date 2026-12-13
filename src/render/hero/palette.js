// What the wanderer wears, as paint: [in the light, in the shade]. The shade is a colour of its own, cooler and
// deeper, mixed as a painter would (shade ~ lit x (0.55, 0.5, 0.7), near-whites keeping more blue), never the lit
// one made darker. Linear floats, authored as they should be seen.
//
// The clothes and the trim are healing's (src/valley/wanderer.js) — after healing / painted-valley (Patch, MIT).

import { ALPHA } from '../glsl.js';

export const CLOTHES = {
  CLOAK: [[0.14, 0.32, 0.64], [0.07, 0.13, 0.4]],
  HAT: [[0.95, 0.74, 0.34], [0.66, 0.46, 0.26]],
  SHIRT: [[0.92, 0.86, 0.72], [0.52, 0.52, 0.66]],
  TROUSERS: [[0.5, 0.33, 0.2], [0.27, 0.17, 0.14]],
  SKIN: [[0.95, 0.68, 0.5], [0.62, 0.36, 0.3]],
  HAIR: [[0.24, 0.15, 0.09], [0.11, 0.07, 0.07]],
  EYES: [[0.08, 0.06, 0.06], [0.06, 0.05, 0.06]],
};

/** The ochre thread of the hem band and the swallow between the shoulders. */
export const TRIM = [0.95, 0.78, 0.4];

/**
 * The cloaks a wanderer can earn (ids match CLOAKS in src/core/save.js). Each is a lit / shade pair mixed by the
 * same rule as healing's blue, and a trim that reads against it.
 */
export const CLOAK_PAINTS = {
  // healing's own
  blue: { lit: [0.14, 0.32, 0.64], shade: [0.07, 0.13, 0.4], trim: TRIM, lining: [[0.62, 0.3, 0.17], [0.33, 0.15, 0.14]] },
  // afterglow: the rose-orange of the last light; a cream thread (ochre would vanish into it)
  ember: { lit: [0.8, 0.34, 0.2], shade: [0.43, 0.15, 0.15], trim: [0.97, 0.88, 0.62], lining: [[0.9, 0.8, 0.6], [0.55, 0.45, 0.42]] },
  // moss: an old green of the hedges, ochre thread
  moss: { lit: [0.27, 0.42, 0.17], shade: [0.13, 0.2, 0.13], trim: TRIM, lining: [[0.62, 0.3, 0.17], [0.33, 0.15, 0.14]] },
  // dusk: the violet of the sky an hour after sunset
  dusk: { lit: [0.42, 0.27, 0.62], shade: [0.2, 0.12, 0.42], trim: TRIM, lining: [[0.78, 0.62, 0.82], [0.42, 0.32, 0.52]] },
  // first snow: wool white, the shade a lavender grey (as the shirt's), a sky-blue hem
  snow: { lit: [0.9, 0.9, 0.86], shade: [0.5, 0.52, 0.68], trim: [0.34, 0.54, 0.86], lining: [[0.36, 0.5, 0.76], [0.2, 0.28, 0.5]] },
};

/**
 * Every rigid part of the figure and what he carries: lit, shade, ink id, emissive channel (0 none, 1 the hip
 * lantern's glass, 2 the paper lantern). The swallow and the dandelion are cel things he touches: inked as props.
 */
export const PARTS = {
  HAT: { paint: CLOTHES.HAT, id: ALPHA.HAT },
  HAIR: { paint: CLOTHES.HAIR, id: ALPHA.HAIR },
  EYES: { paint: CLOTHES.EYES, id: ALPHA.SKIN },
  SKIN: { paint: CLOTHES.SKIN, id: ALPHA.SKIN },
  SHIRT: { paint: CLOTHES.SHIRT, id: ALPHA.SHIRT },
  TROUSERS: { paint: CLOTHES.TROUSERS, id: ALPHA.TROUSERS },
  // the boots: the darkest thing he wears, but a deep warm brown rather than a black hole in the shade
  BOOTS: { paint: [[0.3, 0.19, 0.12], [0.19, 0.12, 0.1]], id: ALPHA.BOOTS },
  // the little lantern: a dark brass frame and warm glass
  BRASS: { paint: [[0.42, 0.3, 0.16], [0.2, 0.13, 0.1]], id: ALPHA.BOOTS },
  // the ribbon round the hat and the cuffs of his sleeves (the throat of the swallow)
  BAND: { paint: [[0.72, 0.3, 0.16], [0.38, 0.14, 0.13]], id: ALPHA.PROP },
  // the feather: as the hat's own id, so the ink does not swallow a vane this thin; and a mouth in the same warm dark
  FEATHER: { paint: [[0.96, 0.92, 0.8], [0.72, 0.66, 0.6]], id: ALPHA.HAT },
  MOUTH: { paint: [[0.5, 0.22, 0.2], [0.34, 0.14, 0.15]], id: ALPHA.SKIN },
  BELT: { paint: [[0.34, 0.21, 0.13], [0.17, 0.1, 0.1]], id: ALPHA.BOOTS },
  // the folded cuff of a boot, a lighter leather than its shaft
  LEATHER: { paint: [[0.45, 0.3, 0.18], [0.27, 0.17, 0.13]], id: ALPHA.BOOTS },
  // the sole: a darker leather than the upper, but never a black slab (the trailing foot shows it to the camera)
  SOLE: { paint: [[0.2, 0.13, 0.09], [0.13, 0.085, 0.075]], id: ALPHA.BOOTS },
  GLASS: { paint: [[0.62, 0.56, 0.42], [0.34, 0.3, 0.3]], id: ALPHA.SHIRT, emit: 1 },
  // the paper lantern (shield): warm red paper on dark ribs
  PAPER: { paint: [[0.92, 0.42, 0.24], [0.5, 0.2, 0.18]], id: ALPHA.SHIRT, emit: 2 },
  RIB: { paint: [[0.3, 0.17, 0.11], [0.14, 0.08, 0.08]], id: ALPHA.BOOTS },
  // the swallow: dark blue back, cream belly, a rust throat
  BIRD: { paint: [[0.07, 0.1, 0.2], [0.035, 0.05, 0.12]], id: ALPHA.PROP },
  BELLY: { paint: [[0.95, 0.88, 0.74], [0.55, 0.52, 0.64]], id: ALPHA.PICKUP },
  THROAT: { paint: [[0.72, 0.3, 0.16], [0.38, 0.14, 0.13]], id: ALPHA.PICKUP },
  // the dandelion: a green stalk and a clock of white seed tufts
  STALK: { paint: [[0.36, 0.56, 0.18], [0.16, 0.27, 0.15]], id: ALPHA.PROP },
  SEED: { paint: [[0.98, 0.97, 0.92], [0.6, 0.63, 0.78]], id: ALPHA.PICKUP },
};
