// A small mesh writer for the props: everything on a stretch is written into one set of growable arrays with its paints
// and animation data, then handed to the GPU as one (or a few, at 65k vertices each) BufferGeometry. Shapes are written
// through a transform stack, so a prop is described in its own metres and placed on the road by its frame.
//
// Vertex layout (matches shaders.js CEL_VERT):
//   position, normal, aLit (lit paint), aShade (shade paint), aMisc (sway weight, sway phase, lantern slot + 1,
//   emissive), aUv (lettering uv; x < 0: none, and then y is the height of the ground under the vertex, for the
//   painted contact shadow at the foot of things).

const MAXV = 65000;

class Grow {
  constructor(n, Type = Float32Array) {
    this.Type = Type;
    this.a = new Type(n);
    this.n = 0;
  }

  reserve(k) {
    if (this.n + k <= this.a.length) return;
    let m = this.a.length * 2;
    while (m < this.n + k) m *= 2;
    const b = new this.Type(m);
    b.set(this.a.subarray(0, this.n));
    this.a = b;
  }

  view() {
    return this.a.slice(0, this.n);
  }

  reset() {
    this.n = 0;
  }
}

/** Seeded random stream (mulberry32). */
export function rand(seed) {
  let a = (seed >>> 0) || 1;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Smooth 3D value noise, 0..1 (after healing / painted-valley dressing.js noise3, Patch, MIT). */
export function noise3(x, y, z, seed) {
  const h = (i, j, k) => {
    let n = Math.imul(i, 374761393) ^ Math.imul(j, 668265263) ^ Math.imul(k, 2147483647) ^ Math.imul(seed, 1274126177);
    n = Math.imul(n ^ (n >>> 13), 1274126177);
    return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
  };
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const iz = Math.floor(z);
  let fx = x - ix;
  let fy = y - iy;
  let fz = z - iz;
  fx = fx * fx * (3 - 2 * fx);
  fy = fy * fy * (3 - 2 * fy);
  fz = fz * fz * (3 - 2 * fz);
  const l = (a, b, t) => a + (b - a) * t;
  return l(
    l(l(h(ix, iy, iz), h(ix + 1, iy, iz), fx), l(h(ix, iy + 1, iz), h(ix + 1, iy + 1, iz), fx), fy),
    l(l(h(ix, iy, iz + 1), h(ix + 1, iy, iz + 1), fx), l(h(ix, iy + 1, iz + 1), h(ix + 1, iy + 1, iz + 1), fx), fy),
    fz,
  );
}

// ---------------------------------------------------------------------------------------------------------------
// 3x4 affine matrices, row-major: [a b c tx | d e f ty | g h i tz]

function ident(m) {
  m[0] = 1; m[1] = 0; m[2] = 0; m[3] = 0;
  m[4] = 0; m[5] = 1; m[6] = 0; m[7] = 0;
  m[8] = 0; m[9] = 0; m[10] = 1; m[11] = 0;
  return m;
}

// m = m * [r | t]  (r row-major 3x3)
function mulLocal(m, r0, r1, r2, r3, r4, r5, r6, r7, r8, tx, ty, tz) {
  const a = m[0], b = m[1], c = m[2], d = m[4], e = m[5], f = m[6], g = m[8], h = m[9], i = m[10];
  m[3] += a * tx + b * ty + c * tz;
  m[7] += d * tx + e * ty + f * tz;
  m[11] += g * tx + h * ty + i * tz;
  m[0] = a * r0 + b * r3 + c * r6; m[1] = a * r1 + b * r4 + c * r7; m[2] = a * r2 + b * r5 + c * r8;
  m[4] = d * r0 + e * r3 + f * r6; m[5] = d * r1 + e * r4 + f * r7; m[6] = d * r2 + e * r5 + f * r8;
  m[8] = g * r0 + h * r3 + i * r6; m[9] = g * r1 + h * r4 + i * r7; m[10] = g * r2 + h * r5 + i * r8;
}

export class Builder {
  constructor(cap = 4096) {
    this.P = new Grow(cap * 3);
    this.N = new Grow(cap * 3);
    this.L = new Grow(cap * 3);
    this.S = new Grow(cap * 3);
    this.M = new Grow(cap * 4);
    this.U = new Grow(cap * 2);
    this.I = new Grow(cap * 6, Uint16Array);
    this.batches = [];
    this.v = 0; // vertices in the current batch
    this.stack = [];
    this.m = ident(new Float64Array(12));
    this.nm = new Float64Array(9);
    this.nmDirty = true;
    this.lit = [0.5, 0.5, 0.5];
    this.shade = [0.25, 0.25, 0.3];
    this.misc = [0, 0, 0, 0];
    this.groundY = -1e4; // world height of the ground under what is being written (contact shadow)
    this.oy = 0; // the y of the mesh origin (world y = local y + oy)
    this.uv = null; // lettering uv mapper for the next shapes: (x, y) local -> [u, v], or null
    this.tint = 1;
  }

  // --------------------------------------------------------------------------------------------- state
  reset() {
    for (const g of [this.P, this.N, this.L, this.S, this.M, this.U, this.I]) g.reset();
    this.batches.length = 0;
    this.v = 0;
    this.stack.length = 0;
    ident(this.m);
    this.nmDirty = true;
    this.misc[0] = this.misc[1] = this.misc[2] = this.misc[3] = 0;
    this.groundY = -1e4;
    this.uv = null;
    this.tint = 1;
  }

  push() {
    this.stack.push(this.m.slice(), this.lit.slice(), this.shade.slice(), this.misc.slice(), this.groundY, this.tint);
    return this;
  }

  pop() {
    this.tint = this.stack.pop();
    this.groundY = this.stack.pop();
    const misc = this.stack.pop();
    const shade = this.stack.pop();
    const lit = this.stack.pop();
    const m = this.stack.pop();
    this.m.set(m);
    this.lit = lit;
    this.shade = shade;
    this.misc[0] = misc[0]; this.misc[1] = misc[1]; this.misc[2] = misc[2]; this.misc[3] = misc[3];
    this.nmDirty = true;
    return this;
  }

  /** Set the transform to a road frame (from Segment.frame), relative to the mesh origin (ox, oy, oz). */
  frame(f, ox, oy, oz, dy = 0) {
    const c = Math.cos(f.yaw);
    const s = Math.sin(f.yaw);
    const m = this.m;
    m[0] = c; m[1] = 0; m[2] = s; m[3] = f.px - ox;
    m[4] = 0; m[5] = 1; m[6] = 0; m[7] = f.py + dy - oy;
    m[8] = -s; m[9] = 0; m[10] = c; m[11] = f.pz - oz;
    this.nmDirty = true;
    return this;
  }

  at(ox, oy, oz, yaw = 0) {
    const c = Math.cos(yaw);
    const s = Math.sin(yaw);
    const m = this.m;
    m[0] = c; m[1] = 0; m[2] = s; m[3] = ox;
    m[4] = 0; m[5] = 1; m[6] = 0; m[7] = oy;
    m[8] = -s; m[9] = 0; m[10] = c; m[11] = oz;
    this.nmDirty = true;
    return this;
  }

  identity() {
    ident(this.m);
    this.nmDirty = true;
    return this;
  }

  t(x, y, z) {
    mulLocal(this.m, 1, 0, 0, 0, 1, 0, 0, 0, 1, x, y, z);
    return this;
  }

  rx(a) {
    const c = Math.cos(a);
    const s = Math.sin(a);
    mulLocal(this.m, 1, 0, 0, 0, c, -s, 0, s, c, 0, 0, 0);
    this.nmDirty = true;
    return this;
  }

  ry(a) {
    const c = Math.cos(a);
    const s = Math.sin(a);
    mulLocal(this.m, c, 0, s, 0, 1, 0, -s, 0, c, 0, 0, 0);
    this.nmDirty = true;
    return this;
  }

  rz(a) {
    const c = Math.cos(a);
    const s = Math.sin(a);
    mulLocal(this.m, c, -s, 0, s, c, 0, 0, 0, 1, 0, 0, 0);
    this.nmDirty = true;
    return this;
  }

  s(x, y = x, z = x) {
    mulLocal(this.m, x, 0, 0, 0, y, 0, 0, 0, z, 0, 0, 0);
    this.nmDirty = true;
    return this;
  }

  /** Paint for what follows: lit and shade (linear). Shade defaults to healing's rule of thumb. */
  paint(lit, shade) {
    this.lit = lit;
    this.shade = shade || shadeOf(lit);
    return this;
  }

  /** Paint from a [lit, shade] pair (paint.js). */
  use(p) {
    this.lit = p[0];
    this.shade = p[1] || shadeOf(p[0]);
    return this;
  }

  /** World position of a local point under the current transform (into out[0..2], mesh-local). */
  apply(x, y, z, out) {
    const m = this.m;
    out[0] = m[0] * x + m[1] * y + m[2] * z + m[3];
    out[1] = m[4] * x + m[5] * y + m[6] * z + m[7];
    out[2] = m[8] * x + m[9] * y + m[10] * z + m[11];
    return out;
  }

  _normalMatrix() {
    if (!this.nmDirty) return this.nm;
    const m = this.m;
    const a = m[0], b = m[1], c = m[2], d = m[4], e = m[5], f = m[6], g = m[8], h = m[9], i = m[10];
    // inverse transpose = cofactor matrix / det (the det's sign matters, its size does not: we normalise)
    const A = e * i - f * h, B = -(d * i - f * g), C = d * h - e * g;
    const D = -(b * i - c * h), E = a * i - c * g, F = -(a * h - b * g);
    const G = b * f - c * e, H = -(a * f - c * d), I = a * e - b * d;
    const det = a * A + b * B + c * C;
    const k = det < 0 ? -1 : 1;
    const nm = this.nm;
    nm[0] = A * k; nm[1] = B * k; nm[2] = C * k;
    nm[3] = D * k; nm[4] = E * k; nm[5] = F * k;
    nm[6] = G * k; nm[7] = H * k; nm[8] = I * k;
    this.nmDirty = false;
    return nm;
  }

  // --------------------------------------------------------------------------------------------- writing
  /** Make room for nv vertices in the current batch (starts a new batch past 65k). Returns the base index. */
  begin(nv) {
    if (this.v + nv > MAXV) this._flush();
    this.P.reserve(nv * 3);
    this.N.reserve(nv * 3);
    this.L.reserve(nv * 3);
    this.S.reserve(nv * 3);
    this.M.reserve(nv * 4);
    this.U.reserve(nv * 2);
    return this.v;
  }

  /** One vertex in local coordinates. lit/shade override the current paint when given. */
  vert(x, y, z, nx, ny, nz, lit, shade, sway) {
    const m = this.m;
    const P = this.P;
    const N = this.N;
    const wx = m[0] * x + m[1] * y + m[2] * z + m[3];
    const wy = m[4] * x + m[5] * y + m[6] * z + m[7];
    const wz = m[8] * x + m[9] * y + m[10] * z + m[11];
    let p = P.n;
    P.a[p] = wx; P.a[p + 1] = wy; P.a[p + 2] = wz;
    P.n = p + 3;
    const q = this._normalMatrix();
    let ax = q[0] * nx + q[1] * ny + q[2] * nz;
    let ay = q[3] * nx + q[4] * ny + q[5] * nz;
    let az = q[6] * nx + q[7] * ny + q[8] * nz;
    const l = Math.hypot(ax, ay, az) || 1;
    p = N.n;
    N.a[p] = ax / l; N.a[p + 1] = ay / l; N.a[p + 2] = az / l;
    N.n = p + 3;
    const L = lit || this.lit;
    const S = shade || this.shade;
    const t = this.tint;
    p = this.L.n;
    this.L.a[p] = L[0] * t; this.L.a[p + 1] = L[1] * t; this.L.a[p + 2] = L[2] * t;
    this.L.n = p + 3;
    this.S.a[p] = S[0] * t; this.S.a[p + 1] = S[1] * t; this.S.a[p + 2] = S[2] * t;
    this.S.n = p + 3;
    p = this.M.n;
    const mi = this.misc;
    this.M.a[p] = sway === undefined ? mi[0] : sway;
    this.M.a[p + 1] = mi[1];
    this.M.a[p + 2] = mi[2];
    this.M.a[p + 3] = mi[3];
    this.M.n = p + 4;
    p = this.U.n;
    if (this.uv) {
      const uv = this.uv(x, y, z);
      this.U.a[p] = uv[0];
      this.U.a[p + 1] = uv[1];
    } else {
      this.U.a[p] = -1;
      this.U.a[p + 1] = this.groundY;
    }
    this.U.n = p + 2;
    return this.v++;
  }

  tri(a, b, c) {
    const I = this.I;
    I.reserve(3);
    I.a[I.n++] = a;
    I.a[I.n++] = b;
    I.a[I.n++] = c;
  }

  quadIdx(a, b, c, d) {
    // a-b-c-d counter-clockwise seen from the front
    this.tri(a, b, c);
    this.tri(a, c, d);
  }

  _flush() {
    if (this.v === 0) return;
    this.batches.push({
      position: this.P.view(),
      normal: this.N.view(),
      aLit: this.L.view(),
      aShade: this.S.view(),
      aMisc: this.M.view(),
      aUv: this.U.view(),
      index: this.I.view(),
    });
    for (const g of [this.P, this.N, this.L, this.S, this.M, this.U, this.I]) g.reset();
    this.v = 0;
  }

  /** All batches written so far (closes the current one). */
  finish() {
    this._flush();
    const out = this.batches.slice();
    this.batches.length = 0;
    return out;
  }

  get vertexCount() {
    let n = this.v;
    for (const b of this.batches) n += b.position.length / 3;
    return n;
  }

  // --------------------------------------------------------------------------------------------- shapes
  /**
   * A box standing on y = 0 (centred in x and z). opts.top / opts.bottom / opts.front... paint a face differently:
   * faces: px nx py ny pz nz (pz is the face toward +Z: toward the approaching runner when on the road).
   */
  box(w, h, d, opts = null) {
    const x = w / 2;
    const z = d / 2;
    const y0 = opts && opts.cy ? -h / 2 : 0;
    const y1 = y0 + h;
    const F = [
      // normal, 4 corners (ccw from outside)
      ['px', 1, 0, 0, [x, y0, z], [x, y0, -z], [x, y1, -z], [x, y1, z]],
      ['nx', -1, 0, 0, [-x, y0, -z], [-x, y0, z], [-x, y1, z], [-x, y1, -z]],
      ['py', 0, 1, 0, [-x, y1, z], [x, y1, z], [x, y1, -z], [-x, y1, -z]],
      ['ny', 0, -1, 0, [-x, y0, -z], [x, y0, -z], [x, y0, z], [-x, y0, z]],
      ['pz', 0, 0, 1, [-x, y0, z], [x, y0, z], [x, y1, z], [-x, y1, z]],
      ['nz', 0, 0, -1, [x, y0, -z], [-x, y0, -z], [-x, y1, -z], [x, y1, -z]],
    ];
    this.begin(24);
    for (const [k, nx, ny, nz, a, b, c, dd] of F) {
      if (opts && opts.skip && opts.skip.includes(k)) continue;
      const p = opts && opts[k] ? opts[k] : null;
      const lit = p ? p[0] : null;
      const sh = p ? p[1] || shadeOf(p[0]) : null;
      const i0 = this.vert(a[0], a[1], a[2], nx, ny, nz, lit, sh);
      this.vert(b[0], b[1], b[2], nx, ny, nz, lit, sh);
      this.vert(c[0], c[1], c[2], nx, ny, nz, lit, sh);
      this.vert(dd[0], dd[1], dd[2], nx, ny, nz, lit, sh);
      this.quadIdx(i0, i0 + 1, i0 + 2, i0 + 3);
    }
    return this;
  }

  /**
   * A surface of revolution round +Y. profile: [[r, y], ...] bottom to top (r may be 0 at the ends). Smooth
   * normals from the profile. opts.paints: per profile point paint ([lit, shade] or null), opts.seg, opts.flat
   * (faceted round: a cut stone), opts.phase (start angle).
   */
  lathe(profile, seg = 12, opts = null) {
    const n = profile.length;
    const paints = opts && opts.paints;
    const phase = (opts && opts.phase) || 0;
    const flat = opts && opts.flat;
    // profile normals (in the r-y plane)
    const nr = new Float64Array(n);
    const ny = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      const a = profile[Math.max(0, i - 1)];
      const b = profile[Math.min(n - 1, i + 1)];
      let tr = b[0] - a[0];
      let ty = b[1] - a[1];
      const l = Math.hypot(tr, ty) || 1;
      tr /= l;
      ty /= l;
      nr[i] = ty;
      ny[i] = -tr;
    }
    if (flat) {
      // faceted: each quad of the ring gets its own normal
      this.begin(seg * (n - 1) * 4);
      for (let j = 0; j < seg; j++) {
        const a0 = phase + (j / seg) * Math.PI * 2;
        const a1 = phase + ((j + 1) / seg) * Math.PI * 2;
        const am = (a0 + a1) / 2;
        for (let i = 0; i < n - 1; i++) {
          const p0 = profile[i];
          const p1 = profile[i + 1];
          const pp = paints && paints[i] ? paints[i] : null;
          const lit = pp ? pp[0] : null;
          const sh = pp ? pp[1] || shadeOf(pp[0]) : null;
          let tr = p1[0] - p0[0];
          let ty = p1[1] - p0[1];
          const l = Math.hypot(tr, ty) || 1;
          const fnr = ty / l;
          const fny = -tr / l;
          const cx = Math.cos(am) * fnr;
          const cz = Math.sin(am) * fnr;
          const v0 = this.vert(Math.cos(a0) * p0[0], p0[1], Math.sin(a0) * p0[0], cx, fny, cz, lit, sh);
          this.vert(Math.cos(a1) * p0[0], p0[1], Math.sin(a1) * p0[0], cx, fny, cz, lit, sh);
          this.vert(Math.cos(a1) * p1[0], p1[1], Math.sin(a1) * p1[0], cx, fny, cz, lit, sh);
          this.vert(Math.cos(a0) * p1[0], p1[1], Math.sin(a0) * p1[0], cx, fny, cz, lit, sh);
          this.quadIdx(v0, v0 + 3, v0 + 2, v0 + 1);
        }
      }
      return this;
    }
    const base = this.begin((seg + 1) * n);
    for (let j = 0; j <= seg; j++) {
      const a = phase + (j / seg) * Math.PI * 2;
      const c = Math.cos(a);
      const s = Math.sin(a);
      for (let i = 0; i < n; i++) {
        const p = profile[i];
        const pp = paints && paints[i] ? paints[i] : null;
        this.vert(c * p[0], p[1], s * p[0], c * nr[i], ny[i], s * nr[i], pp ? pp[0] : null, pp ? pp[1] || shadeOf(pp[0]) : null);
      }
    }
    for (let j = 0; j < seg; j++)
      for (let i = 0; i < n - 1; i++) {
        const a = base + j * n + i;
        const b = base + (j + 1) * n + i;
        this.quadIdx(a, a + 1, b + 1, b);
      }
    return this;
  }

  /** A cylinder (or cone frustum) along +Y from 0 to h. opts.caps: paint for the end faces ([lit, shade]); opts.seg. */
  cyl(r0, r1, h, seg = 10, opts = null) {
    this.lathe([[r0, 0], [r1, h]], seg, opts && opts.flat ? { flat: true, phase: opts.phase } : opts && opts.phase ? { phase: opts.phase } : null);
    // smooth sides: the two-point profile above gives the side normal from the taper
    const capPaint = opts && opts.caps;
    const lit = capPaint ? capPaint[0] : null;
    const sh = capPaint ? capPaint[1] || shadeOf(capPaint[0]) : null;
    const phase = (opts && opts.phase) || 0;
    if (!opts || opts.top !== false) this._disc(r1, h, seg, 1, lit, sh, phase, opts && opts.ring);
    if (!opts || opts.bottom !== false) this._disc(r0, 0, seg, -1, lit, sh, phase, null);
    return this;
  }

  _disc(r, y, seg, dir, lit, sh, phase, ring) {
    if (r <= 0) return;
    const base = this.begin(seg + 2 + (ring ? seg + 1 : 0));
    const c0 = this.vert(0, y, 0, 0, dir, 0, lit, sh);
    for (let j = 0; j <= seg; j++) {
      const a = phase + (j / seg) * Math.PI * 2;
      this.vert(Math.cos(a) * r, y, Math.sin(a) * r, 0, dir, 0, lit, sh);
    }
    for (let j = 0; j < seg; j++) {
      if (dir > 0) this.tri(c0, c0 + 2 + j, c0 + 1 + j);
      else this.tri(c0, c0 + 1 + j, c0 + 2 + j);
    }
    void base;
  }

  /** Flat disc facing +Y at y (a cap, a lid, a flower). */
  disc(r, y = 0, seg = 10, lit = null, sh = null) {
    this._disc(r, y, seg, 1, lit, sh, 0, null);
    return this;
  }

  /** An ellipsoid (sphere scaled by rx, ry, rz) centred at the origin. */
  ellipsoid(rx, ry, rz, seg = 12, rings = 8, opts = null) {
    const prof = [];
    for (let i = 0; i <= rings; i++) {
      const a = -Math.PI / 2 + (i / rings) * Math.PI;
      prof.push([Math.cos(a), Math.sin(a)]);
    }
    this.push().s(rx, ry, rz);
    this.lathe(prof, seg, opts);
    this.pop();
    return this;
  }

  /**
   * A tube along a polyline of points [[x,y,z], ...] with radius r (number, or array per point). Parallel-transport
   * frames, so it does not twist. opts.seg, opts.caps (close the ends), opts.sway (per-point sway weight array).
   */
  tube(pts, r, seg = 6, opts = null) {
    const n = pts.length;
    if (n < 2) return this;
    const R = (i) => (typeof r === 'number' ? r : r[i]);
    const sway = opts && opts.sway;
    // tangents
    const T = [];
    for (let i = 0; i < n; i++) {
      const a = pts[Math.max(0, i - 1)];
      const b = pts[Math.min(n - 1, i + 1)];
      let tx = b[0] - a[0];
      let ty = b[1] - a[1];
      let tz = b[2] - a[2];
      const l = Math.hypot(tx, ty, tz) || 1;
      T.push([tx / l, ty / l, tz / l]);
    }
    // first normal: any perpendicular
    let ux = 0, uy = 1, uz = 0;
    if (Math.abs(T[0][1]) > 0.9) {
      ux = 1;
      uy = 0;
    }
    let nx = uy * T[0][2] - uz * T[0][1];
    let ny = uz * T[0][0] - ux * T[0][2];
    let nz = ux * T[0][1] - uy * T[0][0];
    let l = Math.hypot(nx, ny, nz) || 1;
    nx /= l; ny /= l; nz /= l;
    const base = this.begin(n * (seg + 1) + (opts && opts.caps ? 2 * (seg + 2) : 0));
    for (let i = 0; i < n; i++) {
      const t = T[i];
      if (i > 0) {
        // transport the normal: remove its component along the new tangent
        const d = nx * t[0] + ny * t[1] + nz * t[2];
        nx -= d * t[0]; ny -= d * t[1]; nz -= d * t[2];
        l = Math.hypot(nx, ny, nz) || 1;
        nx /= l; ny /= l; nz /= l;
      }
      const bx = t[1] * nz - t[2] * ny;
      const by = t[2] * nx - t[0] * nz;
      const bz = t[0] * ny - t[1] * nx;
      const p = pts[i];
      const rr = R(i);
      const sw = sway ? sway[i] : undefined;
      for (let j = 0; j <= seg; j++) {
        const a = (j / seg) * Math.PI * 2;
        const c = Math.cos(a);
        const s = Math.sin(a);
        const ox = nx * c + bx * s;
        const oy = ny * c + by * s;
        const oz = nz * c + bz * s;
        this.vert(p[0] + ox * rr, p[1] + oy * rr, p[2] + oz * rr, ox, oy, oz, null, null, sw);
      }
    }
    for (let i = 0; i < n - 1; i++)
      for (let j = 0; j < seg; j++) {
        const a = base + i * (seg + 1) + j;
        const b = a + seg + 1;
        this.quadIdx(a, b, b + 1, a + 1);
      }
    return this;
  }

  /**
   * A vertical sheet of cloth hanging from its top edge at y = 0 down to -h, w wide (centred), in the XY plane,
   * cols x rows quads. The sway weight grows toward the free (bottom) edge. opts.shape(u, v) -> false to cut a
   * cell out (shirts, torn nets); opts.bow: sideways belly of the cloth; opts.lit / opts.shade per cell.
   */
  sheet(w, h, cols = 4, rows = 4, opts = null) {
    const base = this.begin((cols + 1) * (rows + 1));
    const bow = (opts && opts.bow) || 0;
    const swayK = opts && opts.sway !== undefined ? opts.sway : 1;
    for (let j = 0; j <= rows; j++) {
      const v = j / rows;
      for (let i = 0; i <= cols; i++) {
        const u = i / cols;
        const x = (u - 0.5) * w;
        const y = -v * h;
        const z = Math.sin(u * Math.PI) * bow * (0.4 + 0.6 * v);
        this.vert(x, y, z, 0, 0, 1, null, null, swayK * Math.pow(v, 1.3));
      }
    }
    const shape = opts && opts.shape;
    for (let j = 0; j < rows; j++)
      for (let i = 0; i < cols; i++) {
        if (shape && !shape((i + 0.5) / cols, (j + 0.5) / rows)) continue;
        const a = base + j * (cols + 1) + i;
        const c = a + cols + 1;
        this.quadIdx(a, c, c + 1, a + 1);
      }
    return this;
  }

  /** A leaf card: a pointed oval in the local XZ plane, length along +Z, bent down at the tip; two-sided in the shader. */
  leaf(len, wid, bend = 0.25, sway = undefined) {
    const base = this.begin(6);
    const zs = [0, 0.3, 0.65, 1];
    const ws = [0, 1, 0.8, 0];
    // spine and two edges
    const ids = [];
    for (let k = 0; k < 4; k++) {
      const z = zs[k] * len;
      const y = -bend * zs[k] * zs[k] * len;
      if (ws[k] === 0) ids.push([this.vert(0, y, z, 0, 1, 0, null, null, sway)]);
      else {
        const a = this.vert(-ws[k] * wid * 0.5, y + 0.01, z, -0.25, 1, 0, null, null, sway);
        const b = this.vert(ws[k] * wid * 0.5, y + 0.01, z, 0.25, 1, 0, null, null, sway);
        ids.push([a, b]);
      }
    }
    // 0 (tip of stalk) - 1(a,b) - 2(a,b) - 3 (tip)
    this.tri(ids[0][0], ids[1][1], ids[1][0]);
    this.quadIdx(ids[1][0], ids[1][1], ids[2][1], ids[2][0]);
    this.tri(ids[2][0], ids[2][1], ids[3][0]);
    void base;
    return this;
  }

  /**
   * A lumpy rounded mass (stone, boulder, bush, hay): an icosphere of the given subdivision displaced by noise,
   * with optional planar cuts (a stone's broken faces) and a flat-ish bottom. Smooth normals.
   * shape: { r, squash, lump, lumpF, cuts: [[nx,ny,nz,d]...], floor, seed, detail }
   */
  blob(shape) {
    const g = icosphere(shape.detail ?? 2);
    const pos = g.pos;
    const nv = pos.length / 3;
    const out = new Float64Array(nv * 3);
    const seed = shape.seed | 0;
    const lump = shape.lump ?? 0.25;
    const f1 = shape.lumpF ?? 1.4;
    const sq = shape.squash ?? 1;
    const cuts = shape.cuts || [];
    const floor = shape.floor ?? -1;
    for (let i = 0; i < nv; i++) {
      const x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2];
      const r = 1 - lump * 0.5 + lump * noise3(x * f1 + 9, y * f1, z * f1, seed) + lump * 0.3 * (noise3(x * f1 * 2.9, y * f1 * 2.9 + 3, z * f1 * 2.9, seed + 7) - 0.5);
      let px = x * r;
      let py = y * r * sq;
      let pz = z * r;
      for (const c of cuts) {
        const over = px * c[0] + py * c[1] + pz * c[2] - c[3];
        if (over > 0) {
          px -= c[0] * over;
          py -= c[1] * over;
          pz -= c[2] * over;
        }
      }
      if (py < floor) py = floor + (py - floor) * 0.15;
      out[i * 3] = px * shape.r;
      out[i * 3 + 1] = py * shape.r;
      out[i * 3 + 2] = pz * shape.r;
    }
    const nrm = smoothNormals(out, g.idx);
    const paintFn = shape.paintFn || null;
    const base = this.begin(nv);
    for (let i = 0; i < nv; i++) {
      const x = out[i * 3], y = out[i * 3 + 1], z = out[i * 3 + 2];
      const nx = nrm[i * 3], ny = nrm[i * 3 + 1], nz = nrm[i * 3 + 2];
      if (paintFn) {
        const pp = paintFn(x, y, z, nx, ny, nz);
        this.vert(x, y, z, nx, ny, nz, pp[0], pp[1], pp[2]);
      } else this.vert(x, y, z, nx, ny, nz);
    }
    const idx = g.idx;
    for (let k = 0; k < idx.length; k += 3) this.tri(base + idx[k], base + idx[k + 1], base + idx[k + 2]);
    return this;
  }

  /** A torus round +Y (rope coils, hoops, wheel rims). */
  torus(R, r, seg = 16, tseg = 6, arc = Math.PI * 2) {
    const base = this.begin((seg + 1) * (tseg + 1));
    for (let j = 0; j <= seg; j++) {
      const a = (j / seg) * arc;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      for (let i = 0; i <= tseg; i++) {
        const b = (i / tseg) * Math.PI * 2;
        const cb = Math.cos(b);
        const sb = Math.sin(b);
        this.vert((R + r * cb) * ca, r * sb, (R + r * cb) * sa, cb * ca, sb, cb * sa);
      }
    }
    for (let j = 0; j < seg; j++)
      for (let i = 0; i < tseg; i++) {
        const a = base + j * (tseg + 1) + i;
        const b = a + tseg + 1;
        this.quadIdx(a, a + 1, b + 1, b);
      }
    return this;
  }

  /** A quad from four local points (ccw seen from the front), with one normal. */
  quad(a, b, c, d, n, lit = null, sh = null) {
    this.begin(4);
    const i0 = this.vert(a[0], a[1], a[2], n[0], n[1], n[2], lit, sh);
    this.vert(b[0], b[1], b[2], n[0], n[1], n[2], lit, sh);
    this.vert(c[0], c[1], c[2], n[0], n[1], n[2], lit, sh);
    this.vert(d[0], d[1], d[2], n[0], n[1], n[2], lit, sh);
    this.quadIdx(i0, i0 + 1, i0 + 2, i0 + 3);
    return this;
  }

  /**
   * A prism from a 2D outline (in the local XY plane, ccw), extruded along Z by depth (centred). Flat-shaded sides,
   * flat caps (triangle fan: keep outlines convex or star-shaped round their first point). For boards, arrows.
   */
  prism(outline, depth, opts = null) {
    const n = outline.length;
    const z0 = -depth / 2;
    const z1 = depth / 2;
    const front = opts && opts.front;
    const capLit = front ? front[0] : null;
    const capSh = front ? front[1] || shadeOf(front[0]) : null;
    // front (+Z) and back caps
    this.begin(n * 2 + n * 4);
    const saveUv = this.uv;
    const f0 = this.v;
    for (let i = 0; i < n; i++) this.vert(outline[i][0], outline[i][1], z1, 0, 0, 1, capLit, capSh);
    for (let i = 1; i < n - 1; i++) this.tri(f0, f0 + i, f0 + i + 1);
    this.uv = (opts && opts.backUv) || null;
    const b0 = this.v;
    for (let i = 0; i < n; i++) this.vert(outline[i][0], outline[i][1], z0, 0, 0, -1, capLit, capSh);
    for (let i = 1; i < n - 1; i++) this.tri(b0, b0 + i + 1, b0 + i);
    this.uv = null;
    for (let i = 0; i < n; i++) {
      const a = outline[i];
      const b = outline[(i + 1) % n];
      let ex = b[1] - a[1];
      let ey = -(b[0] - a[0]);
      const l = Math.hypot(ex, ey) || 1;
      ex /= l;
      ey /= l;
      const s0 = this.vert(a[0], a[1], z1, ex, ey, 0);
      this.vert(b[0], b[1], z1, ex, ey, 0);
      this.vert(b[0], b[1], z0, ex, ey, 0);
      this.vert(a[0], a[1], z0, ex, ey, 0);
      this.quadIdx(s0, s0 + 3, s0 + 2, s0 + 1);
    }
    this.uv = saveUv;
    return this;
  }
}

/** healing's measured shade rule of thumb (glsl.js shadeOf). */
export function shadeOf(c) {
  return [c[0] * 0.55, c[1] * 0.5, c[2] * 0.7];
}

// ---------------------------------------------------------------------------------------------------------------
// icosphere with shared vertices (indexed), cached per detail level

const ICO = new Map();
export function icosphere(detail) {
  if (ICO.has(detail)) return ICO.get(detail);
  const t = (1 + Math.sqrt(5)) / 2;
  let verts = [
    [-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0],
    [0, -1, t], [0, 1, t], [0, -1, -t], [0, 1, -t],
    [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1],
  ].map((v) => {
    const l = Math.hypot(v[0], v[1], v[2]);
    return [v[0] / l, v[1] / l, v[2] / l];
  });
  let faces = [
    [0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11],
    [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8],
    [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9],
    [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1],
  ];
  for (let d = 0; d < detail; d++) {
    const cache = new Map();
    const mid = (a, b) => {
      const k = a < b ? a * 100000 + b : b * 100000 + a;
      if (cache.has(k)) return cache.get(k);
      const p = verts[a];
      const q = verts[b];
      const m = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2, (p[2] + q[2]) / 2];
      const l = Math.hypot(m[0], m[1], m[2]);
      verts.push([m[0] / l, m[1] / l, m[2] / l]);
      cache.set(k, verts.length - 1);
      return verts.length - 1;
    };
    const nf = [];
    for (const [a, b, c] of faces) {
      const ab = mid(a, b);
      const bc = mid(b, c);
      const ca = mid(c, a);
      nf.push([a, ab, ca], [b, bc, ab], [c, ca, bc], [ab, bc, ca]);
    }
    faces = nf;
  }
  const pos = new Float64Array(verts.length * 3);
  verts.forEach((v, i) => pos.set(v, i * 3));
  const idx = new Uint32Array(faces.length * 3);
  faces.forEach((f, i) => idx.set(f, i * 3));
  const g = { pos, idx };
  ICO.set(detail, g);
  return g;
}

export function smoothNormals(pos, idx) {
  const n = new Float64Array(pos.length);
  for (let k = 0; k < idx.length; k += 3) {
    const a = idx[k] * 3, b = idx[k + 1] * 3, c = idx[k + 2] * 3;
    const ux = pos[b] - pos[a], uy = pos[b + 1] - pos[a + 1], uz = pos[b + 2] - pos[a + 2];
    const vx = pos[c] - pos[a], vy = pos[c + 1] - pos[a + 1], vz = pos[c + 2] - pos[a + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    for (const i of [a, b, c]) {
      n[i] += nx;
      n[i + 1] += ny;
      n[i + 2] += nz;
    }
  }
  for (let i = 0; i < n.length; i += 3) {
    const l = Math.hypot(n[i], n[i + 1], n[i + 2]) || 1;
    n[i] /= l;
    n[i + 1] /= l;
    n[i + 2] /= l;
  }
  return n;
}

/** Turn finished batches into BufferGeometries. */
export function toGeometries(THREE, batches) {
  return batches.map((b) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(b.position, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(b.normal, 3));
    g.setAttribute('aLit', new THREE.BufferAttribute(b.aLit, 3));
    g.setAttribute('aShade', new THREE.BufferAttribute(b.aShade, 3));
    g.setAttribute('aMisc', new THREE.BufferAttribute(b.aMisc, 4));
    g.setAttribute('aUv', new THREE.BufferAttribute(b.aUv, 2));
    g.setIndex(new THREE.BufferAttribute(b.index, 1));
    g.computeBoundingSphere();
    return g;
  });
}
