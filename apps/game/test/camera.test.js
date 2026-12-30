import assert from 'node:assert/strict';
import test from 'node:test';
import { chaseView } from '../src/camera.js';

test('the camera follows closer and lower than the 10.5 m and 4.8 m it had before the speedboat', () => {
  for (const way of [0, 0.5, 1]) {
    const { distance, height } = chaseView(way, 0);
    assert.ok(distance > 6 && distance < 9, `${distance} m behind`);
    assert.ok(height > 2 && height < 3.5, `${height} m up`);
  }
});

test('the view widens a little with speed, in reverse too, and no further than at full speed', () => {
  const widths = Array.from({ length: 21 }, (_, i) => chaseView(i / 20, 0).fov);
  assert.ok(widths.every((fov, i) => !i || fov >= widths[i - 1]));
  assert.ok(widths[20] - widths[0] > 4 && widths[20] - widths[0] < 15);
  assert.deepEqual(chaseView(-0.3, 0), chaseView(0.3, 0));
  assert.deepEqual(chaseView(1.4, 0), chaseView(1, 0));
});

test('the camera leans to the side the boat turns to, and is level straight ahead', () => {
  assert.equal(chaseView(1, 0).lean, 0);
  assert.ok(chaseView(1, 1).lean > 0.05 && chaseView(1, 1).lean < 0.15);
  assert.equal(chaseView(1, -1).lean, -chaseView(1, 1).lean);
  assert.ok(chaseView(1, 0.5).lean < chaseView(1, 1).lean);
});

test('with reduced motion the horizon stays level and the view keeps its width', () => {
  assert.equal(chaseView(1, 1, true).lean, 0);
  assert.equal(chaseView(1, 1, true).fov, chaseView(0, 0, true).fov);
});
