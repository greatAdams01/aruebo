import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createBoatState, isAfloat, sailBoat } from '../src/boat.js';
import { controlsFromTilt } from '../src/input.js';
import { createWorld, decodeMap } from '../src/world.js';
import { toGame } from '../pipeline/area.js';

const data = new URL('../public/data/', import.meta.url);
const map = JSON.parse(await readFile(new URL('creeks.json', data)));
const world = createWorld(map, await decodeMap(new Uint8Array(await readFile(new URL('creeks.png', data)))));
const start = { heading: map.start.heading * Math.PI / 180 };
const place = name => world.places.find(p => p.name === name);

/** Route over the map cells the boat fits through, as [x, z] points, or null. */
function findRoute(from, to) {
  const { x: left, z: top, cell, width, height } = world.grid;
  const index = ({ x, z }) => Math.floor((z - top) / cell) * width + Math.floor((x - left) / cell);
  const centre = i => [left + (i % width + 0.5) * cell, top + (Math.floor(i / width) + 0.5) * cell];
  const goal = index(to), previous = new Map([[index(from), null]]), queue = [index(from)];
  for (let head = 0; head < queue.length; head++) {
    const i = queue[head];
    if (i === goal) {
      const route = [];
      for (let at = i; at !== null; at = previous.get(at)) route.unshift(centre(at));
      return route;
    }
    for (const next of [i - 1, i + 1, i - width, i + width]) {
      if (next < 0 || next >= width * height || previous.has(next) || world.clearance(...centre(next)) < 3) continue;
      previous.set(next, i);
      queue.push(next);
    }
  }
  return null;
}

test('the boat starts afloat at Port Harcourt with room to move', () => {
  const boat = createBoatState(start);
  assert.ok(isAfloat(boat, world));
  assert.ok(world.clearance(boat.x, boat.z) > 10);
  assert.equal(world.nameAt(boat.x, boat.z).creek, 'Akubiakri Creek');
});

test('places keep their real positions and names, and each waterside place can be reached from the start', () => {
  for (const name of ['Port Harcourt', 'Borokiri', 'Isaka', 'Okrika', 'Ogoloma', 'Okochiri']) assert.ok(place(name), name);
  const reached = world.places.filter(p => p.water);
  assert.ok(reached.length > 20);
  for (const p of world.places) {
    const [x, z] = toGame(p.lon, p.lat);
    assert.ok(Math.hypot(p.x - x, p.z - z) < 0.2, p.name);
  }
  for (const p of reached) {
    assert.ok(world.clearance(p.water.x, p.water.z) > 0, p.name);
    assert.ok(findRoute({ x: 0, z: 0 }, p.water), `${p.name} has no route`);
  }
});

test('Okrika lies east-south-east of Port Harcourt, up the Bonny River', () => {
  const { x, z } = place('Okrika');
  assert.ok(x > 1500 && z > 300);
  const names = findRoute({ x: 0, z: 0 }, place('Okrika').water).map(([rx, rz]) => world.nameAt(rx, rz).creek);
  assert.ok(names.includes('Bonny River'));
});

test('Okrika Creek is spelled as local people spell it', () => {
  const names = world.creeks.map(creek => creek.name);
  assert.ok(names.includes('Okrika Creek'));
  assert.ok(!names.includes('Okirka Creek'));
  assert.equal(world.nameAt(2081, 640).creek, 'Okrika Creek');
});

test('a channel with no name still has a nearest place, however far', () => {
  assert.deepEqual(world.nameAt(place('Okrika').water.x, place('Okrika').water.z), { creek: null, place: 'Okrika' });
  const { grid, bounds } = world;
  for (let x = bounds.left; x < bounds.right; x += grid.cell * 10) {
    for (let z = bounds.top; z < bounds.bottom; z += grid.cell * 10) {
      const { creek, place: nearest } = world.nameAt(x, z);
      assert.ok(creek || nearest, `no name at ${x}, ${z}`);
    }
  }
});

test('distance to the bank is positive on the river and negative on land', () => {
  const [riverX, riverZ] = toGame(7.0630, 4.7240), [townX, townZ] = toGame(7.0330, 4.7500);
  assert.ok(world.shore(riverX, riverZ) > 20);
  assert.ok(world.shore(townX, townZ) < -20);
});

test('an autopilot using only tilt sails from Port Harcourt to Okrika', () => {
  const goal = place('Okrika').water, route = findRoute({ x: 0, z: 0 }, goal);
  let boat = createBoatState(start), nearest = 0, seconds = 0;
  for (; seconds < 900 && Math.hypot(boat.x - goal.x, boat.z - goal.z) > 15; seconds += 1 / 60) {
    while (nearest < route.length - 1 && Math.hypot(route[nearest][0] - boat.x, route[nearest][1] - boat.z) < 20) nearest++;
    const wanted = Math.atan2(route[nearest][0] - boat.x, boat.z - route[nearest][1]);
    const error = Math.atan2(Math.sin(wanted - boat.heading), Math.cos(wanted - boat.heading));
    const roll = Math.abs(error) < 0.08 ? 0 : Math.sign(error) * 35;
    boat = sailBoat(boat, controlsFromTilt({ pitch: 35, roll }), 1 / 60, world);
    assert.ok(isAfloat(boat, world));
  }
  assert.ok(seconds < 420, `took ${Math.round(seconds)} s`);
});

test('no tilt, frame time or bank gets the hull onto land', () => {
  let seed = 1;
  const random = () => (seed = seed * 48271 % 2147483647) / 2147483647;
  let touched = 0;
  for (const from of [{ water: { x: 0, z: 0 } }, ...world.places.filter(p => p.water)]) {
    let boat = createBoatState({ ...from.water, heading: random() * Math.PI * 2 });
    if (!isAfloat(boat, world)) continue;
    let tilt;
    for (let i = 0; i < 6000; i++) {
      if (i % 90 === 0) tilt = { pitch: random() < 0.8 ? 35 : -35, roll: (random() - 0.5) * 90 };
      const last = boat;
      boat = sailBoat(boat, controlsFromTilt(tilt), [1 / 120, 1 / 60, 1 / 30, 0.05, 3][Math.floor(random() * 5)], world);
      assert.ok(isAfloat(boat, world), `${from.name} step ${i}: ${JSON.stringify(boat)}`);
      assert.ok(Math.hypot(boat.x - last.x, boat.z - last.z) < 2, 'the boat must not jump');
      if (boat.speed * last.speed < 0) touched++;
    }
  }
  assert.ok(touched > 50, 'the run has to meet banks');
});

// A straight bank along z = 0 with water to the south, and a map edge that is never near.
const straightBank = { clearance: (x, z) => z, awayFromBank: () => ({ x: 0, z: 1 }) };
const sail = (boat, tilt, seconds, w = straightBank) => {
  const track = [boat];
  for (let i = 0; i < seconds * 60; i++) track.push(sailBoat(track.at(-1), controlsFromTilt(tilt), 1 / 60, w));
  return track;
};

test('a head-on bank bounces the boat back gently, then it can reverse away', () => {
  const track = sail(createBoatState({ z: 30, speed: 13 }), { pitch: 35, roll: 0 }, 12);
  const slowest = Math.min(...track.map(b => b.speed));
  assert.ok(slowest < -1 && slowest > -5, `bounced at ${slowest}`);
  assert.ok(track.every(b => isAfloat(b, straightBank)));
  const nosedIn = track.at(-1);
  assert.ok(Math.abs(nosedIn.speed) < 2);
  assert.ok(sail(nosedIn, { pitch: -35, roll: 0 }, 5).at(-1).z > nosedIn.z + 8);
});

test('a glancing bank turns the boat along the shore and keeps most of its speed', () => {
  const track = sail(createBoatState({ z: 12, heading: 1.2, speed: 13 }), { pitch: 35, roll: 0 }, 6);
  assert.ok(track.every(b => isAfloat(b, straightBank)));
  assert.ok(track.every(b => b.speed > 8));
  assert.ok(track.at(-1).x > 60);
});

test('tilting to turn swings a boat that is nosed into the bank, in the direction of the tilt', () => {
  const nosedIn = createBoatState({ z: 3.5 });
  assert.ok(sail(nosedIn, { pitch: 35, roll: 35 }, 5).at(-1).x > 5);
  assert.ok(sail(nosedIn, { pitch: 35, roll: -35 }, 5).at(-1).x < -5);
});

test('the boat stops at the edge of the map', () => {
  const west = { x: world.bounds.left + 40, z: -240 };
  assert.ok(world.shore(west.x, west.z) > 5);
  const track = sail(createBoatState({ ...west, heading: -Math.PI / 2 }), { pitch: 35, roll: 0 }, 20, world);
  assert.ok(track.every(b => isAfloat(b, world) && b.x > world.bounds.left));
  assert.ok(Math.min(...track.map(b => b.x)) < world.bounds.left + 5);
});
