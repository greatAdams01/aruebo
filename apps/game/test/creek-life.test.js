import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { Matrix4, Vector3 } from 'three';
import { createBirds, flight, flockBirds, planPerches } from '../src/birds.js';
import { plantGrove, treeGeometries } from '../src/land.js';
import { hasSign, planTowns, signSpot } from '../src/towns.js';
import { createWorld, decodeMap } from '../src/world.js';

const data = file => readFile(new URL(`../public/data/${file}`, import.meta.url));
const world = createWorld(JSON.parse(await data('creeks.json')), await decodeMap(new Uint8Array(await data('creeks.png'))));
const { isBuilt } = planTowns(world);
const distance = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

const GROVE = 56, BOAT_TOP = 1.7; // metres; the driver's cap at its highest on a wave
const groves = [];
for (let column = -18; column < 48; column += 3) for (let row = -18; row < 32; row += 3) groves.push(plantGrove(world, isBuilt, column, row));
const all = kind => groves.flatMap(grove => grove[kind]);

test('mangroves stand at least twice as thick along the water as the 1 in 58 m² they had', () => {
  let ground = 0;
  for (let column = -18; column < 48; column += 3) for (let row = -18; row < 32; row += 3) {
    for (let x = column * GROVE; x < (column + 1) * GROVE; x += 2) for (let z = row * GROVE; z < (row + 1) * GROVE; z += 2) {
      const inland = -world.shore(x, z);
      if (inland >= 3 && inland < 14 && world.sample(1, x, z) > 128 && world.sample(2, x, z) <= 100) ground += 4;
    }
  }
  const trees = all('mangrove').filter(tree => tree.inland < 14).length;
  assert.ok(trees > 1000 && ground / trees < 29, `one in ${(ground / trees).toFixed(0)} m²`);
});

test('no tree reaches into the water below the top of the boat, or covers a sign, a house or a berth', () => {
  const signs = world.places.filter(p => hasSign(world, p)).map(p => signSpot(world, p));
  const corner = new Vector3(), matrix = new Matrix4();
  for (const kind of ['mangrove', 'sapling']) {
    const { position } = treeGeometries()[kind][0].attributes, low = [];
    for (let i = 0; i < position.count; i++) if (position.getY(i) < BOAT_TOP / 0.75) low.push(corner.fromBufferAttribute(position, i).clone());
    for (const tree of all(kind).filter(t => t.inland < 6)) {
      matrix.makeRotationY(tree.turn);
      for (const point of low) {
        const { x, y, z } = corner.copy(point).applyMatrix4(matrix).multiplyScalar(tree.size);
        if (y > 0 && y < BOAT_TOP) assert.ok(world.shore(tree.x + x, tree.z + z) < 0.1, `${kind} in the water at ${tree.x}, ${tree.z}`);
      }
    }
  }
  for (const tree of [...all('mangrove'), ...all('sapling'), ...all('palm')]) {
    assert.ok(tree.inland > 0 && !isBuilt(tree.x, tree.z));
    assert.ok(signs.every(sign => distance(sign, tree) > 5), `tree over a sign at ${tree.x}, ${tree.z}`);
  }
});

test('birds stand on the bank, not in the water or in a house', () => {
  const perches = planPerches(world, isBuilt);
  assert.ok(perches.length > 500);
  for (const { x, z } of perches) {
    assert.ok(world.shore(x, z) < 0 && world.shore(x, z) > -2, `bird at ${x}, ${z}`);
    assert.ok(!isBuilt(x, z));
  }
  assert.deepEqual(planPerches(world, isBuilt), perches, 'the same for every player');
});

test('flocks fly above the trees, forwards, and come round again only beyond the haze', () => {
  const step = 1 / 60, HAZE = 310;
  let inSight = 0;
  for (let t = 0; t < 600; t += 1.7) {
    const boat = { x: t * 5, z: -t * 3 }, before = flockBirds(boat, t), after = flockBirds({ x: boat.x + 0.2, z: boat.z }, t + step);
    assert.equal(before.length, after.length);
    before.forEach((bird, i) => {
      assert.ok(bird.y > 13 && bird.y < 30);
      if (distance(bird, boat) > HAZE) return;
      inSight++;
      const dx = after[i].x - bird.x, dz = after[i].z - bird.z, ahead = dx * Math.sin(bird.heading) - dz * Math.cos(bird.heading);
      assert.ok(Math.hypot(dx, dz) < 0.3, 'jumped in sight');
      assert.ok(ahead > 0.05, 'flew backwards');
    });
  }
  assert.ok(inSight > 1000);
});

test('birds on the bank fly up when the boat comes close, climb away from it, and are back once it has left', () => {
  const perch = planPerches(world, isBuilt)[200], open = world.awayFromBank(perch.x, perch.z);
  const at = metres => ({ x: perch.x + open.x * metres, z: perch.z + open.z * metres });
  const birds = createBirds(world, isBuilt), [standing, flying] = birds.group.children, matrix = new Matrix4(), spot = new Vector3();
  const isThere = mesh => Array.from({ length: mesh.count }, (_, i) => (mesh.getMatrixAt(i, matrix), spot.setFromMatrixPosition(matrix), distance(spot, perch) < 0.01)).some(Boolean);
  birds.update(at(45), 0, 1 / 60);
  assert.ok(isThere(standing), 'stands while the boat is far');
  birds.update(at(15), 1, 1 / 60);
  assert.ok(!isThere(standing) && flying.count > 0, 'flies when it is near');
  for (let i = 0; i < 60 * 60; i++) birds.update(at(15), i / 60, 1 / 60);
  assert.ok(!isThere(standing), 'stays away while the boat waits');
  birds.update({ x: perch.x + 900, z: perch.z }, 70, 1 / 60);
  birds.update(at(45), 71, 1 / 60);
  assert.ok(isThere(standing), 'is back after the boat has been away');

  const taking = seconds => flight({ x: 0, z: 0, flown: { seconds, heading: 0 } });
  assert.ok(taking(3).z < -10 && taking(3).y > 4 && taking(10).y > 15);
});
