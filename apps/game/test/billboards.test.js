import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { BOARD, BOARDS, hullNameGeometry, isByBoard } from '../src/billboards.js';
import { hasSign, houseFootprint, jettyFootprint, planTowns, signSpot } from '../src/towns.js';
import { createWorld, decodeMap } from '../src/world.js';

const read = file => readFile(new URL(`../${file}`, import.meta.url));
const world = createWorld(JSON.parse(await read('public/data/creeks.json')), await decodeMap(new Uint8Array(await read('public/data/creeks.png'))));
const { houses, jetties, moorings } = planTowns(world);

test('the boards stand on dry ground near the creek, so they take no water from the boat', () => {
  assert.equal(BOARDS.length, 2);
  for (const { x, z, heading } of BOARDS) {
    for (let across = -BOARD.width / 2; across <= BOARD.width / 2; across += 0.5) {
      assert.ok(world.shore(x + across * Math.cos(heading), z - across * Math.sin(heading)) < -1.5, `water at ${x}, ${z}`);
    }
    assert.ok(world.shore(x, z) > -8, 'too far inland to be read');
    assert.ok(world.shore(x + Math.sin(heading) * 25, z + Math.cos(heading) * 25) > 0, 'faces away from the water');
    assert.ok(isByBoard(x, z));
  }
});

test('the boards keep clear of houses, jetties, docked boats and place signs', () => {
  const taken = [...houses.flatMap(houseFootprint), ...jetties.flatMap(jettyFootprint), ...moorings,
    ...world.places.filter(p => hasSign(world, p)).map(p => signSpot(world, p))];
  for (const board of BOARDS) assert.ok(taken.every(point => Math.hypot(point.x - board.x, point.z - board.z) > BOARD.width + 1));
});

test('the name on the boat stays inside the hull that the banks keep off the land', () => {
  const geometry = hullNameGeometry();
  geometry.computeBoundingBox();
  const { min, max } = geometry.boundingBox;
  assert.ok(min.x > -1.1 && max.x < 1.1 && max.z < 2.9 && min.z > -3.5 && min.y > -0.1);
});
