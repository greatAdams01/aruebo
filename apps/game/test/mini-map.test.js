import test from 'node:test';
import assert from 'node:assert/strict';
import { mapTransform, northOnRim, SIZE, tilesAround, toMap } from '../src/mini-map.js';

const MIDDLE = SIZE / 2, QUARTER = Math.PI / 2;
const boat = { x: 730, z: -410 };
const seen = (heading, east, south) => toMap(mapTransform(boat, heading), { x: boat.x + east, z: boat.z + south });
const near = (actual, expected) => actual.forEach((value, i) => assert.ok(Math.abs(value - expected[i]) < 1e-6, `${actual} is not ${expected}`));

test('the boat stays in one spot, below the middle, wherever it is and whichever way it heads', () => {
  const spot = seen(0, 0, 0);
  assert.equal(spot[0], MIDDLE);
  assert.ok(spot[1] > MIDDLE && spot[1] < SIZE * 0.75);
  for (const heading of [0.4, QUARTER, 3, -2, 12]) near(seen(heading, 0, 0), spot);
  near(toMap(mapTransform({ x: -90, z: 1200 }, 1), { x: -90, z: 1200 }), spot);
});

test('what lies ahead is up and what lies to starboard is right, on every heading', () => {
  const [x, y] = seen(0, 0, 0), reach = x - seen(0, -50, 0)[0];
  assert.ok(reach > 0);
  for (const heading of [0, 0.7, QUARTER, 2.5, Math.PI, -1.2, 9]) {
    const ahead = [Math.sin(heading) * 50, -Math.cos(heading) * 50], starboard = [Math.cos(heading) * 50, Math.sin(heading) * 50];
    near(seen(heading, ...ahead), [x, y - reach]);
    near(seen(heading, ...starboard), [x + reach, y]);
  }
});

test('the north marker points north on the rim', () => {
  const reach = MIDDLE - northOnRim(0)[1];
  assert.ok(reach > SIZE * 0.4 && reach < MIDDLE);
  near(northOnRim(0), [MIDDLE, MIDDLE - reach]);
  near(northOnRim(QUARTER), [MIDDLE - reach, MIDDLE]); // sailing east, north is to port
  near(northOnRim(Math.PI), [MIDDLE, MIDDLE + reach]);
  for (const heading of [0.3, 2, -1.1]) {
    const [x, y] = seen(heading, 0, 0), [northX, northY] = seen(heading, 0, -80), length = Math.hypot(northX - x, northY - y);
    near(northOnRim(heading), [MIDDLE + (northX - x) / length * reach, MIDDLE + (northY - y) / length * reach]);
  }
});

test('the tiles cover the whole circle and none lies outside it', () => {
  const tile = 128, metres = 1 / Math.hypot(...mapTransform(boat, 0).slice(0, 2)), radius = MIDDLE * metres;
  for (const heading of [0, 0.9, 2.2, -1.7]) {
    const tiles = tilesAround(boat, heading, radius).map(String), ahead = (seen(heading, 0, 0)[1] - MIDDLE) * metres;
    const middle = { x: boat.x + Math.sin(heading) * ahead, z: boat.z - Math.cos(heading) * ahead };
    near(toMap(mapTransform(boat, heading), middle), [MIDDLE, MIDDLE]);
    const needed = new Set();
    for (let angle = 0; angle < 2 * Math.PI; angle += 0.002) {
      for (const share of [0, 0.25, 0.5, 0.75, 0.999]) {
        needed.add(`${[Math.floor((middle.x + Math.cos(angle) * radius * share) / tile), Math.floor((middle.z + Math.sin(angle) * radius * share) / tile)]}`);
      }
    }
    for (const key of needed) assert.ok(tiles.includes(key), `tile ${key} is missing on heading ${heading}`);
    assert.ok(tiles.length <= needed.size + 1);
  }
});
