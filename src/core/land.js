// The lie of the land before any road: a broad, gentle height field shared by the road planner (so roads follow
// the land) and the renderer's terrain (so the land meets the roads). Pure function of (x, z, seed).

function h2(ix, iz, seed) {
  let h = Math.imul(ix, 374761393) + Math.imul(iz, 668265263) + Math.imul(seed, 2246822519);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

function vn(x, z, seed) {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  let fx = x - ix;
  let fz = z - iz;
  fx = fx * fx * (3 - 2 * fx);
  fz = fz * fz * (3 - 2 * fz);
  const a = h2(ix, iz, seed);
  const b = h2(ix + 1, iz, seed);
  const c = h2(ix, iz + 1, seed);
  const d = h2(ix + 1, iz + 1, seed);
  return a + (b - a) * fx + (c - a) * fz + (a - b - c + d) * fx * fz;
}

/** Base height in metres: ±10 m over ~900 m, ±2.5 m over ~300 m. Grades stay under ~5%. */
export function baseHeight(x, z, seed = 0) {
  const a = vn(x / 900, z / 900, seed + 101) - 0.5;
  const b = vn(x / 310, z / 310, seed + 202) - 0.5;
  return a * 20 + b * 5;
}
