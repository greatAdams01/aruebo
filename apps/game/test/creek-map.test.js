import assert from 'node:assert/strict';
import { readdir, stat } from 'node:fs/promises';
import test from 'node:test';
import { downsample, FINE, measureBanks, SHORE_RANGE } from '../src/creek-map.js';

const width = 90, height = 70;
const at = (x, y) => y * width + x;
/** A winding creek with an island, a pond and an inlet at the edge, so banks lie in every direction. */
const water = Uint8Array.from({ length: width * height }, (_, i) => {
  const x = i % width, y = Math.floor(i / width);
  const creek = Math.abs(y - 26 - 14 * Math.sin(x / 13)) < 7 + 3 * Math.cos(x / 5), island = Math.hypot(x - 40, y - 26) < 3;
  return Number((creek && !island) || Math.hypot(x - 70, y - 61) < 4 || (x < 5 && y > 55));
});

test('the distance to the bank is that of the nearest pixel of the other kind, up to the range of the map', () => {
  const shore = measureBanks(water, width, height);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    let nearest = Infinity;
    for (let v = 0; v < height; v++) for (let u = 0; u < width; u++) {
      if (water[at(u, v)] !== water[at(x, y)]) nearest = Math.min(nearest, Math.hypot(u - x, v - y));
    }
    const metres = Math.min(SHORE_RANGE, (nearest - 0.5) * FINE), expected = water[at(x, y)] ? metres : -metres;
    assert.ok(Math.abs(shore[at(x, y)] - expected) < 1e-5, `${shore[at(x, y)]} instead of ${expected} at ${x}, ${y}`);
  }
});

test('each cell of the map is the average of the pixels around it, also at the edges', () => {
  for (const reach of [1, 2, 4]) {
    const averages = downsample(water, width, height, reach);
    for (let row = 0; row < height / 2; row++) for (let column = 0; column < width / 2; column++) {
      let sum = 0, count = 0;
      for (let y = Math.max(0, row * 2 - reach); y < Math.min(height, row * 2 + 2 + reach); y++) {
        for (let x = Math.max(0, column * 2 - reach); x < Math.min(width, column * 2 + 2 + reach); x++, count++) sum += water[at(x, y)];
      }
      assert.ok(Math.abs(averages[row * width / 2 + column] - sum / count) < 1e-6);
    }
  }
});

test('the map and the letters stay a small download', async () => {
  const sizes = await Promise.all(['../public/data/', '../src/fonts/'].map(async folder => {
    const url = new URL(folder, import.meta.url), files = await readdir(url);
    return Promise.all(files.map(async file => (await stat(new URL(file, url))).size));
  }));
  const kilobytes = sizes.flat().reduce((a, b) => a + b) / 1000;
  assert.ok(kilobytes < 180, `${Math.round(kilobytes)} KB`);
});
