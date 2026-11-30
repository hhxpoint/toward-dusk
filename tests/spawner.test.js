import test from 'node:test';
import assert from 'node:assert/strict';
import { Track } from '../src/core/track.js';
import { Spawner, reachable, RUN, JUMPA, SLIDE, ALL, gapDepth } from '../src/core/spawner.js';
import { CFG, speedAt, JUMP } from '../src/core/config.js';

function genAll(seed, n = 30) {
  const t = new Track(seed);
  const sp = new Spawner(seed);
  const carry = new Map();
  const out = [];
  let seg = t.root;
  for (let i = 0; i < n; i++) {
    t.ensure(seg, seg.d0);
    const res = sp.generate(seg, seg.parent ? carry.get(seg.parent.id) : null);
    carry.set(seg.id, res.carry);
    out.push({ seg, ...res });
    const ex = seg.exits();
    const dir = ex[0];
    t.choose(seg, dir);
    seg = seg.children[dir];
  }
  return out;
}

test('reachable(): basic cases', () => {
  assert.ok(reachable([ALL, ALL, ALL], [0, ALL, 0], 0.7));
  assert.ok(!reachable([ALL, ALL, ALL], [0, ALL, 0], 0.5), 'a lane change needs reaction + move time');
  assert.ok(!reachable([ALL, 0, 0], [0, 0, ALL], 0.6), 'two lanes in 0.6 s is too fast');
  assert.ok(reachable([ALL, 0, 0], [0, 0, ALL], 1.0));
  // jumping through A and needing to jump again in B needs landing time
  assert.ok(!reachable([JUMPA, JUMPA, JUMPA], [JUMPA, JUMPA, JUMPA], 0.6));
  assert.ok(reachable([JUMPA, JUMPA, JUMPA], [JUMPA, JUMPA, JUMPA], 0.85));
  assert.ok(reachable([SLIDE, SLIDE, SLIDE], [JUMPA, JUMPA, JUMPA], 0.5), 'a jump cancels a slide');
});

test('every row leaves a way through, and consecutive rows are reachable at the speed there', () => {
  for (let seed = 1; seed <= 40; seed++) {
    for (const { seg, rows } of genAll(seed, 25)) {
      let prev = null;
      for (const row of rows) {
        assert.ok(row.pass.some(Boolean), `seed ${seed}: blocked row`);
        assert.ok(row.s0 >= (seg.first ? CFG.openingCalm : CFG.clearAfterJunction) - 1e-9, 'clear after junction');
        assert.ok(row.s1 <= seg.L - CFG.clearBeforeJunction + 1e-9, 'clear before junction');
        if (prev) {
          const v = speedAt(seg.d0 + row.s0);
          const dt = (row.s0 - prev.s1) / v;
          assert.ok(reachable(prev.pass, row.pass, dt), `seed ${seed} seg ${seg.id}: unreachable rows (dt ${dt.toFixed(2)})`);
        }
        prev = row;
      }
    }
  }
});

test('gaps are always jumpable with a comfortable window', () => {
  for (let v = CFG.speedStart; v <= CFG.speedMax * CFG.windSpeed; v += 0.5) {
    const d = gapDepth(v);
    const jumpLen = v * CFG.jumpTime;
    const window = (jumpLen - d) / v;
    assert.ok(window >= 0.24, `v ${v}: window ${window.toFixed(2)} s`);
  }
  assert.ok(JUMP.g > 0 && JUMP.v0 > 0);
});

test('motes never sit inside an obstacle that their line does not pass', () => {
  for (let seed = 1; seed <= 25; seed++) {
    for (const { entities } of genAll(seed, 15)) {
      const obs = entities.filter((e) => e.kind === 'block');
      for (const m of entities.filter((e) => e.kind === 'mote')) {
        for (const b of obs) {
          const inS = m.s > b.s - 0.2 && m.s < b.s1 + 0.2;
          const inX = m.x > b.lane0 * CFG.laneW - 0.7 && m.x < b.lane1 * CFG.laneW + 0.7;
          assert.ok(!(inS && inX), `seed ${seed}: mote inside a block at s ${m.s.toFixed(1)}`);
        }
      }
    }
  }
});

test('lanterns keep their spacing across stretches and stay off the lanes', () => {
  for (let seed = 1; seed <= 10; seed++) {
    const all = genAll(seed, 30);
    const ds = [];
    for (const { seg, entities } of all)
      for (const e of entities)
        if (e.kind === 'lantern') {
          ds.push(seg.d0 + e.s);
          assert.ok(Math.abs(e.x) > CFG.pathHalf, 'lantern beside the road');
          assert.ok(e.s >= CFG.junctionClear && e.s <= seg.L - CFG.junctionClear, 'lantern not in a junction');
        }
    assert.ok(ds.length > 10, 'plenty of lanterns');
    for (let i = 1; i < ds.length; i++) {
      const gap = ds[i] - ds[i - 1];
      assert.ok(gap >= CFG.lanternGap[0] - 1e-6, `gap ${gap}`);
      assert.ok(gap <= CFG.lanternGap[1] + 2 * CFG.junctionClear + 20, `gap ${gap}`);
    }
  }
});

test('the same seed always builds the same road', () => {
  const a = genAll(42, 10).map((x) => x.entities.map((e) => `${e.kind}:${e.s.toFixed(3)}:${e.x ?? e.lane0}`).join(','));
  const b = genAll(42, 10).map((x) => x.entities.map((e) => `${e.kind}:${e.s.toFixed(3)}:${e.x ?? e.lane0}`).join(','));
  assert.deepEqual(a, b);
});

test('tutorial road teaches one move at a time', () => {
  const t = new Track(5);
  const sp = new Spawner(5);
  sp.tutorial = true;
  const res = sp.generate(t.root, null);
  assert.deepEqual(
    res.rows.map((r) => r.type),
    ['jumpAll', 'slideAll', 'blockMid'],
  );
  assert.ok(res.rows.every((r) => r.pass.some((p) => p & RUN) || r.pass.every(Boolean)));
});
