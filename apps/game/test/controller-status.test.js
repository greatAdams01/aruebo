import test from 'node:test';
import assert from 'node:assert/strict';
import { createBoardInput } from '../src/board.js';
import { describeController, describePhone, describeSensor } from '../src/controller-status.js';

test('every state of the board has a short and a full message', () => {
  const links = ['unsupported', 'off', 'opening', 'closing', 'waiting', 'sensor', 'silent', 'lost', 'busy'];
  const calibrations = ['none', 'running', 'done', 'moved', 'tilted', 'interrupted'];
  const states = [...links.map(link => ({ link, calibration: 'none' })), ...calibrations.map(calibration => ({ link: 'live', calibration }))];
  for (const state of states) {
    const { short, detail } = describeController(state);
    assert.ok(short.length > 0 && short.length <= 24, `${state.link}/${state.calibration}: "${short}" must fit beside the tilt indicator`);
    assert.ok(detail.length >= short.length || state.link === 'closing');
  }
});

test('the player is asked to act only when something is wrong or not calibrated', () => {
  const needsAction = (link, calibration = 'none') => describeController({ link, calibration }).needsAction;
  assert.equal(needsAction('off'), false);
  assert.equal(needsAction('live', 'done'), false);
  assert.equal(needsAction('live', 'none'), true);
  assert.equal(needsAction('live', 'moved'), true);
  assert.equal(needsAction('lost', 'done'), true);
});

test('a browser without Web Serial or a board leaves the keyboard in charge', () => {
  for (const serial of [undefined, {}]) {
    assert.equal(describeController(createBoardInput(serial).status()).connected, false);
  }
});

test('on a phone every state has words, and they stay while the player has to do or wait for something', () => {
  const describe = (link, calibration = 'none', steering = 'tilt') => describePhone({ steering, link, calibration });
  for (const link of ['off', 'asking', 'waiting', 'silent']) {
    assert.ok(describe(link).hint);
    assert.equal(describe(link).needsAction, true);
  }
  assert.match(describe('live', 'running').hint, /still/);
  assert.equal(describe('live', 'running').needsAction, true);
  assert.equal(describe('live', 'done').needsAction, false);
});

test('when a phone gives no tilt, the words say why the joystick steers', () => {
  const describe = link => describePhone({ steering: 'joystick', link, calibration: 'none' });
  assert.match(describe('denied').hint, /not allowed/);
  assert.match(describe('missing').hint, /no motion/);
  assert.match(describe('off').hint, /up to go/);
  for (const link of ['denied', 'missing', 'off', 'live']) assert.equal(describe(link).needsAction, false);
});

test('a sensor fault from the board is explained in player words with a short code to share', () => {
  const noAck = describeSensor({ message: 'No I2C ACK at 0x68 or 0x69; check sensor power, ground, SDA and SCL; retrying', i2cAddress: '0x69', probeCode: 2 });
  assert.match(noAck[0], /no ACK/i);
  assert.match(noAck[1], /power|wires/i);
  assert.match(noAck[1], /code: NO-ACK 2 at 0x69/i);
  assert.ok(noAck[0].length <= 24);

  const wrongChip = describeSensor({ message: 'Unexpected chip ID; confirm the sensor model before changing drivers', i2cAddress: '0x68', whoAmI: '0xAA' });
  assert.match(wrongChip[0], /0xAA/);
  assert.match(wrongChip[1], /chip ID 0xAA/i);
  assert.match(wrongChip[1], /code: CHIP 0xAA at 0x68/i);

  const initFailed = describeSensor({ message: 'I2C device responded but MPU initialization failed; see diagnostics; retrying', i2cAddress: '0x68', whoAmI: '0x70' });
  assert.match(initFailed[0], /setup failed/i);
  assert.match(initFailed[1], /chip 0x70/i);
  assert.match(initFailed[1], /code: INIT 0x70/i);

  const readFailed = describeSensor({ message: 'Sensor read failed; measurements paused until reconnect' });
  assert.match(readFailed[0], /stopped/i);
  assert.match(readFailed[1], /code: READ/);

  for (const fault of [noAck, wrongChip, initFailed, readFailed]) assert.ok(fault[0].length <= 24, fault[0]);

  const generic = describeController({ link: 'sensor', calibration: 'none' });
  assert.equal(generic.detail, 'Connected, but the tilt sensor is not answering. Check its wires.');
  const wired = describeController({ link: 'sensor', calibration: 'none', diagnostic: { probeCode: 2, i2cAddress: '0x68', message: 'I2C address probe' } });
  assert.match(wired.detail, /I²C code 2/);
  assert.notEqual(wired.detail, generic.detail);
});
