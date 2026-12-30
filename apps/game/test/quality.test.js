import assert from 'node:assert/strict';
import test from 'node:test';
import { createQuality } from '../src/quality.js';

const LEVELS = ['full', 'lighter', 'lightest'];

function play(frameMs, count = 3000) {
  const applied = [];
  const quality = createQuality(LEVELS, level => applied.push(level));
  for (let i = 0; i < count; i++) quality.update(frameMs(LEVELS[quality.level()], i));
  return applied;
}

test('stays at full quality while frames are on time, with the odd slow one', () => {
  assert.deepEqual(play((_, i) => (i % 20 ? 16.7 : 45)), ['full']);
});

test('drops one level when that is enough', () => {
  assert.deepEqual(play(level => (level === 'full' ? 28 : 16.7)), ['full', 'lighter']);
});

test('drops to the last level and no further', () => {
  assert.deepEqual(play(level => ({ full: 60, lighter: 40, lightest: 25 })[level]), ['full', 'lighter', 'lightest']);
});

test('goes back when a lighter level does not help, as in a browser limited to 30 frames per second', () => {
  assert.deepEqual(play(() => 33.3), ['full', 'lighter', 'full']);
});

test('ignores start-up and time in a hidden tab', () => {
  assert.deepEqual(play((_, i) => (i < 100 ? 80 : i % 2 ? 16.7 : 5000)), ['full']);
});
