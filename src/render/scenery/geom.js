// Geometry for the roadside: one growable vertex store per stretch, written through a small matrix stack, so a whole
// village street (walls, roofs, windows, fences, sheep, sails...) becomes one mesh and one draw.
//
// Every vertex carries what the roadside paint (shaders.js) needs to paint it as a painter would:
//   position, normal    mesh-local (the mesh sits at the stretch's own origin, so float32 stays precise far out)
//   aPaint   rgb paint (linear, as seen in the light) + a: a per-kind number 0..1 (a wall's half length / 25.5, a
//            window's light, a cloth's stripes...)
//   aInfo    x: kind + seed (kind the integer part, seed the fraction), y: up (0 at a wall's foot .. 1 at its eaves;
//            0 at a roof's eaves .. 1 at its ridge), z: run (metres along the face), w: v (metres up the face)
//   aMove    spin (rad/s), wobble amplitude (rad; < 0: the wind drives it), wobble rate (rad/s; < 0: graze), axis
//            heading (rad, the axis is horizontal; >= 50: the axis is vertical)
//   aPivot   the pivot (mesh-local) a moving part turns about, and its phase
//   aGround  the height of the ground under the thing (its foot darkens into the grass there)

export const K = {
  PLAIN: 0,
  WALL: 1,
  GABLE: 2,
  ROOF: 3,
  BRICK: 4,
  GLASS: 5,
  DOOR: 6,
  WOOD: 7,
  TIMBER: 8,
  STONE: 9,
  DRYSTONE: 10,
  STRAW: 11,
  WOOL: 12,
  CLOTH: 13,
  LEAF: 14,
  FLOWER: 15,
  METAL: 16,
  GLOW: 17,
  ENDGRAIN: 18,
  SHINGLE: 19,
};

const MAXV = 65000; // Uint16 indices everywhere (WebGL1 without OES_element_index_uint)
const TAU = Math.PI * 2;

// ---------------------------------------------------------------------------------------------- unit icospheres
function icosphere(detail) {
  const t = (1 + Math.sqrt(5)) / 2;
  const v = [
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
  // (these faces are counter-clockwise seen from outside, as three.js wants)
  return { v, f };
}
function norm3(p) {
  const l = Math.hypot(p[0], p[1], p[2]) || 1;
  return [p[0] / l, p[1] / l, p[2] / l];
}
const ICO = [icosphere(0), icosphere(1), icosphere(2)];

/** A small seeded random generator (mulberry32). */
export function rng(seed) {
  let a = seed >>> 0;
  const r = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  r.range = (lo, hi) => lo + (hi - lo) * r();
  r.int = (lo, hi) => lo + Math.floor(r() * (hi - lo + 1));
  r.pick = (list) => list[Math.floor(r() * list.length)];
  r.chance = (p) => r() < p;
  return r;
}

// ---------------------------------------------------------------------------------------------- the builder
export class Builder {
  constructor(cap = 4096) {
    this.parts = []; // finished vertex stores when one fills up
    this._alloc(cap, cap * 2);
    this.O = [0, 0, 0]; // the mesh's origin in the world
    // current transform: L (3x3, row-major) and t; NL = cofactor of L (normals)
    this.L = [1, 0, 0, 0, 1, 0, 0, 0, 1];
    this.t = [0, 0, 0];
    this.NL = [1, 0, 0, 0, 1, 0, 0, 0, 1];
    this.stack = [];
    // current paint state
    this.col = [1, 1, 1];
    this.kind = 0;
    this.seed = 0;
    this.prm = 0;
    this.pb = [255, 255, 255, 0];
    this.ks = 0;
    this.gy = -1e4;
    this.mv = [0, 0, 0, 0];
    this.pv = [0, 0, 0, 0];
    this.tris = 0;
    this._w = [0, 0, 0];
  }

  /** Start over with a new origin (the stores already finished are kept until finish()). */
  origin(x, y, z) {
    this.O[0] = x;
    this.O[1] = y;
    this.O[2] = z;
    return this;
  }

  _alloc(vcap, icap) {
    this.n = 0;
    this.ni = 0;
    this.bb = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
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
      box: this.bb,
    };
  }

  /** All the stores written so far (call once, at the end). */
  finish() {
    if (this.n) this.parts.push(this._take());
    const p = this.parts;
    this.parts = [];
    return p;
  }

  get empty() {
    return this.n === 0 && this.parts.length === 0;
  }

  get count() {
    let n = this.n;
    for (const p of this.parts) n += p.n;
    return n;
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
    this.t = [-this.O[0], -this.O[1], -this.O[2]];
    this.NL = [1, 0, 0, 0, 1, 0, 0, 0, 1];
    return this;
  }

  /** Put the local origin at a world point, local +z pointing along heading `yaw` (three.js rotation.y). */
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

  /** Turn about local y (three.js convention: +z toward +x for a positive angle). */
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

  /** Mesh-local position of a local point (into out[3]). */
  local(x, y, z, out) {
    const L = this.L;
    const t = this.t;
    out[0] = L[0] * x + L[1] * y + L[2] * z + t[0];
    out[1] = L[3] * x + L[4] * y + L[5] * z + t[1];
    out[2] = L[6] * x + L[7] * y + L[8] * z + t[2];
    return out;
  }

  /** World position of a local point (into out[3]). */
  world(x, y, z, out) {
    this.local(x, y, z, out);
    out[0] += this.O[0];
    out[1] += this.O[1];
    out[2] += this.O[2];
    return out;
  }

  // ------------------------------------------------------------------ paint state
  paint(c, kind = this.kind, prm = this.prm) {
    this.col[0] = c[0];
    this.col[1] = c[1];
    this.col[2] = c[2];
    this.kind = kind;
    this.prm = prm;
    // the bytes and the kind+seed number every vertex will carry, worked out once here
    const pb = this.pb;
    pb[0] = c[0] >= 1 ? 255 : c[0] <= 0 ? 0 : (c[0] * 255 + 0.5) | 0;
    pb[1] = c[1] >= 1 ? 255 : c[1] <= 0 ? 0 : (c[1] * 255 + 0.5) | 0;
    pb[2] = c[2] >= 1 ? 255 : c[2] <= 0 ? 0 : (c[2] * 255 + 0.5) | 0;
    pb[3] = prm >= 1 ? 255 : prm <= 0 ? 0 : (prm * 255 + 0.5) | 0;
    this.ks = kind + Math.min(0.99, Math.max(0, this.seed));
    return this;
  }

  /** Per-thing seed (0..1): varies tiles, windows, stones. */
  seedOf(s) {
    this.seed = s - Math.floor(s);
    this.ks = this.kind + Math.min(0.99, Math.max(0, this.seed));
    return this;
  }

  /** Ground height (world) under the thing being written, for its darkened foot (-1e4: none). */
  ground(y) {
    this.gy = y;
    return this;
  }

  /**
   * A moving part from here on: it turns about an axis through `pivot` (local). Axis: horizontal, along the local
   * direction (ax, az); or vertical when vertical = true. spin rad/s; wobble amp (rad; negative: wind-driven) at rate.
   */
  motion(spin, amp, rate, phase, px, py, pz, ax = 1, az = 0, vertical = false) {
    const w = this.local(px, py, pz, [0, 0, 0]);
    const L = this.L;
    const wx = L[0] * ax + L[2] * az;
    const wz = L[6] * ax + L[8] * az;
    this.mv[0] = spin;
    this.mv[1] = amp;
    this.mv[2] = rate;
    this.mv[3] = vertical ? 99 : Math.atan2(wz, wx);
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
  /** One vertex in local coordinates (call room() first). Returns its index. */
  vert(x, y, z, nx, ny, nz, up, run, v) {
    const i = this.n++;
    const L = this.L;
    const t = this.t;
    const N = this.NL;
    const i3 = i * 3;
    const px = L[0] * x + L[1] * y + L[2] * z + t[0];
    const py = L[3] * x + L[4] * y + L[5] * z + t[1];
    const pz = L[6] * x + L[7] * y + L[8] * z + t[2];
    this.pos[i3] = px;
    this.pos[i3 + 1] = py;
    this.pos[i3 + 2] = pz;
    const B = this.bb;
    if (px < B[0]) B[0] = px;
    if (py < B[1]) B[1] = py;
    if (pz < B[2]) B[2] = pz;
    if (px > B[3]) B[3] = px;
    if (py > B[4]) B[4] = py;
    if (pz > B[5]) B[5] = pz;
    const wx = N[0] * nx + N[1] * ny + N[2] * nz;
    const wy = N[3] * nx + N[4] * ny + N[5] * nz;
    const wz = N[6] * nx + N[7] * ny + N[8] * nz;
    const l = 1 / (Math.sqrt(wx * wx + wy * wy + wz * wz) || 1);
    this.nor[i3] = wx * l;
    this.nor[i3 + 1] = wy * l;
    this.nor[i3 + 2] = wz * l;
    const i4 = i * 4;
    const P = this.pnt;
    const pb = this.pb;
    P[i4] = pb[0];
    P[i4 + 1] = pb[1];
    P[i4 + 2] = pb[2];
    P[i4 + 3] = pb[3];
    this.inf[i4] = this.ks;
    this.inf[i4 + 1] = up;
    this.inf[i4 + 2] = run;
    this.inf[i4 + 3] = v;
    const mv = this.mv;
    const pv = this.pv;
    this.mov[i4] = mv[0];
    this.mov[i4 + 1] = mv[1];
    this.mov[i4 + 2] = mv[2];
    this.mov[i4 + 3] = mv[3];
    this.piv[i4] = pv[0];
    this.piv[i4 + 1] = pv[1];
    this.piv[i4 + 2] = pv[2];
    this.piv[i4 + 3] = pv[3];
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
   * A flat polygon of 3 or 4 local points, counter-clockwise seen from its front. uv: per point [up, run, v]
   * (default: up 0, run along the face's horizontal, v = y).
   */
  face(P, uv) {
    const n = P.length;
    this.room(n, (n - 2) * 3);
    const a = P[0];
    const b = P[1];
    const c = P[n - 1];
    const ux = b[0] - a[0];
    const uy = b[1] - a[1];
    const uz = b[2] - a[2];
    const vx = c[0] - a[0];
    const vy = c[1] - a[1];
    const vz = c[2] - a[2];
    let nx = uy * vz - uz * vy;
    let ny = uz * vx - ux * vz;
    let nz = ux * vy - uy * vx;
    const l = 1 / (Math.sqrt(nx * nx + ny * ny + nz * nz) || 1);
    nx *= l;
    ny *= l;
    nz *= l;
    const base = this.n;
    for (let k = 0; k < n; k++) {
      const p = P[k];
      const q = uv ? uv[k] : null;
      if (q) this.vert(p[0], p[1], p[2], nx, ny, nz, q[0], q[1], q[2]);
      else this.vert(p[0], p[1], p[2], nx, ny, nz, 0, Math.abs(nx) > 0.7 ? p[2] : p[0], p[1]);
    }
    for (let k = 1; k + 1 < n; k++) this.tri(base, base + k, base + k + 1);
    return this;
  }

  /**
   * An axis-aligned box (local) from (x0,y0,z0) to (x1,y1,z1). skip: bit flags of faces to leave out
   * (1 -x, 2 +x, 4 -y, 8 +y, 16 -z, 32 +z). Sides: up 0..1 bottom to top, run along the face from its middle, v = y - y0.
   */
  box(x0, y0, z0, x1, y1, z1, skip = 4) {
    const cx = (x0 + x1) / 2;
    const cz = (z0 + z1) / 2;
    const top = y1 - y0;
    // (axis-aligned faces: the normals are known, and nothing is allocated)
    if (!(skip & 32)) this._q(x0, y0, z1, x1, y0, z1, x1, y1, z1, x0, y1, z1, 0, 0, 1, 0, x0 - cx, 0, 0, x1 - cx, 0, 1, x1 - cx, top, 1, x0 - cx, top);
    if (!(skip & 16)) this._q(x1, y0, z0, x0, y0, z0, x0, y1, z0, x1, y1, z0, 0, 0, -1, 0, cx - x1, 0, 0, cx - x0, 0, 1, cx - x0, top, 1, cx - x1, top);
    if (!(skip & 2)) this._q(x1, y0, z1, x1, y0, z0, x1, y1, z0, x1, y1, z1, 1, 0, 0, 0, cz - z1, 0, 0, cz - z0, 0, 1, cz - z0, top, 1, cz - z1, top);
    if (!(skip & 1)) this._q(x0, y0, z0, x0, y0, z1, x0, y1, z1, x0, y1, z0, -1, 0, 0, 0, z0 - cz, 0, 0, z1 - cz, 0, 1, z1 - cz, top, 1, z0 - cz, top);
    if (!(skip & 8)) this._q(x0, y1, z1, x1, y1, z1, x1, y1, z0, x0, y1, z0, 0, 1, 0, 1, x0 - cx, z1 - cz, 1, x1 - cx, z1 - cz, 1, x1 - cx, z0 - cz, 1, x0 - cx, z0 - cz);
    if (!(skip & 4)) this._q(x0, y0, z0, x1, y0, z0, x1, y0, z1, x0, y0, z1, 0, -1, 0, 0, x0 - cx, z0 - cz, 0, x1 - cx, z0 - cz, 0, x1 - cx, z1 - cz, 0, x0 - cx, z1 - cz);
    return this;
  }

  /** A quad from four local points (counter-clockwise from the front) with a known normal and per-point uv. */
  _q(ax, ay, az, bx, by, bz, cx, cy, cz, dx, dy, dz, nx, ny, nz, u0, r0, v0, u1, r1, v1, u2, r2, v2, u3, r3, v3) {
    this.room(4, 6);
    const i = this.n;
    this.vert(ax, ay, az, nx, ny, nz, u0, r0, v0);
    this.vert(bx, by, bz, nx, ny, nz, u1, r1, v1);
    this.vert(cx, cy, cz, nx, ny, nz, u2, r2, v2);
    this.vert(dx, dy, dz, nx, ny, nz, u3, r3, v3);
    this.tri(i, i + 1, i + 2);
    this.tri(i, i + 2, i + 3);
    return this;
  }

  /** A box by centre and size. */
  boxC(cx, cy, cz, sx, sy, sz, skip = 4) {
    return this.box(cx - sx / 2, cy - sy / 2, cz - sz / 2, cx + sx / 2, cy + sy / 2, cz + sz / 2, skip);
  }

  /** A beam from local point a to b (square section w x h; its up is world-ish up). v runs along it. */
  beam(ax, ay, az, bx, by, bz, w, h = w, caps = true) {
    const dx = bx - ax;
    const dy = by - ay;
    const dz = bz - az;
    const len = Math.hypot(dx, dy, dz) || 1e-6;
    this.push();
    this.translate(ax, ay, az);
    // local z along the beam
    const yaw = Math.atan2(dx, dz);
    const pitch = Math.atan2(dy, Math.hypot(dx, dz));
    this.rotY(yaw);
    this.rotX(-pitch);
    const hw = w / 2;
    const hh = h / 2;
    const P = [[-hw, -hh], [hw, -hh], [hw, hh], [-hw, hh]];
    // four sides, v along the beam
    for (let k = 0; k < 4; k++) {
      const p = P[k];
      const q = P[(k + 1) % 4];
      this.face([[p[0], p[1], 0], [q[0], q[1], 0], [q[0], q[1], len], [p[0], p[1], len]], [[k / 4, (k - 1.5) * hw, 0], [(k + 1) / 4, (k - 0.5) * hw, 0], [(k + 1) / 4, (k - 0.5) * hw, len], [k / 4, (k - 1.5) * hw, len]]);
    }
    if (caps) {
      this.face([[-hw, -hh, len], [hw, -hh, len], [hw, hh, len], [-hw, hh, len]], [[1, -hw, -hh], [1, hw, -hh], [1, hw, hh], [1, -hw, hh]]);
      this.face([[hw, -hh, 0], [-hw, -hh, 0], [-hw, hh, 0], [hw, hh, 0]], [[1, hw, -hh], [1, -hw, -hh], [1, -hw, hh], [1, hw, hh]]);
    }
    this.pop();
    return this;
  }

  /**
   * An upright cylinder or cone (r0 at y0, r1 at y1) round (cx, cz). Smooth sides; caps: 1 bottom, 2 top.
   * Sides: up 0..1, run = metres round, v = metres up. Caps: up 1 (top) / 0, run/v = the cap's own x/z.
   */
  cyl(cx, y0, cz, r0, r1, y1, seg = 8, caps = 2, a0 = 0) {
    this.room((seg + 1) * 2 + 2 * (seg + 2), seg * 6 + 6 * seg);
    const base = this.n;
    const h = y1 - y0 || 1e-6;
    const slope = (r0 - r1) / h;
    const rm = (r0 + r1) / 2;
    const nl = Math.hypot(1, slope);
    for (let i = 0; i <= seg; i++) {
      const a = a0 + (i / seg) * TAU;
      const cs = Math.cos(a);
      const sn = Math.sin(a);
      const nx = cs / nl;
      const nz = sn / nl;
      const ny = slope / nl;
      this.vert(cx + cs * r0, y0, cz + sn * r0, nx, ny, nz, 0, (i / seg) * TAU * rm, 0);
      this.vert(cx + cs * r1, y1, cz + sn * r1, nx, ny, nz, 1, (i / seg) * TAU * rm, h);
    }
    for (let i = 0; i < seg; i++) {
      const p = base + i * 2;
      this.tri(p, p + 1, p + 3);
      this.tri(p, p + 3, p + 2);
    }
    if (caps & 2 && r1 > 0.001) {
      const c0 = this.n;
      this.vert(cx, y1, cz, 0, 1, 0, 1, 0, 0);
      for (let i = 0; i <= seg; i++) {
        const a = a0 + (i / seg) * TAU;
        this.vert(cx + Math.cos(a) * r1, y1, cz + Math.sin(a) * r1, 0, 1, 0, 1, Math.cos(a) * r1, Math.sin(a) * r1);
      }
      for (let i = 0; i < seg; i++) this.tri(c0, c0 + 2 + i, c0 + 1 + i);
    }
    if (caps & 1 && r0 > 0.001) {
      const c0 = this.n;
      this.vert(cx, y0, cz, 0, -1, 0, 0, 0, 0);
      for (let i = 0; i <= seg; i++) {
        const a = a0 + (i / seg) * TAU;
        this.vert(cx + Math.cos(a) * r0, y0, cz + Math.sin(a) * r0, 0, -1, 0, 0, Math.cos(a) * r0, Math.sin(a) * r0);
      }
      for (let i = 0; i < seg; i++) this.tri(c0, c0 + 1 + i, c0 + 2 + i);
    }
    return this;
  }

  /** A cylinder lying along local x, from x0 to x1, radius r, centred at (y, z). */
  log(x0, x1, y, z, r, seg = 7, caps = 3) {
    this.push();
    this.translate(x0, y, z);
    this.rotZ(-Math.PI / 2);
    this.cyl(0, 0, 0, r, r, x1 - x0, seg, caps);
    this.pop();
    return this;
  }

  /** A cylinder between two local points (round section). */
  rod(ax, ay, az, bx, by, bz, r0, r1 = r0, seg = 6, caps = 0) {
    const dx = bx - ax;
    const dy = by - ay;
    const dz = bz - az;
    const len = Math.hypot(dx, dy, dz) || 1e-6;
    this.push();
    this.translate(ax, ay, az);
    // rotate local +y onto (dx, dy, dz)
    const yaw = Math.atan2(dx, dz);
    const tilt = Math.acos(Math.max(-1, Math.min(1, dy / len)));
    this.rotY(yaw);
    this.rotX(tilt);
    this.cyl(0, 0, 0, r0, r1, len, seg, caps);
    this.pop();
    return this;
  }

  /**
   * Revolve a profile [[r, y], ...] (bottom to top) about local y. Smooth normals; up = y fraction, run = round, v = y.
   * jag(i, j): an optional radius factor for column i of ring j (a ragged rim).
   */
  lathe(profile, seg = 10, a0 = 0, jag = null) {
    const m = profile.length;
    this.room((seg + 1) * m, seg * (m - 1) * 6);
    const base = this.n;
    const y0 = profile[0][1];
    const y1 = profile[m - 1][1];
    for (let j = 0; j < m; j++) {
      const [r, y] = profile[j];
      // normal from the neighbouring profile points
      const p = profile[Math.max(0, j - 1)];
      const q = profile[Math.min(m - 1, j + 1)];
      let dr = q[0] - p[0];
      let dy = q[1] - p[1];
      const l = Math.hypot(dr, dy) || 1;
      dr /= l;
      dy /= l;
      const nr = dy;
      const ny = -dr;
      for (let i = 0; i <= seg; i++) {
        const a = a0 + (i / seg) * TAU;
        const cs = Math.cos(a);
        const sn = Math.sin(a);
        const rr = jag ? r * jag(i, j) : r;
        this.vert(cs * rr, y, sn * rr, cs * nr, ny, sn * nr, (y - y0) / (y1 - y0 || 1), (i / seg) * TAU * Math.max(r, 0.05), y - y0);
      }
    }
    for (let j = 0; j < m - 1; j++)
      for (let i = 0; i < seg; i++) {
        const a = base + j * (seg + 1) + i;
        const b = a + seg + 1;
        this.tri(a, b, b + 1);
        this.tri(a, b + 1, a + 1);
      }
    return this;
  }

  /** A smooth ellipsoid centred at (cx, cy, cz) with radii rx, ry, rz. jitter: (x,y,z) -> radius factor. */
  blob(cx, cy, cz, rx, ry, rz, detail = 1, jitter = null) {
    const S = ICO[Math.min(2, detail)];
    this.room(S.v.length, S.f.length * 3);
    const base = this.n;
    for (const p of S.v) {
      const k = jitter ? jitter(p[0], p[1], p[2]) : 1;
      const x = p[0] * k;
      const y = p[1] * k;
      const z = p[2] * k;
      this.vert(cx + x * rx, cy + y * ry, cz + z * rz, p[0] / rx, p[1] / ry, p[2] / rz, (y + 1) / 2, x * rx, y * ry);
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
      const a = a0 + (i / seg) * TAU;
      this.vert(cx + Math.cos(a) * r, y, cz + Math.sin(a) * r, 0, 1, 0, 1, Math.cos(a) * r, Math.sin(a) * r);
    }
    for (let i = 0; i < seg; i++) this.tri(c0, c0 + 2 + i, c0 + 1 + i);
    return this;
  }

  /** A two-sided quad (cloth, sail, sign) in the local x-y plane at z, from (x0, y0) to (x1, y1), split nx x ny. */
  sheet(x0, y0, x1, y1, z = 0, nx = 1, ny = 1, bulge = null) {
    for (const side of [1, -1]) {
      this.room((nx + 1) * (ny + 1), nx * ny * 6);
      const base = this.n;
      for (let j = 0; j <= ny; j++)
        for (let i = 0; i <= nx; i++) {
          const u = i / nx;
          const t = j / ny;
          const x = x0 + (x1 - x0) * u;
          const y = y0 + (y1 - y0) * t;
          const dz = bulge ? bulge(u, t) : 0;
          this.vert(x, y, z + dz, 0, 0, side, t, x - (x0 + x1) / 2, u);
        }
      for (let j = 0; j < ny; j++)
        for (let i = 0; i < nx; i++) {
          const a = base + j * (nx + 1) + i;
          const b = a + 1;
          const c = a + nx + 1;
          const d = c + 1;
          if (side > 0) {
            this.tri(a, b, d);
            this.tri(a, d, c);
          } else {
            this.tri(a, d, b);
            this.tri(a, c, d);
          }
        }
    }
    return this;
  }
}

/**
 * Turn finished vertex stores into BufferGeometries. No copies: the attributes are views of the stores' own arrays
 * (each store belongs to one build). Bounds come from the box the builder kept while writing (and the sphere round
 * it), not three's two-pass fit: this runs inside a streaming step and must stay short.
 */
export function toGeometries(THREE, parts) {
  const out = [];
  for (const p of parts) {
    if (!p.ni) continue;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(p.pos, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(p.nor, 3));
    g.setAttribute('aPaint', new THREE.BufferAttribute(p.pnt, 4, true));
    g.setAttribute('aInfo', new THREE.BufferAttribute(p.inf, 4));
    g.setAttribute('aMove', new THREE.BufferAttribute(p.mov, 4));
    g.setAttribute('aPivot', new THREE.BufferAttribute(p.piv, 4));
    g.setAttribute('aGround', new THREE.BufferAttribute(p.gnd, 1));
    g.setIndex(new THREE.BufferAttribute(p.idx, 1));
    const [x0, y0, z0, x1, y1, z1] = p.box;
    g.boundingBox = new THREE.Box3(new THREE.Vector3(x0, y0, z0), new THREE.Vector3(x1, y1, z1));
    // (moving parts swing a little outside their rest pose: a metre of slack)
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2), Math.hypot(x1 - x0, y1 - y0, z1 - z0) / 2 + 1);
    out.push(g);
  }
  return out;
}
