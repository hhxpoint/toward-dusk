// Small geometry kit for the procedural figure: parametric surfaces with smooth normals (the cel terminator shows
// every facet, so normals are averaged across seams and poles), merged into ONE buffer whose vertices carry the
// joint they ride on, their paint and their ink id. No three.js geometry classes are needed at run time.

const tmp = [0, 0, 0];

/**
 * A closed-around surface: u wraps (nu vertices per ring), v runs 0..1 over nv+1 rings.
 * fn(u, v, out) writes a point. Returns { pos, nrm, idx } with outward, area-weighted smooth normals.
 */
export function surface(nu, nv, fn, { orient = true } = {}) {
  const n = nu * (nv + 1);
  const pos = new Float32Array(n * 3);
  for (let j = 0; j <= nv; j++) {
    for (let i = 0; i < nu; i++) {
      fn(i / nu, j / nv, tmp);
      const k = (i + j * nu) * 3;
      pos[k] = tmp[0];
      pos[k + 1] = tmp[1];
      pos[k + 2] = tmp[2];
    }
  }
  const idx = [];
  for (let j = 0; j < nv; j++) {
    for (let i = 0; i < nu; i++) {
      const a = i + j * nu;
      const b = ((i + 1) % nu) + j * nu;
      const c = i + (j + 1) * nu;
      const d = ((i + 1) % nu) + (j + 1) * nu;
      idx.push(a, c, b, b, c, d);
    }
  }
  const nrm = normalsOf(pos, idx);
  // poles: a ring that has collapsed to a point gets one shared normal
  for (let j = 0; j <= nv; j += nv) {
    let spread = 0;
    const k0 = j * nu * 3;
    for (let i = 1; i < nu; i++) {
      const k = (i + j * nu) * 3;
      spread = Math.max(spread, Math.abs(pos[k] - pos[k0]) + Math.abs(pos[k + 1] - pos[k0 + 1]) + Math.abs(pos[k + 2] - pos[k0 + 2]));
    }
    if (spread < 1e-6) {
      let x = 0,
        y = 0,
        z = 0;
      for (let i = 0; i < nu; i++) {
        const k = (i + j * nu) * 3;
        x += nrm[k];
        y += nrm[k + 1];
        z += nrm[k + 2];
      }
      const l = Math.hypot(x, y, z) || 1;
      for (let i = 0; i < nu; i++) {
        const k = (i + j * nu) * 3;
        nrm[k] = x / l;
        nrm[k + 1] = y / l;
        nrm[k + 2] = z / l;
      }
    }
  }
  const mesh = { pos, nrm, idx };
  if (orient) orientOut(mesh);
  return mesh;
}

/** Area-weighted vertex normals of an indexed triangle list. */
export function normalsOf(pos, idx) {
  const nrm = new Float32Array(pos.length);
  for (let t = 0; t < idx.length; t += 3) {
    const a = idx[t] * 3;
    const b = idx[t + 1] * 3;
    const c = idx[t + 2] * 3;
    const ux = pos[b] - pos[a],
      uy = pos[b + 1] - pos[a + 1],
      uz = pos[b + 2] - pos[a + 2];
    const vx = pos[c] - pos[a],
      vy = pos[c + 1] - pos[a + 1],
      vz = pos[c + 2] - pos[a + 2];
    const nx = uy * vz - uz * vy;
    const ny = uz * vx - ux * vz;
    const nz = ux * vy - uy * vx;
    for (const k of [a, b, c]) {
      nrm[k] += nx;
      nrm[k + 1] += ny;
      nrm[k + 2] += nz;
    }
  }
  for (let k = 0; k < nrm.length; k += 3) {
    const l = Math.hypot(nrm[k], nrm[k + 1], nrm[k + 2]) || 1;
    nrm[k] /= l;
    nrm[k + 1] /= l;
    nrm[k + 2] /= l;
  }
  return nrm;
}

/** Make normals point away from the centroid (and the winding agree), for closed round parts. */
function orientOut(mesh) {
  const { pos, nrm, idx } = mesh;
  let cx = 0,
    cy = 0,
    cz = 0;
  const n = pos.length / 3;
  for (let k = 0; k < pos.length; k += 3) {
    cx += pos[k];
    cy += pos[k + 1];
    cz += pos[k + 2];
  }
  cx /= n;
  cy /= n;
  cz /= n;
  let s = 0;
  for (let k = 0; k < pos.length; k += 3) s += nrm[k] * (pos[k] - cx) + nrm[k + 1] * (pos[k + 1] - cy) + nrm[k + 2] * (pos[k + 2] - cz);
  if (s < 0) {
    for (let k = 0; k < nrm.length; k++) nrm[k] = -nrm[k];
    for (let t = 0; t < idx.length; t += 3) {
      const b = idx[t + 1];
      idx[t + 1] = idx[t + 2];
      idx[t + 2] = b;
    }
  }
}

/**
 * Stacked elliptical rings: list of [y, rx, rz, cx = 0, cz = 0]. A ring of radius 0 is a pole.
 * Ring points: (cx + rx sin a, y, cz + rz cos a) — a = 0 points to +Z (the back of the figure).
 */
export function rings(list, seg) {
  return surface(seg, list.length - 1, (u, v, out) => {
    const r = list[Math.round(v * (list.length - 1))];
    const a = u * Math.PI * 2;
    out[0] = (r[3] || 0) + r[1] * Math.sin(a);
    out[1] = r[0];
    out[2] = (r[4] || 0) + r[2] * Math.cos(a);
  });
}

/** An ellipsoid centred on (cx, cy, cz). */
export function ellipsoid(rx, ry, rz, seg = 14, nv = 9, cx = 0, cy = 0, cz = 0) {
  return surface(seg, nv, (u, v, out) => {
    const a = u * Math.PI * 2;
    const b = v * Math.PI;
    const s = Math.sin(b);
    out[0] = cx + rx * s * Math.sin(a);
    out[1] = cy + ry * Math.cos(b);
    out[2] = cz + rz * s * Math.cos(a);
  });
}

/** A tapered capsule hanging from the origin down -Y: radius r0 at the top, r1 at y = -len. */
export function capsule(len, r0, r1, seg = 10, capRings = 3) {
  const list = [];
  for (let k = capRings; k >= 1; k--) {
    const a = (k / capRings) * (Math.PI / 2);
    list.push([r0 * Math.sin(a) * 0.85, r0 * Math.cos(a), r0 * Math.cos(a)]);
  }
  list.push([0, r0, r0]);
  list.push([-len * 0.5, (r0 + r1) * 0.5 * 1.02, (r0 + r1) * 0.5 * 1.02]);
  list.push([-len, r1, r1]);
  for (let k = 1; k <= capRings; k++) {
    const a = (k / capRings) * (Math.PI / 2);
    list.push([-len - r1 * Math.sin(a) * 0.85, r1 * Math.cos(a), r1 * Math.cos(a)]);
  }
  return rings(list, seg);
}

/** A lathe of [r, y] points (healing's hat profile), around Y. */
export function lathe(profile, seg) {
  return rings(
    profile.map(([r, y]) => [y, r, r]),
    seg,
  );
}

/** Collects parts into one geometry: each vertex knows its joint, paint, ink id, sheet flag and emissive channel. */
export class Builder {
  constructor() {
    this.pos = [];
    this.nrm = [];
    this.out = [];
    this.info = [];
    this.lit = [];
    this.shade = [];
    this.idx = [];
    this.count = 0;
  }

  /**
   * Add a mesh riding on `joint` painted as `part` ({ paint:[lit, shade], id, emit }).
   * m: optional THREE.Matrix4 placing the mesh in the joint's space (rotation + translation + uniform scale).
   * outFn(p, n, o): optional, the outline direction (default the normal) for the forward tier's hull.
   */
  add(mesh, joint, part, { m = null, sheet = 0, outFn = null } = {}) {
    const base = this.count;
    const e = m ? m.elements : null;
    const p = [0, 0, 0];
    const n = [0, 0, 0];
    const o = [0, 0, 0];
    for (let k = 0; k < mesh.pos.length; k += 3) {
      p[0] = mesh.pos[k];
      p[1] = mesh.pos[k + 1];
      p[2] = mesh.pos[k + 2];
      n[0] = mesh.nrm[k];
      n[1] = mesh.nrm[k + 1];
      n[2] = mesh.nrm[k + 2];
      o[0] = n[0];
      o[1] = n[1];
      o[2] = n[2];
      if (outFn) outFn(p, n, o);
      if (e) {
        xf(e, p, 1);
        xf(e, n, 0);
        xf(e, o, 0);
        norm(n);
      }
      this.pos.push(p[0], p[1], p[2]);
      this.nrm.push(n[0], n[1], n[2]);
      this.out.push(o[0], o[1], o[2]);
      this.info.push(joint, sheet, part.id, part.emit || 0);
      this.lit.push(...part.paint[0]);
      this.shade.push(...part.paint[1]);
      this.count++;
    }
    for (const i of mesh.idx) this.idx.push(base + i);
    return this;
  }

  build(THREE) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nrm, 3));
    g.setAttribute('aOut', new THREE.Float32BufferAttribute(this.out, 3));
    g.setAttribute('aInfo', new THREE.Float32BufferAttribute(this.info, 4));
    g.setAttribute('aLit', new THREE.Float32BufferAttribute(this.lit, 3));
    g.setAttribute('aShade', new THREE.Float32BufferAttribute(this.shade, 3));
    g.setIndex(this.idx);
    // everything moves on joints: bounds are meaningless, the mesh is never frustum-culled
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 1, 0), 50);
    return g;
  }
}

function xf(e, v, w) {
  const x = v[0],
    y = v[1],
    z = v[2];
  v[0] = e[0] * x + e[4] * y + e[8] * z + e[12] * w;
  v[1] = e[1] * x + e[5] * y + e[9] * z + e[13] * w;
  v[2] = e[2] * x + e[6] * y + e[10] * z + e[14] * w;
}

function norm(v) {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  v[0] /= l;
  v[1] /= l;
  v[2] /= l;
}
