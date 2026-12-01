// The shade of trees on the land: healing's crown shadows (ragged ellipses stretched away from the sun, trees.js
// `cast`, after healing / painted-valley (Patch, MIT)) laid into one world-wrapped luminance map that the ground,
// the grass and the flowers read. The map covers 2048 m and repeats (world xz minus uWorldShift, rule 6), so any
// region near the runner has its own texels; each 128 m region is re-rasterised (time-sliced) when its chunk is
// built, when trees are added or removed there, and when the sun has moved enough to stretch the shadows.

import { CHUNK } from '../world/stream.js';

const EXTENT = 2048;

/** The one shade map of a world context (the ground and the plants share it). */
export function getShade(ctx) {
  if (!ctx._vegShade) ctx._vegShade = createShade(ctx);
  return ctx._vegShade;
}

export function createShade(ctx) {
  const THREE = ctx.THREE;
  const q = ctx.quality || { name: 'high' };
  const RES = q.name === 'high' ? 2048 : 1024; // 1 m or 2 m texels
  const texel = EXTENT / RES;
  const RT = Math.round(CHUNK / texel); // texels per region side
  const data = new Uint8Array(RES * RES);
  // one channel: R8 on WebGL2, luminance on WebGL1 (both read as .r)
  const FMT = ctx.engine.caps && ctx.engine.caps.webgl2 ? THREE.RedFormat : THREE.LuminanceFormat;
  const tex = new THREE.DataTexture(data, RES, RES, FMT, THREE.UnsignedByteType);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  tex.unpackAlignment = 1;
  tex.needsUpdate = true;
  const regionBuf = new Uint8Array(RT * RT);
  const regionTex = new THREE.DataTexture(regionBuf, RT, RT, FMT, THREE.UnsignedByteType);
  regionTex.unpackAlignment = 1;
  const pos = new THREE.Vector2();

  const uniforms = {
    tTreeShade: { value: tex },
    uShadeInfo: { value: new THREE.Vector4(1 / EXTENT, 1, 1, 0) },
  };
  const casters = new Map(); // region key -> array of casters
  const dirty = new Set();
  const dirtyList = [];
  let uploaded = false;
  let sunX = 0;
  let sunZ = -1;
  let slope = 1;
  let lastElev = -9;

  const keyOf = (rx, rz) => rx * 100003 + rz;
  function markDirty(rx, rz) {
    const k = keyOf(rx, rz);
    if (dirty.has(k)) return;
    dirty.add(k);
    dirtyList.push(rx, rz);
  }
  function markAround(x, z, reach) {
    const rx0 = Math.floor((x - reach) / CHUNK);
    const rx1 = Math.floor((x + reach) / CHUNK);
    const rz0 = Math.floor((z - reach) / CHUNK);
    const rz1 = Math.floor((z + reach) / CHUNK);
    for (let rz = rz0; rz <= rz1; rz++) for (let rx = rx0; rx <= rx1; rx++) markDirty(rx, rz);
  }

  function reachOf(c) {
    return c.r * 1.1 + c.cy * slope + 3;
  }

  /** Lay one region (rx, rz) into the map. */
  function raster(rx, rz) {
    regionBuf.fill(0);
    const x0 = rx * CHUNK;
    const z0 = rz * CHUNK;
    for (let nz = rz - 1; nz <= rz + 1; nz++)
      for (let nx = rx - 1; nx <= rx + 1; nx++) {
        const list = casters.get(keyOf(nx, nz));
        if (!list) continue;
        for (let n = 0; n < list.length; n++) {
          const c = list[n];
          const r = c.r * 1.02;
          const long = Math.hypot(r, c.h * 0.28 * slope);
          const cx = c.x - sunX * c.cy * slope;
          const cz = c.z - sunZ * c.cy * slope;
          const reach = long + 2;
          if (cx + reach < x0 || cx - reach > x0 + CHUNK || cz + reach < z0 || cz - reach > z0 + CHUNK) continue;
          const i0 = Math.max(0, Math.floor((cx - reach - x0) / texel));
          const i1 = Math.min(RT - 1, Math.ceil((cx + reach - x0) / texel));
          const j0 = Math.max(0, Math.floor((cz - reach - z0) / texel));
          const j1 = Math.min(RT - 1, Math.ceil((cz + reach - z0) / texel));
          const dens = c.dens == null ? 1 : c.dens;
          for (let j = j0; j <= j1; j++) {
            const dz = z0 + (j + 0.5) * texel - cz;
            for (let i = i0; i <= i1; i++) {
              const dx = x0 + (i + 0.5) * texel - cx;
              const al = (dx * sunX + dz * sunZ) / long;
              const ac = (-dx * sunZ + dz * sunX) / r;
              const d2 = al * al + ac * ac;
              if (d2 >= 1.2) continue;
              const d = Math.sqrt(d2);
              const ang = Math.atan2(ac, al);
              const edge = 0.9 + 0.09 * Math.sin(ang * 5 + c.x) + 0.06 * Math.sin(ang * 9 + c.z);
              let v = 1 - sstep(edge - 0.16, edge + 0.04, d);
              if (v <= 0) continue;
              v = Math.round(255 * v * dens);
              const at = j * RT + i;
              if (v > regionBuf[at]) regionBuf[at] = v;
            }
          }
        }
      }
    // into the full picture (kept for a full upload) and onto the GPU
    const wx = (((x0 % EXTENT) + EXTENT) % EXTENT) / texel;
    const wz = (((z0 % EXTENT) + EXTENT) % EXTENT) / texel;
    for (let j = 0; j < RT; j++) data.set(regionBuf.subarray(j * RT, j * RT + RT), (wz + j) * RES + wx);
    const r = ctx.engine && ctx.engine.renderer;
    if (r && r.copyTextureToTexture) {
      pos.set(wx, wz);
      r.copyTextureToTexture(pos, regionTex, tex);
    } else tex.needsUpdate = true;
  }

  function setSun() {
    const L = ctx.field.uniforms.uSunDir.value;
    const flat = Math.hypot(L.x, L.z) || 1e-3;
    sunX = L.x / flat;
    sunZ = L.z / flat;
    slope = Math.min(3.2, flat / Math.max(L.y, 0.12));
  }
  setSun();

  return {
    uniforms,
    texture: tex,
    /** c: { x, z, r (crown radius), cy (crown centre above ground), h (height), dens? } */
    add(c) {
      const rx = Math.floor(c.x / CHUNK);
      const rz = Math.floor(c.z / CHUNK);
      const k = keyOf(rx, rz);
      let list = casters.get(k);
      if (!list) casters.set(k, (list = []));
      c._k = k;
      list.push(c);
      markAround(c.x, c.z, reachOf(c));
      return c;
    },
    addMany(arr) {
      for (const c of arr) this.add(c);
    },
    remove(c) {
      const list = casters.get(c._k);
      if (!list) return;
      const i = list.indexOf(c);
      if (i >= 0) {
        list[i] = list[list.length - 1];
        list.pop();
      }
      if (!list.length) casters.delete(c._k);
    },
    removeMany(arr) {
      for (const c of arr) this.remove(c);
    },
    /** A chunk was built: its region must be painted (and cleared of anything 2 km ago). */
    touchRegion(x0, z0) {
      markDirty(Math.floor((x0 + 1) / CHUNK), Math.floor((z0 + 1) / CHUNK));
    },
    update(budgetMs = 0.8) {
      // the sun moved: re-lay every region with shade near the runner
      const L = ctx.field.uniforms.uSunDir.value;
      const elev = Math.asin(Math.max(-1, Math.min(1, L.y)));
      if (Math.abs(elev - lastElev) > 0.03) {
        lastElev = elev;
        setSun();
        for (const k of casters.keys()) {
          const rx = Math.round(k / 100003);
          const rz = k - rx * 100003;
          markDirty(rx, rz);
          markDirty(rx + 1, rz);
          markDirty(rx - 1, rz);
          markDirty(rx, rz + 1);
          markDirty(rx, rz - 1);
        }
      }
      if (!dirtyList.length) return;
      const now = () => (ctx.platform && ctx.platform.now ? ctx.platform.now() : 0);
      const t0 = now();
      // nearest regions first
      const cam = ctx.camera.position;
      while (dirtyList.length) {
        let best = 0;
        let bd = Infinity;
        for (let i = 0; i < dirtyList.length; i += 2) {
          const d = Math.abs((dirtyList[i] + 0.5) * CHUNK - cam.x) + Math.abs((dirtyList[i + 1] + 0.5) * CHUNK - cam.z);
          if (d < bd) {
            bd = d;
            best = i;
          }
        }
        const rx = dirtyList[best];
        const rz = dirtyList[best + 1];
        dirtyList[best] = dirtyList[dirtyList.length - 2];
        dirtyList[best + 1] = dirtyList[dirtyList.length - 1];
        dirtyList.length -= 2;
        dirty.delete(keyOf(rx, rz));
        // regions far from the runner are left until they matter
        if (bd > 900) continue;
        raster(rx, rz);
        if (now() - t0 > budgetMs) break;
      }
    },
    /** After the first frame the map is on the GPU and regions can be sent alone. */
    markUploaded() {
      uploaded = true;
    },
    reset() {
      casters.clear();
      dirty.clear();
      dirtyList.length = 0;
      data.fill(0);
      tex.needsUpdate = true;
      uploaded = false;
    },
  };
}

function sstep(a, b, x) {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}
