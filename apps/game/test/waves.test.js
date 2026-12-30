import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { createWaves } from '../src/waves.js';
import { createWorld, decodeMap } from '../src/world.js';

const data = file => readFile(new URL(`../public/data/${file}`, import.meta.url));
const world = createWorld(JSON.parse(await data('creeks.json')), await decodeMap(new Uint8Array(await data('creeks.png'))));
const openWater = { shore: () => 32 }, bank = { shore: () => 0 };

function heights(waves) {
  return Array.from({ length: 6000 }, (_, i) => waves.heightAt(i * 1.37 % 401, i * 2.91 % 397, i * 0.31));
}

test('waves on open water are clearly visible and level out around still water', () => {
  const all = heights(createWaves(openWater));
  assert.ok(Math.max(...all) > 0.35, `highest crest ${Math.max(...all)}`);
  assert.ok(Math.min(...all) < -0.2, `deepest trough ${Math.min(...all)}`);
  assert.ok(Math.abs(all.reduce((a, b) => a + b) / all.length) < 0.02);
});

test('waves stay below the 0.5 m step of the bank', () => {
  assert.ok(Math.max(...heights(createWaves(bank))) < 0.2);
  const waves = createWaves(world);
  for (let i = 0; i < 20000; i++) {
    const x = world.bounds.left + i * 7.31 % (world.bounds.right - world.bounds.left);
    const z = world.bounds.top + i * 3.77 % (world.bounds.bottom - world.bounds.top);
    if (Math.abs(world.shore(x, z)) < 2) assert.ok(waves.heightAt(x, z, i * 0.17) < 0.3);
  }
});

test('the surface moves smoothly between frames', () => {
  const waves = createWaves(openWater);
  for (let t = 0; t < 30; t += 1 / 60) assert.ok(Math.abs(waves.heightAt(3, 4, t + 1 / 60) - waves.heightAt(3, 4, t)) < 0.03);
});

test('the hull tilts with the surface: bow-up on a rising wave, starboard-up on one that rises to starboard', () => {
  const waves = createWaves(openWater);
  const slope = (x, z, dx, dz, t) => waves.heightAt(x + dx, z + dz, t) - waves.heightAt(x - dx, z - dz, t);
  for (const heading of [0, 1.1, 2.5, -2]) {
    for (let t = 0; t < 12; t += 0.4) {
      const ride = waves.ride({ x: 10, z: 20, heading }, t), sin = Math.sin(heading), cos = Math.cos(heading);
      const ahead = slope(10, 20, sin * 2.3, -cos * 2.3, t), abeam = slope(10, 20, cos * 0.95, sin * 0.95, t);
      assert.equal(Math.sign(ride.pitch), Math.sign(ahead));
      assert.equal(Math.sign(ride.roll), Math.sign(abeam));
      assert.ok(Math.abs(ride.pitch) < 0.3 && Math.abs(ride.roll) < 0.35 && Math.abs(ride.height) < 0.6);
    }
  }
});

test('riding the waves leaves the position, heading and speed of the boat alone', () => {
  const boat = Object.freeze({ x: 5, z: -8, heading: 0.7, speed: 9 });
  assert.deepEqual(Object.keys(createWaves(openWater).ride(boat, 3)).sort(), ['height', 'pitch', 'roll']);
});
