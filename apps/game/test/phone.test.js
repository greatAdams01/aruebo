import assert from 'node:assert/strict';
import test from 'node:test';
import { treeGeometries } from '../src/land.js';
import { versionFor } from '../src/phone.js';

test('phones and tablets get the phone version, with or without the preview in the address', () => {
  for (const search of ['', '?utm_source=x', '?phone']) assert.equal(versionFor({ isTouch: true, search }), 'phone');
});

test('computers get the desktop game, and the phone version when the address asks for it', () => {
  assert.equal(versionFor({ isTouch: false, search: '' }), 'desktop');
  assert.equal(versionFor({ isTouch: false, search: '?phone' }), 'phone');
});

test('the simpler trees for phones cost much less to draw and stand as tall and as wide as the others', () => {
  const measure = geometry => {
    geometry.computeBoundingBox();
    const { min, max } = geometry.boundingBox;
    return { corners: geometry.attributes.position.count, top: max.y, width: max.x - min.x };
  };
  for (const kind of ['mangrove', 'sapling']) {
    const [, far, outline] = treeGeometries()[kind].map(measure);
    assert.ok(outline.corners < far.corners / 2, `${kind}: ${outline.corners} of ${far.corners}`);
    assert.ok(Math.abs(outline.top / far.top - 1) < 0.2, `${kind} is ${outline.top} m tall instead of ${far.top}`);
    assert.ok(Math.abs(outline.width / far.width - 1) < 0.25, `${kind} is ${outline.width} m wide instead of ${far.width}`);
  }
});
