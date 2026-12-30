import test from 'node:test';
import assert from 'node:assert/strict';
import { createBoardInput } from '../src/board.js';
import { createBoatState, stepBoat } from '../src/boat.js';
import { controlsFromTilt } from '../src/input.js';
import { describeController } from '../src/controller-status.js';

const NEUTRAL = { pitch: 0, roll: 0 };
const encoder = new TextEncoder();
const settle = () => new Promise(resolve => setImmediate(resolve));

/** One firmware sample, with the tilt worked out from gravity as in firmware/tilt-controller/include/tilt.h. */
function sampleLine({ frontDown = 0, rightDown = 0 }, change = {}) {
  const front = frontDown * Math.PI / 180, right = rightDown * Math.PI / 180;
  const x = -Math.sin(front) * 9.80665; // the sensor's X points to the front edge, Y to the left
  const y = Math.cos(front) * Math.sin(right) * 9.80665;
  const z = Math.cos(front) * Math.cos(right) * 9.80665;
  const roll = Math.atan2(y, z) * 180 / Math.PI, pitch = Math.atan2(-x, Math.hypot(y, z)) * 180 / Math.PI;
  return `${JSON.stringify({
    schemaVersion: 1, type: 'imu.sample', source: 'hardware', deviceId: 'esp32-000000000000', seq: 0, uptimeMs: 1000,
    sensorModel: 'MPU6500', accelMps2: { x, y, z }, gyroRadps: { x: 0, y: 0, z: 0 }, temperatureC: 30,
    tiltDeg: { roll, pitch }, controls: { steer: 0, throttle: 0 }, ...change,
  })}\n`;
}

/** A stand-in for navigator.serial with one port, following the Web Serial rules for errors and unplugging. */
function fakeSerial() {
  let controller;
  const stream = () => new ReadableStream({ start: c => { controller = c; } });
  const port = {
    readable: null,
    opened: [],
    async open(options) {
      if (this.busy) throw new DOMException('Failed to open serial port.', 'NetworkError');
      this.opened.push(options);
      this.readable = stream();
    },
    async close() {
      if (this.readable?.locked) throw new TypeError('The stream is locked');
      this.readable = null;
    },
  };
  return {
    port,
    async requestPort() {
      if (this.cancelled) throw new DOMException('No port selected by the user.', 'NotFoundError');
      return port;
    },
    async send(...chunks) {
      for (const chunk of chunks) controller.enqueue(typeof chunk === 'string' ? encoder.encode(chunk) : chunk);
      await settle();
    },
    async parityError() {
      const broken = controller;
      port.readable = stream();
      broken.error(new DOMException('Parity error', 'ParityError'));
      await settle();
    },
    async unplug() {
      port.readable = null;
      controller.error(new DOMException('The device has been lost.', 'NetworkError'));
      await settle();
    },
  };
}

async function connected() {
  const clock = { ms: 0 };
  const serial = fakeSerial();
  const board = createBoardInput(serial, () => clock.ms);
  await board.connect();
  /** Sends samples 100 ms apart, as the firmware does. */
  const hold = async (tilt, samples = 1) => {
    for (let i = 0; i < samples; i++) {
      clock.ms += 100;
      await serial.send(sampleLine(typeof tilt === 'function' ? tilt(i) : tilt));
    }
  };
  return { clock, serial, board, hold };
}

const near = (actual, expected) => {
  for (const axis of ['pitch', 'roll']) assert.ok(Math.abs(actual[axis] - expected[axis]) < 0.01, `${axis} ${actual[axis]}`);
};

test('front edge down sails forward and tipping right turns right, from serial bytes to boat', async () => {
  const { board, hold } = await connected();
  const sail = async tilt => {
    await hold(tilt);
    let boat = createBoatState();
    for (let i = 0; i < 120; i++) boat = stepBoat(boat, controlsFromTilt(board.read()), 1 / 60);
    return boat;
  };
  assert.ok((await sail({ frontDown: 30 })).z < -5);
  assert.ok((await sail({ frontDown: -30 })).z > 1);
  assert.ok((await sail({ frontDown: 25, rightDown: 25 })).x > 0.5);
  assert.ok((await sail({ frontDown: 25, rightDown: -25 })).x < -0.5);
  assert.deepEqual(await sail({ frontDown: 5, rightDown: -5 }), createBoatState());
});

test('opens the port at 115200 baud and joins samples split across reads', async () => {
  const { serial, board } = await connected();
  assert.deepEqual(serial.port.opened, [{ baudRate: 115200 }]);
  assert.equal(board.status().link, 'waiting');
  const line = sampleLine({ frontDown: 20 });
  await serial.send(line.slice(0, 32), line.slice(32, 200));
  assert.deepEqual(board.read(), NEUTRAL);
  await serial.send(line.slice(200) + sampleLine({ frontDown: 21 }));
  near(board.read(), { pitch: 21, roll: 0 });
  assert.equal(board.status().link, 'live');
});

test('boot text, noise, cut-off lines and invalid samples never move the boat', async () => {
  const { serial, board, hold } = await connected();
  const tilted = { frontDown: 30, rightDown: 30 };
  await serial.send(
    new Uint8Array(9000).fill(0xf0), '\n', 'ets Jun  8 2016 00:22:57\r\n\n', 'null\n[]\n42\n',
    sampleLine(tilted).slice(150),
    sampleLine(tilted, { schemaVersion: 2 }),
    sampleLine(tilted, { tiltDeg: { roll: 400, pitch: 0 } }),
    sampleLine(tilted, { tiltDeg: { roll: null, pitch: 30 } }),
    sampleLine(tilted).replace(/"pitch":[\d.]+/, '"pitch":nan'),
  );
  assert.deepEqual(board.read(), NEUTRAL);
  assert.equal(board.status().link, 'waiting');
  await hold({ frontDown: 12 });
  near(board.read(), { pitch: 12, roll: 0 });
});

test('tilt older than half a second is neutral, and the reason is told apart', async () => {
  const { clock, serial, board, hold } = await connected();
  clock.ms = 2999;
  assert.equal(board.status().link, 'waiting');
  clock.ms = 3000;
  assert.equal(board.status().link, 'silent');
  await hold({ frontDown: 30 });
  clock.ms += 499;
  near(board.read(), { pitch: 30, roll: 0 });
  clock.ms += 1;
  assert.deepEqual(board.read(), NEUTRAL);
  assert.equal(board.status().link, 'silent');
  await serial.send('{"type":"device.status","message":"Sensor read failed; measurements paused until reconnect"}\n');
  assert.equal(board.status().link, 'sensor');
  assert.match(board.status().diagnostic.message, /Sensor read failed/);
  await hold({ frontDown: 30 });
  assert.equal(board.status().link, 'live');
});

test('the board panel shows the firmware diagnostic from the serial line', async () => {
  const { clock, serial, board } = await connected();
  clock.ms = 3001;
  await serial.send(
    '{"type":"device.status","message":"I2C address probe","i2cAddress":"0x68","probeCode":2}\n',
    '{"type":"device.status","message":"I2C address probe","i2cAddress":"0x69","probeCode":2}\n',
    '{"type":"device.status","message":"No I2C ACK at 0x68 or 0x69; check sensor power, ground, SDA and SCL; retrying"}\n',
  );
  const status = board.status();
  assert.equal(status.link, 'sensor');
  assert.equal(status.diagnostic.i2cAddress, '0x69');
  assert.equal(status.diagnostic.probeCode, 2);
  const { short, detail } = describeController(status);
  assert.match(short, /no ACK/i);
  assert.match(detail, /I²C code 2/);
  assert.match(detail, /0x69/);
  assert.match(detail, /code: NO-ACK 2 at 0x69/);
});

test('calibration takes the held position as level and the boat rests meanwhile', async () => {
  const { board, hold } = await connected();
  board.calibrate();
  assert.equal(board.status().calibration, 'none');
  await hold({ frontDown: 15, rightDown: -10 });
  board.calibrate();
  assert.equal(board.status().calibration, 'running');
  await hold(i => ({ frontDown: 15 + (i % 2), rightDown: -10 }), 9);
  assert.deepEqual(board.read(), NEUTRAL);
  await hold({ frontDown: 15, rightDown: -10 });
  assert.equal(board.status().calibration, 'done');
  assert.deepEqual(controlsFromTilt(board.read()), { throttle: 0, steer: 0 });
  await hold({ frontDown: 40, rightDown: -10 });
  assert.ok(controlsFromTilt(board.read()).throttle > 0.5);
  await hold({});
  assert.ok(controlsFromTilt(board.read()).throttle < 0);
});

test('calibration keeps the old level when the board moves, is far from level or stops sending', async () => {
  const { clock, board, hold } = await connected();
  const attempt = async tilt => {
    await hold({});
    board.calibrate();
    await hold(tilt, 10);
    return board.status().calibration;
  };
  assert.equal(await attempt({ frontDown: 10 }), 'done');
  assert.equal(await attempt(i => ({ rightDown: i })), 'moved');
  assert.equal(await attempt({ frontDown: 60 }), 'tilted');
  await hold({});
  board.calibrate();
  await hold({}, 5);
  clock.ms += 1000;
  await hold({}, 5);
  assert.equal(board.status().calibration, 'interrupted');
  near(board.read(), { pitch: -10, roll: 0 });
});

test('unplugging gives neutral tilt, and reconnecting keeps the calibration', async () => {
  const { serial, board, hold } = await connected();
  await hold({ frontDown: 10 });
  board.calibrate();
  await hold({ frontDown: 10 }, 10);
  await hold({ frontDown: 30 });
  await serial.unplug();
  assert.deepEqual(board.read(), NEUTRAL);
  assert.equal(board.status().link, 'lost');
  await board.connect();
  assert.deepEqual(board.read(), NEUTRAL);
  await hold({ frontDown: 30 });
  near(board.read(), { pitch: 20, roll: 0 });
  assert.equal(board.status().calibration, 'done');
});

test('a parity error is survived; Disconnect closes the port and it opens again', async () => {
  const { serial, board, hold } = await connected();
  await serial.parityError();
  await hold({ rightDown: 20 });
  near(board.read(), { pitch: 0, roll: 20 });
  await board.disconnect();
  assert.equal(serial.port.readable, null);
  assert.equal(board.status().link, 'off');
  assert.deepEqual(board.read(), NEUTRAL);
  await board.connect();
  await hold({ rightDown: 20 });
  assert.equal(board.status().link, 'live');
});

test('a closed picker, a busy port and an unsupported browser each leave a clear state', async () => {
  const serial = fakeSerial();
  const board = createBoardInput(serial);
  serial.cancelled = true;
  await board.connect();
  assert.equal(board.status().link, 'off');
  serial.cancelled = false;
  serial.port.busy = true;
  await board.connect();
  assert.equal(board.status().link, 'busy');
  serial.port.busy = false;
  await board.connect();
  assert.equal(board.status().link, 'waiting');

  const unsupported = createBoardInput(undefined);
  await unsupported.connect();
  assert.equal(unsupported.status().link, 'unsupported');
  assert.deepEqual(unsupported.read(), NEUTRAL);
});
