import test from 'node:test';
import assert from 'node:assert/strict';
import { Game } from '../src/core/game.js';
import { Bot } from '../src/core/bot.js';
import { Save, memoryStorage } from '../src/core/save.js';

// The fairness soak: a bot that only reads the road ahead must be able to run a long way on any seed.
// If the generator ever makes an impossible row, this is where it shows.
function play(seed, seconds, opts = {}) {
  const save = new Save(memoryStorage());
  save.data.tutorialDone = opts.tutorialDone ?? true;
  const g = new Game({ save });
  g.newWorld(seed);
  g.state = 'title';
  g.start();
  const bot = new Bot(g, { seed, preferTurn: opts.preferTurn || 0 });
  const dt = 1 / 60;
  let t = 0;
  let maxSegs = 0;
  while (t < seconds && g.runner.alive) {
    const a = bot.think(dt);
    if (a) g.action(a);
    g.update(dt);
    t += dt;
    maxSegs = Math.max(maxSegs, g.track.segments.size);
  }
  return { g, t, maxSegs };
}

test('the bot runs 3 minutes on 12 seeds without crashing', () => {
  const fails = [];
  let total = 0;
  for (let seed = 1; seed <= 12; seed++) {
    const { g, t, maxSegs } = play(seed * 7919, 180);
    total += g.runner.dist;
    if (!g.runner.alive) fails.push(`seed ${seed * 7919}: ${g.runner.cause} at ${g.runner.dist.toFixed(0)} m (t ${t.toFixed(1)})`);
    assert.ok(maxSegs < 40, `memory bounded: ${maxSegs} segments alive`);
  }
  assert.deepEqual(fails, []);
  assert.ok(total / 12 > 1800, `average ${total / 12}`);
});

test('the first-run tutorial road is gentle enough for the bot, and marks the tutorial done after the first turn', () => {
  const { g } = play(5, 60, { tutorialDone: false });
  assert.ok(g.runner.alive || g.runner.dist > 300, `cause ${g.runner.cause} at ${g.runner.dist}`);
  assert.equal(g.save.data.tutorialDone, true);
});

test('both arms of a fork can be taken', () => {
  for (const pref of [-1, 1]) {
    const { g } = play(1234, 120, { preferTurn: pref });
    assert.ok(g.runner.alive, `pref ${pref}: ${g.runner.cause} at ${g.runner.dist}`);
  }
});

test('lanterns get lit and the hour moves on a long run', () => {
  const { g } = play(99, 150);
  assert.ok(g.runner.lit >= 3, `lit ${g.runner.lit}`);
  assert.ok(g.targetHour > 15);
});
