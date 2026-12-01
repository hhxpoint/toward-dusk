// Growing trees in code (after healing / painted-valley (Patch, MIT): src/valley/trees.js `growTree`): a bole that
// spreads into its roots, limbs and boughs as tubes, and a crown of CLUMPS — each a dark core ball with leaf sprays
// laid over its skin, lit as a ball from the clump's centre. New here: conifers (whorls of drooping clumps), weeping
// willows (curtains hanging from arching limbs), columnar poplars, and one geometry per tree holding wood, cores and
// sprays together (attribute aPart) so a kind is one draw. Skeleton and sprays use separate randoms, so the near and
// far versions of a tree (many small sprays / few big ones) have the same crown.

import { mulberry } from './paint.js';

const TAU = Math.PI * 2;

/** opts for every kind (all metres). */
export function growTree(THREE, seed, o) {
  const V3 = THREE.Vector3;
  const random = mulberry(seed);
  const tubes = [];
  const clumps = [];
  const shape = o.shape || 'broad';
  const lean = o.leanDir != null ? o.leanDir : random() * TAU;
  const leanK = o.lean != null ? o.lean : 0.1;
  const top = new V3(Math.cos(lean) * o.trunk * leanK, o.trunk, Math.sin(lean) * o.trunk * leanK);
  const rise = o.rise;
  const crownY = o.trunk + rise * 0.42;
  const full = o.full != null ? o.full : lean + 2 + random() * 2;
  const reach = (a) => o.crown * (0.82 + 0.26 * Math.cos(a - full) + 0.1 * Math.sin(a * 3 + seed));

  if (shape === 'pine') {
    // a straight bole to the tip; whorls of drooping clumps, a cone
    const H = o.trunk + rise;
    tubes.push({ pts: [new V3(0, -0.6, 0), new V3(0, H * 0.5, 0), new V3(0, H, 0)], r0: o.girth, r1: o.girth * 0.12, sides: 9, root: true });
    const whorls = o.whorls || 8;
    for (let i = 0; i < whorls; i++) {
      const t = i / (whorls - 1);
      const h = o.trunk + rise * 0.92 * t;
      const r = o.crown * Math.pow(1 - t, 0.85) + 0.35;
      const n = Math.max(1, Math.round((o.perWhorl || 5) * (1 - t * 0.6)));
      const a0 = random() * TAU;
      for (let k = 0; k < n; k++) {
        const a = a0 + (k / n) * TAU + (random() - 0.5) * 0.5;
        const rr = r * (0.55 + 0.25 * random());
        const c = new V3(Math.cos(a) * rr, h - r * 0.22, Math.sin(a) * rr);
        clumps.push({ c, r: (0.42 * r + 0.32) * (0.85 + 0.3 * random()), flat: 0.55 });
        if (t < 0.8) tubes.push({ pts: [new V3(0, h + 0.1, 0), new V3(Math.cos(a) * rr * 0.5, h, Math.sin(a) * rr * 0.5), c], r0: o.girth * 0.18, r1: o.girth * 0.05, sides: 5 });
      }
    }
    clumps.push({ c: new V3(0, H - 0.2, 0), r: 0.55, flat: 0.8 });
  } else {
    tubes.push({ pts: [new V3(0, -0.8, 0), new V3(Math.cos(lean + 1) * o.girth * 0.25, o.trunk * 0.45, Math.sin(lean + 1) * o.girth * 0.25), top], r0: o.girth, r1: o.girth * 0.74, sides: o.sides || 12, root: true });
    const e0 = o.elevMin != null ? o.elevMin : 0.38;
    const e1 = o.elevMax != null ? o.elevMax : 1.0;
    for (let i = 0; i < o.limbs; i++) {
      const a = ((i + 0.15 + random() * 0.7) / o.limbs) * TAU;
      const elev = e0 + random() * (e1 - e0);
      const len = (o.limbLen || reach(a)) * (0.62 + 0.26 * random());
      const dir = new V3(Math.cos(a) * Math.cos(elev), Math.sin(elev), Math.sin(a) * Math.cos(elev));
      const side = new V3(-Math.sin(a), 0, Math.cos(a));
      const bend = (random() - 0.5) * len * 0.3;
      const mid = top.clone().addScaledVector(dir, len * 0.5).addScaledVector(side, bend).add(new V3(0, -len * 0.07, 0));
      const end = top.clone().addScaledVector(dir, len).addScaledVector(side, bend * 0.4).add(new V3(0, len * 0.14, 0));
      const q1 = top.clone().lerp(mid, 0.5).add(new V3((random() - 0.5) * len * 0.12, len * 0.05, (random() - 0.5) * len * 0.12));
      const q3 = mid.clone().lerp(end, 0.5).add(new V3((random() - 0.5) * len * 0.14, -len * 0.04, (random() - 0.5) * len * 0.14));
      const limb = new THREE.CatmullRomCurve3([top.clone().add(new V3(0, -o.girth * 0.5, 0)), q1, mid, q3, end]);
      tubes.push({ curve: limb, r0: o.girth * (0.36 + 0.12 * random()), r1: o.girth * 0.1, sides: 7 });
      if (shape === 'willow') {
        // a curtain hangs from the limb's end: clumps going down and out, sprays drawn long
        const out = new V3(Math.cos(a), 0, Math.sin(a));
        const drop = o.drop || 4;
        const steps = 4;
        for (let k = 0; k <= steps; k++) {
          const f = k / steps;
          const c = end.clone().addScaledVector(out, f * 0.9 + 0.3).add(new V3(0, -drop * f + 0.4, 0));
          clumps.push({ c, r: o.clump * (1 - 0.35 * f) * (0.85 + 0.3 * random()), hang: 1 });
        }
        clumps.push({ c: mid.clone().add(new V3(0, 0.6, 0)), r: o.clump * 0.9, hang: 0.5 });
      } else clumps.push({ c: end, r: o.clump * (0.85 + 0.4 * random()) });
      const boughs = shape === 'willow' ? 1 : 2 + (random() < 0.5 ? 1 : 0);
      for (let j = 0; j < boughs; j++) {
        const from = limb.getPoint(0.4 + 0.45 * random());
        const a2 = a + (random() - 0.5) * 2.2;
        const e2 = Math.min(1.45, e0 * 0.6 + 0.2 + random() * 0.85);
        const l2 = len * (0.34 + 0.26 * random());
        const d2 = new V3(Math.cos(a2) * Math.cos(e2), Math.sin(e2), Math.sin(a2) * Math.cos(e2));
        const end2 = from.clone().addScaledVector(d2, l2);
        const mid2 = from.clone().addScaledVector(d2, l2 * 0.5).add(new V3((random() - 0.5) * l2 * 0.2, l2 * 0.06, (random() - 0.5) * l2 * 0.2));
        tubes.push({ pts: [from, mid2, end2], r0: o.girth * 0.13, r1: o.girth * 0.035, sides: 5 });
        if (shape === 'willow') {
          for (let k = 0; k <= 3; k++) clumps.push({ c: end2.clone().add(new V3(0, -(o.drop || 4) * 0.8 * (k / 3) + 0.3, 0)), r: o.clump * (0.9 - 0.12 * k), hang: 1 });
        } else clumps.push({ c: end2, r: o.clump * (0.75 + 0.45 * random()) });
      }
    }
    // clumps on the skin of the crown, so its outline is a full, uneven dome and not a ring of branch ends
    for (let i = 0; i < o.fill; i++) {
      const a = random() * TAU;
      const up = Math.min(0.96, (o.fillLow != null ? o.fillLow : -0.3) + 1.3 * random());
      const ring = Math.sqrt(1 - up * up);
      const r = reach(a) * 0.8;
      clumps.push({ c: new V3(Math.cos(a) * ring * r, crownY + up * rise * 0.5, Math.sin(a) * ring * r), r: o.clump * (0.8 + 0.5 * random()) });
    }
  }

  // ---- wood ----
  const P = [];
  const NRM = [];
  const UV = [];
  const RND = [];
  const PART = [];
  const IDX = [];
  for (const tube of tubes) {
    const curve = tube.curve || new THREE.CatmullRomCurve3(tube.pts);
    const rows = tube.root ? 10 : tube.sides > 6 ? 7 : 4;
    const frames = curve.computeFrenetFrames(rows, false);
    const first = P.length / 3;
    const phase = random() * TAU;
    const along = curve.getLength();
    for (let j = 0; j <= rows; j++) {
      const t = j / rows;
      const p = curve.getPoint(t);
      for (let i = 0; i <= tube.sides; i++) {
        const a = (i / tube.sides) * TAU;
        let r = tube.r0 + (tube.r1 - tube.r0) * t;
        if (tube.root) r *= 1 + 1.15 * Math.exp(-t * 7.5) * (0.62 + 0.38 * Math.sin(a * 5 + phase) * Math.sin(a * 2 + 1)) + 0.07 * Math.sin(a * 3 + t * 6 + phase);
        const n = frames.normals[j].clone().multiplyScalar(Math.cos(a)).addScaledVector(frames.binormals[j], Math.sin(a));
        P.push(p.x + n.x * r, p.y + n.y * r, p.z + n.z * r);
        NRM.push(n.x, n.y, n.z);
        UV.push(i / tube.sides, t * along);
        RND.push(0, phase / TAU, 0, Math.max(0, p.y));
        PART.push(0);
      }
    }
    for (let j = 0; j < rows; j++)
      for (let i = 0; i < tube.sides; i++) {
        const a = first + j * (tube.sides + 1) + i;
        const b = a + tube.sides + 1;
        IDX.push(a, b, a + 1, a + 1, b, b + 1);
      }
  }

  // ---- cores and sprays ----
  const ico = new THREE.IcosahedronGeometry(1, o.coreDetail != null ? o.coreDetail : 1);
  const icoP = ico.attributes.position;
  const icoIdx = ico.index ? ico.index.array : null;
  const centre = new V3(0, shape === 'pine' ? o.trunk + rise * 0.4 : crownY, 0);
  const crownR = o.crown;
  const halfRise = Math.max(0.5, rise * 0.5);
  const x = new V3();
  const y = new V3();
  const n = new V3();
  const dir = new V3();
  const at = new V3();
  const openOf = (p) => {
    const e = Math.hypot((p.x - centre.x) / crownR, (p.y - centre.y) / halfRise, (p.z - centre.z) / crownR);
    const low = sstep(-0.9, 0.2, (p.y - centre.y) / halfRise);
    return Math.min(1, Math.max(0, (0.22 + 0.78 * sstep(0.4, 0.95, e)) * (0.55 + 0.45 * low)));
  };
  let ci = 0;
  for (const clump of clumps) {
    const cr = mulberry(seed * 131 + 7 + ci++ * 977);
    const phase = cr();
    // the mass of the clump: a dark ball the sprays stand on, so a crown is solid and not lace
    {
      const open = openOf(clump.c);
      const tone = cr();
      const r = clump.r * 0.72;
      const first = P.length / 3;
      const flat = clump.flat || 0.82;
      for (let i = 0; i < icoP.count; i++) {
        const nx = icoP.getX(i);
        const ny = icoP.getY(i);
        const nz = icoP.getZ(i);
        const k = r * (0.9 + 0.2 * Math.sin(nx * 5 + phase * 9) * Math.sin(nz * 4 + ny * 3));
        P.push(clump.c.x + nx * k, clump.c.y + ny * k * flat * (clump.hang ? 1.5 : 1), clump.c.z + nz * k);
        NRM.push(nx, ny, nz);
        UV.push(0.5, 0.5);
        RND.push(tone, phase, open, clump.c.y);
        PART.push(1);
      }
      if (icoIdx) for (let i = 0; i < icoIdx.length; i++) IDX.push(first + icoIdx[i]);
      else for (let i = 0; i < icoP.count; i++) IDX.push(first + i);
    }
    const cards = Math.max(3, Math.round(o.cards * (clump.hang ? 0.8 : 1)));
    for (let k = 0; k < cards; k++) {
      const up = 1 - (2 * (k + 0.5)) / cards;
      const ring = Math.sqrt(1 - up * up);
      const a = k * 2.39996 + phase * TAU;
      dir.set(Math.cos(a) * ring, up, Math.sin(a) * ring).add(new V3(cr() - 0.5, cr() - 0.5, cr() - 0.5).multiplyScalar(0.5)).normalize();
      at.copy(clump.c).addScaledVector(dir, clump.r * (0.62 + 0.42 * cr()));
      if (clump.hang) at.y += (dir.y * 0.6) * clump.r;
      n.copy(dir).add(new V3(cr() - 0.5, cr() - 0.5, cr() - 0.5).multiplyScalar(1.1)).normalize();
      let size = o.spray * (0.75 + 0.6 * cr());
      let sy = 1;
      if (clump.hang) {
        // long fronds hanging down
        n.set(dir.x, 0, dir.z).normalize();
        x.set(-n.z, 0, n.x);
        y.set(0, 1, 0);
        sy = 2.3;
        size *= 0.8;
      } else if (clump.flat && clump.flat < 0.7) {
        // a conifer's sprays lie level
        n.lerp(new V3(0, 1, 0), 0.55).normalize();
        x.set(cr() - 0.5, cr() - 0.5, cr() - 0.5).cross(n).normalize();
        y.crossVectors(n, x);
      } else {
        x.set(cr() - 0.5, cr() - 0.5, cr() - 0.5).cross(n).normalize();
        y.crossVectors(n, x);
      }
      const open = openOf(at);
      const tone = cr();
      const first = P.length / 3;
      for (const [sx, sy0] of [
        [-1, -1],
        [1, -1],
        [1, 1],
        [-1, 1],
      ]) {
        const syy = sy0 * sy;
        P.push(at.x + (x.x * sx + y.x * syy) * size * 0.5, at.y + (x.y * sx + y.y * syy) * size * 0.5, at.z + (x.z * sx + y.z * syy) * size * 0.5);
        NRM.push(dir.x, dir.y, dir.z);
        UV.push(sx * 0.5 + 0.5, sy0 * 0.5 + 0.5);
        RND.push(tone, phase, open, at.y);
        PART.push(2);
      }
      IDX.push(first, first + 1, first + 2, first, first + 2, first + 3);
    }
  }
  ico.dispose();
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(NRM, 3));
  geo.setAttribute('aUV', new THREE.Float32BufferAttribute(UV, 2));
  geo.setAttribute('aRand', new THREE.Float32BufferAttribute(RND, 4));
  geo.setAttribute('aPart', new THREE.Float32BufferAttribute(PART, 1));
  const nv = P.length / 3;
  geo.setIndex(nv > 65535 ? new THREE.Uint32BufferAttribute(IDX, 1) : new THREE.Uint16BufferAttribute(IDX, 1));
  let top_ = 0;
  for (let i = 1; i < P.length; i += 3) top_ = Math.max(top_, P[i]);
  return { geo, crown: o.crown, crownY: centre.y, height: top_, tris: IDX.length / 3, verts: nv };
}

function sstep(a, b, x) {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}
