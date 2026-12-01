// Geometry for the roadside: one growable vertex store per stretch, written through a small matrix stack, so a whole
// village street (walls, roofs, windows, fences, sheep, sails...) becomes one mesh and one draw.
//
// Every vertex carries what the roadside paint (paint.js) needs to paint it as a painter would:
//   position, normal (world)
//   aPaint  rgb paint (linear, 0..1) + a = half the length of the wall it belongs to / 25.5 (0: not a wall)
//   aInfo   kind + seed (kind is the integer part, seed the fraction), up (0 at the foot of a wall / the eaves of a
//           roof .. 1 at the eaves / the ridge), run (metres along the face from its middle), v (metres up the face)
//   aMove   spin (rad/s), wobble amplitude (rad), wobble rate (rad/s), axis heading (rad; the axis is horizontal)
//   aPivot  pivot (world xyz) the moving part turns about, and a phase
//   aGround height of the ground under the thing (its foot darkens into the grass there)

export const K = {
  PLAIN: 0,
  WALL: 1,
  ROOF: 2,
  GLASS: 3,
  WOOD: 4,
  STONE: 5,
  STRAW: 6,
  LEAF: 7,
  WOOL: 8,
  FLOWER: 9,
  SLATE: 10,
  GLOW: 11,
  POND: 12,
  CLOTH: 13,
  DRYSTONE: 14,
  METAL: 15,
};

const MAXV = 65000; // Uint16 indices everywhere (WebGL1 without OES_element_index_uint)

// ---------------------------------------------------------------------------------------------- unit icospheres
function icosphere(detail) {
  const t = (1 + Math.sqrt(5)) / 2;
  let v = [
    [-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0], [0, -1, t], [0, 1, t], [0, -1, -t], [0, 1, -t], [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1],
  ].map((p) => norm3(p));
  let f = [
    [0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11], [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8],
    [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9], [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1],
  ];
  for (let d = 0; d < detail; d++) {
    const cache = new Map();
    const mid = (a, b) => {
      const k = a < b ? a * 9973 + b : b * 9973 + a;
      let i = cache.get(k);
      if (i === undefined) {
        i = v.length;
        v.push(norm3([(v[a][0] + v[b][0]) / 2, (v[a][1] + v[b][1]) / 2, (v[a][2] + v[b][2]) / 2]));
        cache.set(k, i);
      }
      return i;
    };
    const nf = [];
    for (const [a, b, c] of f) {
      const ab = mid(a, b);
      const bc = mid(b, c);
      const ca = mid(c, a);
      nf.push([a, ab, ca], [b, bc, ab], [c, ca, bc], [ab, bc, ca]);
    }
    f = nf;
  }
  return { v, f };
}
function norm3(p) {
  const l = Math.hypot(p[0], p[1], p[2]) || 1;
  return [p[0] / l, p[1] / l, p[2] / l];
}
const ICO = [icosphere(0), icosphere(1)];

// ---------------------------------------------------------------------------------------------- the builder
export class Builder {
  constructor(cap = 4096) {
    this.parts = []; // finished vertex stores when one fills up
    this._alloc(cap, cap * 2);
    // current transform: L (3x3, row-major) and t; NL = cofactor of L (normals)
    this.L = [1, 0, 0, 0, 1, 0, 0, 0, 1];
    this.t = [0, 0, 0];
    this.NL = [1, 0, 0, 0, 1, 0, 0, 0, 1];
    this.stack = [];
    // current paint state
    this.col = [1, 1, 1];
    this.kind = 0;
    this.seed = 0;
    this.len = 0;
    this.gy = -1e4;
    this.mv = [0, 0, 0, 0];
    this.pv = [0, 0, 0, 0];
    this.tris = 0;
  }

  _alloc(vcap, icap) {
    this.n = 0;
    this.ni = 0;
    this.vcap = vcap;
    this.icap = icap;
    this.pos = new Float32Array(vcap * 3);
    this.nor = new Float32Array(vcap * 3);
    this.pnt = new Uint8Array(vcap * 4);
    this.inf = new Float32Array(vcap * 4);
    this.mov = new Float32Array(vcap * 4);
    this.piv = new Float32Array(vcap * 4);
    this.gnd = new Float32Array(vcap);
    this.idx = new Uint16Array(icap);
  }

  _growV(need) {
    let cap = this.vcap;
    while (cap < need) cap *= 2;
    cap = Math.min(cap, MAXV + 8);
    const grow = (a, k) => {
      const b = new a.constructor(cap * k);
      b.set(a.subarray(0, this.n * k));
      return b;
    };
    this.pos = grow(this.pos, 3);
    this.nor = grow(this.nor, 3);
    this.pnt = grow(this.pnt, 4);
    this.inf = grow(this.inf, 4);
    this.mov = grow(this.mov, 4);
    this.piv = grow(this.piv, 4);
    this.gnd = grow(this.gnd, 1);
    this.vcap = cap;
  }

  _growI(need) {
    let cap = this.icap;
    while (cap < need) cap *= 2;
    const b = new Uint16Array(cap);
    b.set(this.idx.subarray(0, this.ni));
    this.idx = b;
    this.icap = cap;
  }

  /** Make room for a primitive of nv vertices / ni indices; starts a new store when this one is full. */
  room(nv, ni) {
    if (this.n + nv > MAXV) {
      this.parts.push(this._take());
      this._alloc(4096, 8192);
    }
    if (this.n + nv > this.vcap) this._growV(this.n + nv);
    if (this.ni + ni > this.icap) this._growI(this.ni + ni);
  }

  _take() {
    return {
      n: this.n,
      ni: this.ni,
      pos: this.pos.subarray(0, this.n * 3),
      nor: this.nor.subarray(0, this.n * 3),
      pnt: this.pnt.subarray(0, this.n * 4),
      inf: this.inf.subarray(0, this.n * 4),
      mov: this.mov.subarray(0, this.n * 4),
      piv: this.piv.subarray(0, this.n * 4),
      gnd: this.gnd.subarray(0, this.n),
      idx: this.idx.subarray(0, this.ni),
    };
  }

  /** All the stores written so far (call once, at the end). */
  finish() {
    if (this.n) this.parts.push(this._take());
    return this.parts;
  }

  get empty() {
    return this.n === 0 && this.parts.length === 0;
  }

  // ------------------------------------------------------------------ transforms
  push() {
    this.stack.push([this.L.slice(), this.t.slice(), this.NL.slice()]);
    return this;
  }

  pop() {
    const s = this.stack.pop();
    this.L = s[0];
    this.t = s[1];
    this.NL = s[2];
    return this;
  }

  identity() {
    this.L = [1, 0, 0, 0, 1, 0, 0, 0, 1];
    this.t = [0, 0, 0];
    this.NL = [1, 0, 0, 0, 1, 0, 0, 0, 1];
    return this;
  }

  /** Put the origin at a world point, local +z pointing along heading `yaw` (atan2(dirX, dirZ)). */
  place(x, y, z, yaw = 0) {
    this.identity();
    this.translate(x, y, z);
    if (yaw) this.rotY(yaw);
    return this;
  }

  translate(x, y, z) {
    const L = this.L;
    this.t[0] += L[0] * x + L[1] * y + L[2] * z;
    this.t[1] += L[3] * x + L[4] * y + L[5] * z;
    this.t[2] += L[6] * x + L[7] * y + L[8] * z;
    return this;
  }

  _mul(R) {
    const L = this.L;
    const o = new Array(9);
    for (let r = 0; r < 3; r++)
      for (let c = 0; c < 3; c++) o[r * 3 + c] = L[r * 3] * R[c] + L[r * 3 + 1] * R[3 + c] + L[r * 3 + 2] * R[6 + c];
    this.L = o;
    this._normals();
    return this;
  }

  /** Turn about local y: +x toward -z for a positive angle (three.js convention). */
  rotY(a) {
    const c = Math.cos(a);
    const s = Math.sin(a);
    return this._mul([c, 0, s, 0, 1, 0, -s, 0, c]);
  }

  rotX(a) {
    const c = Math.cos(a);
    const s = Math.sin(a);
    return this._mul([1, 0, 0, 0, c, -s, 0, s, c]);
  }

  rotZ(a) {
    const c = Math.cos(a);
    const s = Math.sin(a);
    return this._mul([c, -s, 0, s, c, 0, 0, 0, 1]);
  }

  scale(x, y = x, z = x) {
    return this._mul([x, 0, 0, 0, y, 0, 0, 0, z]);
  }

  _normals() {
    const m = this.L;
    // cofactor matrix = det * inverse-transpose: transforms normals (renormalised per vertex)
    this.NL = [
      m[4] * m[8] - m[5] * m[7], m[5] * m[6] - m[3] * m[8], m[3] * m[7] - m[4] * m[6],
      m[2] * m[7] - m[1] * m[8], m[0] * m[8] - m[2] * m[6], m[1] * m[6] - m[0] * m[7],
      m[1] * m[5] - m[2] * m[4], m[2] * m[3] - m[0] * m[5], m[0] * m[4] - m[1] * m[3],
    ];
  }

  /** World position of a local point (into out[3]). */
  world(x, y, z, out) {
    const L = this.L;
    const t = this.t;
    out[0] = L[0] * x + L[1] * y + L[2] * z + t[0];
    out[1] = L[3] * x + L[4] * y + L[5] * z + t[1];
    out[2] = L[6] * x + L[7] * y + L[8] * z + t[2];
    return out;
  }

  // ------------------------------------------------------------------ paint state
  paint(r, g, b, kind = this.kind) {
    this.col[0] = r;
    this.col[1] = g;
    this.col[2] = b;
    this.kind = kind;
    return this;
  }

  paintA(c, kind = this.kind) {
    return this.paint(c[0], c[1], c[2], kind);
  }

  /** A moving part from here on: it turns about a horizontal axis through `pivot` (local), heading `axis` (local x,z). */
  motion(spin, amp, rate, phase, px, py, pz, ax, az) {
    const w = this.world(px, py, pz, [0, 0, 0]);
    const L = this.L;
    const wx = L[0] * ax + L[2] * az;
    const wz = L[6] * ax + L[8] * az;
    this.mv[0] = spin;
    this.mv[1] = amp;
    this.mv[2] = rate;
    this.mv[3] = Math.atan2(wz, wx);
    this.pv[0] = w[0];
    this.pv[1] = w[1];
    this.pv[2] = w[2];
    this.pv[3] = phase;
    return this;
  }

  still() {
    this.mv[0] = this.mv[1] = this.mv[2] = this.mv[3] = 0;
    this.pv[0] = this.pv[1] = this.pv[2] = this.pv[3] = 0;
    return this;
  }

  // ------------------------------------------------------------------ vertices
  /** One vertex in local coordinates. Returns its index (call room() first). */
  vert(x, y, z, nx, ny, nz, up, run, v) {
    const i = this.n++;
    const L = this.L;
    const t = this.t;
    const N = this.NL;
    const i3 = i * 3;
    this.pos[i3] = L[0] * x + L[1] * y + L[2] * z + t[0];
    this.pos[i3 + 1] = L[3] * x + L[4] * y + L[5] * z + t[1];
    this.pos[i3 + 2] = L[6] * x + L[7] * y + L[8] * z + t[2];
    let wx = N[0] * nx + N[1] * ny + N[2] * nz;
    let wy = N[3] * nx + N[4] * ny + N[5] * nz;
    let wz = N[6] * nx + N[7] * ny + N[8] * nz;
    const l = Math.hypot(wx, wy, wz) || 1;
    this.nor[i3] = wx / l;
    this.nor[i3 + 1] = wy / l;
    this.nor[i3 + 2] = wz / l;
    const i4 = i * 4;
    const c = this.col;
    this.pnt[i4] = Math.max(0, Math.min(255, Math.round(c[0] * 255)));
    this.pnt[i4 + 1] = Math.max(0, Math.min(255, Math.round(c[1] * 255)));
    this.pnt[i4 + 2] = Math.max(0, Math.min(255, Math.round(c[2] * 255)));
    this.pnt[i4 + 3] = Math.max(0, Math.min(255, Math.round((this.len / 25.5) * 255)));
    this.inf[i4] = this.kind + Math.min(0.995, Math.max(0, this.seed));
    this.inf[i4 + 1] = up;
    this.inf[i4 + 2] = run;
    this.inf[i4 + 3] = v;
    this.mov[i4] = this.mv[0];
    this.mov[i4 + 1] = this.mv[1];
    this.mov[i4 + 2] = this.mv[2];
    this.mov[i4 + 3] = this.mv[3];
    this.piv[i4] = this.pv[0];
    this.piv[i4 + 1] = this.pv[1];
    this.piv[i4 + 2] = this.pv[2];
    this.piv[i4 + 3] = this.pv[3];
    this.gnd[i] = this.gy;
    return i;
  }

  tri(a, b, c) {
    const i = this.ni;
    this.idx[i] = a;
    this.idx[i + 1] = b;
    this.idx[i + 2] = c;
    this.ni += 3;
    this.tris++;
  }

  /**
   * A flat polygon of 3 or 4 local points (counter-clockwise seen from the front). uv: per point [up, run, v]
   * (optional: by default up = 0, run/v from the points along the face).
   */
  face(P, uv) {
    const n = P.length;
    this.room(n, (n - 2) * 3);
    const a = P[0];
    const b = P[1];
    const c = P[2];
    const ux = b[0] - a[0];
    const uy = b[1] - a[1];
    const uz = b[2] - a[2];
    const vx = c[0] - a[0];
    const vy = c[1] - a[1];
    const vz = c[2] - a[2];
    let nx = uy * vz - uz * vy;
    let ny = uz * vx - ux * vz;
    let nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz) || 1;
    nx /= l;
    ny /= l;
    nz /= l;
    const base = this.n;
    for (let k = 0; k < n; k++) {
      const p = P[k];
      const q = uv ? uv[k] : null;
      if (q) this.vert(p[0], p[1], p[2], nx, ny, nz, q[0], q[1], q[2]);
      else {
        // run along the face's horizontal direction, v up
        const hx = Math.abs(nx) > 0.7 ? p[2] : p[0];
        this.vert(p[0], p[1], p[2], nx, ny, nz, 0, hx, p[1]);
      }
    }
    for (let k = 1; k + 1 < n; k++) this.tri(base, base + k, base + k + 1);
    return this;
  }

  /**
   * An axis-aligned box from (x0,y0,z0) to (x1,y1,z1). skip: bit flags of faces to leave out
   * (1 -x, 2 +x, 4 -y, 8 +y, 16 -z, 32 +z). up runs 0..1 from bottom to top on the sides.
   */
  box(x0, y0, z0, x1, y1, z1, skip = 4) {
    const hy = y1 - y0 || 1;
    const cx = (x0 + x1) / 2;
    const cz = (z0 + z1) / 2;
    const u = (y) => (y - y0) / hy;
    if (!(skip & 32)) this.face([[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]], [[0, x0 - cx, y0], [0, x1 - cx, y0], [1, x1 - cx, y1], [1, x0 - cx, y1]]);
    if (!(skip & 16)) this.face([[x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0]], [[0, cx - x1, y0], [0, cx - x0, y0], [1, cx - x0, y1], [1, cx - x1, y1]]);
    if (!(skip & 2)) this.face([[x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1]], [[0, cz - z1, y0], [0, cz - z0, y0], [1, cz - z0, y1], [1, cz - z1, y1]]);
    if (!(skip & 1)) this.face([[x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]], [[0, z0 - cz, y0], [0, z1 - cz, y0], [1, z1 - cz, y1], [1, z0 - cz, y1]]);
    if (!(skip & 8)) this.face([[x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0]], [[u(y1), x0 - cx, z1 - cz], [u(y1), x1 - cx, z1 - cz], [u(y1), x1 - cx, z0 - cz], [u(y1), x0 - cx, z0 - cz]]);
    if (!(skip & 4)) this.face([[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]], [[0, x0 - cx, z0], [0, x1 - cx, z0], [0, x1 - cx, z1], [0, x0 - cx, z1]]);
    return this;
  }

  /** A box by centre and size. */
  boxC(cx, cy, cz, sx, sy, sz, skip = 4) {
    return this.box(cx - sx / 2, cy - sy / 2, cz - sz / 2, cx + sx / 2, cy + sy / 2, cz + sz / 2, skip);
  }

  /**
   * A six-sided solid from 8 corners: bottom 0..3 then top 4..7, each ring counter-clockwise seen from above
   * (so faces point outward). uvTop: optional per-corner [up, run, v] for the top face.
   */
  hexa(C, skip = 0, uvTop = null) {
    const [a, b, c, d, e, f, g, h] = C;
    if (!(skip & 8)) this.face([e, f, g, h], uvTop);
    if (!(skip & 4)) this.face([a, d, c, b]);
    this.face([a, b, f, e]);
    this.face([b, c, g, f]);
    this.face([c, d, h, g]);
    this.face([d, a, e, h]);
    return this;
  }

  /**
   * An upright cylinder or cone (r0 at y0, r1 at y1) round (cx, cz). Smooth sides; caps optional.
   * run = metres round the side, v = y, up = 0..1.
   */
  cyl(cx, y0, cz, r0, r1, y1, seg = 8, caps = 2, a0 = 0) {
    this.room(seg * 4 + 2 * (seg + 1), seg * 6 + 6 * seg);
    const base = this.n;
    const slope = (r0 - r1) / (y1 - y0 || 1);
    const rm = (r0 + r1) / 2;
    for (let i = 0; i <= seg; i++) {
      const a = a0 + (i / seg) * Math.PI * 2;
      const cs = Math.cos(a);
      const sn = Math.sin(a);
      const nl = Math.hypot(1, slope);
      const nx = cs / nl;
      const nz = sn / nl;
      const ny = slope / nl;
      this.vert(cx + cs * r0, y0, cz + sn * r0, nx, ny, nz, 0, a * rm, y0);
      this.vert(cx + cs * r1, y1, cz + sn * r1, nx, ny, nz, 1, a * rm, y1);
    }
    for (let i = 0; i < seg; i++) {
      const p = base + i * 2;
      this.tri(p, p + 3, p + 2);
      this.tri(p, p + 1, p + 3);
    }
    if (caps & 2 && r1 > 0.001) {
      const c0 = this.n;
      this.vert(cx, y1, cz, 0, 1, 0, 1, 0, 0);
      for (let i = 0; i <= seg; i++) {
        const a = a0 + (i / seg) * Math.PI * 2;
        this.vert(cx + Math.cos(a) * r1, y1, cz + Math.sin(a) * r1, 0, 1, 0, 1, Math.cos(a) * r1, Math.sin(a) * r1);
      }
      for (let i = 0; i < seg; i++) this.tri(c0, c0 + 2 + i, c0 + 1 + i);
    }
    if (caps & 1 && r0 > 0.001) {
      const c0 = this.n;
      this.vert(cx, y0, cz, 0, -1, 0, 0, 0, 0);
      for (let i = 0; i <= seg; i++) {
        const a = a0 + (i / seg) * Math.PI * 2;
        this.vert(cx + Math.cos(a) * r0, y0, cz + Math.sin(a) * r0, 0, -1, 0, 0, Math.cos(a) * r0, Math.sin(a) * r0);
      }
      for (let i = 0; i < seg; i++) this.tri(c0, c0 + 1 + i, c0 + 2 + i);
    }
    return this;
  }

  /** A cylinder lying along local x, from x0 to x1, radius r, centred at (y, z). Smooth, with flat end caps. */
  log(x0, x1, y, z, r, seg = 7, caps = 3) {
    this.push();
    this.translate(x0, y, z);
    this.rotZ(-Math.PI / 2);
    this.cyl(0, 0, 0, r, r, x1 - x0, seg, caps);
    this.pop();
    return this;
  }

  /** A smooth ellipsoid (icosphere, detail 0 or 1) centred at (cx, cy, cz) with radii rx, ry, rz. */
  blob(cx, cy, cz, rx, ry, rz, detail = 1, squash = null) {
    const S = ICO[detail];
    this.room(S.v.length, S.f.length * 3);
    const base = this.n;
    for (const p of S.v) {
      let x = p[0];
      let y = p[1];
      let z = p[2];
      if (squash) [x, y, z] = squash(x, y, z);
      // normal of an ellipsoid at that point
      this.vert(cx + x * rx, cy + y * ry, cz + z * rz, x / rx, y / ry, z / rz, (y + 1) / 2, x * rx, y * ry + cy);
    }
    for (const f of S.f) this.tri(base + f[0], base + f[1], base + f[2]);
    return this;
  }

  /** A flat disc (or regular polygon) facing up at height y. */
  disc(cx, y, cz, r, seg = 10, a0 = 0) {
    this.room(seg + 2, seg * 3);
    const c0 = this.n;
    this.vert(cx, y, cz, 0, 1, 0, 1, 0, 0);
    for (let i = 0; i <= seg; i++) {
      const a = a0 + (i / seg) * Math.PI * 2;
      this.vert(cx + Math.cos(a) * r, y, cz + Math.sin(a) * r, 0, 1, 0, 1, Math.cos(a) * r, Math.sin(a) * r);
    }
    for (let i = 0; i < seg; i++) this.tri(c0, c0 + 2 + i, c0 + 1 + i);
    return this;
  }

  /** A thin two-sided quad (cloth, sail, sign) in the local x-y plane at z, from (x0, y0) to (x1, y1). */
  sheet(x0, y0, x1, y1, z = 0, sag = 0) {
    const m = (x0 + x1) / 2;
    const P = [[x0, y0, z], [x1, y0, z], [x1, y1, z], [x0, y1, z]];
    const uv = [[0, x0 - m, y0], [0, x1 - m, y0], [1, x1 - m, y1], [1, x0 - m, y1]];
    if (sag) {
      P[0][2] += sag;
      P[1][2] += sag;
    }
    this.face(P, uv);
    this.face([P[1], P[0], P[3], P[2]], [uv[1], uv[0], uv[3], uv[2]]);
    return this;
  }
}

/** Turn finished vertex stores into BufferGeometries. */
export function toGeometries(THREE, parts) {
  const out = [];
  for (const p of parts) {
    if (!p.ni) continue;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(p.pos.slice(), 3));
    g.setAttribute('normal', new THREE.BufferAttribute(p.nor.slice(), 3));
    g.setAttribute('aPaint', new THREE.BufferAttribute(p.pnt.slice(), 4, true));
    g.setAttribute('aInfo', new THREE.BufferAttribute(p.inf.slice(), 4));
    g.setAttribute('aMove', new THREE.BufferAttribute(p.mov.slice(), 4));
    g.setAttribute('aPivot', new THREE.BufferAttribute(p.piv.slice(), 4));
    g.setAttribute('aGround', new THREE.BufferAttribute(p.gnd.slice(), 1));
    g.setIndex(new THREE.BufferAttribute(p.idx.slice(), 1));
    g.computeBoundingSphere();
    out.push(g);
  }
  return out;
}
