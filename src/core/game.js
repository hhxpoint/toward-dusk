// The game as a whole, without pictures: world, runner, the day's hour, states and events.
// Platform shells feed it actions and frame times; the renderer, audio and UI listen to its events and read its state.
//
// States: boot -> title -> intro -> run <-> pause -> ending -> over -> (intro | title)

import { CFG } from './config.js';
import { Track, PathIndex } from './track.js';
import { Spawner } from './spawner.js';
import { Runner } from './runner.js';
import { ZONES } from './zones.js';
import { angleDiff } from './math.js';

export class Emitter {
  constructor() {
    this.map = new Map();
  }

  on(type, fn) {
    let list = this.map.get(type);
    if (!list) this.map.set(type, (list = []));
    list.push(fn);
    return () => this.off(type, fn);
  }

  off(type, fn) {
    const list = this.map.get(type);
    if (list) {
      const i = list.indexOf(fn);
      if (i >= 0) list.splice(i, 1);
    }
  }

  emit(type, payload) {
    const list = this.map.get(type);
    if (list) for (let i = 0; i < list.length; i++) list[i](payload, type);
    const any = this.map.get('*');
    if (any) for (let i = 0; i < any.length; i++) any[i](payload, type);
  }
}

const ENDING_TIME = 2.5;

export class Game {
  constructor({ save } = {}) {
    this.events = new Emitter();
    this.save = save || null;
    this.runner = new Runner(this.events);
    this.state = 'boot';
    this.stateT = 0;
    this.acc = 0;
    this.alpha = 0;
    this.poseA = { px: 0, py: 0, pz: 0, yaw: 0 };
    this.poseB = { px: 0, py: 0, pz: 0, yaw: 0 };
    this._f = {};
    this.hour = CFG.hourStart;
    this.targetHour = CFG.hourStart;
    this.entities = new Map();
    this.carry = new Map();
    this.track = null;
    this.paths = null;
    this.spawner = null;
    this.seed = 1;
    this.zone = 'meadow';
    this.places = [];
    this.nextMilestone = 500;
    this.hints = [];
    this.result = null;
    this.tutorial = false;
    this.entitiesOf = (id) => this.entities.get(id);
    this.events.on('lanternLit', () => {
      this.targetHour += CFG.hourPerLantern;
      this.events.emit('hour', { target: this.targetHour });
    });
    this.events.on('crash', () => this._setState('ending'));
    this.events.on('turn', (e) => this._onTurn(e));
    this.events.on('power', (e) => {
      if (e.power === 'glide') this._skyMotes();
    });
  }

  // ------------------------------------------------------------------ world
  /** Build a fresh world from `seed`, the runner standing at the start of the road. */
  newWorld(seed) {
    this.seed = seed >>> 0 || 1;
    if (this.track) this.events.emit('worldEnd', { track: this.track });
    this.entities.clear();
    this.carry.clear();
    this.tutorial = !!(this.save && !this.save.data.tutorialDone);
    this.track = new Track(this.seed);
    this.paths = new PathIndex();
    this.spawner = new Spawner(this.seed);
    this.spawner.tutorial = this.tutorial;
    this.runner.reset(this.track, this.track.root);
    this.hour = this.targetHour = CFG.hourStart;
    this.zone = this.track.root.zone;
    this.places = [this.zone];
    this.nextMilestone = 500;
    this.result = null;
    this.hints = [];
    this.events.emit('world', { track: this.track, paths: this.paths, seed: this.seed });
    this.track.on('add', (seg) => this._onSegAdd(seg));
    this.track.on('remove', (seg) => this._onSegRemove(seg));
    this.track.ensure(this.track.root, 0);
    this._pose(this.poseA);
    this._pose(this.poseB);
    this._setupHints();
  }

  _onSegAdd(seg) {
    this.paths.add(seg);
    const carry = seg.parent ? this.carry.get(seg.parent.id) || null : null;
    const out = this.spawner.generate(seg, carry);
    out.entities.sort((a, b) => a.s - b.s);
    this.entities.set(seg.id, out.entities);
    this.carry.set(seg.id, out.carry);
    if (seg.first) this.firstRows = out.rows;
    this.events.emit('segAdd', seg);
  }

  _onSegRemove(seg) {
    this.paths.remove(seg);
    this.events.emit('segRemove', seg);
    this.entities.delete(seg.id);
    this.carry.delete(seg.id);
  }

  // ------------------------------------------------------------------ states
  _setState(s) {
    const from = this.state;
    if (from === s) return;
    this.state = s;
    this.stateT = 0;
    if (s === 'over') this._finish();
    this.events.emit('state', { from, to: s });
  }

  /** title -> intro: he sets off. */
  start() {
    if (this.state !== 'title' && this.state !== 'over') return;
    this.runner.ramp = 0;
    this.runner.started = true;
    this._setState('intro');
    this.events.emit('zone', { zone: ZONES[this.zone], first: true });
  }

  pause() {
    if (this.state === 'run' || this.state === 'intro') {
      this._resumeTo = this.state;
      this._setState('pause');
    }
  }

  resume() {
    if (this.state === 'pause') this._setState(this._resumeTo || 'run');
  }

  /** From the postcard straight into a new run. */
  again(seed) {
    this.newWorld(seed);
    this.state = 'title';
    this.start();
  }

  toTitle(seed) {
    this.newWorld(seed);
    this._setState('title');
  }

  /** Player intent from any input source. Returns true if the game used it. */
  action(a) {
    if (a === 'pause') {
      if (this.state === 'pause') this.resume();
      else this.pause();
      return true;
    }
    if (this.state === 'run' || this.state === 'intro') {
      if (a === 'left' || a === 'right' || a === 'up' || a === 'down') {
        this.runner.press(a);
        return true;
      }
    }
    return false;
  }

  // ------------------------------------------------------------------ loop
  /** Advance by a real frame time. Fixed steps inside; `alpha` is left for interpolation. */
  update(frameDt) {
    const dt = Math.min(0.1, Math.max(0, frameDt));
    this.stateT += dt;
    if (this.state === 'pause' || this.state === 'boot') {
      this.alpha = 1;
      return;
    }
    this.acc += dt;
    let n = 0;
    while (this.acc >= CFG.step && n < CFG.maxSteps) {
      this._step(CFG.step);
      this.acc -= CFG.step;
      n++;
    }
    if (n === CFG.maxSteps) this.acc = 0;
    this.alpha = this.acc / CFG.step;
    // the sky eases toward the hour the lanterns asked for
    const k = 1 - Math.exp(-dt / 1.9);
    const dh = (this.targetHour - this.hour) * k;
    this.hour += Math.min(dh, dt * 0.45);
    if (this.state === 'ending' && this.stateT > ENDING_TIME) this._setState('over');
  }

  _step(dt) {
    const pa = this.poseA;
    const pb = this.poseB;
    pa.px = pb.px;
    pa.py = pb.py;
    pa.pz = pb.pz;
    pa.yaw = pb.yaw;
    const r = this.runner;
    if (this.state === 'intro' || this.state === 'run') {
      r.step(dt, this.entitiesOf);
      if (this.state === 'intro' && r.ramp >= 1) this._setState('run');
      this.track.ensure(r.seg, r.routeD);
      this.track.prune(r.routeD);
      if (r.dist >= this.nextMilestone) {
        this.events.emit('milestone', { dist: this.nextMilestone });
        this.nextMilestone += 500;
      }
      this._hintTick();
    }
    this._pose(pb);
    // keep yaw continuous for interpolation
    pb.yaw = pa.yaw + angleDiff(pa.yaw, pb.yaw);
  }

  _pose(out) {
    const r = this.runner;
    if (!r.seg) return;
    r.pose(this._f);
    out.px = this._f.px;
    out.py = this._f.py;
    out.pz = this._f.pz;
    out.yaw = this._f.yaw;
  }

  /** Interpolated runner pose for rendering. */
  lerpPose(out) {
    const a = this.poseA;
    const b = this.poseB;
    const t = this.alpha;
    out.px = a.px + (b.px - a.px) * t;
    out.py = a.py + (b.py - a.py) * t;
    out.pz = a.pz + (b.pz - a.pz) * t;
    out.yaw = a.yaw + (b.yaw - a.yaw) * t;
    return out;
  }

  _onTurn(e) {
    const z = e.to.zone;
    if (z !== this.zone) {
      this.zone = z;
      if (!this.places.includes(z)) this.places.push(z);
      this.events.emit('zone', { zone: ZONES[z], first: false });
    }
    if (this.tutorial && this.runner.turns >= 1) {
      this.tutorial = false;
      if (this.save) {
        this.save.data.tutorialDone = true;
        this.save.write();
      }
      this.events.emit('hint', { kind: 'done' });
    }
  }

  /** Dandelion: a trail of light hangs in the air along the next stretch of road. */
  _skyMotes() {
    const r = this.runner;
    const seg = r.seg;
    const list = this.entities.get(seg.id);
    if (!list) return;
    const len = r.speed * CFG.glideTime * 0.95;
    const s0 = r.s + 6;
    const s1 = Math.min(seg.L - 4, s0 + len);
    const added = [];
    let lane = r.lane;
    for (let s = s0, i = 0; s < s1; s += 2.4, i++) {
      if (i % 9 === 8) lane = Math.max(-1, Math.min(1, lane + (i % 2 ? 1 : -1)));
      const e = {
        id: this.spawner.nextId++,
        seg: seg.id,
        kind: 'mote',
        s,
        x: lane * CFG.laneW,
        y: CFG.glideHeight + 0.35 + Math.sin(i * 0.6) * 0.25,
        taken: false,
        sky: true,
      };
      added.push(e);
    }
    list.push(...added);
    list.sort((a, b) => a.s - b.s);
    this.events.emit('entAdd', { seg, list: added });
  }

  // ------------------------------------------------------------------ tutorial hints
  _setupHints() {
    this.hints = [];
    if (!this.tutorial || !this.firstRows) return;
    for (const row of this.firstRows) {
      const kind = row.type === 'jumpAll' ? 'up' : row.type === 'slideAll' ? 'down' : 'side';
      this.hints.push({ kind, s: row.s0, shown: false });
    }
    this.hints.push({ kind: 'turn', s: this.track.root.L, shown: false, dir: this.track.root.exits()[0] });
  }

  _hintTick() {
    if (!this.hints.length) return;
    const r = this.runner;
    if (!r.seg || !r.seg.first) return;
    for (const h of this.hints) {
      if (h.shown) continue;
      const lead = h.kind === 'turn' ? r.turnReach() + r.speed * 0.9 : r.speed * 1.7;
      if (h.s - r.s < lead) {
        h.shown = true;
        this.events.emit('hint', { kind: h.kind, dir: h.dir || 0 });
      }
    }
  }

  // ------------------------------------------------------------------ end of a run
  _finish() {
    const r = this.runner;
    const result = {
      dist: Math.floor(r.dist),
      light: r.lightTotal,
      lit: r.lit,
      hour: this.targetHour,
      time: r.time,
      cause: r.cause,
      zone: this.zone,
      seed: this.seed,
      places: this.places.slice(),
    };
    let rec = { newBest: false, unlocked: [] };
    if (this.save) rec = this.save.recordRun(result);
    this.result = { ...result, ...rec };
    this.events.emit('over', this.result);
  }
}
