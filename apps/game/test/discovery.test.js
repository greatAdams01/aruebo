import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { createPlayLog } from '../src/play-log.js';
import { DOCK_RANGE } from '../src/play-rules.js';
import { planTowns } from '../src/towns.js';
import { createWorld, decodeMap } from '../src/world.js';
import { MINUTE, rowsOf, setUp, visit } from './stand-ins.js';

const data = new URL('../public/data/', import.meta.url);
const map = JSON.parse(await readFile(new URL('creeks.json', data)));
const real = createWorld(map, await decodeMap(new Uint8Array(await readFile(new URL('creeks.png', data)))));

const WORLD = { start: { x: 0, z: 0 }, places: [{ name: 'Start', water: { x: 0, z: 0 } }, { name: 'Near', water: { x: 200, z: 0 } }] };
const DOCKS = [{ x: 200, z: 35, place: { name: 'Near' } }];

/** A log with the boat put at a spot, and a way to sail it straight to others at 5 m/s. */
function createSail({ x = 0, z = 0 } = {}) {
  const heard = [], log = createPlayLog(WORLD, { docks: DOCKS, onArrive: name => heard.push(name) });
  let boat = { x, z, speed: 0 }, news = 0;
  log.placeAt(boat);
  return {
    log, heard,
    news: () => news,
    to(x, z = 0) {
      while (boat.x !== x || boat.z !== z) {
        const step = (from, to) => from + Math.max(-5, Math.min(5, to - from));
        const next = { x: step(boat.x, x), z: step(boat.z, z), speed: 5 };
        news += log.sail(boat, next, 1);
        boat = next;
      }
    },
  };
}

test('arriving at a place discovers it without picking it, and passing by does not', () => {
  const sail = createSail();
  sail.to(100, -25);
  sail.to(200, -25); // within the range of a visit, but not of an arrival
  assert.deepEqual(sail.log.arrivals(), []);
  assert.deepEqual(sail.log.totals().visits, [{ place: 'Near', isTrip: false }]);
  const before = sail.news();
  sail.to(200);
  assert.deepEqual(sail.log.arrivals(), ['Near']);
  assert.deepEqual(sail.heard, ['Near']);
  assert.equal(sail.news(), before + 1); // so it is reported at once
  assert.deepEqual(sail.log.totals().visits, [{ place: 'Near', isTrip: false }]);
});

test('reaching the dock of a place counts, also where it is farther off than a visit', () => {
  const sail = createSail();
  sail.to(100, 50);
  sail.to(200, 35 + DOCK_RANGE);
  assert.deepEqual(sail.log.arrivals(), ['Near']);
  assert.deepEqual(sail.log.totals().visits, [{ place: 'Near', isTrip: false }]);
});

test('where the boat is put counts only after it has left', () => {
  const sail = createSail();
  sail.to(30);
  sail.to(0);
  assert.deepEqual(sail.log.arrivals(), []);
  sail.to(70);
  sail.to(0);
  assert.deepEqual(sail.log.arrivals(), ['Start']);
});

test('a new session hears of a place again when the boat comes back to it', () => {
  const sail = createSail();
  sail.to(200);
  sail.log.clear();
  assert.deepEqual(sail.log.arrivals(), []);
  sail.to(150);
  sail.to(200);
  assert.deepEqual(sail.log.arrivals(), ['Near']);
});

test('every waterside place has a dock that discovers it', () => {
  const { moorings } = planTowns(real);
  for (const place of real.places.filter(p => p.water)) {
    const own = moorings.filter(dock => dock.place.name === place.name);
    assert.ok(own.length || moorings.some(dock => Math.hypot(dock.x - place.water.x, dock.z - place.water.z) <= 30), place.name);
    for (const dock of own) {
      const heard = [], log = createPlayLog(real, { docks: moorings, onArrive: name => heard.push(name) });
      log.placeAt({ x: dock.x + 500, z: dock.z });
      log.sail(dock, { ...dock, speed: 0 }, 1);
      assert.ok(heard.includes(place.name), place.name);
    }
  }
});

const NEAR_PLACES = map.places.filter(p => p.water).map(p => ({ ...p, away: Math.hypot(p.water.x - map.start.x, p.water.z - map.start.z) }))
  .sort((a, b) => a.away - b.away).slice(0, 10).map(p => p.name);

const report = async (player, session, seconds, metres, visits, arrivals) => (await player.send('POST', '/api/play/report', { session, seconds, metres, visits, arrivals })).status;
const profile = async player => (await player.send('GET', '/api/play/profile')).json();

test('places arrived at are on the profile, count for Creek Explorer and stay with a guest who signs up', async t => {
  const { client, later, open } = await setUp(t);
  const player = open();
  const { session } = await player.start();
  later(30 * MINUTE);
  const visits = NEAR_PLACES.map(place => visit(place));
  assert.equal(await report(player, session, 1500, 15_000, visits, NEAR_PLACES.slice(0, 9)), 200);
  let { places, achievements } = await profile(player);
  assert.deepEqual(new Set(places), new Set(NEAR_PLACES.slice(0, 9)));
  assert.ok(!achievements.includes('creek-explorer'));
  assert.equal(await report(player, session, 1501, 15_000, visits, NEAR_PLACES), 200);
  assert.ok((await profile(player)).achievements.includes('creek-explorer'));
  assert.equal((await rowsOf(client, 'arrival')).length, 10);

  await player.signIn('google');
  await player.start();
  ({ places, achievements } = await profile(player));
  assert.equal(places.length, 10);
  assert.ok(achievements.includes('creek-explorer'));
  const board = await (await player.send('GET', '/api/play/leaderboard')).json();
  assert.equal(board.you.places, 0); // the leaderboard still counts trips only
});

test('the server believes in an arrival only at a place among the visits', async t => {
  const { later, open } = await setUp(t);
  const player = open();
  const { session } = await player.start();
  later(10 * MINUTE);
  const [first, second] = NEAR_PLACES;
  for (const arrivals of [[second], ['Atlantis'], 'all', [null]]) assert.equal(await report(player, session, 500, 5000, [visit(first)], arrivals), 409, JSON.stringify(arrivals));
  assert.deepEqual((await profile(player)).places, []);
  assert.equal(await report(player, session, 500, 5000, [visit(first)]), 200); // an older game sends none
  assert.deepEqual((await profile(player)).places, []); // and passing by is no arrival
});
