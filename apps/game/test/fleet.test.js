import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { createBoatState, isAfloat, keelOf, sailBoat, stepBoat } from '../src/boat.js';
import { BLUE_DOCKS, BOATS, farFromStart, fastestWithin, topOf } from '../src/boats.js';
import { createFleet } from '../src/fleet.js';
import { planRoute } from '../src/navigation.js';
import { VISIT_RANGE } from '../src/play-rules.js';
import { planTowns } from '../src/towns.js';
import { createWorld, decodeMap } from '../src/world.js';

const data = file => readFile(new URL(`../public/data/${file}`, import.meta.url));
const world = createWorld(JSON.parse(await data('creeks.json')), await decodeMap(new Uint8Array(await data('creeks.png'))));
const towns = planTowns(world), { moorings, landings } = towns;
const FULL = { throttle: 1, steer: 0 }, REST = { throttle: 0, steer: 0 };
const distance = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const pose = ({ kind, x, z, heading }) => ({ kind, x, z, heading });

/** Repeatable, like Math.random. */
const dice = seed => () => (seed = seed * 48271 % 2147483647) / 2147483647;

/** Metres between the hulls of two boats, measured along both keels. */
function gap(a, b) {
  const points = boat => { const [bow, stern] = keelOf(boat); return Array.from({ length: 22 }, (_, i) => ({ x: bow.x + (stern.x - bow.x) * i / 21, z: bow.z + (stern.z - bow.z) * i / 21 })); };
  return Math.min(...points(a).flatMap(p => points(b).map(q => distance(p, q)))) - 2.2;
}

/** Beside a docked boat, on the side of the water. */
function alongside(boat, away = 1) {
  const out = 2.2 + away, side = -boat.dock.side;
  return createBoatState({ kind: 'white', heading: boat.heading, x: boat.x + Math.cos(boat.heading) * side * out, z: boat.z + Math.sin(boat.heading) * side * out });
}

test('each boat reaches its own top speed, only the blue one 18 m/s, and all turn as tightly', () => {
  const radius = [];
  for (const [kind, top] of Object.entries({ white: 13, red: 15, green: 16.5, blue: 18 })) {
    let boat = createBoatState({ kind });
    for (let i = 0; i < 600; i++) boat = stepBoat(boat, FULL, 1 / 60);
    assert.ok(Math.abs(boat.speed - top) < 0.01, kind);
    assert.equal(boat.kind, kind);
    const { heading } = stepBoat(boat, { throttle: 1, steer: 1 }, 1 / 60);
    radius.push(boat.speed / 60 / (heading - boat.heading));
  }
  assert.ok(Math.max(...radius) - Math.min(...radius) < 0.01);
  assert.equal(topOf(createBoatState()), 13);
});

test('two blue boats lie at far docks, others each time, and the rest is the same for everybody', () => {
  const seen = new Set(), before = createFleet(world, towns, dice(1)).boats;
  for (let seed = 1; seed < 200; seed++) {
    const { boats } = createFleet(world, towns, dice(seed * 7919)), blues = boats.filter(({ kind }) => kind === 'blue');
    assert.equal(blues.length, 2);
    seen.add(blues.map(blue => moorings[boats.indexOf(blue)].place.name).sort().join());
    boats.forEach((boat, i) => assert.ok(boat.kind === before[i].kind || [boat.kind, before[i].kind].includes('blue')));
  }
  assert.ok(seen.size > 15, [...seen].join(' · '));
  assert.ok(![...seen].join().includes('Okrika'));
});

test('a dock has a boat only if the server can believe that somebody who was there has it', () => {
  for (const { kind, x, z } of createFleet(world, towns).boats) {
    const { place } = moorings.find(m => m.x === x && m.z === z), far = farFromStart(place, world.start);
    assert.ok(BOATS[kind].beyond <= far && BOATS[kind].top <= fastestWithin(far), place.name);
    // Beside the dock the boat is close enough to the place to have been there.
    assert.ok(kind === 'red' || kind === 'white' || Math.hypot(x - place.water.x, z - place.water.z) < 60);
  }
  const kinds = createFleet(world, towns).boats.map(({ kind }) => kind);
  for (const kind of ['white', 'red', 'green']) assert.ok(kinds.filter(k => k === kind).length >= 5, kind);
});

test('the offer comes when the boat is close and nearly stopped, does not flicker, and goes when it leaves', () => {
  const fleet = createFleet(world, towns), docked = fleet.boats[0];
  assert.equal(fleet.offer({ ...alongside(docked), speed: 2 }), null);
  assert.equal(fleet.offer(alongside(docked, 4.5)), null);
  assert.equal(fleet.offer({ ...alongside(docked), speed: 1 }), docked);
  assert.equal(fleet.offer({ ...alongside(docked), speed: -2 }), docked);
  assert.equal(fleet.offer(alongside(docked, 4.5)), docked);
  assert.equal(fleet.offer({ ...alongside(docked), speed: 3 }), null);
  assert.equal(fleet.offer({ ...alongside(docked), speed: 2 }), null);
  assert.equal(fleet.offer(createBoatState(world.start)), null);
});

test('stepping into another boat leaves the first where it is, and it can be taken back', () => {
  const fleet = createFleet(world, towns), docked = fleet.boats[1], count = fleet.boats.length, mine = alongside(docked);
  const next = fleet.swap(mine, docked);
  assert.deepEqual(next, { ...pose(docked), speed: 0 });
  assert.equal(fleet.boats.length, count);
  assert.ok(!fleet.boats.includes(docked));
  const left = fleet.offer(next);
  assert.deepEqual(left, pose(mine));
  assert.deepEqual(pose(fleet.swap(next, left)), pose(mine));
  assert.ok(fleet.boats.some(boat => boat.kind === docked.kind && boat.x === docked.x && boat.z === docked.z));
});

test('from every dock the new boat sails off under its own power, past the one that was left', () => {
  for (const [i] of moorings.entries()) {
    for (const from of ['beside', 'nosed in']) {
      const fleet = createFleet(world, towns, dice(5)), docked = fleet.boats[i], { name } = moorings[i].place;
      let mine = alongside(docked, 0.3);
      if (from === 'nosed in') {
        const turned = docked.heading + docked.dock.side * Math.PI / 2; // towards the jetty
        mine = createBoatState({ kind: 'white', heading: turned, x: docked.x - Math.sin(turned) * 7, z: docked.z + Math.cos(turned) * 7 });
        for (let step = 0; step < 240; step++) mine = sailBoat(mine, { throttle: 0.3, steer: 0 }, 1 / 60, fleet.around(mine));
        mine = { ...mine, speed: 0 };
      }
      if (!isAfloat(mine, world)) continue; // no water there
      assert.equal(fleet.offer(mine), docked, `${name}, ${from}`);
      let boat = fleet.swap(mine, docked), farthest = 0;
      const start = boat;
      for (let step = 0; step < 600; step++) {
        boat = sailBoat(boat, FULL, 1 / 60, fleet.around(boat));
        farthest = Math.max(farthest, distance(boat, start));
        assert.ok(isAfloat(boat, world), name);
      }
      assert.ok(farthest > 15, `${name}, ${from}: ${farthest.toFixed(1)} m`);
    }
  }
});

test('boats do not pass through each other or a landing, also not at 18 m/s', () => {
  const fleet = createFleet(world, towns);
  let met = 0;
  for (const other of fleet.boats) {
    for (const approach of [-0.8, 0, 0.8]) {
      const heading = other.heading + other.dock.side * Math.PI / 2 + approach;
      let boat = createBoatState({ kind: 'blue', heading, speed: 18, x: other.x - Math.sin(heading) * 10, z: other.z + Math.cos(heading) * 10 });
      if (!isAfloat(boat, world)) continue;
      for (let step = 0; step < 240; step++) {
        const next = sailBoat(boat, FULL, 1 / 20, fleet.around(boat));
        assert.ok(gap(next, other) > -0.35, `${gap(next, other).toFixed(2)} m between hulls`);
        if (gap(next, other) < 0.5) met++;
        boat = next;
      }
    }
  }
  assert.ok(met > 100);

  const [landing] = landings, heading = -landing.heading + Math.PI; // from behind, where no boat lies
  let boat = createBoatState({ kind: 'blue', heading, speed: 18, x: landing.x - Math.sin(heading) * 25, z: landing.z + Math.cos(heading) * 25 });
  for (let step = 0; step < 300; step++) {
    boat = sailBoat(boat, FULL, 1 / 60, fleet.around(boat));
    assert.ok(distance(boat, landing) > 1.5);
  }
});

test('a boat that lies against another can always leave it', () => {
  const fleet = createFleet(world, towns), docked = fleet.boats[0];
  for (let turned = 0; turned < 6.28; turned += 0.4) {
    let boat = { ...alongside(docked, -0.8), heading: turned };
    if (!isAfloat(boat, world)) continue;
    const start = boat;
    let farthest = 0;
    for (const throttle of [1, -1]) for (let step = 0; step < 240; step++) {
      boat = sailBoat(boat, { throttle, steer: 0.3 }, 1 / 60, fleet.around(boat));
      farthest = Math.max(farthest, distance(boat, start));
    }
    assert.ok(farthest > 4, `${turned.toFixed(1)}: ${farthest.toFixed(1)} m`);
  }
});

test('a reset finds the start free, or room beside a boat that was left there', () => {
  const start = { ...world.start, heading: world.start.heading * Math.PI / 180 }, fleet = createFleet(world, towns), docked = fleet.boats[0];
  assert.deepEqual(fleet.freeStart(start), start);
  const next = fleet.swap(createBoatState({ ...start, kind: 'white' }), docked), at = fleet.freeStart(start);
  assert.equal(next.kind, docked.kind);
  assert.ok(gap(at, start) > 0 && distance(at, start) < 12 && isAfloat(at, world));
});

test('a blue boat can be steered to every place without touching a bank or a docked boat', () => {
  const start = { ...world.start, heading: world.start.heading * Math.PI / 180 };
  for (const place of world.places.filter(({ water }) => water && farFromStart({ water }, world.start) > 60)) {
    const fleet = createFleet(world, towns), route = planRoute(world, place.water);
    let boat = createBoatState({ ...start, kind: 'blue' }), touches = 0;
    for (let step = 0; step < 60 * 420 && route.distance(boat.x, boat.z) > 20; step++) {
      const aim = route.aim(boat.x, boat.z), off = Math.atan2(aim.x - boat.x, boat.z - aim.z) - boat.heading, turn = Math.atan2(Math.sin(off), Math.cos(off));
      boat = sailBoat(boat, { throttle: Math.abs(turn) > 0.5 ? 0.35 : 1, steer: Math.max(-1, Math.min(1, turn * 3)) }, 1 / 60, fleet.around(boat));
      if (boat.touched) touches++;
    }
    assert.ok(route.distance(boat.x, boat.z) <= 20, `never reached ${place.name}`);
    assert.equal(touches, 0, place.name);
  }
});

test('the engine off at rest stays at rest, so a boat that is left does not wander', () => {
  const fleet = createFleet(world, towns);
  let boat = alongside(fleet.boats[0], 0.2);
  const start = pose(boat);
  for (let step = 0; step < 600; step++) boat = sailBoat(boat, REST, 1 / 60, fleet.around(boat));
  assert.deepEqual(pose(boat), start);
});

test('the server knows every dock where a blue boat can lie, and that whoever steps into it there has been to its place', () => {
  const docks = moorings.filter(({ place, isTown }) => !isTown && farFromStart(place, world.start) >= BOATS.blue.beyond);
  assert.deepEqual(BLUE_DOCKS, docks.map(({ place, x, z }) => ({ place: place.name, x: Math.round(x * 10) / 10, z: Math.round(z * 10) / 10 })));
  for (const [i, mooring] of docks.entries()) {
    // Offered from within 4 m between the hulls, a boat alongside or end to end is within 12 m of the other.
    assert.ok(distance(mooring, mooring.place.water) + 12 <= VISIT_RANGE, BLUE_DOCKS[i].place);
  }
});
