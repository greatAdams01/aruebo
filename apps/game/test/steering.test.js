import test from 'node:test';
import assert from 'node:assert/strict';
import { savedSteering, saveSteering } from '../src/steering.js';

function browser(kept = {}) {
  const items = new Map(Object.entries(kept));
  return { getItem: key => items.get(key) ?? null, setItem: (key, value) => items.set(key, String(value)) };
}

test('somebody new steers with the joystick', () => {
  assert.equal(savedSteering(browser()), 'joystick');
});

test('whoever picks tilt keeps it, and can go back', () => {
  const storage = browser();
  saveSteering(storage, 'tilt');
  assert.equal(savedSteering(storage), 'tilt');
  assert.equal(savedSteering(storage), 'tilt', 'on every later visit');
  saveSteering(storage, 'joystick');
  assert.equal(savedSteering(storage), 'joystick');
});

test('without storage it is the joystick, and choosing does not fail', () => {
  const refuse = () => { throw new DOMException('Blocked', 'SecurityError'); };
  for (const storage of [undefined, { getItem: refuse, setItem: refuse }]) {
    saveSteering(storage, 'tilt');
    assert.equal(savedSteering(storage), 'joystick');
  }
});
