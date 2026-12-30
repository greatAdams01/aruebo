import test from 'node:test';
import assert from 'node:assert/strict';
import { controlsFromTilt } from '../src/input.js';
import { createJoystick } from '../src/joystick.js';

/** A pad with a circle of 100 px around (200, 300). */
function joystick() {
  const pad = new EventTarget(), place = {}, classes = new Set();
  pad.setPointerCapture = () => {};
  pad.classList = { add: name => classes.add(name), remove: name => classes.delete(name) };
  const circle = {
    style: { setProperty: (name, value) => { place[name] = value; } },
    getBoundingClientRect: () => ({ left: 150, top: 250, width: 100, height: 100 }),
  };
  const input = createJoystick(pad, circle);
  const touch = (type, x, y, pointerId = 1) => pad.dispatchEvent(Object.assign(new Event(type), { clientX: 200 + x, clientY: 300 + y, pointerId }));
  return { input, touch, place, classes, controls: () => controlsFromTilt(input.read()) };
}

test('up is forward, down is reverse, and left and right steer', () => {
  const { touch, controls } = joystick();
  touch('pointerdown', 0, 0);
  assert.deepEqual(controls(), { throttle: 0, steer: 0 });
  for (const [x, y, throttle, steer] of [[0, -40, 1, 0], [0, 40, -1, 0], [40, 0, 0, 1], [-40, 0, 0, -1]]) {
    touch('pointermove', x, y);
    assert.deepEqual(controls(), { throttle, steer });
  }
});

test('a thumb near the middle does nothing, and halfway gives part of the power', () => {
  const { touch, controls } = joystick();
  touch('pointerdown', 5, -5);
  assert.deepEqual(controls(), { throttle: 0, steer: 0 });
  touch('pointermove', 0, -22);
  assert.ok(controls().throttle > 0.3 && controls().throttle < 0.7);
});

test('the corner gives nearly full power and full steering together, and the stick stays in its circle', () => {
  const { touch, controls, place } = joystick();
  touch('pointerdown', 300, -300);
  assert.ok(controls().throttle > 0.9 && controls().steer > 0.9);
  assert.ok(Math.abs(Math.hypot(place['--x'], place['--y']) - 1) < 1e-9);
});

test('letting go, or the system taking the touch away, is neutral at once', () => {
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
    const { input, touch, place, classes } = joystick();
    touch('pointerdown', 20, -40);
    assert.ok(classes.has('held') && input.read().pitch > 0);
    touch(type, 20, -40);
    assert.deepEqual(input.read(), { pitch: 0, roll: 0 });
    assert.deepEqual([place['--x'], place['--y'], classes.has('held')], [0, 0, false]);
    touch('pointermove', 20, -40);
    assert.deepEqual(input.read(), { pitch: 0, roll: 0 });
  }
});

test('a second finger does not take over', () => {
  const { touch, controls } = joystick();
  touch('pointerdown', 0, -40, 1);
  touch('pointerdown', 0, 40, 2);
  touch('pointermove', 0, 40, 2);
  touch('pointerup', 0, 40, 2);
  assert.deepEqual(controls(), { throttle: 1, steer: 0 });
});
