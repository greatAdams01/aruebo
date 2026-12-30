import test from 'node:test';
import assert from 'node:assert/strict';
import { showPressedKeys } from '../src/pressed-keys.js';

function setUp() {
  const target = new EventTarget();
  const caps = ['KeyW', 'ArrowUp'].map(code => {
    const classes = new Set();
    return { dataset: { code }, classes, classList: { add: c => classes.add(c), remove: c => classes.delete(c) } };
  });
  showPressedKeys(target, caps);
  const send = (type, props) => target.dispatchEvent(Object.assign(new Event(type), props));
  return { send, down: () => caps.filter(cap => cap.classes.has('down')).map(cap => cap.dataset.code) };
}

test('a key cap is down while its key is held', () => {
  const { send, down } = setUp();
  send('keydown', { code: 'KeyW' });
  send('keydown', { code: 'ArrowUp' });
  send('keydown', { code: 'KeyZ' });
  assert.deepEqual(down(), ['KeyW', 'ArrowUp']);
  send('keyup', { code: 'KeyW' });
  assert.deepEqual(down(), ['ArrowUp']);
});

test('browser shortcuts light nothing', () => {
  const { send, down } = setUp();
  for (const held of ['metaKey', 'ctrlKey', 'altKey']) send('keydown', { code: 'KeyW', [held]: true });
  assert.deepEqual(down(), []);
});

test('no cap stays down when its keyup never arrives', () => {
  const { send, down } = setUp();
  send('keydown', { code: 'KeyW' });
  send('blur');
  assert.deepEqual(down(), []);
  send('keydown', { code: 'KeyW' });
  send('keyup', { key: 'Meta', code: 'MetaLeft' });
  assert.deepEqual(down(), []);
});
