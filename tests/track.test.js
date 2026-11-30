import test from 'node:test';
import assert from 'node:assert/strict';
import { Track, PathIndex, turned } from '../src/core/track.js';
import { CFG } from '../src/core/config.js';

function walk(track, picks = []) {
  // follow one route (left at forks unless told), planning as we go
  const route = [];
  let seg = track.root;
  let i = 0;
  while (route.length < 40) {
    route.push(seg);
    track.ensure(seg, seg.d0);
    const ex = seg.exits();
    const dir = ex.length === 1 ? ex[0] : picks[i++] ?? (seg.id % 2 ? -1 : 1);
    track.choose(seg, dir);
    seg = seg.children[dir];
    assert.ok(seg, 'every exit is planned');
  }
  return route;
}

test('turning never faces south', () => {
  assert.equal(turned(0, -1), -1);
  assert.equal(turned(0, 1), 1);
  assert.equal(turned(1, -1), 0);
  assert.equal(turned(1, 1), null);
  assert.equal(turned(-1, 1), 0);
  assert.equal(turned(-1, -1), null);
});

test('the road climbs north like a staircase and never comes back', () => {
  for (let seed = 1; seed <= 30; seed++) {
    const t = new Track(seed);
    const route = walk(t);
    let zPrev = Infinity;
    for (const seg of route) {
      assert.ok(seg.z1 <= seg.z0 + 1e-9, 'no southward stretch');
      assert.ok(seg.z0 <= zPrev + 1e-9);
      zPrev = seg.z0;
      if (seg.heading === 1) assert.equal(seg.endType, 'L');
      if (seg.heading === -1) assert.equal(seg.endType, 'R');
    }
    // distinct non-adjacent stretches stay well apart (centreline sampled)
    const f = {};
    const pts = route.map((seg) => {
      const p = [];
      for (let s = 0; s <= seg.L; s += 5) {
        seg.frame(s, 0, f);
        p.push([f.px, f.pz]);
      }
      return p;
    });
    for (let a = 0; a < route.length; a++)
      for (let b = a + 2; b < Math.min(route.length, a + 6); b++) {
        let min = Infinity;
        for (const p of pts[a]) for (const q of pts[b]) min = Math.min(min, Math.hypot(p[0] - q[0], p[1] - q[1]));
        assert.ok(min > 60, `seed ${seed}: stretches ${a} and ${b} come within ${min.toFixed(1)} m`);
      }
  }
});

test('stretches join exactly at junctions, level and straight there', () => {
  const t = new Track(7);
  const route = walk(t);
  const f = {};
  for (let i = 0; i + 1 < route.length; i++) {
    const a = route[i];
    const b = route[i + 1];
    a.frame(a.L, 0, f);
    const ax = f.px;
    const az = f.pz;
    const ay = f.py;
    b.frame(0, 0, f);
    assert.ok(Math.hypot(ax - f.px, az - f.pz) < 1e-6, 'positions meet');
    assert.ok(Math.abs(ay - f.py) < 1e-6, 'heights meet');
    assert.equal(a.offset(a.L - 2), 0, 'no meander at the far junction');
    assert.equal(b.offset(3), 0, 'no meander leaving the junction');
  }
});

test('grades stay gentle and heights stay bounded', () => {
  for (let seed = 1; seed <= 20; seed++) {
    const t = new Track(seed);
    const route = walk(t);
    const f = {};
    for (const seg of route) {
      for (let s = 0; s <= seg.L; s += 2) {
        seg.frame(s, 0, f);
        assert.ok(Math.abs(f.grade) <= CFG.maxGrade * 1.25, `grade ${f.grade} at seed ${seed}`);
        assert.ok(Math.abs(f.py) < 60, 'height bounded');
      }
    }
  }
});

test('lookahead is always planned, forks are rare and the first junction is not a fork', () => {
  const t = new Track(3);
  assert.notEqual(t.root.endType, 'T');
  t.ensure(t.root, 0);
  let leaves = 0;
  let maxD = 0;
  for (const s of t.all()) {
    if (!s.children[-1] && !s.children[1]) {
      leaves++;
      maxD = Math.max(maxD, s.d1);
    }
  }
  assert.ok(maxD >= CFG.lookahead);
  assert.ok(leaves <= 4, `leaves ${leaves}`);
});

test('choosing at a fork forgets the other arm beyond its first stretch', () => {
  for (let seed = 1; seed < 200; seed++) {
    const t = new Track(seed);
    let seg = t.root;
    for (let k = 0; k < 12 && seg.endType !== 'T'; k++) {
      t.ensure(seg, seg.d0);
      seg = seg.children[seg.exits()[0]];
    }
    if (seg.endType !== 'T') continue;
    t.ensure(seg, seg.d0);
    const other = seg.children[1];
    t.choose(seg, -1);
    assert.ok(other.abandoned);
    assert.equal(other.children[-1], null);
    assert.equal(other.children[1], null);
    assert.notEqual(seg.forkZones[-1], seg.forkZones[1], 'the two arms lead to different places');
    return;
  }
  assert.fail('no fork found in 200 seeds');
});

test('PathIndex finds the nearest road and its side', () => {
  const t = new Track(11);
  const idx = new PathIndex();
  t.on('add', (s) => idx.add(s));
  t.ensure(t.root, 0);
  const f = {};
  const seg = t.root;
  seg.frame(120, 0, f);
  const r = idx.nearest(f.px + f.nx * 5, f.pz + f.nz * 5, 40);
  assert.ok(r.seg);
  assert.ok(Math.abs(r.dist - 5) < 0.3, `dist ${r.dist}`);
  assert.equal(r.side, 1);
  const l = idx.nearest(f.px - f.nx * 9, f.pz - f.nz * 9, 40);
  assert.ok(Math.abs(l.dist - 9) < 0.4);
  assert.equal(l.side, -1);
  const far = idx.nearest(f.px + 5000, f.pz, 40);
  assert.equal(far.seg, null);
});
