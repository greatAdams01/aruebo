import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createBoatState, isAfloat, sailBoat } from '../src/boat.js';
import { controlsFromTilt } from '../src/input.js';
import { ARRIVAL_RANGE, planRoute } from '../src/navigation.js';
import { createWorld, decodeMap } from '../src/world.js';

const data = new URL('../public/data/', import.meta.url);
const map = JSON.parse(await readFile(new URL('creeks.json', data)));
const world = createWorld(map, await decodeMap(new Uint8Array(await readFile(new URL('creeks.png', data)))));
const start = createBoatState({ heading: map.start.heading * Math.PI / 180 });

const waterside = world.places.filter(p => p.water).map(({ name, water }) => ({ name, water, route: planRoute(world, water) }));
const okrika = waterside.find(p => p.name === 'Okrika');

/** Least room on the straight line between two points, sampled every half metre. */
function leastRoom(from, to) {
  const steps = Math.ceil(Math.hypot(to.x - from.x, to.z - from.z) * 2) || 1;
  return Math.min(...Array.from({ length: steps + 1 }, (_, i) =>
    world.clearance(from.x + (to.x - from.x) * i / steps, from.z + (to.z - from.z) * i / steps)));
}

/** Sail with tilt alone, steering only for the direction marker. */
function follow(route, boat, limit, eachStep = () => {}) {
  let seconds = 0;
  for (; seconds < limit && route.distance(boat.x, boat.z) > ARRIVAL_RANGE; seconds += 1 / 60) {
    const aim = route.aim(boat.x, boat.z);
    eachStep(boat, aim);
    const wanted = Math.atan2(aim.x - boat.x, boat.z - aim.z);
    const error = Math.atan2(Math.sin(wanted - boat.heading), Math.cos(wanted - boat.heading));
    const roll = Math.abs(error) < 0.08 ? 0 : Math.sign(error) * 35;
    boat = sailBoat(boat, controlsFromTilt({ pitch: 35, roll }), 1 / 60, world);
  }
  return { boat, seconds };
}

test('the route from the start to every waterside place stays on water and ends there', () => {
  for (const { name, water, route } of waterside) {
    const path = route.path(start.x, start.z);
    assert.ok(path.length, `${name} has no route`);
    const end = path.at(-1);
    assert.ok(Math.hypot(end.x - water.x, end.z - water.z) < 3, name);
    for (let i = 0; i + 1 < path.length; i++) assert.ok(leastRoom(path[i], path[i + 1]) > 1.1, `${name} at step ${i}`);
  }
});

test('the straight line from Port Harcourt to Okrika crosses land and the route does not', () => {
  const { water, route } = okrika;
  assert.ok(leastRoom(start, water) < 0);
  const direct = Math.hypot(water.x, water.z), along = route.distance(start.x, start.z);
  assert.ok(along > direct * 1.2, `${Math.round(along)} m along the creeks, ${Math.round(direct)} m direct`);
});

test('following the direction marker with tilt alone reaches Okrika without the marker pointing over land', () => {
  const { route } = okrika;
  const { boat, seconds } = follow(route, start, 420, (at, aim) => {
    assert.ok(isAfloat(at, world));
    assert.ok(leastRoom(at, aim) > 0, `the marker crosses land at ${at.x}, ${at.z}`);
  });
  assert.ok(seconds < 420, 'did not arrive');
  assert.ok(Math.hypot(boat.x - route.goal.x, boat.z - route.goal.z) <= ARRIVAL_RANGE + world.grid.cell);
});

test('the marker leads to every waterside place from the start', () => {
  for (const { name, route } of waterside) {
    assert.ok(follow(route, start, 600).seconds < 600, `did not arrive at ${name}`);
  }
});

test('sailing the wrong way updates the distance and still gives a way back', () => {
  const { route } = okrika, isaka = waterside.find(p => p.name === 'Isaka');
  const { boat } = follow(isaka.route, start, 600);
  const back = follow(route, boat, 600);
  assert.ok(back.seconds < 600);
  assert.ok(route.distance(back.boat.x, back.boat.z) <= ARRIVAL_RANGE);
});

test('a boat scraping along a bank still has a way', () => {
  const { route } = okrika;
  let boat = { ...start, heading: Math.PI / 2 }, closest = Infinity;
  for (let i = 0; i < 6000; i++) {
    boat = sailBoat(boat, { throttle: 1, steer: i % 600 < 300 ? 0.6 : -0.6 }, 1 / 60, world);
    closest = Math.min(closest, world.clearance(boat.x, boat.z));
    assert.ok(Number.isFinite(route.distance(boat.x, boat.z)) && route.aim(boat.x, boat.z), `no way from ${boat.x}, ${boat.z}`);
  }
  assert.ok(closest < 2, `the boat only came within ${closest} m`);
});

test('a position with no water nearby has no route', () => {
  const { route } = okrika, { x, z } = world.places.find(p => p.name === 'Old GRA');
  assert.equal(route.distance(x, z), Infinity);
  assert.equal(route.aim(x, z), null);
  assert.deepEqual(route.path(x, z), []);
});
