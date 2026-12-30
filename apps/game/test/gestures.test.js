import assert from 'node:assert/strict';
import test from 'node:test';
import { createGestures } from '../src/gestures.js';

/** An element that takes fingers, and what the gestures said. */
function touchPad(options) {
  const listeners = {}, said = [], captured = [];
  const element = { addEventListener: (type, listener) => { listeners[type] = listener; }, setPointerCapture: id => captured.push(id) };
  const say = name => detail => said.push([name, detail]);
  const gestures = createGestures(element, { onStart: say('start'), onMove: say('move'), onTap: say('tap'), onEnd: say('end'), ...options });
  let at = 0;
  const send = (type, x, y, event = {}) => {
    at += event.after ?? 16;
    listeners[type]({ type, clientX: x, clientY: y, pointerId: 1, pointerType: 'touch', button: 0, buttons: 1, timeStamp: at, ...event });
  };
  const all = name => said.filter(([n]) => n === name).map(([, detail]) => detail);
  return { gestures, send, said, captured, all, total: key => all('move').reduce((sum, move) => sum + move[key], 0) };
}
const near = (actual, expected, by = 1e-9) => assert.ok(Math.abs(actual - expected) <= by, `${actual} is not ${expected}`);

test('a press that hardly moves is a tap and moves nothing', () => {
  const { send, all } = touchPad();
  send('pointerdown', 100, 100);
  send('pointermove', 106, 103);
  send('pointerup', 106, 103);
  assert.deepEqual(all('tap'), [{ x: 106, y: 103 }]);
  assert.equal(all('move').length, 0);
  assert.deepEqual(all('end'), [{ x: 0, y: 0 }]);
});

test('a drag follows the finger, begins without a jump and is no tap', () => {
  const { send, all, total } = touchPad();
  send('pointerdown', 100, 100);
  for (let x = 105; x <= 200; x += 5) send('pointermove', x, 100);
  near(total('dx'), 90); // the 10 px that could still have been a tap do not count
  assert.ok(all('move').every(({ dx, dy, factor }) => dx <= 5 && dy === 0 && factor === 1));
  send('pointerup', 200, 100);
  assert.equal(all('tap').length, 0);
});

test('the mouse needs less to drag than a finger, and only its main button counts', () => {
  const { send, all } = touchPad();
  const mouse = { pointerType: 'mouse' };
  send('pointerdown', 0, 0, { ...mouse, button: 2 });
  send('pointerdown', 0, 0, { ...mouse, ctrlKey: true });
  send('pointermove', 50, 0, mouse);
  assert.equal(all('start').length + all('move').length, 0);
  send('pointerdown', 0, 0, mouse);
  send('pointermove', 6, 0, mouse);
  assert.equal(all('move').length, 1);
});

test('two fingers zoom by how much they spread and drag with their middle', () => {
  const { send, all, total } = touchPad();
  send('pointerdown', 100, 100, { pointerId: 1 });
  send('pointerdown', 200, 100, { pointerId: 2 });
  for (let i = 1; i <= 10; i++) {
    send('pointermove', 100 - i * 5, 100 + i, { pointerId: 1 });
    send('pointermove', 200 + i * 15, 100 + i, { pointerId: 2 });
  }
  near(all('move').reduce((factor, move) => factor * move.factor, 1), 3, 0.01);
  near(total('dx'), 50);
  near(total('dy'), 10);
  assert.equal(all('start').length, 1);
});

test('letting go of one of two fingers does not jump, flick or tap, and the other one drags on', () => {
  const { send, all, total } = touchPad();
  send('pointerdown', 100, 100, { pointerId: 1 });
  send('pointerdown', 300, 100, { pointerId: 2 });
  send('pointerup', 300, 100, { pointerId: 2 });
  assert.equal(all('end').length, 0);
  send('pointermove', 103, 100, { pointerId: 1 });
  near(total('dx'), 3);
  send('pointerup', 103, 100, { pointerId: 1, after: 300 });
  assert.deepEqual(all('end'), [{ x: 0, y: 0 }]);
  assert.equal(all('tap').length, 0);
});

test('a flick ends with its speed, and a finger that rested before it left with none', () => {
  for (const [after, speed] of [[16, 500], [200, 0]]) {
    const { send, all } = touchPad();
    send('pointerdown', 0, 0);
    for (let x = 8; x <= 160; x += 8) send('pointermove', x, 0);
    send('pointerup', 160, 0, { after });
    near(all('end')[0].x, speed, 1);
  }
});

test('a flick keeps its speed on a phone that reports the finger only 20 times a second', () => {
  const { send, all } = touchPad();
  send('pointerdown', 0, 0);
  for (let x = 25; x <= 200; x += 25) send('pointermove', x, 0, { after: 50 });
  send('pointerup', 200, 0, { after: 51 });
  near(all('end')[0].x, 500, 1);
});

test('a touch that the system takes away ends the drag without a flick or a tap', () => {
  for (const type of ['pointercancel', 'lostpointercapture']) {
    const { gestures, send, all } = touchPad();
    send('pointerdown', 0, 0);
    send('pointermove', 40, 0);
    send(type, 40, 0);
    assert.equal(gestures.isHeld(), false);
    assert.deepEqual(all('end'), [{ x: 0, y: 0 }]);
    send('pointermove', 80, 0);
    assert.equal(all('move').length, 1);
  }
});

test('a mouse button that was let go outside the page ends the drag', () => {
  const { gestures, send } = touchPad(), mouse = { pointerType: 'mouse' };
  send('pointerdown', 0, 0, mouse);
  send('pointermove', 40, 0, mouse);
  send('pointermove', 80, 0, { ...mouse, buttons: 0 });
  assert.equal(gestures.isHeld(), false);
});

test('every finger is captured, a third one is left alone, and so is everything while it may not start', () => {
  const { send, captured } = touchPad();
  for (const pointerId of [1, 2, 3]) send('pointerdown', 0, 0, { pointerId });
  assert.deepEqual(captured, [1, 2]);
  const shut = touchPad({ canStart: () => false });
  shut.send('pointerdown', 0, 0);
  assert.equal(shut.said.length + shut.captured.length, 0);
});
