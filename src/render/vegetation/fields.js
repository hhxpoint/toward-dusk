// Fields: the patchwork the wheat grows in (and the hedgerows that bound some of it). A pure function of the world
// position and seed, shared by the ground (crop mask), the crops and the hedges so they always agree.

import { hash2 } from './paint.js';

const FW = 44; // field width (x)
const FH = 34; // field depth (z), shifted per column

/**
 * out = { crop (0..1: wheat standing here), kind (0 wheat, 1 stubble, 2 grass), edge (m to the field's edge),
 *   cx, cz (field id), ex, ez (m to the nearest x / z edge) }
 */
export function fieldAt(x, z, seed, out) {
  const cx = Math.floor(x / FW);
  const oz = hash2(cx, 7, seed + 31) * FH;
  const cz = Math.floor((z + oz) / FH);
  const lx = x - cx * FW;
  const lz = z + oz - cz * FH;
  const ex = Math.min(lx, FW - lx);
  const ez = Math.min(lz, FH - lz);
  const h = hash2(cx, cz, seed + 57);
  const kind = h < 0.68 ? 0 : h < 0.84 ? 1 : 2;
  const edge = Math.min(ex, ez);
  out.cx = cx;
  out.cz = cz;
  out.ex = ex;
  out.ez = ez;
  out.edge = edge;
  out.kind = kind;
  out.crop = kind === 0 ? sstep(1.4, 2.6, edge) : kind === 1 ? 0.35 * sstep(1.4, 2.6, edge) : 0;
  return out;
}

/** Field boundaries that carry a hedge: a few of the edges, chosen per edge. */
export function hedgeOnEdge(cx, cz, side, seed) {
  // side 0: the west edge of field (cx, cz), 1: its north edge
  return hash2(cx * 2 + side, cz, seed + 91) < 0.42;
}

export const FIELD = { W: FW, H: FH };

function sstep(a, b, x) {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}
