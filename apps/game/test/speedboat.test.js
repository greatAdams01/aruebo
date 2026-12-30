import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { Vector3 } from 'three';
import { createBoatState, isAfloat, sailBoat } from '../src/boat.js';
import { controlsFromTilt } from '../src/input.js';
import { createSpeedboat } from '../src/speedboat.js';
import { createWorld, decodeMap } from '../src/world.js';

const data = file => readFile(new URL(`../public/data/${file}`, import.meta.url));
const world = createWorld(JSON.parse(await data('creeks.json')), await decodeMap(new Uint8Array(await data('creeks.png'))));
const { boat: model, steer } = createSpeedboat();

/** Every visible corner of the boat as [starboard, up, aft] in metres, steered and leaning as given. */
function corners(turn, lean = 0) {
  steer(turn);
  model.rotation.z = lean;
  model.updateMatrixWorld(true);
  const points = new Map(), at = new Vector3();
  model.traverse(({ geometry, matrixWorld, material }) => {
    if (!geometry || material.colorWrite === false) return;
    const { position } = geometry.attributes;
    for (let i = 0; i < position.count; i++) {
      at.fromBufferAttribute(position, i).applyMatrix4(matrixWorld);
      points.set(at.toArray().map(v => Math.round(v * 20)).join(), at.toArray()); // one for every 5 cm is plenty
    }
  });
  return [...points.values()];
}

test('the boat is whole: 5 to 6.5 m long, bow ahead, engine behind, driver above the hull', () => {
  const points = corners(0);
  assert.ok(points.flat().every(Number.isFinite));
  const [low, high] = [Math.min, Math.max].map(pick => [0, 1, 2].map(axis => pick(...points.map(p => p[axis]))));
  assert.ok(high[2] - low[2] > 5 && high[2] - low[2] < 6.5);
  assert.ok(Math.abs(low[0] + high[0]) < 0.05, 'as wide to port as to starboard');
  assert.ok(low[2] < -3 && high[2] > 2.5 && high[1] > 1.3 && low[1] < -0.3);
});

test('steering to starboard swings the back of the engine to starboard, and to port to port', () => {
  const back = turn => corners(turn).filter(([, , aft]) => aft > 2.45).reduce((sum, [x]) => sum + x, 0);
  assert.ok(back(1) > 1);
  assert.ok(back(-1) < -1);
});

test('the boat never shows on land, however it is driven at the banks', () => {
  const poses = [-1, 0, 1].flatMap(turn => [corners(turn), corners(turn, -0.3 * turn)]);
  let seed = 7, near = 0, worst = 0;
  const random = () => (seed = seed * 48271 % 2147483647) / 2147483647;
  for (const { water } of world.places.filter(p => p.water)) {
    let boat = createBoatState({ ...water, heading: random() * Math.PI * 2 }), tilt;
    if (!isAfloat(boat, world)) continue;
    for (let i = 0; i < 3000; i++) {
      if (i % 90 === 0) tilt = { pitch: random() < 0.8 ? 35 : -35, roll: (random() - 0.5) * 90 };
      boat = sailBoat(boat, controlsFromTilt(tilt), 1 / 60, world);
      if (i % 20 || world.shore(boat.x, boat.z) > 4) continue;
      const sin = Math.sin(boat.heading), cos = Math.cos(boat.heading);
      for (const [x, , aft] of poses[near++ % poses.length]) {
        worst = Math.max(worst, -world.shore(boat.x + cos * x - sin * aft, boat.z + sin * x + cos * aft));
      }
    }
  }
  assert.ok(near > 500, 'the run has to meet banks');
  assert.ok(worst < 0.15, `${worst.toFixed(2)} m over the bank`);
});
