// The runner: lanes, jumps, slides, turns at junctions, what he hits and what he picks up.
// Pure simulation in track coordinates at a fixed step; the renderer reads the fields and interpolates.
//
// Hits come in two weights:
//  - stumbles (tripping on a low thing, bonking a low branch, bumping a block from the side) knock the straw hat off.
//    A swallow brings it back after CFG.hatReturn seconds. A stumble while the hat is off ends the run.
//  - crashes (running into a block head-on, landing in a gap, missing a turn) end the run at once.
// A paper-lantern shield absorbs one of either. Gliding and the tailwind ignore obstacles.

import { CFG, speedAt, JUMP } from './config.js';
import { GEOM, laneX } from './spawner.js';
import { clamp, easeOutCubic } from './math.js';

const STUMBLES = new Set(['trip', 'bonk', 'side']);

export class Runner {
  constructor(events) {
    this.events = events || { emit() {} };
    this._frame = {};
    this.reset(null, null);
  }

  reset(track, seg) {
    this.track = track;
    this.seg = seg;
    this.s = 0;
    this.x = 0;
    this.lane = 0;
    this.prevLane = 0;
    this.xFrom = 0;
    this.xTo = 0;
    this.laneT = 1;
    this.laneDur = CFG.laneTime;
    this.xPrev = 0;
    this.y = 0;
    this.vy = 0;
    this.grounded = true;
    this.slideT = 0;
    this.airT = 0;
    this.landT = 9; // seconds since landing (for the renderer)
    this.speed = 0;
    this.stumbleT = 99;
    this.hatOn = true;
    this.hatT = 0;
    this.graceT = 0;
    this.alive = true;
    this.cause = null;
    this.dist = 0;
    this.time = 0;
    this.carry = 0;
    this.lightTotal = 0;
    this.lit = 0;
    this.power = null;
    this.powerT = 0;
    this.powerDur = 1;
    this.shield = false;
    this.shieldT = 0;
    this.windMul = 1;
    this.turns = 0;
    this.lastTurnT = -9;
    this.lastSwipe = 0;
    this.pendJump = -1;
    this.pendSlide = -1;
    this.pendTurn = 0;
    this.pendTurnUntil = -1;
    this.hits = 0;
    this.ramp = 1; // 0..1 start-up: the game sets 0 when a run begins and he accelerates into his stride
    this.jumps = 0;
    this.slides = 0;
    this.started = false;
  }

  get routeD() {
    return this.seg ? this.seg.d0 + this.s : 0;
  }

  get sliding() {
    return this.slideT > 0;
  }

  get gliding() {
    return this.power === 'glide';
  }

  get invulnerable() {
    return this.graceT > 0 || this.power === 'glide' || this.power === 'wind';
  }

  get autoTurn() {
    return this.power === 'glide' || this.power === 'wind';
  }

  /** How far before the junction centre a turn is accepted, at the current speed. */
  turnReach() {
    return Math.max(CFG.turnBefore, this.speed * CFG.turnBeforeTime);
  }

  inTurnWindow() {
    if (!this.seg) return false;
    const a = this.s - this.seg.L;
    return a >= -this.turnReach() && a <= CFG.turnAfter;
  }

  /** Seconds until the turn window opens (0 inside it, Infinity past it). */
  timeToWindow() {
    const a = this.seg.L - this.turnReach() - this.s;
    if (a <= 0) return this.s - this.seg.L <= CFG.turnAfter ? 0 : Infinity;
    return a / Math.max(1, this.speed);
  }

  // ------------------------------------------------------------------ input
  press(action) {
    if (!this.alive) return;
    const t = this.time;
    if (action === 'left' || action === 'right') {
      const dir = action === 'left' ? -1 : 1;
      this.lastSwipe = dir;
      if (this.seg.canTurn(dir)) {
        if (this.inTurnWindow()) return this._turn(dir);
        if (this.timeToWindow() < CFG.turnBuffer) {
          this.pendTurn = dir;
          this.pendTurnUntil = t + CFG.turnBuffer + 0.05;
          return;
        }
      }
      this._lane(dir);
    } else if (action === 'up') {
      if (this.gliding) return;
      if (this.grounded) this._jump();
      else this.pendJump = t + CFG.inputBuffer;
    } else if (action === 'down') {
      if (this.gliding) return;
      if (this.grounded) this._slide();
      else {
        // dive: come down fast and slide on landing
        this.vy = Math.min(this.vy, -JUMP.v0 * 1.5);
        this.pendSlide = t + CFG.inputBuffer + 0.3;
      }
    }
  }

  _lane(dir) {
    const n = clamp(this.lane + dir, -1, 1);
    if (n === this.lane) {
      this.events.emit('nudge', { dir });
      return;
    }
    this.prevLane = this.lane;
    this.lane = n;
    this.xFrom = this.x;
    this.xTo = laneX(n);
    this.laneT = 0;
    this.laneDur = CFG.laneTime;
    this.events.emit('lane', { dir });
  }

  _jump() {
    this.vy = JUMP.v0;
    this.grounded = false;
    this.airT = 0;
    this.slideT = 0;
    this.pendJump = -1;
    this.jumps++;
    this.events.emit('jump', null);
  }

  _slide() {
    const was = this.slideT > 0;
    this.slideT = CFG.slideTime;
    this.pendSlide = -1;
    if (!was) {
      this.slides++;
      this.events.emit('slide', null);
    }
  }

  _turn(dir) {
    const old = this.seg;
    const next = this.track ? this.track._child(old, dir) : null;
    if (!next) return;
    const along = this.s - old.L;
    const lat = this.x;
    let s2;
    let x2;
    if (dir < 0) {
      s2 = -lat;
      x2 = along;
    } else {
      s2 = lat;
      x2 = -along;
    }
    this.seg = next;
    this.s = s2;
    this.x = x2;
    this.xPrev = x2;
    // settle into the lane nearest where the corner put him
    const lane = clamp(Math.round(x2 / CFG.laneW), -1, 1);
    this.prevLane = lane;
    this.lane = lane;
    this.xFrom = x2;
    this.xTo = laneX(lane);
    this.laneT = 0;
    this.laneDur = clamp((CFG.laneTime * Math.abs(this.xTo - x2)) / CFG.laneW, 0.1, 0.34);
    this.pendTurn = 0;
    this.turns++;
    this.lastTurnT = this.time;
    this.track.choose(old, dir);
    this.events.emit('turn', { dir, from: old, to: next });
  }

  // ------------------------------------------------------------------ step
  /** Advance one fixed step. `entitiesOf(segId)` returns that stretch's entities sorted by s. */
  step(dt, entitiesOf) {
    if (!this.alive || !this.seg) return;
    this.time += dt;
    const t = this.time;

    // timers
    if (this.graceT > 0) this.graceT -= dt;
    this.stumbleT += dt;
    if (!this.hatOn) {
      this.hatT -= dt;
      if (this.hatT <= 0) {
        this.hatOn = true;
        this.hatT = 0;
        this.events.emit('hatBack', null);
      }
    }
    if (this.shield) {
      this.shieldT -= dt;
      if (this.shieldT <= 0) {
        this.shield = false;
        this.events.emit('powerEnd', { power: 'shield' });
      }
    }
    if (this.power) {
      this.powerT -= dt;
      if (this.powerT <= 0) this._endPower();
    }
    if (this.pendTurn && t > this.pendTurnUntil) this.pendTurn = 0;
    if (this.pendTurn && this.inTurnWindow()) this._turn(this.pendTurn);

    // speed
    const base = speedAt(this.routeD);
    const rec = clamp(this.stumbleT / CFG.stumbleRecover, 0, 1);
    const stumbleMul = CFG.stumbleSlow + (1 - CFG.stumbleSlow) * easeOutCubic(rec);
    const windTarget = this.power === 'wind' ? CFG.windSpeed : 1;
    this.windMul += (windTarget - this.windMul) * Math.min(1, dt * 3.2);
    if (this.ramp < 1) this.ramp = Math.min(1, this.ramp + dt / 1.15);
    const ramp = this.ramp * this.ramp * (3 - 2 * this.ramp);
    this.speed = base * stumbleMul * this.windMul * ramp;

    // forward
    const s0 = this.s;
    this.s += this.speed * dt;
    this.dist += this.speed * dt;

    // lateral
    this.xPrev = this.x;
    if (this.laneT < 1) {
      this.laneT = Math.min(1, this.laneT + dt / this.laneDur);
      this.x = this.xFrom + (this.xTo - this.xFrom) * easeOutCubic(this.laneT);
    } else this.x = this.xTo;

    // vertical
    if (this.power === 'glide') {
      const target = CFG.glideHeight;
      this.y += (target - this.y) * Math.min(1, dt * 3.0);
      this.vy = 0;
      this.grounded = false;
      this.airT += dt;
    } else if (!this.grounded) {
      this.vy -= JUMP.g * dt;
      this.y += this.vy * dt;
      this.airT += dt;
      if (this.y <= 0) {
        this.y = 0;
        this.vy = 0;
        this.grounded = true;
        this.landT = 0;
        this.events.emit('land', { air: this.airT });
        if (this.pendSlide > t) this._slide();
        else if (this.pendJump > t) this._jump();
      }
    }
    this.landT += dt;
    if (this.slideT > 0) this.slideT -= dt;

    // junction: auto-turn while gliding / in the wind, otherwise the far kerb ends the run
    const seg = this.seg;
    if (this.s >= seg.L - 0.6 && this.autoTurn) {
      this._turn(this._autoDir());
    } else if (this.s >= seg.L + CFG.junctionHalf - CFG.halfD - 0.1) {
      if (this.shield) {
        this._consumeShield();
        this._turn(this._autoDir());
      } else return this._crash('turn');
    }

    // the world on this stretch
    if (entitiesOf) {
      const ents = entitiesOf(this.seg.id);
      if (ents) this._interact(ents, this.seg === seg ? s0 : this.s - this.speed * dt, this.s);
    }
  }

  _autoDir() {
    const ex = this.seg.exits();
    if (ex.length === 1) return ex[0];
    if (this.pendTurn && ex.includes(this.pendTurn)) return this.pendTurn;
    if (this.lastSwipe && ex.includes(this.lastSwipe)) return this.lastSwipe;
    return this.x < 0 ? -1 : 1;
  }

  _interact(ents, s0, s1) {
    const hd = CFG.halfD;
    const hw = CFG.halfW;
    const H = this.sliding ? CFG.slideH : CFG.standH;
    const x = this.x;
    const magnet = this.power === 'magnet';
    // entities are sorted by s; skip ahead cheaply
    for (let i = 0; i < ents.length; i++) {
      const e = ents[i];
      const far = e.kind === 'mote' && magnet ? CFG.magnetReach * 2.2 : 2;
      if (e.s > s1 + far + 4) break;
      const eEnd = e.s1 !== undefined ? e.s1 : e.s;
      if (eEnd < s0 - 3) continue;
      switch (e.kind) {
        case 'mote': {
          if (e.taken) break;
          let got = false;
          if (magnet) {
            const ds = e.s - s1;
            got = ds > -1.5 && ds < CFG.magnetReach * 2 && Math.abs(e.x - x) < CFG.magnetReach;
          }
          if (!got && e.s >= s0 - 0.9 && e.s <= s1 + 0.9 && Math.abs(e.x - x) < 0.95) {
            got = e.y + 0.5 > this.y && e.y - 0.5 < this.y + H;
          }
          if (got) {
            e.taken = true;
            this.carry = Math.min(CFG.carryMax, this.carry + CFG.moteValue);
            this.lightTotal += CFG.moteValue;
            this.events.emit('collect', e);
          }
          break;
        }
        case 'power': {
          if (e.taken) break;
          if (e.s >= s0 - 1.2 && e.s <= s1 + 1.2 && Math.abs(e.x - x) < 1.2 && e.y + 0.8 > this.y && e.y - 0.8 < this.y + H) {
            e.taken = true;
            this._power(e.power, e);
          }
          break;
        }
        case 'lantern': {
          if (!e.lit && !e.passed && e.s > s0 && e.s <= s1) {
            e.passed = true;
            if (this.carry >= CFG.lanternCost) {
              this.carry -= CFG.lanternCost;
              e.lit = true;
              this.lit++;
              this.events.emit('lanternLit', e);
            } else this.events.emit('lanternDim', e);
          }
          break;
        }
        case 'jump':
        case 'slide':
        case 'block':
        case 'gap': {
          if (e.hit) break;
          if (e.s - hd > s1 || eEnd + hd < s0) break;
          if (e.kind === 'gap') {
            const bridged = e.bridge >= -1 && Math.abs(x - laneX(e.bridge)) < 0.62;
            if (this.grounded && this.power !== 'glide' && !bridged && s1 > e.s + 0.32 && s1 < e.s1 - 0.32) {
              e.hit = true;
              this._hit('gap', e);
            }
            break;
          }
          const omin = laneX(e.lane0) - GEOM.obstacleHalfW + 0.06;
          const omax = laneX(e.lane1) + GEOM.obstacleHalfW - 0.06;
          const over = x + hw > omin && x - hw < omax;
          if (!over) break;
          if (e.kind === 'jump') {
            if (this.y < GEOM.jump.top - 0.16) {
              e.hit = true;
              this._hit('trip', e);
            }
          } else if (e.kind === 'slide') {
            if (this.y + H > GEOM.slide.bottom + 0.08) {
              e.hit = true;
              this._hit('bonk', e);
            }
          } else {
            const wasOver = this.xPrev + hw > omin && this.xPrev - hw < omax;
            const headOn = wasOver && s0 + hd <= e.s + 0.25;
            e.hit = true;
            if (headOn || this.laneT >= 1) this._hit('block', e);
            else {
              this._hit('side', e);
              if (this.alive) {
                // bounce back to where he came from
                this.lane = this.prevLane;
                this.xFrom = this.x;
                this.xTo = laneX(this.lane);
                this.laneT = 0;
                this.laneDur = CFG.laneTime * 1.2;
              }
            }
          }
          break;
        }
        default:
          break;
      }
      if (!this.alive) return;
    }
  }

  _hit(cause, e) {
    if (this.invulnerable) {
      this.events.emit('brush', { cause, e });
      return;
    }
    if (this.shield) {
      this._consumeShield();
      this.events.emit('shielded', { cause, e });
      return;
    }
    if (STUMBLES.has(cause)) {
      if (this.hatOn) {
        this.hatOn = false;
        this.hatT = CFG.hatReturn;
        this.stumbleT = 0;
        this.graceT = CFG.graceAfterHit;
        this.slideT = Math.min(this.slideT, 0.15);
        this.hits++;
        this.events.emit('stumble', { cause, e });
        return;
      }
    }
    this._crash(cause, e);
  }

  _consumeShield() {
    this.shield = false;
    this.shieldT = 0;
    this.graceT = CFG.graceAfterHit;
    this.events.emit('powerEnd', { power: 'shield', broken: true });
  }

  _crash(cause, e = null) {
    this.alive = false;
    this.cause = cause;
    this.events.emit('crash', { cause, e });
  }

  _power(kind, e = null) {
    if (kind === 'shield') {
      this.shield = true;
      this.shieldT = CFG.shieldTime;
      this.events.emit('power', { power: kind, time: CFG.shieldTime, e });
      return;
    }
    if (this.power) this._endPower(true);
    this.power = kind;
    const time = kind === 'glide' ? CFG.glideTime : kind === 'magnet' ? CFG.magnetTime : CFG.windTime;
    this.powerT = time;
    this.powerDur = time;
    if (kind === 'glide') {
      this.slideT = 0;
      this.grounded = false;
      this.vy = 0;
    }
    this.events.emit('power', { power: kind, time, e });
  }

  _endPower(replaced = false) {
    const kind = this.power;
    this.power = null;
    this.powerT = 0;
    if (kind === 'glide' || kind === 'wind') this.graceT = Math.max(this.graceT, CFG.powerGrace);
    if (kind === 'glide') {
      this.vy = 0;
      this.grounded = false;
    }
    this.events.emit('powerEnd', { power: kind, replaced });
  }

  /** World-space pose of the runner (feet). Writes into out: px,py,pz,yaw,tx,tz,nx,nz,grade. */
  pose(out) {
    if (!this.seg) return out;
    this.seg.frame(this.s, this.x, out);
    out.py += this.y;
    return out;
  }
}
