import test from 'node:test';
import assert from 'node:assert/strict';
import { createFade, SHOWN_MS } from '../src/fade.js';

function setUp(t) {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const classes = new Set();
  const fade = createFade({ classList: { add: c => classes.add(c), remove: c => classes.delete(c) } });
  return { fade, faded: () => classes.has('faded'), pass: ms => t.mock.timers.tick(ms) };
}

test('it fades a while after it last changed, and comes back when it changes again', t => {
  const { fade, faded, pass } = setUp(t);
  fade.update('Akubiakri Creek');
  pass(SHOWN_MS - 1);
  assert.equal(faded(), false);
  fade.update('Akubiakri Creek'); // saying the same again does not hold it in view
  pass(1);
  assert.equal(faded(), true);
  fade.update('Bonny River');
  assert.equal(faded(), false);
  pass(SHOWN_MS);
  assert.equal(faded(), true);
});

test('a problem stays in view until it is over, then fades as usual', t => {
  const { fade, faded, pass } = setUp(t);
  fade.update('Calibrated');
  pass(SHOWN_MS);
  fade.update('Board connection lost', true);
  pass(SHOWN_MS * 100);
  assert.equal(faded(), false);
  fade.show();
  pass(SHOWN_MS);
  assert.equal(faded(), false);
  fade.update('Calibrated');
  assert.equal(faded(), false);
  pass(SHOWN_MS);
  assert.equal(faded(), true);
});

test('it can be brought back without a change', t => {
  const { fade, faded, pass } = setUp(t);
  fade.update('Near Okrika');
  pass(SHOWN_MS);
  fade.show();
  assert.equal(faded(), false);
  pass(SHOWN_MS);
  assert.equal(faded(), true);
});
