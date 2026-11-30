import { Track } from '../../src/core/track.js';
import { Roads } from '../../src/render/world/roads.js';
import { Terrain, makeSample } from '../../src/render/world/terrain.js';
// for each seed, find the worst 1 m step, then measure it again at 1 cm: a slope shrinks ~100x, a seam does not
for (const seed of [17, 3, 5, 8, 21, 33, 44, 57]) {
  const t = new Track(seed); const roads = new Roads(); t.on('add', s => roads.add(s)); t.ensure(t.root, 0);
  const ter = new Terrain(roads, seed); const S = makeSample();
  let worst = 0, at = null;
  for (let z = 50; z > -1000; z -= 3) { let prev = null; for (let x = -320; x <= 320; x += 1) { const y = ter.sample(x, z, S).y; if (prev !== null && Math.abs(y - prev) > worst) { worst = Math.abs(y - prev); at = [x - 1, z]; } prev = y; } }
  let fineWorst = 0;
  for (let x = at[0]; x <= at[0] + 1; x += 0.01) { const a = ter.sample(x, at[1], S).y, b = ter.sample(x + 0.01, at[1], S).y; fineWorst = Math.max(fineWorst, Math.abs(b - a)); }
  console.log(`seed ${seed}: worst 1 m step ${worst.toFixed(3)} at [${at}] -> worst 1 cm step ${fineWorst.toFixed(4)} ${fineWorst > 0.05 ? 'SEAM' : 'slope'}`);
}
