import test from 'node:test';
import assert from 'node:assert/strict';
import { Save, sanitize, defaults, memoryStorage, SAVE_KEY, CLOAKS } from '../src/core/save.js';
import { Gestures, keyAction } from '../src/core/input.js';

test('save: garbage in, defaults out; never throws', () => {
  for (const junk of [null, 5, 'x', [], { best: 'no' }, { settings: { quality: 'ultra', lang: 9 } }]) {
    const d = sanitize(junk);
    assert.equal(d.v, defaults().v);
    assert.equal(d.settings.quality, 'auto');
  }
  const st = memoryStorage();
  st.set(SAVE_KEY, '{not json');
  const s = new Save(st);
  assert.ok(s.lastError);
  assert.equal(s.data.best.dist, 0);
});

test('save: a failing storage does not break the game', () => {
  const bad = { get() { throw new Error('denied'); }, set() { throw new Error('full'); } };
  const s = new Save(bad);
  assert.equal(s.write(), false);
  const r = s.recordRun({ dist: 100, light: 10, lit: 1, hour: 15.5, time: 20, places: ['meadow'] });
  assert.equal(r.newBest, true);
});

test('save: records bests and unlocks cloaks by total light', () => {
  const s = new Save(memoryStorage());
  s.recordRun({ dist: 1200, light: 250, lit: 5, hour: 17.5, time: 100, places: ['meadow', 'brook'] });
  let r = s.recordRun({ dist: 800, light: 120, lit: 3, hour: 16.5, time: 70, places: ['meadow'] });
  assert.equal(r.newBest, false);
  assert.equal(s.data.best.dist, 1200);
  assert.deepEqual(r.unlocked, ['ember']);
  assert.equal(s.data.places.meadow, 2);
  const again = new Save(s.storage);
  assert.equal(again.data.totals.runs, 2);
  assert.ok(again.data.cloaks.includes('ember'));
  assert.equal(CLOAKS[0].need, 0);
});

test('gestures: a swipe fires mid-move, taps are taps, flicks are caught on release', () => {
  const got = [];
  const g = new Gestures((a) => got.push(a));
  g.setViewport(390, 844);
  g.start(1, 200, 500, 0);
  g.move(1, 205, 497, 10);
  assert.deepEqual(got, []);
  g.move(1, 150, 495, 30);
  assert.deepEqual(got, ['left']);
  g.end(1, 150, 495, 60);
  g.start(2, 100, 100, 100);
  g.end(2, 102, 101, 180);
  assert.deepEqual(got, ['left', 'tap']);
  g.start(3, 100, 400, 200);
  g.end(3, 100, 382, 230); // quick flick up shorter than the move threshold but caught on release
  assert.equal(got[2], 'up');
  // chained swipe without lifting
  g.start(4, 200, 600, 300);
  g.move(4, 200, 560, 320);
  g.move(4, 260, 560, 340);
  g.move(4, 290, 560, 350);
  assert.deepEqual(got.slice(3), ['up', 'right']);
});

test('keys map to moves', () => {
  assert.equal(keyAction('ArrowLeft'), 'left');
  assert.equal(keyAction('Space'), 'up');
  assert.equal(keyAction('KeyS'), 'down');
  assert.equal(keyAction('Escape'), 'pause');
  assert.equal(keyAction('KeyZ'), null);
});
