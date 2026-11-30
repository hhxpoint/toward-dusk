import { Track } from '../../src/core/track.js';
import { Roads } from '../../src/render/world/roads.js';
import { Terrain, makeSample } from '../../src/render/world/terrain.js';
const t = new Track(17);
const roads = new Roads();
t.on('add', s => roads.add(s));
t.ensure(t.root, 0);
const ter = new Terrain(roads, 17);
const S = makeSample();
const [X, Z] = process.argv.slice(2).map(Number);
for (let x = X - 3; x <= X + 3; x += 0.5) {
  const s = ter.sample(x, Z, S);
  const n = roads.within(x, Z, 170);
  const hs = roads.hits.slice(0, n).map(h => `seg${h.seg.id}(${h.seg.zone}) d=${h.dist.toFixed(1)} s=${h.s.toFixed(1)} y=${h.y.toFixed(2)}`).join(' | ');
  console.log(x.toFixed(1), 'y', s.y.toFixed(2), 'water', s.water.toFixed ? s.water.toFixed(2) : s.water, 'zone', s.zone, '|', hs);
}
