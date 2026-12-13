// Vegetation: grass, flowers, trees, bushes and hedges, wheat, reeds, ferns and mushrooms, seed fluff and petals.
// Returns an array of streamer modules; they run after the ground in every chunk (the ground leaves the grid they read).

import { getShade } from './shade.js';
import { createGrass } from './grass.js';
import { createCrops } from './crops.js';

export function createVegetation(ctx) {
  const shade = getShade(ctx);
  const mods = [];
  const add = (name, fn) => {
    try {
      const m = fn();
      if (m) mods.push(m);
    } catch (err) {
      if (ctx.onError) ctx.onError(err, 'vegetation:' + name);
    }
  };
  add('grass', () => createGrass(ctx, shade));
  add('crops', () => createCrops(ctx, shade));
  // the shade map keeps itself up to date (time-sliced) and starts fresh with a new world
  mods.push({
    name: 'shade',
    update() {
      shade.update(ctx.engine.tier === 'A' ? 0.8 : 0.6);
    },
    reset() {
      shade.reset();
    },
  });
  const api = { shade, modules: mods };
  ctx.vegetation = api;
  return mods;
}
