import test from 'node:test';
import assert from 'node:assert/strict';
import { createBoardInput } from '../src/board.js';
import { describeController, describePhone } from '../src/controller-status.js';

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
