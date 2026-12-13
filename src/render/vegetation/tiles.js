// Tiles of plants that live near the camera: a moving window of square tiles on a fixed world grid, each tile a
// draw of ONE shared template (InstancedBufferGeometry: blade/flower positions in the unit square, a shuffled rank,
// randoms) with the tile's land packed into a small uniform array (heights, growth, flowers, dry, wet, crop at the
// ground grid's points). No geometry is built per tile and nothing is allocated per frame: a tile is a pooled Mesh
// whose onBeforeRender hands its numbers to the shared material.
//
// LOD is healing's dithered dissolve with the rank as the threshold (vegetation-ground.md §14.2): every blade of rank
// above density * keepMax / 0.82 is provably dead in this tile, so instanceCount is trimmed to exactly the live ones.

import { CHUNK } from '../world/stream.js';

/** Floats per packed land point: 2 (a vec4 holds two points). */
export function gridVec4s(size, gstep) {
  const n = Math.round(size / gstep) + 1;
  return Math.ceil((n * n) / 2);
}

/** The GLSL that unpacks a tile's land: call tileLand(localXZ) -> sets the globals below. */
export function glslTileLand(size, gstep, exact) {
  const n = Math.round(size / gstep);
  const V = gridVec4s(size, gstep);
  return /* glsl */ `
#define TILE_N ${n}.0
#define TILE_V ${V}
uniform vec4 uTile;          // x0, z0, size, base height
uniform vec4 uTileSeed;      // shift x, shift y, random offset, swap
uniform vec4 uGrid[TILE_V];
float tH, tGrowth, tFlowers, tDry, tWet, tCrop;
vec2 tGradG;                 // d growth / d xz (points away from the road)
vec2 tGradH;                 // d height / d xz
vec2 gridPt(float i, float j) {
  float k = j * (TILE_N + 1.0) + i;
  float v = floor(k * 0.5);
  vec4 q = uGrid[int(v)];
  return (k - v * 2.0) > 0.5 ? q.zw : q.xy;
}
// unpacked point: x height (m, relative), y growth, z flowers, w dry; wet and crop come out in u
vec4 unpackPt(vec2 f, out vec2 u) {
  float hc = floor(f.x / 64.0);
  float g = f.x - hc * 64.0;
  float crop = floor(f.y / 262144.0);
  float r = f.y - crop * 262144.0;
  float fl = floor(r / 4096.0);
  r -= fl * 4096.0;
  float dr = floor(r / 64.0);
  float we = r - dr * 64.0;
  u = vec2(we, crop) / 63.0;
  return vec4((hc - 131072.0) * 0.01, g / 63.0, fl / 63.0, dr / 63.0);
}
void tileLand(vec2 l) {
  vec2 c = clamp(l / uTile.z * TILE_N, vec2(0.0), vec2(TILE_N - 0.001));
  vec2 ij = floor(c);
  vec2 f = c - ij;
  vec2 ua, ub, uc, ud;
  vec4 a = unpackPt(gridPt(ij.x, ij.y), ua);
  vec4 b = unpackPt(gridPt(ij.x + 1.0, ij.y), ub);
  vec4 cc = unpackPt(gridPt(ij.x, ij.y + 1.0), uc);
  vec4 d = unpackPt(gridPt(ij.x + 1.0, ij.y + 1.0), ud);
  vec4 v;
  vec2 u;
  vec4 dx;
  vec4 dz;
#if ${exact ? 1 : 0}
  // the ground mesh's own triangles (its diagonal alternates cell by cell), so blades stand exactly on it
  if (mod(ij.x + ij.y, 2.0) > 0.5) {
    if (f.x + f.y < 1.0) { dx = b - a; dz = cc - a; v = a + dx * f.x + dz * f.y; u = ua + (ub - ua) * f.x + (uc - ua) * f.y; }
    else { dx = d - cc; dz = d - b; v = d + (cc - d) * (1.0 - f.x) + (b - d) * (1.0 - f.y); u = ud + (uc - ud) * (1.0 - f.x) + (ub - ud) * (1.0 - f.y); }
  } else {
    if (f.y > f.x) { dx = d - cc; dz = cc - a; v = a + dx * f.x + dz * f.y; u = ua + (ud - uc) * f.x + (uc - ua) * f.y; }
    else { dx = b - a; dz = d - b; v = a + dx * f.x + dz * f.y; u = ua + (ub - ua) * f.x + (ud - ub) * f.y; }
  }
#else
  v = mix(mix(a, b, f.x), mix(cc, d, f.x), f.y);
  u = mix(mix(ua, ub, f.x), mix(uc, ud, f.x), f.y);
  dx = mix(b - a, d - cc, f.y);
  dz = mix(cc - a, d - b, f.x);
#endif
  float step_ = uTile.z / TILE_N;
  tH = uTile.w + v.x;
  tGrowth = v.y;
  tFlowers = v.z;
  tDry = v.w;
  tWet = u.x;
  tCrop = u.y;
  tGradG = vec2(dx.y, dz.y) / step_;
  tGradH = vec2(dx.x, dz.x) / step_;
}
// a template point (unit square) moved for this tile: a toroidal shift and a swap keep one blade per cell
vec2 tilePoint(vec2 p) {
  p = fract(p + uTileSeed.xy);
  return uTileSeed.w > 0.5 ? p.yx : p;
}
`;
}

const H_OFF = 131072; // centimetres added before packing (heights relative to the tile's base stay positive)

export class TileBand {
  /**
   * opts: { name, size, gstep, fadeIn: [a, b] | null, fadeOut: [a, b], geometry (InstancedBufferGeometry),
   *   material, count, density, reach (height above ground for culling), salt, accept(tile) -> bool }
   */
  constructor(ctx, opts) {
    this.ctx = ctx;
    Object.assign(this, opts);
    this.V = gridVec4s(this.size, this.gstep);
    this.n = Math.round(this.size / this.gstep);
    this.tiles = new Map();
    this.pool = [];
    this.frame = 0;
    this.stats = { tiles: 0, draws: 0, instances: 0 };
    this.group = new ctx.THREE.Group();
    this.group.name = 'band ' + this.name;
    ctx.worldGroup.add(this.group);
    this._box = new ctx.THREE.Box3();
    this.enabled = true;
  }

  _acquire() {
    const THREE = this.ctx.THREE;
    let t = this.pool.pop();
    if (!t) {
      const mesh = new THREE.Mesh(this.geometry, this.material);
      mesh.frustumCulled = false;
      mesh.matrixAutoUpdate = false;
      mesh.name = this.name;
      t = { mesh, grid: new Float32Array(this.V * 4), tile: new THREE.Vector4(), seed: new THREE.Vector4(), count: 0, key: 0, seen: 0, chunk: null, cx: 0, cy: 0, cz: 0, r: 0, gmax: 0, x0: 0, z0: 0, hmin: 0, hmax: 0 };
      const band = this;
      const tt = t;
      mesh.onBeforeRender = function () {
        const u = band.material.uniforms;
        u.uGrid.value = tt.grid;
        u.uTile.value = tt.tile;
        u.uTileSeed.value = tt.seed;
        band.material.uniformsNeedUpdate = true;
        band.geometry.instanceCount = tt.count;
      };
    }
    this.group.add(t.mesh);
    return t;
  }

  _release(t) {
    this.group.remove(t.mesh);
    t.chunk = null;
    this.pool.push(t);
  }

  _fill(t, ch, ix, iz) {
    const g = ch.grid;
    const size = this.size;
    const gs = this.gstep;
    const n = this.n;
    const x0 = ix * size;
    const z0 = iz * size;
    const N1 = g.n + 1;
    const i0 = Math.round((x0 - g.x0) / g.step);
    const j0 = Math.round((z0 - g.z0) / g.step);
    const st = Math.round(gs / g.step);
    let hmin = Infinity;
    let hmax = -Infinity;
    for (let j = 0; j <= n; j++)
      for (let i = 0; i <= n; i++) {
        const h = g.heights[((j0 + j * st) * N1 + (i0 + i * st)) * 3 + 1];
        if (h < hmin) hmin = h;
        if (h > hmax) hmax = h;
      }
    const base = Math.floor(hmin);
    let gmax = 0;
    let cmax = 0;
    const out = t.grid;
    const crop = g.crop;
    for (let j = 0; j <= n; j++)
      for (let i = 0; i <= n; i++) {
        const k = (j0 + j * st) * N1 + (i0 + i * st);
        const h = g.heights[k * 3 + 1];
        const gr = g.paint[k * 4];
        if (gr > gmax) gmax = gr;
        const q = j * (n + 1) + i;
        const hc = Math.round((h - base) * 100) + H_OFF;
        out[q * 2] = hc * 64 + Math.round(clamp01(gr) * 63);
        const cr = crop ? crop[k] : 0;
        if (cr > cmax) cmax = cr;
        out[q * 2 + 1] = Math.round(clamp01(cr) * 63) * 262144 + Math.round(clamp01(g.paint[k * 4 + 1]) * 63) * 4096 + Math.round(clamp01(g.paint[k * 4 + 2]) * 63) * 64 + Math.round(clamp01(g.paint[k * 4 + 3]) * 63);
      }
    t.tile.set(x0, z0, size, base);
    // a seed per tile: a toroidal shift by whole template cells and a swap of the axes
    let h = Math.imul(ix, 73856093) ^ Math.imul(iz, 19349663) ^ Math.imul(this.salt | 0, 83492791);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    const r1 = ((h >>> 0) % 1024) / 1024;
    h = Math.imul(h ^ (h >>> 15), 2246822519);
    const r2 = ((h >>> 0) % 1024) / 1024;
    h = Math.imul(h ^ (h >>> 13), 3266489917);
    const r3 = ((h >>> 0) % 1024) / 1024;
    const cells = this.cells || 64;
    t.seed.set(Math.floor(r1 * cells) / cells, Math.floor(r2 * cells) / cells, r3, (h >>> 7) & 1);
    t.gmax = gmax;
    t.cmax = cmax;
    t.x0 = x0;
    t.z0 = z0;
    t.cx = x0 + size / 2;
    t.cz = z0 + size / 2;
    t.cy = (hmin + hmax) / 2;
    t.hmin = hmin;
    t.hmax = hmax;
    t.r = Math.hypot(size * 0.7072, (hmax - hmin) / 2 + (this.reach || 1));
    t.chunk = ch;
    t.mesh.matrix.makeTranslation(x0, base, z0);
    t.mesh.matrixWorld.copy(t.mesh.matrix);
  }

  /** Keep the tiles around the camera. frustum: THREE.Frustum of the camera. */
  update(cam, frustum, density) {
    this.frame++;
    const f = this.frame;
    const chunks = this.ctx.streamer.chunks;
    const size = this.size;
    const R = this.fadeOut[1];
    const cx = cam.x;
    const cz = cam.z;
    const ix0 = Math.floor((cx - R) / size);
    const ix1 = Math.floor((cx + R) / size);
    const iz0 = Math.floor((cz - R) / size);
    const iz1 = Math.floor((cz + R) / size);
    const fi = this.fadeIn;
    const fo = this.fadeOut;
    const peak = fi ? fi[1] : 0;
    let draws = 0;
    let inst = 0;
    const on = this.enabled && density > 0;
    if (on)
      for (let iz = iz0; iz <= iz1; iz++)
        for (let ix = ix0; ix <= ix1; ix++) {
          const x0 = ix * size;
          const z0 = iz * size;
          const dx = cx < x0 ? x0 - cx : cx > x0 + size ? cx - x0 - size : 0;
          const dz = cz < z0 ? z0 - cz : cz > z0 + size ? cz - z0 - size : 0;
          const dmin = Math.sqrt(dx * dx + dz * dz);
          if (dmin >= fo[1]) continue;
          const fx = Math.max(Math.abs(cx - x0), Math.abs(cx - x0 - size));
          const fz = Math.max(Math.abs(cz - z0), Math.abs(cz - z0 - size));
          const dmax = Math.sqrt(fx * fx + fz * fz);
          if (fi && dmax <= fi[0]) continue;
          const dk = Math.min(Math.max(peak, dmin), dmax);
          const keep = (fi ? smooth(fi[0], fi[1], dk) : 1) * (1 - smooth(fo[0], fo[1], dk));
          if (keep <= 0) continue;
          const key = ix * 100003 + iz;
          const ck = Math.floor(x0 / CHUNK) * 100003 + Math.floor(z0 / CHUNK);
          const ch = chunks.get(ck);
          let t = this.tiles.get(key);
          if (!ch || !ch.grid) {
            if (t) {
              this.tiles.delete(key);
              this._release(t);
            }
            continue;
          }
          if (!t || t.chunk !== ch) {
            if (!t) {
              t = this._acquire();
              this.tiles.set(key, t);
            }
            this._fill(t, ch, ix, iz);
            t.key = key;
          }
          t.seen = f;
          if (this.keep ? !this.keep(t) : t.gmax <= 0.02 && !this.keepBare) {
            t.mesh.visible = false;
            continue;
          }
          this._box.min.set(t.x0, t.hmin - 0.2, t.z0);
          this._box.max.set(t.x0 + size, t.hmax + (this.reach || 1), t.z0 + size);
          if (!frustum.intersectsBox(this._box)) {
            t.mesh.visible = false;
            continue;
          }
          const c = Math.ceil(this.count * Math.min(1, (density * keep) / 0.82));
          t.count = c;
          t.mesh.visible = c > 0;
          if (c > 0) {
            draws++;
            inst += c;
          }
        }
    for (const [key, t] of this.tiles) {
      if (t.seen !== f) {
        this.tiles.delete(key);
        this._release(t);
      }
    }
    this.stats.tiles = this.tiles.size;
    this.stats.draws = draws;
    this.stats.instances = inst;
  }

  clear() {
    for (const t of this.tiles.values()) this._release(t);
    this.tiles.clear();
  }
}

function clamp01(v) {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function smooth(a, b, x) {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}
