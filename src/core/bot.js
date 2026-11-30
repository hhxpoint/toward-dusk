// A runner that plays by itself, reading only what is on the road ahead (no peeking at the generator's plans).
// Used for the title screen, for films and screenshots, and as the soak / fairness test: a decent player must
// be able to run for kilometres.

import { CFG } from './config.js';
import { laneX } from './spawner.js';

const RUN = 1;
const JUMPA = 2;
const SLIDE = 4;
const ALL = 7;

export class Bot {
  constructor(game, opts = {}) {
    this.game = game;
    this.skill = opts.skill ?? 1; // 1 = sharp; lower reacts later and sometimes forgets
    this.preferTurn = opts.preferTurn ?? 0; // at forks: -1 left, 1 right, 0 alternate
    this.rngState = opts.seed || 12345;
    this.cool = 0;
    this.lastRowS = -1;
    this.forkFlip = 1;
  }

  _rand() {
    this.rngState = (Math.imul(this.rngState, 1664525) + 1013904223) >>> 0;
    return this.rngState / 4294967296;
  }

  /** Decide this frame's action (or null). Call once per sim step or per frame. */
  think(dt) {
    const g = this.game;
    const r = g.runner;
    if (!r.alive || !r.seg) return null;
    if (this.cool > 0) {
      this.cool -= dt;
      return null;
    }
    // junction first
    if (r.inTurnWindow() && r.s > r.seg.L - r.turnReach() * 0.55) {
      const ex = r.seg.exits();
      let dir = ex[0];
      if (ex.length > 1) {
        dir = this.preferTurn || (this.forkFlip = -this.forkFlip);
      }
      this.cool = 0.05;
      return dir < 0 ? 'left' : 'right';
    }
    const ents = g.entities.get(r.seg.id);
    if (!ents) return null;
    // the next row of hazards ahead of his front
    const front = r.s + CFG.halfD;
    let row = null;
    for (const e of ents) {
      if (e.kind !== 'jump' && e.kind !== 'slide' && e.kind !== 'block' && e.kind !== 'gap') continue;
      const end = e.s1 ?? e.s;
      if (end + CFG.halfD < r.s) continue;
      if (!row) row = { s: e.s, s1: end, list: [e] };
      else if (Math.abs(e.s - row.s) < 0.05) {
        row.list.push(e);
        row.s1 = Math.max(row.s1, end);
      } else if (e.s > row.s) break;
    }
    if (!row) return this._center(r);
    const dist = row.s - front;
    const v = Math.max(1, r.speed);
    const tta = dist / v; // seconds until the front reaches the row
    // what each lane allows
    const pass = [ALL, ALL, ALL];
    for (const e of row.list) {
      for (let l = 0; l < 3; l++) {
        const lx = laneX(l - 1);
        let inside;
        if (e.kind === 'gap') inside = true;
        else inside = l - 1 >= e.lane0 && l - 1 <= e.lane1;
        if (!inside) continue;
        if (e.kind === 'block') pass[l] = 0;
        else if (e.kind === 'jump') pass[l] &= JUMPA;
        else if (e.kind === 'slide') pass[l] &= SLIDE;
        else if (e.kind === 'gap') pass[l] &= e.bridge === l - 1 ? RUN | JUMPA : JUMPA;
        void lx;
      }
    }
    const cur = r.lane + 1;
    let target = cur;
    if (!pass[cur]) {
      let bestD = 9;
      for (let l = 0; l < 3; l++) {
        if (pass[l] && Math.abs(l - cur) < bestD) {
          bestD = Math.abs(l - cur);
          target = l;
        }
      }
    }
    const react = 1.05 * this.skill + (1 - this.skill) * 0.4;
    if (target !== cur && tta < react) {
      this.cool = CFG.laneTime * 0.9;
      return target < cur ? 'left' : 'right';
    }
    // inside the target lane: the move it needs
    const p = pass[target];
    if (target === (r.lane + 1) && Math.abs(r.x - laneX(r.lane)) < 0.5) {
      if (!(p & RUN) && p & JUMPA && !(p & SLIDE)) {
        // jump so the apex sits over the middle of the obstacle
        const mid = (row.s + row.s1) / 2 - r.s;
        if (r.grounded && mid / v < CFG.jumpTime * 0.5 + 0.02 && this.lastRowS !== row.s) {
          this.lastRowS = row.s;
          return 'up';
        }
      } else if (!(p & RUN) && p & SLIDE) {
        if (!r.sliding && tta < 0.32 && tta > -0.2) return 'down';
        if (!r.grounded && tta < 0.5) return 'down';
      }
    }
    return null;
  }

  _center(r) {
    // with nothing ahead, drift toward the middle lane so turns land well
    if (r.lane !== 0 && r.laneT >= 1 && this._rand() < 0.02) return r.lane > 0 ? 'left' : 'right';
    return null;
  }
}
