// The four power-ups, each a small cel model (one mesh, drawn with the props' pickup material: inked, ALPHA.PICKUP)
// and a halo in the props' glow draw:
//   glide   a dandelion puff: a clock of seeds on a bent stalk, a few seeds drifting round it
//   magnet  fireflies in a little jar: green-gold light inside the glass (the fireflies themselves are glows)
//   shield  a paper lantern: warm red paper on bamboo ribs, glowing from within, a tassel
//   wind    a swirl of leaves and petals round a ribbon of air, turning fast
// Parts that orbit the model's own axis carry a negative sway weight (aMisc.x = -radians per second).

import { Builder, toGeometries, rand } from './mesh.js';
import { PAINT, tone } from './paint.js';

const TAU = Math.PI * 2;

function dandelion(b, detail) {
  const rnd = rand(77);
  // the stalk, bent a little, from below the head
  b.use([[0.42, 0.62, 0.24], [0.15, 0.27, 0.15]]);
  b.tube([[0.06, -0.62, 0.02], [0.03, -0.35, 0], [0, -0.06, 0]], [0.022, 0.02, 0.018], 5);
  // the receptacle
  b.use([[0.7, 0.66, 0.42], [0.36, 0.33, 0.3]]);
  b.ellipsoid(0.05, 0.045, 0.05, 8, 5);
  // the clock: an inner ball of soft white, then the seeds standing out of it, each with its little parasol
  const white = [[0.97, 0.96, 0.92], [0.6, 0.62, 0.72]];
  const cream = [[0.92, 0.9, 0.82], [0.55, 0.56, 0.64]];
  b.use(cream);
  b.ellipsoid(0.2, 0.2, 0.2, 12, 8);
  const n = Math.round(80 * detail);
  const ga = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < n; i++) {
    const y = 1 - (2 * (i + 0.5)) / n;
    const r = Math.sqrt(1 - y * y);
    const a = i * ga;
    const d = [Math.cos(a) * r, y, Math.sin(a) * r];
    const R = 0.3 + rnd() * 0.03;
    // the beak (a fine line) and the pappus
    b.use(white);
    b.tube([[d[0] * 0.05, d[1] * 0.05, d[2] * 0.05], [d[0] * R, d[1] * R, d[2] * R]], 0.005, 3);
    b.push().t(d[0] * R, d[1] * R, d[2] * R);
    // orient the parasol's axis (local y) along d
    const yaw = Math.atan2(d[0], d[2]);
    const pitch = Math.acos(Math.max(-1, Math.min(1, d[1])));
    b.ry(yaw).rx(pitch);
    b.lathe([[0, 0], [0.04, 0.025], [0.065, 0.04], [0.07, 0.042]], 6);
    b.pop();
  }
  // seeds drifting round it (they orbit the axis)
  b.misc[0] = -0.9;
  for (let i = 0; i < 6; i++) {
    b.misc[1] = (i / 6) * TAU;
    const a = (i / 6) * TAU;
    const R = 0.48 + rnd() * 0.12;
    const y = -0.1 + rnd() * 0.4;
    b.use(white);
    b.push().t(Math.cos(a) * R, y, Math.sin(a) * R).rz(0.4);
    b.tube([[0, -0.05, 0], [0, 0.04, 0]], 0.006, 3);
    b.t(0, 0.04, 0);
    b.lathe([[0, 0], [0.035, 0.02], [0.055, 0.032]], 6);
    b.pop();
  }
  b.misc[0] = 0;
  b.misc[1] = 0;
}

function jar(b) {
  // the glass, lit from inside by the fireflies (emissive)
  const glass = [[0.62, 0.78, 0.6], [0.36, 0.5, 0.48]];
  b.push();
  b.misc[3] = 0.55;
  b.use(glass);
  const prof = [[0, -0.3], [0.17, -0.3], [0.205, -0.25], [0.215, -0.05], [0.2, 0.12], [0.15, 0.19], [0.125, 0.22], [0.13, 0.25]];
  b.lathe(prof, 16);
  b.disc(0.17, -0.3, 16);
  b.pop();
  // a highlight down the glass, toward the runner
  b.use([[0.98, 1.0, 0.94], [0.8, 0.85, 0.88]]);
  b.push().t(-0.07, -0.2, 0.208).rx(-0.03);
  b.box(0.035, 0.24, 0.006);
  b.pop();
  // the cloth cover, tied with string, and a wire handle
  b.use(PAINT.clothOchre);
  b.lathe([[0.0, 0.33], [0.1, 0.32], [0.16, 0.27], [0.17, 0.22], [0.2, 0.18], [0.19, 0.16]], 12);
  b.use(PAINT.rope);
  b.push().t(0, 0.225, 0);
  b.torus(0.142, 0.012, 14, 3);
  b.pop();
  b.use(PAINT.iron);
  b.push().t(0, 0.22, 0).rx(Math.PI / 2);
  b.torus(0.15, 0.008, 12, 3, Math.PI);
  b.pop();
  b.push().t(0, 0.22, 0).rz(Math.PI / 2);
  b.torus(0.17, 0.009, 14, 3, Math.PI);
  b.pop();
  // a sprig of grass inside, dark against the glow
  b.use(PAINT.leafDark);
  b.tube([[0.02, -0.29, 0.03], [0.05, -0.12, 0.05], [0.09, 0.02, 0.04]], [0.012, 0.009, 0.003], 3);
  b.tube([[-0.03, -0.29, -0.02], [-0.06, -0.15, -0.03], [-0.04, -0.03, -0.08]], [0.012, 0.009, 0.003], 3);
}

function paperLantern(b) {
  // ribbed paper body: a round lantern drawn as a lathe whose radius dips at each rib
  const paper = [[1.0, 0.42, 0.22], [0.66, 0.2, 0.16]];
  const top = 0.26;
  const bot = -0.26;
  b.push();
  b.misc[3] = 0.6;
  const prof = [];
  const n = 14;
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const y = bot + (top - bot) * t;
    const r = 0.27 * Math.sqrt(Math.max(0, 1 - Math.pow(t * 2 - 1, 2))) * (i % 2 ? 1 : 0.94) + 0.08;
    prof.push([r, y]);
  }
  b.use(paper);
  b.lathe(prof, 18);
  b.pop();
  // a painted band of gold characters' worth of pattern: just a gold ring round the belly
  b.push();
  b.misc[3] = 0.45;
  b.use([[1.0, 0.8, 0.3], [0.6, 0.42, 0.2]]);
  b.push().t(0, 0.0, 0);
  b.torus(0.35, 0.012, 20, 3);
  b.pop();
  b.pop();
  // the top and bottom rims (dark lacquered wood)
  b.use(PAINT.woodDark);
  b.push().t(0, top - 0.01, 0);
  b.cyl(0.1, 0.1, 0.05, 12, { caps: PAINT.woodDark });
  b.pop();
  b.push().t(0, bot - 0.04, 0);
  b.cyl(0.1, 0.1, 0.05, 12, { caps: PAINT.woodDark });
  b.pop();
  // the hanging loop
  b.use(PAINT.rope);
  b.push().t(0, top + 0.1, 0).rx(Math.PI / 2);
  b.torus(0.06, 0.01, 10, 3);
  b.pop();
  // a tassel
  b.use([[0.85, 0.16, 0.1], [0.42, 0.06, 0.08]]);
  b.push().t(0, bot - 0.04, 0);
  b.tube([[0, 0, 0], [0, -0.08, 0]], 0.01, 3);
  b.t(0, -0.08, 0);
  b.ellipsoid(0.025, 0.025, 0.025, 6, 3);
  b.misc[0] = 0.6;
  b.push().t(0, -0.18, 0);
  b.cyl(0.045, 0.03, 0.16, 8, { top: false });
  b.pop();
  b.misc[0] = 0;
  b.pop();
}

function leafSwirl(b) {
  const rnd = rand(31);
  const leaves = [PAINT.leafLight, PAINT.leaf, PAINT.appleGold, PAINT.orange, PAINT.blossom, PAINT.leafLight, PAINT.wheat];
  // a ribbon of air: a pale helix
  b.misc[0] = -1.6;
  b.misc[1] = 0;
  const pts = [];
  for (let i = 0; i <= 28; i++) {
    const t = i / 28;
    const a = t * TAU * 1.6;
    const R = 0.12 + 0.26 * Math.sin(t * Math.PI);
    pts.push([Math.cos(a) * R, -0.38 + t * 0.76, Math.sin(a) * R]);
  }
  b.use([[0.86, 0.95, 1.0], [0.55, 0.66, 0.8]]);
  const rr = pts.map((_, i) => 0.004 + 0.016 * Math.sin((i / 28) * Math.PI));
  b.tube(pts, rr, 4);
  // leaves and petals riding it, each spinning at its own speed
  const n = 16;
  for (let i = 0; i < n; i++) {
    const t = (i + 0.5) / n;
    const a = t * TAU * 1.6 + rnd() * 0.4;
    const R = 0.18 + 0.26 * Math.sin(t * Math.PI) + rnd() * 0.05;
    b.misc[0] = -(1.6 + rnd() * 1.2);
    b.misc[1] = rnd() * TAU;
    b.use(leaves[i % leaves.length]);
    b.push().t(Math.cos(a) * R, -0.38 + t * 0.76, Math.sin(a) * R).ry(-a).rz((rnd() - 0.5) * 1.2).rx((rnd() - 0.5) * 0.8);
    const petal = leaves[i % leaves.length] === PAINT.blossom;
    b.leaf(petal ? 0.12 : 0.2, petal ? 0.1 : 0.11, 0.2);
    b.pop();
  }
  b.misc[0] = 0;
  b.misc[1] = 0;
}

/** Build the four models once. Returns { glide, magnet, shield, wind }: { geo, tint (halo colour), halo (size) }. */
export function createPowerModels(ctx, detail = 1) {
  const THREE = ctx.THREE;
  const make = (fn) => {
    const b = new Builder(4096);
    fn(b, detail);
    const geos = toGeometries(THREE, b.finish());
    const g = geos[0];
    g.userData.shared = true;
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0, 0), 0.9);
    return g;
  };
  return {
    glide: { geo: make(dandelion), tint: [0.95, 0.92, 0.78], halo: 1.5 },
    magnet: { geo: make(jar), tint: [0.62, 0.95, 0.38], halo: 1.6 },
    shield: { geo: make(paperLantern), tint: [1.0, 0.5, 0.24], halo: 1.8 },
    wind: { geo: make(leafSwirl), tint: [0.55, 0.85, 0.95], halo: 1.5 },
  };
}

export const _tone = tone;
