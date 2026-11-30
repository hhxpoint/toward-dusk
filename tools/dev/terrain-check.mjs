import { Track, PathIndex } from '../../src/core/track.js';
import { Roads } from '../../src/render/world/roads.js';
import { Terrain, makeSample } from '../../src/render/world/terrain.js';
const t = new Track(17);
const roads = new Roads();
const idx = new PathIndex();
t.on('add', s => { roads.add(s); idx.add(s); });
t.ensure(t.root, 0);
// closest() vs PathIndex agreement
let maxErr = 0;
const o = {};
for (let i = 0; i < 4000; i++) {
  const x = (Math.random() - 0.5) * 600, z = -Math.random() * 1200;
  const n = roads.nearest(x, z, 60);
  const p = idx.nearest(x, z, 60);
  if (n && p.seg) maxErr = Math.max(maxErr, Math.abs(n.dist - p.dist));
}
console.log('closest vs pathindex max |Δdist| (m):', maxErr.toFixed(3));
// continuity: walk a fine grid and look for steps
const ter = new Terrain(roads, 17);
const S = makeSample();
let worst = 0, at = null;
const t0 = performance.now();
let count = 0;
for (let z = 50; z > -900; z -= 2) {
  let prev = null;
  for (let x = -300; x <= 300; x += 1) {
    const y = ter.sample(x, z, S).y; count++;
    if (prev !== null) { const dy = Math.abs(y - prev); if (dy > worst) { worst = dy; at = [x, z]; } }
    prev = y;
  }
}
const ms = performance.now() - t0;
console.log('max height step over 1 m:', worst.toFixed(3), 'at', at, ' samples', count, ' µs/sample', (ms * 1000 / count).toFixed(2));
// road surface flat: sample along road centre and edge
const f = {};
let roadErr = 0;
for (const seg of t.all()) if (seg.zone !== 'lake') for (let s = 0; s < seg.L; s += 5) { seg.frame(s, 0, f); const y = ter.sample(f.px, f.pz, S).y; roadErr = Math.max(roadErr, Math.abs(y - (f.py - 0.03))); }
console.log('ground vs road height on centreline, max err:', roadErr.toFixed(3));
