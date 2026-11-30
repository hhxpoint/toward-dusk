// What stands on the road: obstacles in rows, light motes along a followable line, roadside lanterns, power-ups,
// and the signposts at junctions. Everything is decided per stretch from the run seed, so the same seed always
// gives the same road.
//
// Fairness contract (tested in tests/spawner.test.js): every obstacle row leaves at least one lane + action that
// gets through, and from ANY way of getting through one row there is a way through the next that can be reached in
// the time between them at the speed the runner will have there.

import { CFG, speedAt, reactionAt, JUMP } from './config.js';
import { Rng } from './rng.js';
import { ZONES } from './zones.js';
import { clamp } from './math.js';

export const RUN = 1;
export const JUMPA = 2;
export const SLIDE = 4;
export const ALL = RUN | JUMPA | SLIDE;

/** Collision geometry of the abstract obstacle kinds (the renderer dresses them per zone). */
export const GEOM = {
  jump: { depth: 0.7, top: 0.74 }, // trip over it unless the feet are above top - forgiveness
  slide: { depth: 0.5, bottom: 1.12 }, // bonk on it unless the head is below bottom
  block: { depthMin: 1.3, depthMax: 2.8, top: 1.9 },
  obstacleHalfW: 0.74, // a lane-sized obstacle is 1.48 m wide (lanes are 1.8 m apart)
};

const REACT_MIN = 0.42;
const POWERS = ['glide', 'magnet', 'shield', 'wind'];

export function laneX(l) {
  return l * CFG.laneW;
}

/** Can a runner get from any way through row A to some way through row B within `dt` seconds? */
export function reachable(passA, passB, dt) {
  for (let a = 0; a < 3; a++) {
    if (!passA[a]) continue;
    const airborne = !(passA[a] & RUN) && !(passA[a] & SLIDE); // jumping is the only way through lane a
    let ok = false;
    for (let b = 0; b < 3 && !ok; b++) {
      const pb = passB[b];
      if (!pb) continue;
      let need = REACT_MIN + Math.abs(b - a) * CFG.laneTime * 1.15;
      if (airborne && !(pb & RUN) && !(pb & SLIDE)) need += CFG.jumpTime * 0.55;
      if (need <= dt) ok = true;
    }
    if (!ok) return false;
  }
  return true;
}

/** Gap depth that leaves a comfortable take-off window at speed v. */
export function gapDepth(v) {
  return clamp(0.4 * v * CFG.jumpTime, 1.5, 3.4);
}

export class Spawner {
  constructor(seed = 1) {
    this.seed = seed >>> 0;
    this.nextId = 1;
    this.tutorial = false;
  }

  /** Generate everything for one stretch. `carry` comes from the parent stretch (lantern / power-up spacing). */
  generate(seg, carry) {
    const rng = new Rng((this.seed ^ Math.imul(seg.id, 2654435761)) >>> 0);
    const zone = ZONES[seg.zone];
    const out = [];
    const rows = [];
    const L = seg.L;
    const end = L - CFG.clearBeforeJunction;
    let s = seg.first ? CFG.openingCalm : CFG.clearAfterJunction;
    let prev = { pass: [ALL, ALL, ALL], s0: s, s1: s };

    if (seg.first && this.tutorial) {
      // the first run teaches one move at a time, far apart
      const plan = [
        ['jumpAll', 126],
        ['slideAll', 182],
        ['blockMid', 236],
      ];
      for (const [t, at] of plan) {
        const row = this._row(rng, t, zone, seg.d0 + at, speedAt(seg.d0 + at));
        this._place(seg, row, at, out);
        rows.push(row);
      }
    } else {
      while (true) {
        const d = seg.d0 + s;
        const v = speedAt(d);
        const gapT = reactionAt(d) * rng.range(1.0, 1.6);
        let next = prev.s1 + v * gapT;
        if (next > end) break;
        let placed = null;
        for (let tries = 0; tries < 8 && !placed; tries++) {
          const type = this._pickType(rng, zone, d);
          const row = this._row(rng, type, zone, seg.d0 + next, v);
          const dt = (next - prev.s1) / v;
          if (reachable(prev.pass, row.pass, dt) && next + row.depth < end) placed = row;
        }
        if (placed) {
          this._place(seg, placed, next, out);
          rows.push(placed);
          prev = placed;
          s = placed.s1;
        } else {
          s = next + 6;
          prev = { pass: [ALL, ALL, ALL], s0: s, s1: s };
        }
      }
    }

    this._motes(seg, rng, rows, out);
    const carryOut = this._lanterns(seg, rng, carry, out);
    this._powers(seg, rng, rows, carry, carryOut, out);
    this._sign(seg, out);
    return { entities: out, carry: carryOut, rows };
  }

  _pickType(rng, zone, d) {
    const k = clamp(d / 3500, 0, 1); // difficulty 0..1
    const w = zone.weights;
    const items = [
      ['jumpAll', w.jump * (1.2 - 0.5 * k)],
      ['jumpLanes', w.jump * (0.4 + 0.6 * k)],
      ['slideAll', w.slide * (1.2 - 0.5 * k)],
      ['slideLanes', w.slide * (0.3 + 0.6 * k)],
      ['block1', w.block * 1.2],
      ['block2', w.block * (0.2 + 0.9 * k)],
    ];
    if (w.gap > 0 && zone.gapStyle !== 'none') items.push(['gap', w.gap * 0.9]);
    if (k > 0.25) items.push(['mixed', 2.5 * k]);
    return rng.weighted(items);
  }

  /** Build a row of a given type: its obstacles (lane masks) and the actions that pass in each lane. */
  _row(rng, type, zone, d, v) {
    const pass = [ALL, ALL, ALL];
    const obs = [];
    let depth = 0.7;
    const lanesPick = (n) => {
      const ls = [0, 1, 2];
      for (let i = 2; i > 0; i--) {
        const j = Math.floor(rng.next() * (i + 1));
        [ls[i], ls[j]] = [ls[j], ls[i]];
      }
      return ls.slice(0, n).sort();
    };
    const variant = rng.int(0, 7);
    switch (type) {
      case 'jumpAll':
        obs.push({ kind: 'jump', lanes: [0, 1, 2] });
        pass[0] = pass[1] = pass[2] = JUMPA;
        depth = GEOM.jump.depth;
        break;
      case 'jumpLanes': {
        const ls = lanesPick(rng.chance(0.5) ? 1 : 2);
        obs.push({ kind: 'jump', lanes: ls });
        for (const l of ls) pass[l] = JUMPA;
        depth = GEOM.jump.depth;
        break;
      }
      case 'slideAll':
        obs.push({ kind: 'slide', lanes: [0, 1, 2] });
        pass[0] = pass[1] = pass[2] = SLIDE;
        depth = GEOM.slide.depth;
        break;
      case 'slideLanes': {
        const ls = lanesPick(rng.chance(0.5) ? 1 : 2);
        obs.push({ kind: 'slide', lanes: ls });
        for (const l of ls) pass[l] = SLIDE;
        depth = GEOM.slide.depth;
        break;
      }
      case 'blockMid':
        obs.push({ kind: 'block', lanes: [1] });
        pass[1] = 0;
        depth = 1.8;
        break;
      case 'block1':
      case 'block2': {
        const ls = lanesPick(type === 'block1' ? 1 : 2);
        depth = rng.range(GEOM.block.depthMin, GEOM.block.depthMax);
        // two separate single-lane blocks look better than one wide thing, unless adjacent
        obs.push({ kind: 'block', lanes: ls });
        for (const l of ls) pass[l] = 0;
        break;
      }
      case 'gap': {
        depth = gapDepth(v);
        const bridged = rng.chance(clamp(0.7 - d / 5000, 0.15, 0.7)) ? rng.int(0, 2) : -1;
        obs.push({ kind: 'gap', lanes: [0, 1, 2], bridge: bridged, style: zone.gapStyle });
        for (let l = 0; l < 3; l++) pass[l] = l === bridged ? RUN | JUMPA : JUMPA;
        break;
      }
      case 'mixed': {
        // one lane blocked, the others ask for different moves
        const ls = lanesPick(3);
        const kinds = rng.chance(0.5) ? ['block', 'jump', 'slide'] : ['block', 'jump', 'free'];
        if (rng.chance(0.35)) kinds[0] = 'slide';
        depth = 1.5;
        ls.forEach((l, i) => {
          const k = kinds[i];
          if (k === 'free') return;
          obs.push({ kind: k, lanes: [l] });
          pass[l] = k === 'block' ? 0 : k === 'jump' ? JUMPA : SLIDE;
        });
        break;
      }
      default:
        break;
    }
    if (!pass.some(Boolean)) pass[1] = ALL; // never happens by construction; belt and braces
    return { type, pass, obs, depth, variant, s0: 0, s1: 0 };
  }

  _place(seg, row, s, out) {
    row.s0 = s;
    row.s1 = s + row.depth;
    for (const o of row.obs) {
      // contiguous lanes become one wide obstacle; split lanes become separate pieces
      const groups = [];
      let cur = [];
      for (const l of o.lanes) {
        if (cur.length && l !== cur[cur.length - 1] + 1) {
          groups.push(cur);
          cur = [];
        }
        cur.push(l);
      }
      if (cur.length) groups.push(cur);
      for (const g of groups) {
        const e = {
          id: this.nextId++,
          seg: seg.id,
          kind: o.kind,
          s: row.s0,
          s1: row.s1,
          lane0: g[0] - 1,
          lane1: g[g.length - 1] - 1,
          variant: row.variant,
          zone: seg.zone,
          hit: false,
        };
        if (o.kind === 'gap') {
          e.bridge = o.bridge - 1; // -2 = none
          e.style = o.style;
        }
        out.push(e);
      }
    }
  }

  /** Light motes along a line the runner can follow: through each row by a lane that passes. */
  _motes(seg, rng, rows, out) {
    const step = 2.3;
    let lane = 1; // index 0..2
    const startS = seg.first ? 40 : CFG.clearAfterJunction - 8;
    const endS = seg.L - 14;
    let cursor = startS;
    const addLine = (s0, s1, l0, l1, yFn) => {
      const n = Math.max(1, Math.floor((s1 - s0) / step));
      for (let i = 0; i <= n; i++) {
        const t = i / n;
        const s = s0 + (s1 - s0) * t;
        // ease the lane change in the middle third of the line
        const u = clamp((t - 0.3) / 0.4, 0, 1);
        const e = u * u * (3 - 2 * u);
        const x = laneX(l0 - 1 + (l1 - l0) * e);
        out.push({ id: this.nextId++, seg: seg.id, kind: 'mote', s, x, y: yFn ? yFn(s) : 0.95, taken: false });
      }
    };
    for (const row of rows) {
      // pick the lane through this row: stay if possible, otherwise the nearest that passes
      let target = lane;
      if (!row.pass[lane]) {
        let bestD = 9;
        for (let l = 0; l < 3; l++) {
          if (row.pass[l] && Math.abs(l - lane) < bestD) {
            bestD = Math.abs(l - lane);
            target = l;
          }
        }
      } else if (rng.chance(0.25)) {
        // sometimes wander to another passing lane, to make the line interesting
        const alt = [0, 1, 2].filter((l) => row.pass[l] && l !== lane);
        if (alt.length) target = rng.pick(alt);
      }
      const p = row.pass[target];
      const approachEnd = row.s0 - 4;
      if (approachEnd - cursor > 8 && rng.chance(0.78)) addLine(Math.max(cursor, approachEnd - rng.range(10, 22)), approachEnd, lane, target, null);
      else if (target !== lane && approachEnd - cursor > 4) addLine(Math.max(cursor, approachEnd - 8), approachEnd, lane, target, null);
      // through the row itself
      const mid = (row.s0 + row.s1) / 2;
      if (p & RUN) {
        if (rng.chance(0.6)) addLine(row.s0 - 2, row.s1 + 2, target, target, null);
      } else if (p & JUMPA) {
        // an arc that follows the jump: take-off ~ half a jump before the middle
        const v = speedAt(seg.d0 + mid);
        const half = (v * CFG.jumpTime) / 2;
        addLine(mid - half * 0.8, mid + half * 0.8, target, target, (s) => {
          const t = clamp((s - (mid - half)) / (2 * half), 0, 1);
          return 0.55 + 4 * CFG.jumpHeight * t * (1 - t);
        });
      } else if (p & SLIDE) {
        addLine(row.s0 - 3, row.s1 + 3, target, target, () => 0.42);
      }
      lane = target;
      cursor = row.s1 + 4;
    }
    if (endS - cursor > 20 && rng.chance(0.7)) addLine(cursor + 4, Math.min(endS, cursor + rng.range(14, 30)), lane, lane, null);
  }

  _lanterns(seg, rng, carry, out) {
    let next = carry ? carry.nextLanternD : rng.range(70, 110);
    let side = carry ? carry.side : 1;
    const lo = seg.d0 + CFG.junctionClear + 6;
    const hi = seg.d0 + seg.L - CFG.junctionClear - 6;
    while (next < seg.d1) {
      let d = next;
      if (d < lo) d = lo;
      if (d > hi) break;
      out.push({ id: this.nextId++, seg: seg.id, kind: 'lantern', s: d - seg.d0, side, x: side * (CFG.pathHalf + 1.35), lit: false });
      side = -side;
      next = d + rng.range(CFG.lanternGap[0], CFG.lanternGap[1]);
    }
    return { nextLanternD: next, side, nextPowerD: carry ? carry.nextPowerD : rng.range(300, 420) };
  }

  _powers(seg, rng, rows, carry, carryOut, out) {
    let next = carryOut.nextPowerD;
    const lo = seg.d0 + CFG.clearAfterJunction + 10;
    const hi = seg.d0 + seg.L - CFG.clearBeforeJunction - 10;
    while (next < seg.d1) {
      const d = Math.max(next, lo);
      if (d > hi) break;
      const s = d - seg.d0;
      // find a free spot: not inside any row (with a margin)
      let ok = true;
      for (const r of rows) if (s > r.s0 - 6 && s < r.s1 + 6) ok = false;
      if (ok) {
        out.push({ id: this.nextId++, seg: seg.id, kind: 'power', power: rng.pick(POWERS), s, x: laneX(rng.int(-1, 1)), y: 1.05, taken: false });
        next = d + rng.range(CFG.powerGap[0], CFG.powerGap[1]);
      } else next = d + 9;
    }
    carryOut.nextPowerD = next;
  }

  _sign(seg, out) {
    out.push({
      id: this.nextId++,
      seg: seg.id,
      kind: 'sign',
      s: seg.L + CFG.junctionHalf + 1.2,
      x: 0,
      endType: seg.endType,
      labels: seg.forkZones ? { left: seg.forkZones[-1], right: seg.forkZones[1] } : null,
    });
  }
}

export { JUMP };
