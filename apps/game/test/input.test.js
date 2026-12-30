import test from 'node:test';
import assert from 'node:assert/strict';
import { controlsFromTilt, createKeyboardInput, PHONE_THROTTLE } from '../src/input.js';
import { createBoatState, stepBoat } from '../src/boat.js';

test('level and the inclusive 8 degree deadzone produce neutral controls', () => {
  for (const angle of [0, -8, 8]) {
    assert.deepEqual(controlsFromTilt({ pitch: angle, roll: angle }), { throttle: 0, steer: 0 });
  }
});

test('positive pitch, front edge down, is forward; positive roll is starboard; full scale clamps at 35 degrees', () => {
  assert.deepEqual(controlsFromTilt({ pitch: 35, roll: 35 }), { throttle: 1, steer: 1 });
  assert.deepEqual(controlsFromTilt({ pitch: -35, roll: -35 }), { throttle: -1, steer: -1 });
  assert.deepEqual(controlsFromTilt({ pitch: 90, roll: 180 }), { throttle: 1, steer: 1 });
  assert.deepEqual(controlsFromTilt({ pitch: 21.5, roll: -21.5 }), { throttle: 0.5, steer: -0.5 });
});

test('a tilted phone needs less for forward and reverse, and the same for steering', () => {
  const controls = (pitch, roll = 0) => controlsFromTilt({ pitch, roll }, PHONE_THROTTLE);
  for (const angle of [0, 5, -5]) assert.deepEqual(controls(angle, angle), { throttle: 0, steer: 0 });
  assert.ok(controls(5.1).throttle > 0 && controls(-5.1).throttle < 0);
  assert.deepEqual(controls(6.5, 21.5), { throttle: 0.5, steer: 0.5 });
  assert.deepEqual(controls(-6.5, -21.5), { throttle: -0.5, steer: -0.5 });
  for (const [pitch, throttle] of [[8, 1], [90, 1], [-8, -1], [-90, -1]]) assert.equal(controls(pitch).throttle, throttle);
  for (const roll of [-35, -21.5, -8, 8, 10, 35]) assert.equal(controls(0, roll).steer, controlsFromTilt({ pitch: 0, roll }).steer);
  assert.deepEqual(controls(NaN), { throttle: 0, steer: 0 });
});

test('a hand that trembles by 1° never jumps between stopped and full throttle', () => {
  for (const held of [-9, -8, -6.5, -5, -4, 0, 4, 5, 6.5, 8, 9]) {
    const throttles = [-1, 0, 1].map(shake => controlsFromTilt({ pitch: held + shake, roll: 0 }, PHONE_THROTTLE).throttle);
    assert.ok(Math.max(...throttles) - Math.min(...throttles) <= 2 / 3 + 1e-9, `at ${held}°: ${throttles}`);
    if (Math.abs(held) <= 4) assert.ok(throttles.every(throttle => throttle === 0), `rests at ${held}°`);
    if (Math.abs(held) >= 9) assert.ok(throttles.every(throttle => Math.abs(throttle) === 1), `stays full at ${held}°`);
  }
});

test('missing, nonnumeric, and nonfinite tilt fail neutral', () => {
  for (const tilt of [undefined, null, {}, { pitch: '35', roll: 35 },
    { pitch: NaN, roll: 35 }, { pitch: 35, roll: Infinity }]) {
    assert.deepEqual(controlsFromTilt(tilt), { throttle: 0, steer: 0 });
  }
});

function key(target, type, code, extra = {}) {
  const event = new Event(type, { cancelable: true });
  Object.assign(event, { code, ...extra });
  target.dispatchEvent(event);
  return event;
}

test('keyboard stand-in supports diagonals, aliases, opposing keys, release, blur and disposal', () => {
  const target = new EventTarget();
  const input = createKeyboardInput(target);
  assert.deepEqual(input.read(), { pitch: 0, roll: 0 });
  assert.equal(key(target, 'keydown', 'KeyW').defaultPrevented, true);
  key(target, 'keydown', 'ArrowUp');
  key(target, 'keydown', 'KeyD');
  assert.deepEqual(input.read(), { pitch: 35, roll: 35 });
  key(target, 'keyup', 'KeyW');
  assert.equal(input.read().pitch, 35);
  assert.equal(input.isHeld(), true);
  key(target, 'keydown', 'KeyS');
  key(target, 'keydown', 'KeyA');
  assert.deepEqual(input.read(), { pitch: 0, roll: 0 });
  target.dispatchEvent(new Event('blur'));
  assert.equal(input.isHeld(), false);
  assert.deepEqual(input.read(), { pitch: 0, roll: 0 });
  key(target, 'keydown', 'KeyW', { metaKey: true });
  assert.equal(input.read().pitch, 0);
  key(target, 'keydown', 'KeyW');
  input.clear();
  assert.equal(input.read().pitch, 0);
  input.dispose();
  key(target, 'keydown', 'KeyW');
  assert.equal(input.read().pitch, 0);
});

function travel(tilt, seconds = 2) {
  let boat = createBoatState();
  for (let i = 0; i < seconds * 60; i++) {
    boat = stepBoat(boat, controlsFromTilt(tilt), 1 / 60);
  }
  return boat;
}

test('pitch moves the boat forward/reverse; roll turns right/left when underway', () => {
  assert.deepEqual(travel({ pitch: 0, roll: 0 }), createBoatState());
  const forward = travel({ pitch: 35, roll: 0 });
  assert.ok(forward.z < -5 && forward.speed > 0);
  assert.equal(forward.x, 0);
  assert.equal(forward.heading, 0);
  assert.ok(travel({ pitch: -35, roll: 0 }).z > 0);
  const right = travel({ pitch: 35, roll: 35 });
  const left = travel({ pitch: 35, roll: -35 });
  assert.ok(right.x > 0 && right.heading > 0);
  assert.ok(left.x < 0 && left.heading < 0);
  assert.ok(Math.abs(right.x + left.x) < 1e-9);
  assert.equal(travel({ pitch: 0, roll: 35 }).heading, 0);
});

test('release coasts to rest, reset is neutral, and long or invalid frame deltas cannot jump', () => {
  let boat = travel({ pitch: 35, roll: 0 });
  const speed = boat.speed;
  for (let i = 0; i < 600; i++) boat = stepBoat(boat, { throttle: 0, steer: 0 }, 1 / 60);
  assert.ok(Math.abs(boat.speed) < 0.001 && boat.speed < speed);
  assert.deepEqual(createBoatState(), { x: 0, z: 0, heading: 0, speed: 0 });
  for (const dt of [-1, NaN, Infinity, 0]) {
    assert.deepEqual(stepBoat(boat, { throttle: 1, steer: 1 }, dt), boat);
  }
  assert.deepEqual(stepBoat(boat, { throttle: 1, steer: 1 }, 20),
    stepBoat(boat, { throttle: 1, steer: 1 }, 0.05));
});
