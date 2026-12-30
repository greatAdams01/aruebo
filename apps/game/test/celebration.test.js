import assert from 'node:assert/strict';
import test from 'node:test';
import { Matrix4, Vector3 } from 'three';
import { confettiAt, createCelebration, dropAt, LASTS, throwConfetti, throwDrop } from '../src/celebration.js';

const many = make => Array.from({ length: 300 }, make);
const boat = { x: 100, z: -50, heading: 1, speed: 13 };

test('confetti goes up from the boat, comes down again, and is gone at the end', () => {
  for (const piece of many(throwConfetti)) {
    const heights = Array.from({ length: LASTS * 20 }, (_, i) => confettiAt(piece, i / 20).y), top = Math.max(...heights);
    assert.ok(top > 1.8 && top < 9, `${top} m`);
    assert.ok(heights.at(-1) < top - 2);
    assert.equal(confettiAt(piece, 0).size, 0);
    assert.ok(confettiAt(piece, LASTS).size <= 0);
  }
});

test('the spray leaps from the edge of the hull and is over within three seconds', () => {
  for (const drop of many(throwDrop)) {
    let isSeen = false;
    for (let seconds = 0; seconds < LASTS; seconds += 1 / 30) {
      const { x, y, z, size } = dropAt(drop, seconds);
      if (!size) continue;
      isSeen = true;
      assert.ok(y > 0 && y < 3 && (x / 1.1) ** 2 + (z / 2.7) ** 2 >= 0.99 && seconds < 3);
    }
    assert.ok(isSeen);
  }
});

test('it stays with a boat at full speed, ends by itself, and a reset ends it at once', () => {
  const party = createCelebration(), [paper, water] = party.group.children, matrix = new Matrix4(), spot = new Vector3();
  assert.equal(party.group.visible, false);
  party.update(boat, 0, 1);
  party.start(boat);
  let now = boat;
  for (let i = 0; i < 60; i++) party.update(now = { ...now, x: now.x + 13 / 60 }, 0.2, 1 / 60);
  assert.deepEqual([water.position.x, water.position.y], [now.x, 0.2]);
  assert.ok(now.x - paper.position.x > 1 && now.x - paper.position.x < 3);
  paper.getMatrixAt(0, matrix);
  assert.ok(spot.setFromMatrixPosition(matrix).length() < 12);
  for (let i = 0; i < 60 * LASTS; i++) party.update(now, 0, 1 / 60);
  assert.equal(party.group.visible, false);
  party.start(now);
  party.stop();
  assert.equal(party.group.visible, false);
});
