import test from 'node:test';
import assert from 'node:assert/strict';
import { createBoatState, stepBoat } from '../src/boat.js';
import { controlsFromTilt, PHONE_THROTTLE } from '../src/input.js';
import { createPhoneTilt, holdFrom, upFromOrientation } from '../src/phone-tilt.js';

const NEUTRAL = { pitch: 0, roll: 0 };
const rad = degrees => degrees * Math.PI / 180, deg = radians => radians * 180 / Math.PI;
const near = (actual, expected, message) => assert.ok(Math.abs(actual - expected) < 0.01, `${message ?? ''} ${actual} instead of ${expected}`);

/** Where up is in the phone's own axes, for a picture turned by `angle`, with its top edge `rise` up and its right side `roll` down. */
function upOf({ rise, roll }, angle) {
  const right = -Math.sin(rad(roll)), top = Math.sin(rad(rise)) * Math.cos(rad(roll)), z = Math.cos(rad(rise)) * Math.cos(rad(roll));
  return {
    0: { x: right, y: top, z },
    90: { x: top, y: -right, z },  // the phone's top edge is on the left of the picture
    [-90]: { x: -top, y: right, z },
    270: { x: -top, y: right, z },
  }[angle];
}

/** The angles a browser would send for it, from the definition of deviceorientation: Z-X'-Y'' with gamma within ±90°. */
function orientationOf(hold, angle) {
  const { x, y, z } = upOf(hold, angle);
  const gamma = z === 0 ? Math.sign(-x) * 90 : deg(Math.atan(-x / z));
  return { beta: deg(Math.atan2(y, z < 0 ? -Math.hypot(x, z) : Math.hypot(x, z))), gamma };
}

function phone({ angle = 90, permission, sensor = true } = {}) {
  let time = 0;
  const view = new EventTarget();
  view.orientation = angle;
  if (sensor) view.DeviceOrientationEvent = permission ? { requestPermission: permission } : {};
  const input = createPhoneTilt(view, () => time);
  const send = (type, values) => view.dispatchEvent(Object.assign(new Event(type), values));
  const orientation = hold => send('deviceorientation', orientationOf(hold, view.orientation));
  const motion = pull => send('devicemotion', { accelerationIncludingGravity: pull });
  return {
    view, input, orientation, motion, send,
    wait: ms => { time += ms; },
    /** Holds the phone like this for a while, with the browser reporting at 60 Hz. */
    keep(hold, ms) {
      for (let passed = 0; passed < ms; passed += 16) {
        time += 16;
        orientation(typeof hold === 'function' ? hold(passed) : hold);
      }
    },
  };
}

async function calibrated(hold, options) {
  const made = phone(options);
  await made.input.start();
  made.keep(hold, 1100);
  assert.deepEqual(made.input.status(), { link: 'live', calibration: 'done' });
  return made;
}

test('up is worked out from the angles that browsers report', () => {
  const same = (angles, { x, y, z }) => {
    const up = upFromOrientation(angles);
    near(up.x, x); near(up.y, y); near(up.z, z);
  };
  same({ beta: 0, gamma: 0 }, { x: 0, y: 0, z: 1 });   // flat on the table
  same({ beta: 90, gamma: 0 }, { x: 0, y: 1, z: 0 });  // upright
  same({ beta: 0, gamma: 90 }, { x: -1, y: 0, z: 0 }); // on its right edge
  same({ beta: 0, gamma: -90 }, { x: 1, y: 0, z: 0 }); // on its left edge
});

test('the hold is read for the picture as it is turned on the screen', () => {
  for (const angle of [0, 90, -90, 270]) {
    for (const hold of [{ rise: 0, roll: 0 }, { rise: 45, roll: 0 }, { rise: 45, roll: 30 }, { rise: 80, roll: -30 }, { rise: -20, roll: 10 }, { rise: 110, roll: 5 }]) {
      const read = holdFrom(upFromOrientation(orientationOf(hold, angle)), angle);
      near(read.rise, hold.rise, `top edge at ${angle}°`);
      near(read.roll, hold.roll, `side at ${angle}°`);
    }
  }
});

test('however the phone is held, away is forward, and right side down is right', async () => {
  for (const angle of [90, -90]) {
    for (const rise of [0, 30, 45, 60, 85, 110]) { // on a table, in the lap, upright, and lying on one's back
      const level = { rise, roll: 3 };
      const { input, keep } = await calibrated(level, { angle });
      const controls = (away, right) => {
        keep({ rise: rise - away, roll: level.roll + right }, 32);
        return controlsFromTilt(input.read(), PHONE_THROTTLE);
      };
      const near2 = (actual, throttle, steer) => {
        near(actual.throttle, throttle, `held at ${rise}°, throttle`);
        near(actual.steer, steer, `held at ${rise}°, steer`);
      };
      near2(controls(0, 0), 0, 0);
      near2(controls(4.9, -7.9), 0, 0);
      near2(controls(8, 0), 1, 0);
      near2(controls(-4.9, 0), 0, 0);
      near2(controls(-8, 0), -1, 0);
      near2(controls(6.5, 21.5), 0.5, 0.5);
      near2(controls(6.5, -21.5), 0.5, -0.5);
    }
  }
});

test('a phone held upright also steers when it is turned like a wheel', async () => {
  const { input, view, send } = await calibrated({ rise: 90, roll: 0 });
  // Turned right by 30° in the plane of the screen: up moves towards the picture's left edge.
  const up = { right: -Math.sin(rad(30)), top: Math.cos(rad(30)) };
  assert.equal(view.orientation, 90);
  send('deviceorientation', { beta: deg(Math.asin(-up.right)), gamma: -90 }); // x = top, y = -right, z = 0
  near(input.read().roll, 30);
  near(input.read().pitch, 0);
});

test('the boat goes forward and right with the far edge and the right side down', async () => {
  const { input, keep } = await calibrated({ rise: 45, roll: 0 });
  const sail = hold => {
    keep(hold, 32);
    let boat = createBoatState();
    for (let i = 0; i < 120; i++) boat = stepBoat(boat, controlsFromTilt(input.read(), PHONE_THROTTLE), 1 / 60);
    return boat;
  };
  const right = sail({ rise: 15, roll: 30 }), left = sail({ rise: 15, roll: -30 }), back = sail({ rise: 75, roll: 0 });
  assert.ok(right.z < -3 && right.x > 0 && right.heading > 0);
  assert.ok(left.z < -3 && left.x < 0 && left.heading < 0);
  assert.ok(back.speed < 0 && back.z > 0);
});

test('the picture turning upside down keeps the calibration', async () => {
  const { input, view, keep } = await calibrated({ rise: 40, roll: 0 });
  view.orientation = -90;
  keep({ rise: 40, roll: 0 }, 32);
  near(input.read().pitch, 0);
  keep({ rise: 10, roll: 20 }, 32);
  near(input.read().pitch, 30);
  near(input.read().roll, 20);
});

test('the angle comes from screen.orientation where the window has none', async () => {
  const made = phone();
  delete made.view.orientation;
  made.view.screen = { orientation: { angle: 270 } };
  await made.input.start();
  const send = hold => made.send('deviceorientation', orientationOf(hold, 270));
  for (let i = 0; i < 70; i++) { made.wait(16); send({ rise: 45, roll: 0 }); }
  send({ rise: 45, roll: 20 });
  near(made.input.read().roll, 20);
});

test('there is no tilt before the first calibration, nor while calibrating again', async () => {
  const { input, keep } = phone();
  await input.start();
  keep({ rise: 45, roll: 0 }, 500);
  assert.deepEqual(input.status(), { link: 'live', calibration: 'running' });
  assert.deepEqual(input.read(), NEUTRAL);
  keep({ rise: 45, roll: 0 }, 600);
  keep({ rise: 15, roll: 0 }, 32);
  near(input.read().pitch, 30);
  input.calibrate();
  assert.deepEqual(input.read(), NEUTRAL);
  keep({ rise: 15, roll: 0 }, 1100);
  near(input.read().pitch, 0, 'the new hold is level');
});

test('calibration waits until the phone is held still, but not for ever', async () => {
  const still = phone();
  await still.input.start();
  still.keep(passed => ({ rise: passed / 20, roll: 0 }), 1500);
  assert.equal(still.input.status().calibration, 'running');
  still.keep({ rise: 50, roll: 0 }, 1100);
  assert.equal(still.input.status().calibration, 'done');
  near(still.input.read().pitch, 0);

  const bus = phone();
  await bus.input.start();
  bus.keep(passed => ({ rise: 50 + 10 * Math.sin(passed / 60), roll: 0 }), 4100);
  assert.equal(bus.input.status().calibration, 'done');
  bus.keep({ rise: 50, roll: 0 }, 32);
  assert.ok(Math.abs(bus.input.read().pitch) < 3);
});

test('a still phone, for which Chrome sends only motion, keeps its tilt; without either it is neutral within half a second', async () => {
  const { input, motion, keep, wait } = await calibrated({ rise: 45, roll: 0 });
  keep({ rise: 15, roll: 0 }, 32);
  for (let i = 0; i < 200; i++) {
    wait(16);
    motion({ x: 0, y: 0, z: 9.8 }); // not what counts while there is an orientation
  }
  near(input.read().pitch, 30);
  wait(499);
  near(input.read().pitch, 30);
  wait(1);
  assert.deepEqual(input.read(), NEUTRAL);
  assert.equal(input.status().link, 'silent');
});

test('a phone without an orientation makes do with gravity', async () => {
  const { input, motion, send, wait } = phone();
  const pull = (hold, ms) => {
    for (let passed = 0; passed < ms; passed += 16) {
      wait(16);
      const { x, y, z } = upOf(hold, 90);
      motion({ x: x * 9.8, y: y * 9.8, z: z * 9.8 });
    }
  };
  await input.start();
  send('deviceorientation', { beta: null, gamma: null });
  pull({ rise: 45, roll: 0 }, 900);
  assert.equal(input.status().link, 'waiting');
  pull({ rise: 45, roll: 0 }, 1300);
  assert.deepEqual(input.status(), { link: 'live', calibration: 'done' });
  pull({ rise: 20, roll: -20 }, 1000);
  assert.ok(Math.abs(input.read().pitch - 25) < 0.5 && Math.abs(input.read().roll + 20) < 0.5);
  send('devicemotion', { accelerationIncludingGravity: null });
  send('devicemotion', { accelerationIncludingGravity: { x: null, y: null, z: null } });
  assert.ok(Math.abs(input.read().pitch - 25) < 0.5);
});

test('a browser without the sensor, or one that never reports, says so', async () => {
  const none = phone({ sensor: false });
  await none.input.start();
  assert.equal(none.input.status().link, 'missing');
  assert.deepEqual(none.input.read(), NEUTRAL);

  const mute = phone();
  await mute.input.start();
  mute.send('deviceorientation', { beta: null, gamma: null });
  mute.wait(2999);
  assert.equal(mute.input.status().link, 'waiting');
  mute.wait(1);
  assert.equal(mute.input.status().link, 'missing');
  await mute.input.start();
  assert.equal(mute.input.status().link, 'waiting', 'trying again gives it another chance');
});

test('iPhones are asked in the tap itself, and once', async () => {
  let asked = 0, answer;
  const { input, keep } = phone({ permission: () => { asked++; return new Promise(resolve => { answer = resolve; }); } });
  assert.deepEqual(input.status(), { link: 'off', calibration: 'none' });
  const started = input.start();
  assert.equal(asked, 1, 'before anything is awaited, or Safari refuses');
  assert.equal(input.status().link, 'asking');
  input.start();
  assert.equal(asked, 1);
  keep({ rise: 45, roll: 0 }, 100);
  assert.deepEqual(input.read(), NEUTRAL);
  answer('granted');
  await started;
  keep({ rise: 45, roll: 0 }, 1100);
  assert.deepEqual(input.status(), { link: 'live', calibration: 'done' });
  await input.start();
  assert.equal(asked, 1, 'later taps only calibrate');
  assert.equal(input.status().calibration, 'running');
});

test('a refusal gives no tilt, and the next try asks again', async () => {
  for (const refuse of [async () => 'denied', async () => { throw new DOMException('Requires a tap', 'NotAllowedError'); }]) {
    let permission = refuse;
    const { input, keep } = phone({ permission: () => permission() });
    await input.start();
    keep({ rise: 45, roll: 0 }, 1100);
    assert.equal(input.status().link, 'denied');
    assert.deepEqual(input.read(), NEUTRAL);
    permission = async () => 'granted';
    await input.start();
    keep({ rise: 45, roll: 0 }, 1100);
    assert.deepEqual(input.status(), { link: 'live', calibration: 'done' });
  }
});
