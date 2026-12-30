import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createBoatState, isAfloat, keelOf, sailBoat } from '../src/boat.js';
import { controlsFromTilt } from '../src/input.js';
import { planRoute } from '../src/navigation.js';
import { createMooredSpeedboat } from '../src/speedboat.js';
import { HOUSE, JETTY, hasSign, houseFootprint, jettyFootprint, planTowns, signSpot } from '../src/towns.js';
import { createWorld, decodeMap } from '../src/world.js';

const data = new URL('../public/data/', import.meta.url);
const map = JSON.parse(await readFile(new URL('creeks.json', data)));
const world = createWorld(map, await decodeMap(new Uint8Array(await readFile(new URL('creeks.png', data)))));
const { houses, jetties, landings, moorings, isBuilt } = planTowns(world);
const waterside = world.places.filter(p => p.water);
const distance = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

/** A position measured from a building: across its front, and forward of its middle or front edge. */
function seenFrom({ x, z, heading }, point) {
  const dx = point.x - x, dz = point.z - z;
  return { across: dx * Math.cos(heading) - dz * Math.sin(heading), forward: dx * Math.sin(heading) + dz * Math.cos(heading) };
}
const inHouse = (house, point) => {
  const { across, forward } = seenFrom(house, point);
  return Math.abs(across) < HOUSE.width / 2 && Math.abs(forward) < HOUSE.depth / 2;
};
const inJetty = (jetty, point) => {
  const { across, forward } = seenFrom(jetty, point);
  return Math.abs(across) < JETTY.width / 2 && forward < 0 && forward > -JETTY.length;
};

test('Port Harcourt and Okrika have houses and jetties in sight of where the boat arrives', () => {
  for (const name of ['Port Harcourt', 'Okrika']) {
    const { water } = world.places.find(p => p.name === name);
    assert.ok(houses.filter(h => distance(h, water) < 120).length >= 12, `${name} houses`);
    assert.ok(jetties.filter(j => distance(j, water) < 120).length >= 4, `${name} jetties`);
  }
});

test('houses and jetties stand on dry ground, so they take no water from the boat', () => {
  for (const point of [...houses.flatMap(houseFootprint), ...jetties.flatMap(jettyFootprint)]) {
    assert.ok(world.shore(point.x, point.z) <= 0, `water at ${point.x}, ${point.z}`);
  }
  for (const jetty of jetties) assert.ok(world.shore(jetty.x, jetty.z) > -2, 'a jetty has to reach the waterline');
});

test('every place has a docked speedboat close to where the boat arrives, and the two towns have several', () => {
  for (const { name, water } of waterside) {
    const near = moorings.filter(m => distance(m, water) < (name === 'Port Harcourt' ? 60 : 31));
    assert.ok(near.length > 0, name);
    assert.ok(near.every(m => distance(m, water) > 9), `one covers the arrival point of ${name}`);
  }
  for (const name of ['Port Harcourt', 'Okrika']) assert.equal(moorings.filter(m => m.isTown && m.place.name === name).length, 4, name);
  assert.ok(moorings.length <= waterside.length + 8, 'crowded');
});

test('a docked speedboat is afloat at its own jetty or landing, and clear of everything else', () => {
  for (const mooring of moorings) {
    assert.ok(isAfloat(mooring, world), mooring.place.name);
    const [home, next] = [...jetties, ...landings].sort((a, b) => distance(a, mooring) - distance(b, mooring));
    assert.ok(distance(home, mooring) <= 2.9 && distance(next, mooring) > 8, mooring.place.name);
    const { across, forward } = seenFrom(home, mooring), side = { x: Math.cos(mooring.heading) * mooring.side, z: Math.sin(mooring.heading) * mooring.side };
    assert.ok(Math.abs(across) < 0.01 && Math.abs(forward - mooring.out) < 0.01);
    assert.ok(distance({ x: mooring.x + side.x, z: mooring.z + side.z }, home) < distance(mooring, home), 'the jetty is on its other side');
    for (const other of moorings) assert.ok(other === mooring || distance(other, mooring) > 12);
  }
});

test('the docked speedboats leave the way to every place clear, wherever it is sailed from', () => {
  const keels = moorings.map(m => { const [bow, stern] = keelOf(m); return [0, 0.25, 0.5, 0.75, 1].map(t => ({ x: bow.x + (stern.x - bow.x) * t, z: bow.z + (stern.z - bow.z) * t })); });
  for (const goal of waterside) {
    const route = planRoute(world, goal.water);
    for (const from of [world.start, ...waterside.map(p => p.water)]) {
      for (const point of route.path(from.x, from.z)) {
        const closest = Math.min(...keels.filter(([bow]) => distance(bow, point) < 12).flat().map(k => distance(k, point)));
        assert.ok(closest > 2.4, `${goal.name}: ${closest.toFixed(1)} m at ${point.x}, ${point.z}`);
      }
    }
  }
});

test('a town sign stands on the bank with its houses', () => {
  for (const name of ['Port Harcourt', 'Okrika']) {
    const place = world.places.find(p => p.name === name), spot = signSpot(world, place);
    assert.ok(world.shore(spot.x, spot.z) <= 0, `${name} sign is in the water`);
    assert.ok(houses.filter(h => distance(h, spot) < 40).length >= 6, `${name} sign is away from the town`);
  }
});

test('no building covers an arrival point or a place sign', () => {
  for (const { name, water } of waterside) {
    assert.ok(![...houses, ...jetties].some(b => distance(b, water) < 5), name);
  }
  for (const place of world.places.filter(p => hasSign(world, p))) {
    const spot = signSpot(world, place);
    assert.ok(!houses.some(h => inHouse(h, spot)) && !jetties.some(j => inJetty(j, spot)), place.name);
  }
});

test('houses keep apart from each other and from jetties, and trees keep out of both', () => {
  const corner = Math.hypot(HOUSE.width, HOUSE.depth);
  houses.forEach((house, i) => {
    for (const other of houses.slice(i + 1)) assert.ok(distance(house, other) > corner);
    for (const jetty of jetties) {
      assert.ok(!houseFootprint(house).some(p => inJetty(jetty, p)) && !jettyFootprint(jetty).some(p => inHouse(house, p)));
    }
    assert.ok(isBuilt(house.x, house.z));
  });
  for (const jetty of jetties) assert.ok(isBuilt(jetty.x, jetty.z));
});

test('a boat driven hard at every jetty comes alongside without passing through it', () => {
  // The drawn hull: bow, shoulders, beam and stern, as metres forward and to starboard.
  const outline = [[3.27, 0], [1.6, 0.9], [1.6, -0.9], [0, 1.1], [0, -1.1], [-2.4, 0.9], [-2.4, -0.9]];
  let reached = 0;
  for (const jetty of jetties) {
    for (const approach of [-0.9, -0.4, 0, 0.4, 0.9]) {
      const heading = -jetty.heading + approach, from = 14;
      let boat = createBoatState({ x: jetty.x - Math.sin(heading) * from, z: jetty.z + Math.cos(heading) * from, heading, speed: 10 });
      if (world.clearance(boat.x, boat.z) < 4) continue;
      let nearest = Infinity;
      for (let i = 0; i < 600; i++) {
        boat = sailBoat(boat, controlsFromTilt({ pitch: 35, roll: 0 }), 1 / 60, world);
        nearest = Math.min(nearest, distance(boat, jetty));
        const sin = Math.sin(boat.heading), cos = Math.cos(boat.heading);
        for (const [ahead, side] of outline) {
          const point = { x: boat.x + sin * ahead + cos * side, z: boat.z - cos * ahead + sin * side };
          assert.ok(!jetties.some(j => inJetty(j, point)), `hull inside a jetty at ${point.x}, ${point.z}`);
        }
      }
      if (nearest < 6) reached++;
    }
  }
  assert.ok(reached > jetties.length, 'the runs have to reach the jetties');
});
