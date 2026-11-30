import test from 'node:test';
import assert from 'node:assert/strict';
import { Game } from '../src/core/game.js';
import { Runner } from '../src/core/runner.js';
import { Track } from '../src/core/track.js';
import { CFG } from '../src/core/config.js';
import { Save, memoryStorage } from '../src/core/save.js';

function rig(entities = [], seed = 9) {
  const events = [];
  const em = { emit: (type, p) => events.push([type, p]) };
  const track = new Track(seed);
  track.ensure(track.root, 0);
  const r = new Runner(em);
  r.reset(track, track.root);
  const ents = entities.map((e, i) => ({ id: i + 1, seg: track.root.id, hit: false, ...e })).sort((a, b) => a.s - b.s);
  const of = (id) => (id === track.root.id ? ents : []);
  const run = (sec, onStep) => {
    const n = Math.round(sec / CFG.step);
    for (let i = 0; i < n; i++) {
      if (onStep) onStep(r, i);
      r.step(CFG.step, of);
      if (!r.alive) break;
    }
  };
  return { r, events, run, track, ents, kinds: () => events.map((e) => e[0]) };
}

test('runs forward at the start speed', () => {
  const { r, run } = rig();
  run(1);
  assert.ok(Math.abs(r.s - CFG.speedStart) < 0.3, `s ${r.s}`);
  assert.ok(r.alive);
});

test('a jump clears a low obstacle; running into it stumbles and costs the hat', () => {
  {
    const { r, run, kinds } = rig([{ kind: 'jump', s: 30, s1: 30.7, lane0: -1, lane1: 1 }]);
    run(10, (rr) => {
      if (rr.grounded && 30 - rr.s < rr.speed * CFG.jumpTime * 0.5 && 30 - rr.s > 0 && !rr._j) {
        rr.press('up');
        rr._j = 1;
      }
    });
    assert.ok(r.alive);
    assert.ok(r.hatOn);
    assert.ok(!kinds().includes('stumble'));
  }
  {
    const { r, run, kinds } = rig([{ kind: 'jump', s: 30, s1: 30.7, lane0: -1, lane1: 1 }]);
    run(4);
    assert.ok(r.alive, 'a stumble does not end the run');
    assert.ok(kinds().includes('stumble'));
    assert.equal(r.hatOn, false);
  }
});

test('the swallow brings the hat back after hatReturn seconds', () => {
  const { r, run, kinds } = rig([{ kind: 'slide', s: 20, s1: 20.5, lane0: -1, lane1: 1 }]);
  run(3);
  assert.equal(r.hatOn, false);
  run(CFG.hatReturn);
  assert.equal(r.hatOn, true);
  assert.ok(kinds().includes('hatBack'));
});

test('a second stumble before the hat is back ends the run', () => {
  const { r, run, events } = rig([
    { kind: 'jump', s: 20, s1: 20.7, lane0: -1, lane1: 1 },
    { kind: 'slide', s: 45, s1: 45.5, lane0: -1, lane1: 1 },
  ]);
  run(8);
  assert.equal(r.alive, false);
  const crash = events.find((e) => e[0] === 'crash');
  assert.equal(crash[1].cause, 'bonk');
});

test('running head-on into a block ends the run; sliding under a branch is fine', () => {
  {
    const { r, run } = rig([{ kind: 'block', s: 25, s1: 27, lane0: 0, lane1: 0 }]);
    run(4);
    assert.equal(r.alive, false);
    assert.equal(r.cause, 'block');
  }
  {
    const { r, run } = rig([{ kind: 'slide', s: 25, s1: 25.5, lane0: -1, lane1: 1 }]);
    run(4, (rr) => {
      if (25 - rr.s < rr.speed * 0.3 && !rr._s) {
        rr.press('down');
        rr._s = 1;
      }
    });
    assert.ok(r.alive && r.hatOn);
  }
});

test('changing lane into the side of a block stumbles and bounces back', () => {
  const { r, run, kinds } = rig([{ kind: 'block', s: 20, s1: 26, lane0: 1, lane1: 1 }]);
  run(2.6, (rr) => {
    if (rr.s > 21.5 && !rr._l) {
      rr.press('right');
      rr._l = 1;
    }
  });
  assert.ok(r.alive);
  assert.ok(kinds().includes('stumble'));
  run(0.5);
  assert.equal(r.lane, 0, 'bounced back to the middle');
});

test('missing a turn ends the run; turning in the window continues on the next stretch with a continuous position', () => {
  {
    const { r, run } = rig();
    run(60);
    assert.equal(r.alive, false);
    assert.equal(r.cause, 'turn');
  }
  {
    const { r, run, track } = rig();
    const dir = track.root.exits()[0];
    let before = null;
    run(60, (rr) => {
      if (rr.seg === track.root && rr.s > track.root.L - 6 && !rr._t) {
        before = rr.pose({});
        rr.press(dir < 0 ? 'left' : 'right');
        rr._t = 1;
        const after = rr.pose({});
        assert.ok(Math.hypot(after.px - before.px, after.pz - before.pz) < 1e-6, 'position is continuous through the turn');
      }
    });
    assert.ok(r.turns >= 1);
  }
});

test('a turn pressed just before the window is buffered, not taken as a lane change', () => {
  const { r, run, track } = rig();
  const dir = track.root.exits()[0];
  run(60, (rr) => {
    if (rr.seg === track.root && !rr._p && rr.timeToWindow() < 0.2 && rr.timeToWindow() > 0.05) {
      rr.press(dir < 0 ? 'left' : 'right');
      rr._p = 1;
      assert.equal(rr.lane, 0, 'no lane change');
    }
  });
  assert.ok(r.turns >= 1);
});

test('light: motes fill the hip lantern, a roadside lantern takes lanternCost and pushes the hour', () => {
  const motes = [];
  for (let i = 0; i < 12; i++) motes.push({ kind: 'mote', s: 15 + i * 2, x: 0, y: 0.95, taken: false });
  const g = new Game({ save: new Save(memoryStorage()) });
  g.save.data.tutorialDone = true;
  g.newWorld(4);
  const list = g.entities.get(g.track.root.id);
  // clear the generated road and put our own on it
  list.length = 0;
  list.push(...motes.map((m, i) => ({ id: 9000 + i, seg: g.track.root.id, ...m })));
  list.push({ id: 9999, seg: g.track.root.id, kind: 'lantern', s: 60, side: 1, x: 4.8, lit: false });
  list.sort((a, b) => a.s - b.s);
  g.state = 'title';
  g.start();
  for (let i = 0; i < 60 * 9; i++) g.update(1 / 60);
  assert.equal(g.runner.lightTotal, 12);
  assert.equal(g.runner.lit, 1);
  assert.equal(g.runner.carry, 12 - CFG.lanternCost);
  assert.equal(g.targetHour, CFG.hourStart + CFG.hourPerLantern);
  assert.ok(g.hour > CFG.hourStart, 'the sky is moving toward the new hour');
});

test('fixed-step: 30 s at 144 fps and at 30 fps cover the same distance', () => {
  const dist = (fps) => {
    const g = new Game({ save: new Save(memoryStorage()) });
    g.save.data.tutorialDone = true;
    g.newWorld(77);
    for (const list of g.entities.values()) list.length = 0; // empty road
    g.start();
    const n = Math.round(30 * fps);
    for (let i = 0; i < n; i++) g.update(1 / fps);
    return g.runner.dist;
  };
  const a = dist(144);
  const b = dist(30);
  assert.ok(Math.abs(a - b) < 0.5, `${a} vs ${b}`);
});
