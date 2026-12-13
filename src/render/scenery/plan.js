// What stands beside each stretch, decided when the stretch is planned (~1 km ahead) so the land can be shaped for
// it in time (pads under houses, blocks under fences, walls, mills and sheep), and built when it comes near.
//
// planStretch(ctx, seg, P, q): fills P.items (plain data: kind, world position, sizes, seeds) and registers one land
// feature for all of the stretch's footprints. buildItems(...): a generator writing every item into the stretch's
// builder (solid) and water store, collecting chimney tops for the smoke.

import { CFG } from '../../core/config.js';
import { rng } from './geom.js';
import { Site } from './site.js';
import { WALLS, ROOFS, SLATE, SHUTTERS, DOORS, C } from './palette.js';
import { house, chapel, hut, boathouse } from './houses.js';
import * as T from './things.js';
import { waterDisc } from './water.js';

const EDGE = CFG.pathHalf;
const TAU = Math.PI * 2;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

/** The s range beside a stretch where things may stand (clear of both junctions and the roads that meet there). */
function span(seg, far = false) {
  const a = seg.first ? -70 : far ? 34 : 16;
  const b = seg.L - (far ? 34 : 18);
  return [a, b];
}

// ------------------------------------------------------------------------------------------------ the village
function* planVillage(site, P, r, q) {
  const seg = site.seg;
  const [sA, sB] = span(seg);
  let chapelLeft = r() < 0.55 && seg.L > 140;
  const chapelSide = r() < 0.5 ? -1 : 1;
  const walls = [];
  // a fountain on a little square near one of the junctions
  if (r() < 0.75) {
    const atStart = r() < 0.5;
    const s = atStart ? sA + 6 : sB - 6;
    const side = r() < 0.5 ? -1 : 1;
    const x = side * (EDGE + 6.2);
    const f = site.at(s, x);
    if (site.fits(f.px, f.pz, 0, 3.6, 3.6, { gap: 0.3 })) {
      const y = clamp(site.heightAt(f.px, f.pz), seg.height(s) - 0.2, seg.height(s) + 0.6);
      site.take(f.px, f.pz, 0, 3.6, 3.6);
      site.pad(f.px, f.pz, 0, 3.4, 3.4, { y, margin: 2.5 });
      P.items.push({ type: 'fountain', x: f.px, y, z: f.pz, seed: r() });
      if (r() < 0.8) {
        const fb = site.at(s + 3.2, x - side * 2.6);
        P.items.push({ type: 'bench', x: fb.px, z: fb.pz, yaw: site.faceRoad(s, x) + Math.PI / 2, seed: r() });
      }
    }
  }
  for (const side of [-1, 1]) {
    let s = sA + r.range(0, 5);
    let prev = null;
    while (s < sB - 6) {
      if (site.clock.over()) {
        yield;
        site.clock.start();
      }
      // the chapel, now and then: set further back, its gable to the street, a tower at its side
      if (chapelLeft && side === chapelSide && s > sA + 25 && s < sB - 25) {
        const set = r.range(5, 8);
        const sc = s + 6;
        const x = side * (EDGE + set + 6.8);
        const f = site.at(sc, x);
        const yaw = site.faceRoad(sc, x);
        // the footprint's middle is 2 m along the chapel's own x from its origin (the tower stands to one side)
        const cx = f.px + Math.cos(yaw) * 2;
        const cz = f.pz - Math.sin(yaw) * 2;
        if (!site.nearGap(sc, 10) && site.fits(cx, cz, yaw, 5.8, 7.0, { gap: 0.6 })) {
          const y = clamp(site.heightAt(f.px, f.pz), seg.height(sc) - 0.3, seg.height(sc) + 1.0) + 0.05;
          site.take(cx, cz, yaw, 6.2, 7.4);
          site.pad(cx, cz, yaw, 6.0, 7.2, { y, margin: 3.5 });
          P.items.push({ type: 'chapel', x: f.px, y, z: f.pz, yaw, wall: WALLS[0], roof: r() < 0.6 ? SLATE : ROOFS[1], seed: r() });
          chapelLeft = false;
          prev = null;
          s = sc + 8 + r.range(2, 5);
          continue;
        }
      }
      const W = r.range(6.6, 9.8);
      const D = r.range(5.8, 7.6);
      const set = r.range(2.6, 4.6);
      const sc = s + W / 2;
      if (sc + W / 2 > sB) break;
      const xc = side * (EDGE + set + D / 2);
      const f = site.at(sc, xc);
      const px = f.px;
      const pz = f.pz;
      const yaw = site.faceRoad(sc, xc);
      if (site.nearGap(sc, W / 2 + 2) || !site.fits(px, pz, yaw, W / 2, D / 2, { gap: 0.5 })) {
        s += 2.5;
        prev = null;
        continue;
      }
      const roadY = seg.height(sc);
      const y = clamp(site.heightAt(px, pz), roadY - 0.3, roadY + 1.0) + 0.05;
      site.take(px, pz, yaw, W / 2 + 0.3, D / 2 + 0.3);
      site.pad(px, pz, yaw, W / 2 + 0.25, D / 2 + 0.25, { y, margin: 3.2 });
      // the front yard: nothing tall grows between the house and the street
      const fy = site.at(sc, side * (EDGE + set / 2 + 0.2));
      site.pad(fy.px, fy.pz, yaw, W / 2, set / 2, { clear: false, grow: 0.75, margin: 0.4 });
      const storeys = r() < 0.55 ? 2 : 1;
      P.items.push({
        type: 'house',
        x: px,
        y,
        z: pz,
        yaw,
        w: W,
        d: D,
        storeys,
        roof: r.pick(['side', 'side', 'front', 'hip', 'side']),
        wall: r.pick(WALLS),
        roofC: r() < 0.07 ? SLATE : r.pick(ROOFS),
        door: r.pick(DOORS),
        shutter: r.pick(SHUTTERS),
        shutters: r() < 0.62,
        boxes: r() < 0.6,
        seed: r(),
        smoke: r() < 0.55,
      });
      // between this house and the last: a yard wall with a gate, a washing line behind it
      const s0 = s;
      if (prev && s0 - prev.end > 2.2) {
        const xw = side * (EDGE + Math.min(prev.set, set) + 0.5);
        const a = site.at(prev.end + 0.25, xw);
        const ax = a.px;
        const az = a.pz;
        const bpt = site.at(s0 - 0.25, xw);
        const ok = site.fits((ax + bpt.px) / 2, (az + bpt.pz) / 2, yaw + Math.PI / 2, 0.3, (s0 - prev.end) / 2 - 0.4, { gap: 0.1, r: 0.2 });
        if (ok) {
          const wy = Math.min(prev.y, y);
          const w = { type: 'yardwall', ax, az, bx: bpt.px, bz: bpt.pz, y: wy, h: r.range(1.35, 1.8), gate: s0 - prev.end > 3, gateAt: (r() - 0.5) * Math.max(0, s0 - prev.end - 3) * 0.5, wall: prev.wall, roof: prev.roof, seed: r() };
          P.items.push(w);
          walls.push(w);
          site.pad((ax + bpt.px) / 2, (az + bpt.pz) / 2, yaw + Math.PI / 2, 0.35, (s0 - prev.end) / 2, { margin: 0.6 });
          if (s0 - prev.end > 4.2 && r() < 0.65) {
            const xl = side * (EDGE + Math.max(prev.set, set) + 2.0);
            const la = site.at(prev.end + 0.8, xl);
            const lb = site.at(s0 - 0.8, xl);
            if (site.fits((la.px + lb.px) / 2, (la.pz + lb.pz) / 2, yaw, (s0 - prev.end) / 2 - 0.6, 0.4, { gap: 0.1, r: 0.2 })) {
              P.items.push({ type: 'laundry', ax: la.px, az: la.pz, bx: lb.px, bz: lb.pz, seed: r() });
              site.take((la.px + lb.px) / 2, (la.pz + lb.pz) / 2, yaw, (s0 - prev.end) / 2 - 0.6, 0.4);
            }
          }
        }
      }
      // a barrel or a bench by some doors
      if (r() < 0.35) {
        const bs = sc + (r() < 0.5 ? -1 : 1) * (W / 2 - 0.6);
        const bf = site.at(bs, side * (EDGE + set - 0.55));
        if (site.fits(bf.px, bf.pz, yaw, 0.4, 0.4, { gap: 0.05, r: 0.2 })) {
          P.items.push(r() < 0.5 ? { type: 'barrel', x: bf.px, z: bf.pz, seed: r() } : { type: 'bench', x: bf.px, z: bf.pz, yaw, seed: r() });
          site.take(bf.px, bf.pz, yaw, 0.5, 0.5);
        }
      }
      // now and then a second house behind, the village running on back from the street
      if (q.detail > 0.7 && r() < 0.32) {
        const D2 = r.range(6, 8);
        const W2 = r.range(7, 10);
        const x2 = side * (EDGE + set + D + r.range(4, 7) + D2 / 2);
        const f2 = site.at(sc + r.range(-2, 2), x2);
        const yaw2 = yaw + (r() < 0.3 ? Math.PI / 2 : 0);
        if (site.fits(f2.px, f2.pz, yaw2, W2 / 2, D2 / 2, { gap: 0.8 })) {
          const y2 = clamp(site.heightAt(f2.px, f2.pz), roadY - 0.5, roadY + 2.5) + 0.05;
          site.take(f2.px, f2.pz, yaw2, W2 / 2 + 0.3, D2 / 2 + 0.3);
          site.pad(f2.px, f2.pz, yaw2, W2 / 2 + 0.25, D2 / 2 + 0.25, { y: y2, margin: 3 });
          P.items.push({ type: 'house', x: f2.px, y: y2, z: f2.pz, yaw: yaw2, w: W2, d: D2, storeys: 2, roof: r.pick(['side', 'front', 'hip']), wall: r.pick(WALLS), roofC: r.pick(ROOFS), door: r.pick(DOORS), shutter: r.pick(SHUTTERS), shutters: r() < 0.5, boxes: r() < 0.3, seed: r(), smoke: r() < 0.5 });
        }
      }
      prev = { end: s + W, set, y, wall: P.items[P.items.length - 1].wall || WALLS[0], roof: ROOFS[0] };
      const last = P.items.find((it) => it.type === 'house' && it.x === px && it.z === pz);
      if (last) {
        prev.wall = last.wall;
        prev.roof = last.roofC;
      }
      s += W + r.range(1.4, 6.5);
    }
  }
  // a cat asleep on one of the yard walls
  if (walls.length && r() < 0.8) {
    const w = r.pick(walls);
    const t = 0.25 + r() * 0.5;
    P.items.push({ type: 'cat', x: w.ax + (w.bx - w.ax) * t, z: w.az + (w.bz - w.az) * t, y: w.y + w.h + 0.16, yaw: r() * TAU, seed: r() });
  }
}

// ------------------------------------------------------------------------------------------------ fields
/** Take a polyline's footprint (if nothing of ours is in the way) and pad it. */
function claimLine(site, pts, half) {
  for (let i = 0; i + 1 < pts.length; i++) {
    const [ax, az] = pts[i];
    const [bx, bz] = pts[i + 1];
    const yaw = Math.atan2(bx - ax, bz - az);
    const len = Math.hypot(bx - ax, bz - az);
    for (const t of site.taken) {
      const dx = (ax + bx) / 2 - t.x;
      const dz = (az + bz) / 2 - t.z;
      if (Math.hypot(dx, dz) < len / 2 + Math.hypot(t.hx, t.hz) + 0.3) {
        // a closer look: the segment against the footprint's circle
        const r = Math.hypot(t.hx, t.hz) + half;
        const l2 = len * len;
        let u = ((t.x - ax) * (bx - ax) + (t.z - az) * (bz - az)) / l2;
        u = Math.max(0, Math.min(1, u));
        if (Math.hypot(ax + (bx - ax) * u - t.x, az + (bz - az) * u - t.z) < r) return false;
      }
    }
    void yaw;
  }
  for (let i = 0; i + 1 < pts.length; i++) {
    const [ax, az] = pts[i];
    const [bx, bz] = pts[i + 1];
    const yaw = Math.atan2(bx - ax, bz - az);
    const len = Math.hypot(bx - ax, bz - az);
    site.take((ax + bx) / 2, (az + bz) / 2, yaw + Math.PI / 2, len / 2, half);
    site.pad((ax + bx) / 2, (az + bz) / 2, yaw + Math.PI / 2, len / 2 + 0.2, half, { margin: 0.3, fringe: 0.3 });
  }
  return true;
}

/** A windmill: far out on high ground, or near the road among the wheat. */
function* windmillSpot(site, P, r, near) {
  const seg = site.seg;
  const [sA, sB] = span(seg, true);
  let best = null;
  for (let k = 0; k < 10; k++) {
    if (site.clock.over()) {
      yield;
      site.clock.start();
    }
    const side = r() < 0.5 ? -1 : 1;
    const s = r.range(sA, Math.max(sA + 1, sB));
    const x = side * (near ? r.range(18, 32) : r.range(60, 135));
    const f = site.at(s, x);
    if (!site.fits(f.px, f.pz, 0, 3.2, 3.2, { gap: 1, r: 1 })) continue;
    const y = site.heightAt(f.px, f.pz);
    const score = near ? -Math.abs(x) * 0.1 + r() : y + r() * 2;
    if (!best || score > best.score) best = { s, x, px: f.px, pz: f.pz, y, score };
  }
  if (!best) return;
  const yaw = site.faceRoad(best.s, best.x);
  site.take(best.px, best.pz, 0, 3.4, 3.4);
  site.pad(best.px, best.pz, 0, 3.0, 3.0, { y: best.y, margin: 3 });
  P.items.push({ type: 'windmill', x: best.px, y: best.y, z: best.pz, yaw: yaw + (r() - 0.5) * 0.5, seed: r(), near });
}

// ------------------------------------------------------------------------------------------------ per place
// Each side of the road is walked from one end to the other, putting something down every so often from the
// place's own menu (weights), so the roadside is lived-in all along rather than in lumps. The rarer, bigger things
// (a windmill, a mill, a hut, a boathouse) are placed first.

const pickW = (r, menu) => {
  let total = 0;
  for (const m of menu) total += m[0];
  let x = r() * total;
  for (const m of menu) if ((x -= m[0]) <= 0) return m[1];
  return menu[menu.length - 1][1];
};

function* walkSides(site, P, r, q, menu, gap = [10, 26]) {
  const [sA, sB] = span(site.seg);
  for (const side of [-1, 1]) {
    let s = sA + r.range(0, gap[0]);
    while (s < sB - 2) {
      if (site.clock.over()) {
        yield;
        site.clock.start();
      }
      const fn = pickW(r, menu);
      const used = yield* fn(site, P, r, q, side, s, sB);
      s += Math.max(4, used || 0) + r.range(gap[0], gap[1]) / (0.55 + 0.45 * q.detail);
    }
  }
}

/** A run of fence (or dry-stone wall) beside the road from s, sometimes turning away from it up the field. */
function* runAt(site, P, r, q, side, s0, sB, wall) {
  const x = side * (wall ? r.range(9, 14) : r.range(7.4, 9.6));
  const len = Math.min(sB - s0, r.range(18, wall ? 54 : 42));
  if (len < 10) return 0;
  const pts = [];
  for (let s = s0; s <= s0 + len + 0.01; s += 4) {
    const f = site.at(s, x);
    if (site.nearGap(s, 5) || !site.freeAt(f.px, f.pz, 0.4)) {
      if (pts.length > 2) break;
      pts.length = 0;
      continue;
    }
    pts.push([f.px, f.pz]);
  }
  if (pts.length > 3 && r() < 0.55) {
    const sEnd = s0 + (pts.length - 1) * 4;
    const out = r.range(10, 34);
    for (let d = 4; d <= out; d += 4) {
      const f = site.at(sEnd, x + side * d);
      if (!site.freeAt(f.px, f.pz, 0.4)) break;
      pts.push([f.px, f.pz]);
    }
  }
  if (pts.length < 3 || !claimLine(site, pts, wall ? 0.45 : 0.25)) return 0;
  P.items.push({ type: wall ? 'drywall' : 'fence', pts, seed: r() });
  yield;
  return len;
}
const fenceAt = (site, P, r, q, side, s, sB) => runAt(site, P, r, q, side, s, sB, false);
const wallAt = (site, P, r, q, side, s, sB) => runAt(site, P, r, q, side, s, sB, true);

/** Put one thing of `type` near (s, x); returns true when it found room. */
function putAt(site, P, r, type, s, x, half, o = {}) {
  for (let k = 0; k < 4; k++) {
    const ss = s + (k ? r.range(-3, 3) : 0);
    const xx = x + (k ? r.range(-1.5, 1.5) * Math.sign(x) : 0);
    if (Math.abs(xx) < EDGE + 3 + half * 0.5 - (o.near ? 1.0 : 0)) continue;
    const f = site.at(ss, xx);
    const yaw = o.face ? site.faceRoad(ss, xx) + (r() - 0.5) * (o.turn ?? 0.5) : r() * TAU;
    if (site.nearGap(ss, 3) || !site.fits(f.px, f.pz, yaw, half, half, { gap: 0.25, r: 0.3 })) continue;
    site.take(f.px, f.pz, yaw, half, half);
    if (o.pad !== false) site.pad(f.px, f.pz, yaw, half * 0.8, half * 0.8, { margin: 0.3, clear: o.clear ?? true, grow: o.grow ?? 1 });
    P.items.push({ type, x: f.px, z: f.pz, yaw, seed: r(), ...(o.extra || null) });
    return true;
  }
  return false;
}

function* flockAt(site, P, r, q, side, s) {
  const c = site.at(s + 6, side * r.range(11, 32));
  const n = Math.round(r.int(3, 7) * (0.55 + 0.45 * q.detail));
  for (let i = 0; i < n; i++) {
    for (let tries = 0; tries < 5; tries++) {
      const a = r() * TAU;
      const d = Math.sqrt(r()) * 6.5;
      const x = c.px + Math.cos(a) * d;
      const z = c.pz + Math.sin(a) * d;
      const yaw = r() * TAU;
      if (!site.fits(x, z, yaw, 0.45, 0.8, { gap: 0.25, r: 0.3 })) continue;
      site.take(x, z, yaw, 0.45, 0.8);
      site.pad(x, z, yaw, 0.4, 0.75, { clear: false, grow: 0.55, margin: 0.2 });
      P.items.push({ type: 'sheep', x, z, yaw, seed: r(), scale: r() < 0.22 ? 0.66 : 0.95 + r() * 0.12 });
      break;
    }
  }
  yield;
  return 12;
}

function* stonesAt(site, P, r, q, side, s) {
  const c = site.at(s, side * r.range(7.5, 22));
  const n = r.int(2, 5);
  const spread = r.range(1.5, 4);
  for (let i = 0; i < n; i++) {
    const a = r() * TAU;
    const d = spread * Math.sqrt(r());
    const x = c.px + Math.cos(a) * d;
    const z = c.pz + Math.sin(a) * d;
    const size = i < 2 ? r.range(0.45, 1.1) : r.range(0.16, 0.4);
    if (!site.fits(x, z, 0, size, size, { gap: 0.1, r: 0.2 })) continue;
    site.take(x, z, 0, size, size);
    site.pad(x, z, 0, size * 0.8, size * 0.8, { margin: 0.2 });
    P.items.push({ type: 'stone', x, z, size, seed: r() });
  }
  yield;
  return 6;
}

function* benchAt(site, P, r, q, side, s) {
  putAt(site, P, r, 'bench', s, side * r.range(6.7, 7.6), 1.0, { face: true, turn: 0.2, near: true });
  yield;
  return 3;
}

function* stookFieldAt(site, P, r, q, side, s0, sB) {
  const len = Math.min(sB - s0, r.range(14, 26));
  if (len < 8) return 0;
  P.stooks = P.stooks || 0;
  if (P.stooks > 34 * q.detail) return 0;
  const rows = r.int(2, 3);
  const x0 = r.range(7.6, 10);
  for (let j = 0; j < rows; j++) {
    const x = side * (x0 + j * 4.4 + r() * 0.6);
    for (let s = s0; s < s0 + len; s += 3.5 + r() * 0.9) {
      const f = site.at(s, x + (r() - 0.5) * 0.6);
      if (!site.fits(f.px, f.pz, 0, 0.6, 0.6, { gap: 0.2, r: 0.3 })) continue;
      site.take(f.px, f.pz, 0, 0.6, 0.6);
      site.pad(f.px, f.pz, 0, 0.5, 0.5, { margin: 0.2 });
      P.items.push({ type: 'stook', x: f.px, z: f.pz, seed: r() });
      P.stooks++;
      if (site.clock.over()) {
        yield;
        site.clock.start();
      }
    }
  }
  return len;
}

function* oneAt(site, P, r, q, side, s, type, x0, x1, half, o) {
  putAt(site, P, r, type, s, side * r.range(x0, x1), half, o);
  yield;
  return half * 2;
}
const scarecrowAt = (site, P, r, q, side, s) => oneAt(site, P, r, q, side, s, 'scarecrow', 8, 18, 0.9, { face: true });
const haystackAt = (site, P, r, q, side, s) => oneAt(site, P, r, q, side, s, 'haystack', 12, 28, 2.2, {});
const ladderAt = (site, P, r, q, side, s) => oneAt(site, P, r, q, side, s, 'ladder', 7.5, 14, 1.0, {});
const cairnAt = (site, P, r, q, side, s) => oneAt(site, P, r, q, side, s, 'cairn', 6.8, 16, 0.9, {});
const woodpileAt = (site, P, r, q, side, s) => oneAt(site, P, r, q, side, s, 'woodpile', 7.2, 10, 1.9, { face: true, turn: 0.3 });
const logAt = (site, P, r, q, side, s) => oneAt(site, P, r, q, side, s, 'log', 7.5, 16, 2.2, {});

function* harvestAt(site, P, r, q, side, s) {
  // a few baskets and crates of fruit set down together, a ladder standing by
  const x = side * r.range(7, 11);
  const n = r.int(2, 4);
  for (let i = 0; i < n; i++) putAt(site, P, r, r() < 0.55 ? 'basket' : 'crate', s + i * 0.9 + r() * 0.4, x + side * r.range(-0.6, 0.8), 0.42, {});
  if (r() < 0.5) putAt(site, P, r, 'ladder', s + n * 0.9 + 1.5, x + side * 1.5, 1.0, {});
  yield;
  return n + 3;
}

function* stumpsAt(site, P, r, q, side, s) {
  const n = r.int(2, 4);
  for (let i = 0; i < n; i++) putAt(site, P, r, 'stump', s + r.range(0, 6), side * r.range(6.8, 15), 0.6, {});
  yield;
  return 6;
}

function* planMeadow(site, P, r, q) {
  if (r() < 0.45) yield* windmillSpot(site, P, r, false);
  yield* walkSides(site, P, r, q, [[3, fenceAt], [2, wallAt], [2.2, flockAt], [1.6, stonesAt], [0.35, benchAt], [0.3, haystackAt]], [8, 24]);
}

function* planOrchard(site, P, r, q) {
  yield* walkSides(site, P, r, q, [[2.5, harvestAt], [1.6, ladderAt], [1.4, fenceAt], [0.4, benchAt], [0.5, wallAt]], [10, 24]);
}

function* planBrook(site, P, r, q) {
  const brooks = P.brooks.filter((b) => b.style === 'brook');
  if (brooks.length) {
    // a mill with a water wheel on one brook, a footbridge over another (or the same, further along)
    yield* millOn(site, P, r, r.pick(brooks));
    yield* footbridgeOn(site, P, r, r.pick(brooks));
  }
  yield* walkSides(site, P, r, q, [[2, wallAt], [1.4, fenceAt], [1.6, flockAt], [2, stonesAt], [0.3, benchAt]], [10, 28]);
}

function* planWheat(site, P, r, q) {
  if (r() < 0.85) yield* windmillSpot(site, P, r, true);
  yield* walkSides(site, P, r, q, [[2.4, stookFieldAt], [1.6, scarecrowAt], [1.2, haystackAt], [1.0, fenceAt]], [8, 24]);
}

function* planWoods(site, P, r, q) {
  if (r() < 0.75) {
    const seg = site.seg;
    const [sA, sB] = span(seg);
    for (let k = 0; k < 8; k++) {
      if (site.clock.over()) {
        yield;
        site.clock.start();
      }
      const side = r() < 0.5 ? -1 : 1;
      const s = r.range(sA + 6, sB - 6);
      const x = side * r.range(10, 15);
      const f = site.at(s, x);
      const yaw = site.faceRoad(s, x) + (r() - 0.5) * 0.4;
      if (site.nearGap(s, 6) || !site.fits(f.px, f.pz, yaw, 3.2, 2.7, { gap: 0.6 })) continue;
      const y = site.heightAt(f.px, f.pz) + 0.05;
      site.take(f.px, f.pz, yaw, 3.6, 3.1);
      site.pad(f.px, f.pz, yaw, 3.0, 2.6, { y, margin: 2.5 });
      P.items.push({ type: 'hut', x: f.px, y, z: f.pz, yaw, seed: r() });
      // the chopping block by its door, a woodpile along its side
      putAt(site, P, r, 'stump', s + 2.6, x - Math.sign(x) * 3.4, 0.5, { extra: { axe: true } });
      putAt(site, P, r, 'woodpile', s - 4.4, x, 1.9, { face: true, turn: 0.2 });
      break;
    }
  }
  yield* walkSides(site, P, r, q, [[3, stumpsAt], [1.5, woodpileAt], [1.6, logAt], [1.2, stonesAt]], [8, 22]);
}

function* planRidge(site, P, r, q) {
  if (r() < 0.7) {
    const [sA, sB] = span(site.seg);
    const side = r() < 0.5 ? -1 : 1;
    putAt(site, P, r, 'shrine', r.range(sA + 10, sB - 10), side * r.range(6.9, 8.5), 1.0, { face: true, turn: 0.15, near: true });
    yield;
  }
  yield* walkSides(site, P, r, q, [[2.4, cairnAt], [2.6, stonesAt], [1.2, wallAt], [0.5, benchAt]], [8, 24]);
}

/** Along a brook's course: the point at lateral distance t (index space), its frame. */
function courseAt(br, t) {
  const i = Math.max(br.iA, Math.min(br.iB - 1, br.i0 + Math.round(t / 4)));
  const p = br.points[i];
  const q = br.points[i + 1];
  let tx = q[0] - p[0];
  let tz = q[1] - p[1];
  const l = Math.hypot(tx, tz) || 1;
  tx /= l;
  tz /= l;
  return { i, x: (p[0] + q[0]) / 2, z: (p[1] + q[1]) / 2, tx, tz, nx: -tz, nz: tx, level: (br.levels[i] + br.levels[i + 1]) / 2, half: (br.halfs[i] + br.halfs[i + 1]) / 2 };
}

function* millOn(site, P, r, br) {
  for (let k = 0; k < 6; k++) {
    const t = (r() < 0.5 ? -1 : 1) * r.range(14, 34);
    if (site.clock.over()) {
      yield;
      site.clock.start();
    }
    if (t / 4 + br.i0 < br.iA + 2 || t / 4 + br.i0 > br.iB - 2) continue;
    const c = courseAt(br, t);
    const side = r() < 0.5 ? -1 : 1;
    const W = 6.5;
    const D = 5.5;
    const off = c.half + 1.6 + D / 2;
    const hx = c.x + c.nx * off * side;
    const hz = c.z + c.nz * off * side;
    // the house's long side along the brook, its front (+z) facing it
    const yaw = Math.atan2(-c.nx * side, -c.nz * side);
    if (!site.fits(hx, hz, yaw, W / 2, D / 2, { gap: 0.5 })) continue;
    const y = Math.max(site.heightAt(hx, hz), c.level + 0.5);
    site.take(hx, hz, yaw, W / 2 + 0.4, D / 2 + 0.4);
    site.pad(hx, hz, yaw, W / 2 + 0.2, D / 2 + 0.2, { y, margin: 2.5 });
    const R = 1.75;
    const wx = c.x + c.nx * (c.half - 0.25) * side;
    const wz = c.z + c.nz * (c.half - 0.25) * side;
    P.items.push({ type: 'mill', x: hx, y, z: hz, yaw, w: W, d: D, wheel: { x: wx, y: c.level + R - 0.4, z: wz, R, fx: c.tx * br.flow, fz: c.tz * br.flow, nx: c.nx * side, nz: c.nz * side }, seed: r() });
    site.take(wx, wz, yaw, 1.2, 2.0);
    return;
  }
}

function* footbridgeOn(site, P, r, br) {
  for (let k = 0; k < 6; k++) {
    const t = (r() < 0.5 ? -1 : 1) * r.range(20, 46);
    if (site.clock.over()) {
      yield;
      site.clock.start();
    }
    if (t / 4 + br.i0 < br.iA + 2 || t / 4 + br.i0 > br.iB - 2) continue;
    const c = courseAt(br, t);
    const reach = c.half + 2.2;
    const ax = c.x - c.nx * reach;
    const az = c.z - c.nz * reach;
    const bx = c.x + c.nx * reach;
    const bz = c.z + c.nz * reach;
    const yaw = Math.atan2(bx - ax, bz - az);
    let clash = false;
    for (const tk of site.taken) if (Math.hypot(tk.x - c.x, tk.z - c.z) < reach + Math.hypot(tk.hx, tk.hz)) clash = true;
    if (clash) continue;
    site.take(c.x, c.z, yaw + Math.PI / 2, 0.8, reach);
    site.pad(c.x, c.z, yaw + Math.PI / 2, 0.75, reach, { margin: 0.3, clear: false, grow: 0.3 });
    P.items.push({ type: 'footbridge', ax, az, bx, bz, seed: r() });
    return;
  }
}

function* planLake(site, P, r, q) {
  const seg = site.seg;
  const terrain = site.terrain;
  const S = {};
  // a jetty off the boardwalk or two, a boat or two tied up at its end
  const jetties = r.int(1, 2);
  for (let k = 0; k < jetties; k++) {
    for (let tries = 0; tries < 8; tries++) {
      if (site.clock.over()) {
        yield;
        site.clock.start();
      }
      const s = r.range(40, seg.L - 40);
      if (site.nearGap(s, 5) || site.lanterns.some((l) => Math.abs(l.s - s) < 4)) continue;
      const side = r() < 0.5 ? -1 : 1;
      const len = r.range(7, 12);
      const a = site.at(s, side * (EDGE + 0.25));
      const ax = a.px;
      const az = a.pz;
      const deckY = a.py - 0.18;
      const bpt = site.at(s, side * (EDGE + 0.25 + len));
      const end = terrain.sample(bpt.px, bpt.pz, S);
      if (!(end.water > end.y + 0.3)) continue;
      const mid = site.at(s, side * (EDGE + 0.25 + len / 2));
      const yaw = Math.atan2(bpt.px - ax, bpt.pz - az);
      let clash = false;
      for (const t of site.taken) if (!t.lantern && Math.hypot(t.x - mid.px, t.z - mid.pz) < len / 2 + Math.hypot(t.hx, t.hz) + 1) clash = true;
      if (clash) continue;
      site.take(mid.px, mid.pz, yaw, 0.9, len / 2 + 0.3);
      site.pad(mid.px, mid.pz, yaw, 0.85, len / 2, { margin: 0.3 });
      P.items.push({ type: 'jetty', ax, az, bx: bpt.px, bz: bpt.pz, deckY, seed: r() });
      const nb = r.int(1, 2);
      for (let i = 0; i < nb; i++) {
        const along = len * (0.55 + 0.35 * i);
        const p = site.at(s + (i % 2 ? -1 : 1) * 1.9, side * (EDGE + 0.25 + along));
        const w = terrain.sample(p.px, p.pz, S);
        if (!(w.water > w.y + 0.25)) continue;
        P.items.push({ type: 'boat', x: p.px, y: w.water, z: p.pz, yaw: yaw + (r() - 0.5) * 0.25 + (r() < 0.5 ? Math.PI : 0), seed: r() });
      }
      break;
    }
  }
  // a rowing boat or two tied up alongside the boardwalk itself, clear of the lanterns, lying along it
  const moored = r.int(1, 3);
  for (let k = 0, tries = 0; k < moored && tries < 10; tries++) {
    const s = r.range(30, seg.L - 30);
    if (site.nearGap(s, 8) || site.lanterns.some((l) => Math.abs(l.s - s) < 6)) continue;
    const side = r() < 0.5 ? -1 : 1;
    const x = side * (EDGE + 1.25);
    const p = site.at(s, x);
    const w = terrain.sample(p.px, p.pz, S);
    if (!(w.water > w.y + 0.3)) continue;
    let clash = false;
    for (const t of site.taken) if (Math.hypot(t.x - p.px, t.z - p.pz) < 2.4 + Math.hypot(t.hx, t.hz)) clash = true;
    if (clash) continue;
    const yaw = site.at(s + 1, x);
    site.take(p.px, p.pz, 0, 1.2, 1.2);
    P.items.push({ type: 'boat', x: p.px, y: w.water, z: p.pz, yaw: Math.atan2(yaw.px - p.px, yaw.pz - p.pz) + (r() < 0.5 ? Math.PI : 0) + (r() - 0.5) * 0.12, seed: r() });
    k++;
  }
  // a boathouse where the land comes down to the water near one end of the lake
  if (r() < 0.75) {
    for (let tries = 0; tries < 12; tries++) {
      if (site.clock.over()) {
        yield;
        site.clock.start();
      }
      const atStart = r() < 0.5;
      const s = atStart ? r.range(24, 44) : seg.L - r.range(24, 44);
      const side = r() < 0.5 ? -1 : 1;
      const x = side * r.range(9, 22);
      const f = site.at(s, x);
      const sm = terrain.sample(f.px, f.pz, S);
      // stand over shallow water just off the shore
      if (!(sm.water > sm.y + 0.1 && sm.water < sm.y + 1.6)) continue;
      // its open end looks along the lake, toward deeper water (away from the near junction)
      const dirS = atStart ? 1 : -1;
      const g = site.at(s + dirS * 6, x);
      const yaw = Math.atan2(g.px - f.px, g.pz - f.pz);
      let clash = false;
      for (const t of site.taken) if (Math.hypot(t.x - f.px, t.z - f.pz) < 5 + Math.hypot(t.hx, t.hz)) clash = true;
      if (clash) continue;
      site.take(f.px, f.pz, yaw, 3.2, 4.2);
      site.pad(f.px, f.pz, yaw, 3.0, 4.0, { margin: 0.4 });
      P.items.push({ type: 'boathouse', x: f.px, z: f.pz, floorY: sm.water + 0.55, yaw, seed: r() });
      break;
    }
  }
  P.lake = true;
}

// ------------------------------------------------------------------------------------------------ landmarks
function* landmarks(site, P, r, q) {
  const z = site.seg.zone;
  const seg = site.seg;
  const [sA, sB] = span(seg, true);
  if ((z === 'meadow' || z === 'ridge' || z === 'wheat') && r() < 0.14) {
    // a ring of standing stones on a rise
    for (let k = 0; k < 6; k++) {
      if (site.clock.over()) {
        yield;
        site.clock.start();
      }
      const side = r() < 0.5 ? -1 : 1;
      const s = r.range(sA, Math.max(sA + 1, sB));
      const x = side * r.range(26, 55);
      const f = site.at(s, x);
      if (!site.fits(f.px, f.pz, 0, 8.5, 8.5, { gap: 1, r: 1 })) continue;
      site.take(f.px, f.pz, 0, 9, 9);
      site.pad(f.px, f.pz, 0, 7.6, 7.6, { margin: 0.5, clear: false, grow: 0.85 });
      P.items.push({ type: 'circle', x: f.px, z: f.pz, seed: r() });
      break;
    }
  }
  if ((z === 'meadow' || z === 'orchard' || z === 'brook') && r() < 0.2) {
    // a great old tree, a swing hanging from it
    for (let k = 0; k < 6; k++) {
      if (site.clock.over()) {
        yield;
        site.clock.start();
      }
      const side = r() < 0.5 ? -1 : 1;
      const s = r.range(sA, Math.max(sA + 1, sB));
      const x = side * r.range(12, 24);
      const f = site.at(s, x);
      if (!site.fits(f.px, f.pz, 0, 6, 6, { gap: 0.5, r: 0.5 })) continue;
      site.take(f.px, f.pz, 0, 6.5, 6.5);
      site.pad(f.px, f.pz, 0, 1.6, 1.6, { margin: 0.5 });
      site.pad(f.px, f.pz, 0, 6.5, 6.5, { margin: 0.5, clear: false, grow: 0.9 });
      P.items.push({ type: 'greattree', x: f.px, z: f.pz, seed: r(), swing: r() < 0.85 });
      P.casters.push({ x: f.px, z: f.pz, r: 7.4, cy: 9.0, h: 13.5 });
      break;
    }
  }
  if ((z === 'meadow' || z === 'wheat') && r() < 0.07) {
    for (let k = 0; k < 5; k++) {
      if (site.clock.over()) {
        yield;
        site.clock.start();
      }
      const side = r() < 0.5 ? -1 : 1;
      const s = r.range(sA, Math.max(sA + 1, sB));
      const x = side * r.range(18, 34);
      const f = site.at(s, x);
      const yaw = site.faceRoad(s, x);
      const cx = f.px + Math.cos(yaw) * 2;
      const cz = f.pz - Math.sin(yaw) * 2;
      if (!site.fits(cx, cz, yaw, 6, 7.2, { gap: 0.6 })) continue;
      const y = site.heightAt(f.px, f.pz) + 0.05;
      site.take(cx, cz, yaw, 6.2, 7.4);
      site.pad(cx, cz, yaw, 6.0, 7.2, { y, margin: 3.5 });
      P.items.push({ type: 'chapel', x: f.px, y, z: f.pz, yaw, wall: WALLS[2], roof: ROOFS[0], seed: r() });
      break;
    }
  }
}

// ------------------------------------------------------------------------------------------------ trees
// Planted last, after everything else has taken its ground: belts of trees whose kind and closeness belong to the
// place (the woods closes in, the orchard stands in rows, poplars line the wheat fields). Trees 25 m and more from
// the road are planned `far` (a third of the geometry); every tree leaves its crown's shade on the land.
const TREE_MIX = {
  woods: [['broad', 5], ['pine', 3], ['birch', 1.6], ['poplar', 0.6]],
  meadow: [['broad', 6], ['birch', 1]],
  village: [['broad', 4], ['fruit', 2], ['birch', 1.5], ['poplar', 1]],
  wheat: [['poplar', 6], ['broad', 1.5]],
  brook: [['willow', 5], ['broad', 2], ['birch', 1]],
  lake: [['willow', 5], ['birch', 1.5]],
  ridge: [['pine', 7], ['birch', 1]],
  orchard: [['fruit', 1]],
};

function pickMix(r, mix) {
  let tot = 0;
  for (const m of mix) tot += m[1];
  let k = r() * tot;
  for (const m of mix) {
    k -= m[1];
    if (k <= 0) return m[0];
  }
  return mix[0][0];
}

/** Trunk height and crown radius for a kind, times k. */
function treeDims(r, kind, k) {
  switch (kind) {
    case 'pine':
      return [(6.5 + r() * 3.2) * k, (1.7 + r() * 0.7) * k];
    case 'poplar':
      return [(8.5 + r() * 3.5) * k, (1.05 + r() * 0.3) * k];
    case 'fruit':
      return [(1.5 + r() * 0.5) * k, (1.35 + r() * 0.45) * k];
    case 'willow':
      return [(2.3 + r() * 0.9) * k, (2.5 + r() * 0.8) * k];
    case 'birch':
      return [(4.6 + r() * 1.8) * k, (1.35 + r() * 0.45) * k];
    default:
      return [(2.5 + r() * 1.6) * k, (2.1 + r() * 1.1) * k];
  }
}

/** One tree at a world point, if the ground is free there and the stretch still has room. True when planted. */
function plantAt(site, P, r, kind, wx, wz, o = {}) {
  if (P.items.length >= P.treeCap) return false;
  const [H, R] = treeDims(r, kind, o.k || 1);
  const half = Math.min(1.0, 0.35 + R * 0.16);
  if (!site.fits(wx, wz, 0, half, half, { gap: o.gap ?? 0.35, r: 0.3, dry: o.dry })) return false;
  site.take(wx, wz, 0, half + 0.3, half + 0.3);
  site.pad(wx, wz, 0, half * 0.55, half * 0.55, { margin: 0.5, clear: false, grow: 0.7 });
  P.items.push({ type: 'tree', kind, x: wx, z: wz, seed: r(), H, R, far: !!o.far });
  P.casters.push({ x: wx, z: wz, ...T.treeShadeOf(kind, H, R) });
  return true;
}

/** One tree beside the road at (s, lateral x). */
function plant(site, P, r, kind, s, x, o = {}) {
  if (Math.abs(x) < EDGE + 2.2) return false;
  if (site.nearGap(s, o.gapPad ?? 4)) return false;
  const f = site.at(s, x);
  return plantAt(site, P, r, kind, f.px, f.pz, o);
}

function* plantWoods(site, P, r, q, dens) {
  const [sA, sB] = span(site.seg);
  const mix = TREE_MIX.woods;
  const lowFar = q.detail < 0.6;
  for (const side of [-1, 1]) {
    // close in: trunks a few metres from the verge, crowns over the road's edge
    for (let s = sA + r.range(0, 4); s < sB; s += r.range(4.4, 7.6) / dens) {
      if (site.clock.over()) {
        yield;
        site.clock.start();
      }
      const x = r.range(7.4, 13.5);
      plant(site, P, r, pickMix(r, mix), s, side * x, { gapPad: 5, far: lowFar && x > 11 });
    }
    for (let s = sA + r.range(0, 8); s < sB; s += r.range(6.5, 11) / dens) {
      if (site.clock.over()) {
        yield;
        site.clock.start();
      }
      const x = r.range(15, 30);
      plant(site, P, r, pickMix(r, mix), s, side * x, { far: x > 22 || lowFar });
    }
  }
  // the deep wood, out to where the haze takes it
  const [fA, fB] = span(site.seg, true);
  for (const side of [-1, 1])
    for (let s = fA + r.range(0, 14); s < fB; s += r.range(11, 19) / dens) {
      if (site.clock.over()) {
        yield;
        site.clock.start();
      }
      plant(site, P, r, pickMix(r, mix), s, side * r.range(32, 84), { far: true, gapPad: 2, k: 1.1 });
    }
}

function* plantOrchard(site, P, r, q, dens) {
  const [sA, sB] = span(site.seg);
  const lowFar = q.detail < 0.6;
  for (const side of [-1, 1])
    for (const [row, step] of [
      [9.2, 7],
      [16.4, 8],
      [24, 9.5],
    ]) {
      if (row > 20 && r() < 0.45) continue;
      const off = r.range(-0.7, 0.7);
      for (let s = sA + r.range(0, step); s < sB; s += step / dens) {
        if (site.clock.over()) {
          yield;
          site.clock.start();
        }
        plant(site, P, r, 'fruit', s + r.range(-0.5, 0.5), side * (row + off + r.range(-0.35, 0.35)), { gapPad: 5, far: row > 20 || lowFar });
      }
    }
}

function* plantMeadow(site, P, r, q) {
  const [sA, sB] = span(site.seg, true);
  const mix = TREE_MIX.meadow;
  const lowFar = q.detail < 0.6;
  for (const side of [-1, 1]) {
    const n = r.int(0, 2);
    for (let i = 0; i < n; i++) {
      if (site.clock.over()) {
        yield;
        site.clock.start();
      }
      const x = r.range(15, 48);
      plant(site, P, r, pickMix(r, mix), r.range(sA, sB), side * x, { far: x > 24 || lowFar });
    }
    // now and then a small copse out in the grass
    if (r() < 0.3) {
      const cs = r.range(sA + 10, Math.max(sA + 11, sB - 10));
      const cx = r.range(22, 52);
      const m = r.int(3, 5);
      for (let i = 0; i < m; i++) {
        if (site.clock.over()) {
          yield;
          site.clock.start();
        }
        const a = r() * TAU;
        const d = r.range(1.5, 6.5);
        const x = cx + Math.sin(a) * d;
        plant(site, P, r, pickMix(r, mix), cs + Math.cos(a) * d, side * x, { far: x > 24 || lowFar, gap: 0.15 });
      }
    }
  }
}

function* plantVillage(site, P, r, q) {
  const [sA, sB] = span(site.seg);
  const lowFar = q.detail < 0.6;
  for (const side of [-1, 1]) {
    const n = r.int(2, 4);
    for (let i = 0; i < n; i++) {
      if (site.clock.over()) {
        yield;
        site.clock.start();
      }
      const x = r.range(15, 32);
      plant(site, P, r, pickMix(r, TREE_MIX.village), r.range(sA, sB), side * x, { far: x > 24 || lowFar });
    }
  }
}

function* plantWheat(site, P, r, q) {
  const [sA, sB] = span(site.seg, true);
  for (const side of [-1, 1]) {
    // a row of poplars along the field, and now and then a broad tree standing in it
    if (r() < 0.65) {
      const x = r.range(30, 58);
      const n = r.int(4, 8);
      const step = r.range(5.2, 6.8);
      const s0 = r.range(sA, Math.max(sA + 1, sB - n * step));
      for (let i = 0; i < n; i++) {
        if (site.clock.over()) {
          yield;
          site.clock.start();
        }
        plant(site, P, r, 'poplar', s0 + i * step + r.range(-0.6, 0.6), side * (x + r.range(-0.5, 0.5)), { far: x > 40, gapPad: 2, k: 1.05 });
      }
    }
    if (r() < 0.35) {
      const x = r.range(17, 40);
      plant(site, P, r, 'broad', r.range(sA, sB), side * x, { far: x > 24 || q.detail < 0.6 });
    }
  }
}

function* plantBrook(site, P, r, q) {
  const [sA, sB] = span(site.seg);
  const lowFar = q.detail < 0.6;
  // willows on the banks
  for (const br of P.brooks) {
    if (br.style !== 'brook') continue;
    const n = r.int(1, 3);
    for (let i = 0; i < n; i++) {
      if (site.clock.over()) {
        yield;
        site.clock.start();
      }
      const t = (r() < 0.5 ? -1 : 1) * r.range(10, 42);
      if (t / 4 + br.i0 < br.iA + 2 || t / 4 + br.i0 > br.iB - 2) continue;
      const c = courseAt(br, t);
      const side = r() < 0.5 ? -1 : 1;
      const off = c.half + r.range(1.5, 3.4);
      const wx = c.x + c.nx * off * side;
      const wz = c.z + c.nz * off * side;
      plantAt(site, P, r, 'willow', wx, wz, { far: lowFar, dry: true });
    }
  }
  for (const side of [-1, 1]) {
    const n = r.int(1, 2);
    for (let i = 0; i < n; i++) {
      if (site.clock.over()) {
        yield;
        site.clock.start();
      }
      const x = r.range(13, 34);
      plant(site, P, r, pickMix(r, TREE_MIX.brook), r.range(sA, sB), side * x, { far: x > 24 || lowFar });
    }
  }
}

function* plantLake(site, P, r, q) {
  const [sA, sB] = span(site.seg);
  const lowFar = q.detail < 0.6;
  for (const side of [-1, 1]) {
    const n = r.int(1, 3);
    for (let i = 0, tries = 0; i < n && tries < 10; tries++) {
      if (site.clock.over()) {
        yield;
        site.clock.start();
      }
      const x = r.range(8, 26);
      if (plant(site, P, r, pickMix(r, TREE_MIX.lake), r.range(sA, sB), side * x, { far: x > 24 || lowFar, dry: true })) i++;
    }
  }
}

function* plantRidge(site, P, r, q) {
  const [sA, sB] = span(site.seg, true);
  const lowFar = q.detail < 0.6;
  for (const side of [-1, 1]) {
    const n = r.int(2, 5);
    for (let i = 0; i < n; i++) {
      if (site.clock.over()) {
        yield;
        site.clock.start();
      }
      const x = r() < 0.4 ? r.range(8, 14) : r.range(14, 46);
      plant(site, P, r, pickMix(r, TREE_MIX.ridge), r.range(sA, sB), side * x, { far: x > 24 || lowFar, gapPad: 3 });
    }
  }
}

const TREES = { woods: plantWoods, orchard: plantOrchard, meadow: plantMeadow, village: plantVillage, wheat: plantWheat, brook: plantBrook, lake: plantLake, ridge: plantRidge };

function* plantTrees(site, P, r, q) {
  const fn = TREES[site.seg.zone];
  if (!fn) return;
  const k = 0.5 + 0.5 * (q.trees ?? 1);
  P.treeCap = P.items.length + Math.round(150 * k);
  yield* fn(site, P, r, q, k);
}

const PLACES = { village: planVillage, meadow: planMeadow, orchard: planOrchard, brook: planBrook, wheat: planWheat, woods: planWoods, lake: planLake, ridge: planRidge };

/** Decide everything that stands beside this stretch. */
/**
 * Decide everything that stands beside this stretch (a generator: it yields whenever `clock` says its slice of the
 * frame is spent). Registers the stretch's one land feature at the end.
 */
export function* planStretch(ctx, seg, P, q, clock) {
  const site = new Site(ctx, seg);
  if (clock) site.clock = clock;
  const r = rng((ctx.terrain.seed * 2654435761 + seg.id * 97 + 13) >>> 0);
  const fn = PLACES[seg.zone] || planMeadow;
  yield* fn(site, P, r, q);
  yield* landmarks(site, P, r, q);
  yield* plantTrees(site, P, r, q);
  P.feature = site.register();
  P.gaps = site.gaps;
}

/** The ground heights an item will ask for, fetched ahead (time-sliced) so building it is quick. */
function* prefetch(it, ground, clock) {
  let pts = null;
  if (it.type === 'fence' || it.type === 'drywall') {
    pts = [];
    const step = it.type === 'fence' ? 2.4 : 1.0;
    for (let i = 0; i + 1 < it.pts.length; i++) {
      const [ax, az] = it.pts[i];
      const [bx, bz] = it.pts[i + 1];
      const n = Math.max(1, Math.round(Math.hypot(bx - ax, bz - az) / step));
      for (let k = 0; k <= n; k++) pts.push([ax + ((bx - ax) * k) / n, az + ((bz - az) * k) / n]);
    }
  } else if (it.type === 'circle') {
    pts = [];
    for (let i = 0; i < 10; i++) pts.push([it.x + Math.cos(i * 0.7) * 6.2, it.z + Math.sin(i * 0.7) * 6.2]);
  }
  if (!pts) return;
  for (const [x, z] of pts) {
    ground(x, z);
    if (clock.over()) {
      yield;
      clock.start();
    }
  }
}

// ------------------------------------------------------------------------------------------------ building
/** Write every planned item of a stretch. Yields between items. Returns nothing; chimney tops go into `tops`. */
export function* buildItems(ctx, seg, P, b, ws, tops, ground, q, clock) {
  const detail = q.detail;
  let k = 0;
  for (const it of P.items) {
    clock.label = it.type;
    yield* prefetch(it, ground, clock);
    switch (it.type) {
      case 'house': {
        const res = house(b, it, detail);
        if (it.smoke) for (const t of res.tops.slice(0, 1)) tops.push([t[0], t[1], t[2], 1, 1]);
        break;
      }
      case 'chapel':
        chapel(b, it, detail);
        break;
      case 'hut': {
        const res = hut(b, it, detail);
        for (const t of res.tops) tops.push([t[0], t[1], t[2], 0.9, 0.8]);
        break;
      }
      case 'mill': {
        const res = house(b, { x: it.x, y: it.y, z: it.z, yaw: it.yaw, w: it.w, d: it.d, storeys: 2, roof: 'side', wall: WALLS[1], roofC: ROOFS[3], door: DOORS[0], shutter: SHUTTERS[0], shutters: true, boxes: false, seed: it.seed }, detail);
        for (const t of res.tops.slice(0, 1)) tops.push([t[0], t[1], t[2], 0.9, 1]);
        const w = it.wheel;
        // the axle runs across the brook (along n); the wheel's bottom goes with the flow
        const yaw = Math.atan2(-w.nz, w.nx);
        b.place(w.x, w.y, w.z, yaw).ground(-1e4).seedOf(it.seed);
        const sgn = -Math.sin(yaw) * w.fx - Math.cos(yaw) * w.fz >= 0 ? 1 : -1;
        T.waterWheel(b, w.R, 0.9, it.seed, sgn * 0.45);
        // a stone pier under the axle's outer end
        b.place(w.x, w.y, w.z, yaw).still();
        b.paint(C.stone, 10, 0);
        b.box(0.75, -w.R - 0.6, -0.45, 1.6, 0.0, 0.45, 4);
        break;
      }
      case 'fountain': {
        const pool = T.fountain(b, it.x, it.y, it.z, it.seed);
        waterDisc(ws, pool.x, pool.y, pool.z, pool.r, 0.32);
        break;
      }
      case 'yardwall':
        T.yardWall(b, it.ax, it.az, it.bx, it.bz, it.y, it.h, { wall: it.wall, roof: it.roof, gate: it.gate, gateAt: it.gateAt, seed: it.seed });
        break;
      case 'laundry':
        T.laundry(b, it.ax, ground(it.ax, it.az), it.az, it.bx, ground(it.bx, it.bz), it.bz, it.seed);
        break;
      case 'cat':
        T.cat(b, it.x, it.y, it.z, it.yaw, it.seed);
        break;
      case 'bench':
        T.bench(b, it.x, ground(it.x, it.z), it.z, it.yaw, it.seed);
        break;
      case 'barrel':
        T.barrel(b, it.x, ground(it.x, it.z), it.z, it.seed);
        break;
      case 'fence':
        T.fence(b, it.pts, ground, it.seed);
        break;
      case 'drywall':
        T.dryWall(b, it.pts, ground, it.seed);
        break;
      case 'sheep':
        T.sheep(b, it.x, ground(it.x, it.z) - 0.02, it.z, it.yaw, it.seed, { scale: it.scale });
        break;
      case 'windmill':
        T.windmill(b, it.x, it.y, it.z, it.yaw, it.seed, it.near ? {} : { h: 10 });
        break;
      case 'footbridge':
        T.footbridge(b, it.ax, ground(it.ax, it.az), it.az, it.bx, ground(it.bx, it.bz), it.bz, it.seed);
        break;
      case 'scarecrow':
        T.scarecrow(b, it.x, ground(it.x, it.z), it.z, it.yaw, it.seed);
        break;
      case 'stook':
        T.stook(b, it.x, ground(it.x, it.z), it.z, it.seed, detail);
        break;
      case 'haystack':
        T.haystack(b, it.x, ground(it.x, it.z), it.z, it.seed);
        break;
      case 'ladder':
        T.ladder(b, it.x, ground(it.x, it.z), it.z, it.yaw, it.seed);
        break;
      case 'basket':
        T.fruitBasket(b, it.x, ground(it.x, it.z), it.z, it.yaw, it.seed, false);
        break;
      case 'crate':
        T.fruitBasket(b, it.x, ground(it.x, it.z), it.z, it.yaw, it.seed, true);
        break;
      case 'stump':
        T.stump(b, it.x, ground(it.x, it.z), it.z, it.seed, it.axe);
        break;
      case 'woodpile':
        T.woodpile(b, it.x, ground(it.x, it.z), it.z, it.yaw, it.seed);
        break;
      case 'log':
        T.fallenLog(b, it.x, ground(it.x, it.z), it.z, it.yaw, it.seed);
        break;
      case 'stone':
        T.stone(b, it.x, ground(it.x, it.z), it.z, it.size, it.seed, { detail: it.size > 0.5 ? 1 : 0 });
        break;
      case 'cairn':
        T.cairn(b, it.x, ground(it.x, it.z), it.z, it.seed);
        break;
      case 'shrine':
        T.shrine(b, it.x, ground(it.x, it.z), it.z, it.yaw, it.seed);
        break;
      case 'jetty':
        T.jetty(b, it.ax, it.az, it.bx, it.bz, it.deckY, ground, it.seed);
        break;
      case 'boat':
        T.boat(b, it.x, it.y, it.z, it.yaw, it.seed);
        break;
      case 'boathouse':
        boathouse(b, it, it.floorY, detail);
        break;
      case 'circle': {
        const r = rng(Math.floor(it.seed * 1e6) + 31);
        const n = 9;
        const R = 6.2;
        for (let i = 0; i < n; i++) {
          const a = (i / n) * TAU + 0.14;
          const rr = R + (r() - 0.5) * 0.8;
          const x = it.x + Math.cos(a) * rr;
          const z = it.z + Math.sin(a) * rr;
          T.monolith(b, x, ground(x, z), z, 0.75 + 0.26 * r(), 2.3 + 1.0 * r(), -a + Math.PI / 2 + (r() - 0.5) * 0.3, 0.03 + 0.05 * r(), r());
        }
        T.monolith(b, it.x + 0.6, ground(it.x + 0.6, it.z - 0.4), it.z - 0.4, 1.5, 0.6, 0.6, 0, r());
        break;
      }
      case 'greattree':
        T.greatTree(b, it.x, ground(it.x, it.z) - 0.1, it.z, it.seed, { swing: it.swing });
        break;
      case 'tree':
        T.tree(b, it.x, ground(it.x, it.z) - 0.06, it.z, it.seed, { kind: it.kind, H: it.H, R: it.R, far: it.far });
        break;
      default:
        break;
    }
    k++;
    if (clock.over()) {
      yield;
      clock.start();
    }
  }
  void k;
  void C;
}

/**
 * Build one of everything into a throwaway store (at load, behind the loading screen): the builders' code is then
 * compiled by the time the first real stretch needs it, so that build does not stall a frame.
 */
export function warmBuilders(b, ws, q) {
  const flat = () => 0;
  const clock = { start() {}, over: () => false, label: '' };
  const w = [WALLS[0], WALLS[3]];
  const items = [
    { type: 'house', x: 0, y: 0, z: 0, yaw: 0, w: 8, d: 7, storeys: 2, roof: 'side', wall: w[0], roofC: ROOFS[0], door: DOORS[1], shutter: SHUTTERS[0], shutters: true, boxes: true, seed: 0.3, smoke: true },
    { type: 'house', x: 20, y: 0, z: 0, yaw: 1, w: 7, d: 6, storeys: 1, roof: 'front', wall: w[1], roofC: ROOFS[2], door: DOORS[2], shutter: SHUTTERS[1], shutters: false, boxes: true, seed: 0.6 },
    { type: 'house', x: 40, y: 0, z: 0, yaw: 2, w: 9, d: 7, storeys: 2, roof: 'hip', wall: w[0], roofC: ROOFS[1], door: DOORS[3], shutter: SHUTTERS[2], shutters: true, boxes: false, seed: 0.8 },
    { type: 'chapel', x: 60, y: 0, z: 0, yaw: 0, wall: w[0], roof: SLATE, seed: 0.2 },
    { type: 'hut', x: 80, y: 0, z: 0, yaw: 0, seed: 0.4 },
    { type: 'boathouse', x: 90, z: 0, floorY: 0.5, yaw: 0, seed: 0.5 },
    { type: 'mill', x: 100, y: 0, z: 0, yaw: 0, w: 6.5, d: 5.5, wheel: { x: 100, y: 1, z: 5, R: 1.75, fx: 1, fz: 0, nx: 0, nz: 1 }, seed: 0.1 },
    { type: 'fountain', x: 110, y: 0, z: 0, seed: 0.3 },
    { type: 'yardwall', ax: 120, az: 0, bx: 125, bz: 0, y: 0, h: 1.6, gate: true, gateAt: 0, wall: w[0], roof: ROOFS[0], seed: 0.2 },
    { type: 'laundry', ax: 130, az: 0, bx: 134, bz: 0, seed: 0.4 },
    { type: 'cat', x: 140, y: 1, z: 0, yaw: 0, seed: 0.5 },
    { type: 'bench', x: 141, z: 0, yaw: 0, seed: 0.5 },
    { type: 'barrel', x: 142, z: 0, seed: 0.5 },
    { type: 'fence', pts: [[150, 0], [160, 0], [160, 8]], seed: 0.3 },
    { type: 'drywall', pts: [[170, 0], [180, 0], [180, 8]], seed: 0.3 },
    { type: 'sheep', x: 190, z: 0, yaw: 0, seed: 0.2, scale: 1 },
    { type: 'windmill', x: 200, y: 0, z: 0, yaw: 0, seed: 0.2, near: true },
    { type: 'footbridge', ax: 210, az: 0, bx: 216, bz: 0, seed: 0.2 },
    { type: 'scarecrow', x: 220, z: 0, yaw: 0, seed: 0.2 },
    { type: 'stook', x: 222, z: 0, seed: 0.2 },
    { type: 'haystack', x: 226, z: 0, seed: 0.2 },
    { type: 'ladder', x: 230, z: 0, yaw: 0, seed: 0.2 },
    { type: 'basket', x: 231, z: 0, yaw: 0, seed: 0.2 },
    { type: 'crate', x: 232, z: 0, yaw: 0, seed: 0.2 },
    { type: 'stump', x: 233, z: 0, seed: 0.2, axe: true },
    { type: 'woodpile', x: 236, z: 0, yaw: 0, seed: 0.2 },
    { type: 'log', x: 240, z: 0, yaw: 0, seed: 0.2 },
    { type: 'stone', x: 244, z: 0, size: 0.8, seed: 0.2 },
    { type: 'cairn', x: 246, z: 0, seed: 0.2 },
    { type: 'shrine', x: 248, z: 0, yaw: 0, seed: 0.2 },
    { type: 'jetty', ax: 250, az: 0, bx: 258, bz: 0, deckY: 0, seed: 0.2 },
    { type: 'boat', x: 252, y: 0, z: 2, yaw: 0, seed: 0.2 },
    { type: 'circle', x: 270, z: 0, seed: 0.2 },
    { type: 'greattree', x: 290, z: 0, seed: 0.2, swing: true },
    { type: 'tree', x: 300, z: 0, seed: 0.2, kind: 'broad', H: 3, R: 2.4, far: false },
    { type: 'tree', x: 320, z: 0, seed: 0.3, kind: 'pine', H: 8, R: 2, far: false },
    { type: 'tree', x: 340, z: 0, seed: 0.4, kind: 'poplar', H: 10, R: 1.2, far: false },
    { type: 'tree', x: 360, z: 0, seed: 0.5, kind: 'fruit', H: 1.8, R: 1.6, far: false },
    { type: 'tree', x: 380, z: 0, seed: 0.6, kind: 'willow', H: 2.8, R: 2.9, far: false },
    { type: 'tree', x: 400, z: 0, seed: 0.7, kind: 'birch', H: 5.5, R: 1.6, far: false },
  ];
  const gen = buildItems(null, null, { items }, b, ws, [], flat, q, clock);
  while (!gen.next().done);
}

