import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { boxOf, layOutNames } from '../src/map-names.js';
import { MAX_SCALE } from '../src/map-view.js';
import { createWorld, decodeMap } from '../src/world.js';

const data = file => readFile(new URL(`../public/data/${file}`, import.meta.url));
const world = createWorld(JSON.parse(await data('creeks.json')), await decodeMap(new Uint8Array(await data('creeks.png'))));
const names = layOutNames(world, (text, style) => text.length * (style === 'large' ? 8.6 : 6.6)); // about as wide as Manrope
const at = scale => names.filter(({ from }) => scale >= from);

test('no two names cover each other at any zoom', () => {
  for (let scale = 0.06; scale < MAX_SCALE; scale *= 1.07) {
    const boxes = at(scale).map(name => ({ name, ...boxOf(name, scale) }));
    boxes.forEach((a, i) => boxes.slice(i + 1).forEach(b => {
      const over = Math.min(Math.min(a.right, b.right) - Math.max(a.left, b.left), Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));
      assert.ok(over < 1e-6, `${a.name.text} and ${b.name.text} at ${scale}: ${over} px`);
    }));
  }
});

test('every place and creek has its name close by, and the towns also on the smallest screen', () => {
  const close = new Set(at(1.2).map(({ text }) => text));
  for (const { name } of [...world.places, ...world.creeks]) assert.ok(close.has(name), name);
  const far = new Set(at(0.114).map(({ text }) => text));
  for (const name of ['Port Harcourt', 'Okrika', 'Bonny River', 'Snake Island']) assert.ok(far.has(name), name);
  assert.ok(at(0.114).length < at(0.4).length && at(0.4).length < at(1.2).length);
});

test('a creek has its name again farther on, never twice close together', () => {
  for (const scale of [0.4, 0.8, 1.6]) {
    for (const creek of world.creeks) {
      const spots = at(scale).filter(name => name.creek === creek);
      assert.ok(spots.length <= 3);
      spots.forEach((a, i) => spots.slice(i + 1).forEach(b => assert.ok(Math.hypot(a.x - b.x, a.z - b.z) * scale >= 420 - 1e-6)));
    }
  }
  assert.ok(at(1.6).filter(({ creek }) => creek?.name === 'Bonny River').length > 1);
});
