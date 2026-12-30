import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { createBoatState, MAX_FORWARD, sailBoat } from '../src/boat.js';
import { createLogbook } from '../src/logbook.js';
import { ARRIVAL_RANGE } from '../src/navigation.js';
import { cleanName } from '../src/player-name.js';
import { createPlayer } from '../src/player.js';
import { createPlayLog } from '../src/play-log.js';
import { createPlayReports } from '../src/play-reports.js';
import { NOTICE_VERSION } from '../src/privacy-notice.js';
import { isPossible } from '../server/players.js';

const WORLD = { start: { x: 0, z: 0 }, places: [
  { name: 'Start', water: { x: 0, z: 0 } }, { name: 'Near', water: { x: 200, z: 0 } }, { name: 'Far', water: { x: 1000, z: 0 } }, { name: 'Inland', water: null },
] };
const NOTHING = { seconds: 0, metres: 0, visits: [], from: null };

/** A boat that sails straight from place to place, 10 m/s in steps of a second. */
function createTrip(log) {
  let boat = { x: 0, z: 0, speed: 0 };
  log.placeAt(boat);
  return {
    to(x) {
      while (boat.x !== x) {
        const next = { x: boat.x + Math.max(-10, Math.min(10, x - boat.x)), z: 0, speed: 10 };
        log.sail(boat, next, 1);
        boat = next;
      }
    },
    rest(seconds) { for (let s = 0; s < seconds; s++) log.sail(boat, boat = { ...boat, speed: 0 }, 1); },
    reset() { log.placeAt(boat = { x: 0, z: 0, speed: 0 }); },
  };
}

test('any name goes, in any script, as long as something can be read', () => {
  for (const name of ['Boma', 'Ọ̀ṣun Bóma', 'Ẹ̀bẹ̀', '王', '🚤', 'Player-1', '👩‍🚀', 'محمد']) assert.equal(cleanName(name), name.normalize('NFC'));
  assert.equal(cleanName('  Big \n  Boma\u0000 '), 'Big Boma');
  assert.equal(cleanName('\u202Eamob'), 'amob');
  assert.equal([...cleanName('🚤'.repeat(99))].length, 24);
  for (const name of ['', '   ', '\u200D', '\u200B', null, 5, {}]) assert.equal(cleanName(name), null);
});

test('time, distance, places and trips are counted', () => {
  const log = createPlayLog(WORLD), trip = createTrip(log);
  log.headFor(980);
  trip.to(1000);
  log.arriveAt('Far');
  assert.deepEqual(log.totals(), { seconds: 100, metres: 1000, visits: [{ place: 'Near', isTrip: false }, { place: 'Far', isTrip: false }, { place: 'Far', isTrip: true }] });
  assert.ok(isPossible(log.totals(), { before: NOTHING, elapsed: 101, world: WORLD }));
});

test('the place at the start counts only after coming back, and neither a reset nor a place next door is a trip', () => {
  const log = createPlayLog(WORLD), trip = createTrip(log);
  log.headFor(0);
  log.arriveAt('Start');
  trip.to(100);
  trip.reset();
  assert.deepEqual(log.totals().visits, []);
  trip.to(100);
  trip.to(0);
  assert.deepEqual(log.totals().visits, [{ place: 'Start', isTrip: false }]);
});

test('a boat left alone stops the clock after a minute, and a long frame counts as a second', () => {
  const log = createPlayLog(WORLD), trip = createTrip(log);
  trip.rest(600);
  assert.equal(log.totals().seconds, 59);
  log.sail({ x: 0, z: 0 }, { x: 0, z: 0, speed: 5 }, 3600);
  assert.equal(log.totals().seconds, 60);
});

test('a new session goes on where the last one ended, and its log is still possible', () => {
  const log = createPlayLog(WORLD), trip = createTrip(log);
  trip.to(900);
  log.clear();
  log.headFor(100);
  trip.to(1000);
  log.arriveAt('Far');
  assert.deepEqual(log.totals().visits, []); // from Near to Far in 100 m: the server could not believe it
  trip.to(200);
  const totals = log.totals();
  assert.deepEqual(totals.visits, [{ place: 'Near', isTrip: false }]);
  assert.ok(isPossible(totals, { before: { ...NOTHING, from: 'Near' }, elapsed: 90, world: WORLD }));
});

test('the real boat is believed between the real places, even as the crow flies', async () => {
  const map = JSON.parse(await readFile(new URL('../public/data/creeks.json', import.meta.url), 'utf8'));
  // Open water everywhere, for the shortest way there is and the hardest to believe.
  const open = { ...map, clearance: () => 30, awayFromBank: () => null };
  const log = createPlayLog(open), dt = 1 / 60;
  let boat = createBoatState({ x: map.start.x, z: map.start.z, heading: 0 }), elapsed = 0;
  log.placeAt(boat);
  for (const name of ['Okrika', 'Ogoloma', 'Port Harcourt', 'Isaka', 'Isaka']) {
    const goal = map.places.find(place => place.name === name).water, away = () => Math.hypot(goal.x - boat.x, goal.z - boat.z);
    log.headFor(away());
    while (away() > ARRIVAL_RANGE) {
      boat = { ...boat, heading: Math.atan2(goal.x - boat.x, -(goal.z - boat.z)) };
      const next = sailBoat(boat, { throttle: 1, steer: 0 }, dt, open);
      log.sail(boat, next, dt);
      boat = next;
      elapsed += dt;
    }
    log.arriveAt(name);
    assert.ok(isPossible(log.totals(), { before: NOTHING, elapsed }), name);
  }
  assert.equal(log.totals().visits.filter(({ isTrip }) => isTrip).length, 4); // to where the boat already is, is no trip
  assert.ok(log.totals().metres <= MAX_FORWARD * elapsed);
});

/** Reports with a clock and a server that the test controls. */
function setUp() {
  const log = createPlayLog(WORLD), trip = createTrip(log), sent = [];
  let clock = 0, timer = null, sessions = 0;
  const server = { answer: path => (path.endsWith('start') ? { session: `s${++sessions}` } : { ok: true }) };
  const reports = createPlayReports({
    log, now: () => clock,
    setTimeout: (call, ms) => (timer = { call, at: clock + ms }), clearTimeout: () => { timer = null; },
    ask: async (path, body) => { sent.push([path.split('/').at(-1), body]); return server.answer(path); },
  });
  const pass = async ms => {
    const until = clock + ms;
    while (timer && timer.at <= until) {
      const due = timer;
      timer = null;
      clock = due.at;
      due.call();
      for (let i = 0; i < 20; i++) await null;
    }
    clock = until;
  };
  return { log, trip, sent, server, reports, pass, isQuiet: () => !timer };
}
const refuse = status => () => { throw Object.assign(new Error('no'), { status }); };
const MINUTE = 60_000, BOMA = { name: 'Boma', agreesTo: NOTICE_VERSION };

test('a session starts with the game and reports its totals each minute, if there is something new', async () => {
  const { trip, sent, reports, pass } = setUp();
  await reports.start(BOMA);
  trip.to(100);
  await pass(3 * MINUTE);
  trip.to(150);
  await reports.flush();
  assert.deepEqual(sent, [
    ['start', BOMA], ['report', { session: 's1', seconds: 10, metres: 100, visits: [] }], ['report', { session: 's1', seconds: 15, metres: 150, visits: [] }],
  ]);
});

test('what gets lost on the way is in the next report', async () => {
  const { trip, sent, server, reports, pass } = setUp();
  await reports.start(BOMA);
  trip.to(100);
  const { answer } = server;
  server.answer = refuse(undefined);
  await pass(2 * MINUTE);
  server.answer = answer;
  trip.to(200);
  await pass(MINUTE);
  assert.equal(sent.at(-1)[1].metres, 200);
  assert.equal(sent.at(-1)[1].session, 's1');
});

test('without a server the game goes on, tries again less and less often, and counts from the answer', async () => {
  const { trip, sent, server, reports, pass } = setUp(), { answer } = server;
  server.answer = refuse(503);
  await reports.start(BOMA);
  trip.to(100);
  await pass(10 * MINUTE);
  assert.equal(sent.length, 6); // at 0, 15, 45, 105, 225 and 465 s, then every 4 minutes
  server.answer = answer;
  await pass(4 * MINUTE);
  trip.to(150);
  await pass(MINUTE);
  assert.deepEqual(sent.at(-1), ['report', { session: 's1', seconds: 5, metres: 50, visits: [] }]);
});

test('a server that knows nothing of players is asked once', async () => {
  for (const answer of [refuse(404), refuse(400), refuse(403)]) {
    const { sent, server, reports, isQuiet } = setUp();
    server.answer = answer;
    await reports.start(BOMA);
    assert.deepEqual([sent.length, isQuiet()], [1, true]);
  }
});

test('a session that is over, or a break of half an hour, begins a new one', async () => {
  const { trip, sent, server, reports, pass } = setUp(), { answer } = server;
  await reports.start(BOMA);
  trip.to(50);
  server.answer = path => (path.endsWith('report') ? refuse(409)() : answer(path));
  await pass(MINUTE);
  assert.deepEqual(sent.map(([what]) => what), ['start', 'report', 'start']);
  server.answer = answer;
  await pass(40 * MINUTE);
  assert.equal(sent.length, 3);
  trip.to(100);
  await pass(MINUTE);
  trip.to(150);
  await pass(MINUTE);
  assert.deepEqual(sent.slice(3).map(([what, { session, metres }]) => [what, session, metres]), [['start', undefined, undefined], ['report', 's3', 50]]);
});

test('when a new week begins the game goes on in a new session', async () => {
  const { trip, sent, server, reports, pass } = setUp(), { answer } = server;
  await reports.start(BOMA);
  trip.to(50);
  server.answer = path => (path.endsWith('report') ? { ok: true, isOver: true } : answer(path));
  await pass(MINUTE);
  server.answer = answer;
  trip.to(100);
  await pass(MINUTE);
  assert.deepEqual(sent.map(([what, { session, metres }]) => [what, session, metres]), [
    ['start', undefined, undefined], ['report', 's1', 50], ['start', undefined, undefined], ['report', 's2', 50],
  ]);
});

test('after signing out nothing is sent, also when an answer was still on its way', async () => {
  const { trip, sent, reports, pass, isQuiet } = setUp();
  const starting = reports.start(BOMA);
  reports.stop();
  await starting;
  trip.to(100);
  await reports.flush();
  await pass(5 * MINUTE);
  assert.deepEqual([sent.length, isQuiet()], [1, true]);
});

const createStorage = (items = {}) => ({ items, getItem: key => items[key] ?? null, setItem: (key, value) => { items[key] = value; }, removeItem: key => { delete items[key]; } });

test('a guest is asked for a name once, and again when the notice changes', () => {
  const storage = createStorage(), player = createPlayer(storage);
  assert.equal(player.question(), 'name');
  assert.equal(player.introduction() ?? null, null);
  assert.equal(player.answer({ name: '  ', agrees: true }), 'name');
  assert.equal(player.answer({ name: ' Boma ', agrees: true }), null);
  assert.deepEqual([player.question(), player.guestName(), player.introduction()], [null, 'Boma', BOMA]);
  assert.deepEqual(createPlayer(storage).introduction(), BOMA); // after a reload

  const [key] = Object.keys(storage.items);
  storage.items[key] = JSON.stringify({ name: 'Boma', notice: '2020-01-01' });
  assert.deepEqual([createPlayer(storage).question(), createPlayer(storage).guestName()], ['name', 'Boma']);
});

test('nobody plays without ticking the box, and changing the name later does not ask for it again', () => {
  const storage = createStorage(), player = createPlayer(storage);
  for (const agrees of [false, undefined]) assert.equal(player.answer({ name: 'Boma', agrees }), 'agreement');
  assert.deepEqual([player.question(), player.guestName(), player.introduction(), storage.items], ['name', null, null, {}]);
  player.answer({ name: 'Boma', agrees: true });
  assert.equal(player.answer({ name: 'Captain Boma', agrees: false }), null);
  assert.equal(player.introduction().name, 'Captain Boma');
  player.forget();
  assert.equal(player.answer({ name: 'Ibim', agrees: false }), 'agreement');
});

test('guests from before the box have to tick it, also those who had chosen to play without saving', () => {
  for (const saves of [true, false]) {
    const player = createPlayer(createStorage({ 'aruebo.player': JSON.stringify({ name: 'Boma', notice: '2026-12-29T12:00', saves }) }));
    assert.deepEqual([player.question(), player.guestName(), player.introduction()], ['name', 'Boma', null]);
    assert.equal(player.answer({ name: 'Boma', agrees: false }), 'agreement');
    assert.equal(player.answer({ name: 'Boma', agrees: true }), null);
    assert.deepEqual([player.question(), player.introduction()], [null, BOMA]);
  }
});

test('storage that is blocked or damaged only means that the name is asked for again', () => {
  const blocked = { getItem() { throw new Error('no'); }, setItem() { throw new Error('no'); }, removeItem() { throw new Error('no'); } };
  for (const storage of [undefined, blocked, createStorage({ 'aruebo.player': '{' }), createStorage({ 'aruebo.player': 'null' })]) {
    const player = createPlayer(storage);
    assert.equal(player.question(), 'name');
    player.answer({ name: 'Boma', agrees: true });
    assert.deepEqual(player.introduction(), BOMA);
  }
});

test('somebody who is signed in needs no username, but has to agree when the notice changed', () => {
  const storage = createStorage(), player = createPlayer(storage);
  player.answer({ name: 'Boma', agrees: true });
  player.setUser({ name: 'Ada', provider: 'google' });
  assert.deepEqual([player.question(), player.guestName(), player.introduction()], [null, null, { name: null, agreesTo: NOTICE_VERSION }]);
  assert.deepEqual([player.isSignedIn(), player.formerName()], [true, 'Boma']); // to suggest it for the leaderboard
  player.setUser(null); // signed out: whoever comes next has their own name
  assert.deepEqual([player.isSignedIn(), player.formerName()], [false, null]);
  assert.equal(player.question(), 'name');

  player.setUser({ name: 'Ada', provider: 'google', mustAgree: true });
  assert.deepEqual([player.question(), player.introduction()], ['notice', null]);
  assert.equal(player.answer({ agrees: false }), 'agreement');
  assert.deepEqual([player.question(), player.introduction()], ['notice', null]);
  assert.equal(player.answer({ agrees: true }), null);
  assert.deepEqual([player.question(), player.introduction()], [null, { name: null, agreesTo: NOTICE_VERSION }]);
});

test('arriving tells how long the trip took and how far it went, from where the destination was picked', () => {
  const log = createPlayLog(WORLD), trip = createTrip(log);
  trip.to(100);
  log.headFor(900);
  trip.to(500);
  trip.rest(120);
  log.clear(); // a session of the server begins, the trip goes on
  trip.to(1000);
  assert.deepEqual(log.arriveAt('Far'), { seconds: 210, metres: 900 });
  assert.equal(log.arriveAt('Far'), null);
  log.headFor(10);
  assert.equal(log.arriveAt('Far'), null); // it was there already
});

test('the logbook takes in what the server knows and keeps what only this browser knows', () => {
  const storage = createStorage(), names = ['Near', 'Far', 'Start'], logbook = createLogbook(storage, names);
  logbook.add('Far');
  logbook.addAll(['Near', 'Far', 'Atlantis']);
  assert.deepEqual([logbook.names(), logbook.add('Near'), createLogbook(storage, names).count()], [['Far', 'Near'], false, 2]);
});

test('the logbook knows new places from old ones, after a reload too, until it is cleared', () => {
  const storage = createStorage(), names = ['Near', 'Far'], logbook = createLogbook(storage, names);
  assert.deepEqual([logbook.add('Far'), logbook.add('Far'), logbook.count()], [true, false, 1]);
  const next = createLogbook(storage, names);
  assert.deepEqual([next.add('Far'), next.add('Near'), next.count()], [false, true, 2]);
  assert.equal(createLogbook(storage, ['Near']).count(), 1); // a place that is no longer on the map
  next.clear();
  assert.equal(createLogbook(storage, names).count(), 0);
  for (const kept of ['{', '7', '{}', 'null']) {
    const damaged = createLogbook(createStorage({ 'aruebo.places': kept }), names);
    assert.deepEqual([damaged.count(), damaged.add('Near')], [0, true]);
  }
  assert.equal(createLogbook(undefined, names).add('Near'), true);
});
