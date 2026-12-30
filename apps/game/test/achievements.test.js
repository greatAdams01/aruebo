import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { migrate, MIGRATIONS } from '../server/migrations.js';
import { isPossible } from '../server/players.js';
import { FAR_DRIFT } from '../src/achievements.js';
import { createBoatState, sailBoat } from '../src/boat.js';
import { BLUE_DOCKS } from '../src/boats.js';
import { createPlayLog } from '../src/play-log.js';
import { createPlayReports } from '../src/play-reports.js';
import { createDatabase, MINUTE, rowsOf, setUp as setUpServer, visit } from './stand-ins.js';

const NOTHING = { seconds: 0, metres: 0, visits: [], from: null };
const trip = place => [visit(place), visit(place, true)];
const map = JSON.parse(await readFile(new URL('../public/data/creeks.json', import.meta.url), 'utf8'));
const PLACES = map.places.filter(({ water }) => water).map(({ name }) => name);

/** Open water to the east, and a bank along x = 0. */
const WATER = {
  start: { x: 100, z: 0 }, places: [{ name: 'Start', water: { x: 100, z: 0 } }, { name: 'North', water: { x: 100, z: -300 } }],
  clearance: x => x, awayFromBank: () => ({ x: 1, z: 0 }),
};
const FULL = { throttle: 1, steer: 0 }, OFF = { throttle: 0, steer: 0 };

/** The real boat, and a log that is told what main.js tells it. */
function launch(heading = 0, dt = 1 / 60) {
  const log = createPlayLog(WATER);
  let boat = createBoatState({ ...WATER.start, heading }), news = 0;
  log.placeAt(boat);
  return {
    log,
    news: () => news,
    sail(controls, seconds) {
      for (let i = 0; i < seconds / dt; i++) {
        const next = sailBoat(boat, controls, dt, WATER);
        if (log.sail(boat, next, dt, controls.throttle === 0)) news++;
        boat = next;
      }
      return boat;
    },
  };
}

test('a boat at full speed drifts far enough with room to spare, also with few frames or a slow hand, and one at half speed does not', () => {
  for (const dt of [1 / 120, 1 / 60, 1 / 20]) {
    const { log, sail, news } = launch(0, dt);
    sail(FULL, 5);
    assert.deepEqual([log.feats(), news()], [[], 0]);
    sail(OFF, 5);
    assert.deepEqual([log.feats(), news()], [['longest-drift'], 1]);
  }
  const slow = launch(); // levels the phone in 0.7 s
  slow.sail(FULL, 5);
  for (let i = 0; i < 32; i++) slow.sail({ throttle: 1 - i / 32, steer: 0 }, 1 / 60);
  slow.sail(OFF, 5);
  assert.deepEqual(slow.log.feats(), ['longest-drift']);

  const half = launch();
  for (let i = 0; i < 5; i++) { // one drift is not added to the next
    half.sail({ throttle: 0.5, steer: 0 }, 5);
    half.sail(OFF, 5);
  }
  assert.deepEqual(half.log.feats(), []);
});

test('a drift belongs to one session, which the server can believe', () => {
  const { log, sail } = launch();
  sail(FULL, 5);
  sail(OFF, 0.5);
  log.clear();
  sail(OFF, 5);
  assert.deepEqual(log.feats(), []);
  sail(FULL, 5);
  log.clear();
  sail(OFF, 5);
  assert.deepEqual(log.feats(), ['longest-drift']);
  assert.ok(isPossible({ ...log.totals(), feats: log.feats() }, { before: NOTHING, elapsed: 5, world: WATER }));
});

test('a trip is a clean run unless the boat met a bank on the way, and the next trip starts clean', () => {
  const { log, sail } = launch(-Math.PI / 2);
  assert.equal(sail(FULL, 3).touched, undefined);
  log.headFor(300);
  assert.equal(sail(FULL, 10).touched, true);
  sail({ throttle: -1, steer: 0 }, 5);
  log.arriveAt('North'); // the server would not believe it so soon, and it was not clean
  sail(FULL, 25);
  log.headFor(300);
  sail(FULL, 5);
  log.arriveAt('North');
  assert.deepEqual(log.feats(), []);

  const clean = launch();
  clean.log.arriveAt('North'); // no trip
  clean.log.headFor(300);
  clean.sail(FULL, 24);
  clean.log.arriveAt('North');
  assert.deepEqual(clean.log.feats(), ['clean-run']);
  assert.ok(isPossible({ ...clean.log.totals(), feats: clean.log.feats() }, { before: NOTHING, elapsed: 25, world: WATER }));
  clean.log.clear();
  assert.deepEqual(clean.log.feats(), []);
});

/** Reports to a server that the test answers for. */
function report() {
  const log = createPlayLog(WATER), sent = [], unlocked = [], timers = [];
  const server = { has: [] };
  const reports = createPlayReports({
    log, onUnlock: ids => unlocked.push(ids), setTimeout: (call, ms) => timers.push([call, ms]), clearTimeout: () => { timers.length = 0; },
    ask: async (path, body) => {
      sent.push(body);
      await server.delay;
      return { session: 's', ...(server.has && { achievements: server.has }) };
    },
  });
  let x = 100;
  log.placeAt({ x, z: 0 });
  const move = metres => log.sail({ x, z: 0 }, { x: x += metres, z: 0, speed: 10 }, 1, true);
  return { log, sent, unlocked, timers, server, reports, move };
}

test('only what the server grants during the game is celebrated, once, and not what the player had before', async () => {
  const { sent, unlocked, server, reports, move } = report();
  server.has = ['first-crossing'];
  await reports.start({});
  assert.deepEqual(unlocked, []);
  assert.equal(move(9), true);
  server.has = ['first-crossing', 'longest-drift', 'delta-voyager'];
  await reports.flush();
  move(9);
  await reports.flush();
  assert.deepEqual(unlocked, [['longest-drift', 'delta-voyager']]);
  assert.deepEqual(sent.at(-1), { session: 's', seconds: 2, metres: 18, visits: [], feats: ['longest-drift'] });
});

test('a server from before the achievements is no trouble', async () => {
  const { unlocked, server, reports, move } = report();
  server.has = undefined;
  await reports.start({});
  move(9);
  await reports.flush();
  assert.deepEqual(unlocked, []);
});

test('news that comes while a report is on its way goes out right after it', async () => {
  const { sent, timers, server, reports, move } = report();
  await reports.start({});
  move(5);
  let answer;
  server.delay = new Promise(resolve => { answer = resolve; });
  const first = reports.flush();
  move(9);
  reports.flush();
  assert.equal(sent.length, 2);
  answer();
  await first;
  assert.deepEqual(timers.map(([, ms]) => ms), [0]);
  await timers[0][0]();
  assert.deepEqual(sent.at(-1).feats, ['longest-drift']);
  assert.ok(timers.at(-1)[1] > 0);
});

async function setUp(t) {
  const server = await setUpServer(t);
  const open = origin => {
    const browser = server.open(origin);
    const answer = async (path, body) => (await browser.send(body ? 'POST' : 'GET', path, body)).json();
    return {
      ...browser,
      earned: async () => (await answer('/api/play/profile')).achievements,
      /** Plays for so many minutes and says what the server answers. */
      async sail({ minutes = 5, metres = 3000, visits = [], feats, name = 'Boma' } = {}) {
        const { session } = await browser.start(name);
        server.later(minutes * MINUTE);
        return answer('/api/play/report', { session, seconds: minutes * 60 - 5, metres, visits, feats });
      },
    };
  };
  return { ...server, open };
}

test('the server grants what its own numbers prove', async t => {
  const { client, open } = await setUp(t), browser = open();
  assert.deepEqual((await browser.start('Boma')).achievements, []);
  assert.deepEqual((await browser.sail({ visits: [visit('Yam Zone')] })).achievements, []);
  assert.deepEqual((await browser.sail({ visits: [visit('Okrika')] })).achievements, ['first-crossing']); // there, marked or not

  const others = PLACES.filter(name => name !== 'Okrika').slice(0, 10);
  await browser.sail({ minutes: 30, metres: 20_000, visits: others.map(name => visit(name)) }); // only passed
  assert.deepEqual(await browser.earned(), ['first-crossing']);
  await browser.sail({ minutes: 30, metres: 10_000, visits: others.slice(0, 9).flatMap(trip) });
  await browser.sail({ minutes: 30, metres: 9000, visits: others.slice(0, 1).flatMap(trip) }); // the same place again
  assert.deepEqual(await browser.earned(), ['first-crossing']);
  assert.deepEqual((await browser.sail({ minutes: 10, metres: 4999, visits: trip(others[9]) })).achievements, ['first-crossing', 'creek-explorer']); // 49,999 m so far
  assert.deepEqual((await browser.sail({ metres: 1 })).achievements, ['first-crossing', 'creek-explorer', 'delta-voyager']);
  assert.deepEqual((await browser.start('Boma')).achievements, ['first-crossing', 'creek-explorer', 'delta-voyager']);
  assert.deepEqual(await open().earned(), []);
  assert.equal((await rowsOf(client, 'play_session')).reduce((sum, { metres }) => sum + metres, 0), 50_000);
});

test('a drift and a clean run are believed only with the way and the trip that go with them', async t => {
  const { client, later, open } = await setUp(t), browser = open(), { session } = await browser.start();
  later(5 * MINUTE);
  const send = (metres, visits, feats) => browser.send('POST', '/api/play/report', { session, seconds: 290, metres, visits, feats });
  for (const [why, ...claim] of [
    ['farther than it sailed', FAR_DRIFT - 1, [], ['longest-drift']],
    ['no trip', 3000, [], ['clean-run']], ['only passed', 3000, [visit('Okrika')], ['clean-run']],
    ['the server counts that itself', 3000, [], ['delta-voyager']], ['made up', 3000, [], ['constructor']],
    ['nonsense', 3000, [], 'longest-drift'], ['nonsense', 3000, [], [null]], ['nonsense', 3000, [], {}], ['nonsense', 3000, [], null],
  ]) assert.equal((await send(...claim)).status, 409, why);
  assert.deepEqual((await rowsOf(client, 'play_session')).map(({ metres, drifted, cleanRun }) => [metres, drifted, cleanRun]), [[0, null, null]]);

  assert.equal((await send(3000, trip('Isaka'), ['longest-drift', 'clean-run'])).status, 200);
  assert.deepEqual(await browser.earned(), ['longest-drift', 'clean-run']);
  assert.equal((await send(3030, trip('Isaka'))).status, 200); // from a tab with an older game
  assert.deepEqual(await browser.earned(), ['longest-drift', 'clean-run']);
});

test('a guest keeps the achievements after signing up, also in an account that has its own', async t => {
  const { open } = await setUp(t), phone = open(), laptop = open();
  await phone.sail({ visits: trip('Okrika'), feats: ['clean-run'] });
  await phone.signIn('google');
  await phone.account();
  assert.deepEqual(await phone.earned(), ['first-crossing', 'clean-run']);
  await laptop.sail({ feats: ['longest-drift'] });
  await laptop.signIn('google');
  await laptop.account();
  for (const browser of [phone, laptop]) assert.deepEqual(await browser.earned(), ['first-crossing', 'longest-drift', 'clean-run']);
  assert.deepEqual((await laptop.start(null)).achievements, ['first-crossing', 'longest-drift', 'clean-run']);

  await phone.send('POST', '/api/auth/delete-user', {});
  await phone.signIn('google');
  assert.deepEqual((await phone.start(null)).achievements, []);
});

test('the new step keeps what was played before it, and what an older deploy writes after it', async t => {
  const client = await createDatabase(t);
  await migrate(client, MIGRATIONS.slice(0, 3));
  const at = '2026-12-29T12:00:00.000Z';
  await client.execute({ sql: `INSERT INTO "player" ("id", "site", "noticeVersion", "createdAt", "lastPlayedAt") VALUES ('p', 'live', 'n', ?, ?)`, args: [at, at] });
  const play = id => client.batch([ // as server/players.js wrote it then
    { sql: 'INSERT INTO "play_session" ("id", "playerId", "isGuest", "startedAt", "lastSeenAt") VALUES (?, ?, ?, ?, ?)', args: [id, 'p', 1, at, at] },
    { sql: 'UPDATE "play_session" SET "seconds" = max("seconds", ?), "metres" = max("metres", ?), "lastSeenAt" = ? WHERE "id" = ?', args: [60, 500, at, id] },
    { sql: 'INSERT OR IGNORE INTO "visit" VALUES (?, ?, ?, ?, ?)', args: [id, 0, 'Okrika', 1, at] },
  ], 'write');
  await play('before');
  await migrate(client);
  await play('after');
  assert.deepEqual((await rowsOf(client, 'play_session')).map(({ id, metres, drifted, cleanRun }) => [id, metres, drifted, cleanRun]), [['before', 500, null, null], ['after', 500, null, null]]);
  assert.equal((await rowsOf(client, 'visit')).length, 2);
});

const [dock] = BLUE_DOCKS, atDock = { x: dock.x, z: dock.z }, there = [visit(dock.place)];

test('only stepping into a blue boat is told to the server, not coming near one', () => {
  const { log, sail } = launch();
  sail(FULL, 5);
  log.switchTo('red', { x: 1, z: 2 });
  assert.equal(log.blueAt(), null);
  log.switchTo('blue', { x: 3, z: 4 });
  log.switchTo('white', { x: 5, z: 6 });
  log.clear(); // a new session hears of it too
  assert.deepEqual([log.blueAt(), log.boat()], [{ x: 3, z: 4 }, 'white']);
});

test('Blue Discovery is for stepping into a blue boat where one can be, and is recorded once', async t => {
  const { client, later, open } = await setUp(t), browser = open(), { session } = await browser.start('Boma');
  later(5 * MINUTE);
  const send = (visits, blueAt) => browser.send('POST', '/api/play/report', { session, seconds: 290, metres: 3000, visits, boat: 'blue', blueAt });
  for (const [why, ...claim] of [
    ['never been there', [], atDock], ['only been there', there], ['no boat lies there', there, { x: dock.x + 50, z: dock.z }],
  ]) {
    assert.equal((await send(...claim)).status, 200, why); // the rest of the report counts
    assert.deepEqual(await browser.earned(), [], why);
  }
  for (const nonsense of ['blue', null, { x: '1', z: 2 }, {}]) assert.equal((await send(there, nonsense)).status, 409);

  assert.deepEqual((await (await send(there, atDock)).json()).achievements, ['blue-discovery']);
  const [{ blueFoundAt }] = await rowsOf(client, 'play_session');
  assert.ok(blueFoundAt);
  later(MINUTE);
  await send(there, atDock);
  await browser.sail({ visits: there });
  const again = await browser.start('Boma');
  assert.deepEqual([again.achievements, again.unlocked], [['blue-discovery'], []]);
  assert.deepEqual((await rowsOf(client, 'play_session')).map(row => row.blueFoundAt).filter(Boolean), [blueFoundAt]);
});

test('a guest keeps Blue Discovery after signing up', async t => {
  const { open, later } = await setUp(t), phone = open(), { session } = await phone.start('Boma');
  later(5 * MINUTE);
  await phone.send('POST', '/api/play/report', { session, seconds: 290, metres: 3000, visits: there, boat: 'blue', blueAt: atDock });
  await phone.signIn('google');
  await phone.account();
  assert.deepEqual(await phone.earned(), ['blue-discovery']);
  assert.deepEqual((await phone.start(null)).unlocked, []);
});

test('an account with a saved blue boat gets Blue Discovery at its next game, and hears of it once', async t => {
  const { client, open } = await setUp(t), browser = open();
  await browser.signIn('google');
  await browser.account();
  assert.deepEqual((await browser.start(null)).unlocked, []);
  await client.execute(`UPDATE "player" SET "boat" = 'blue'`); // as an older game saved it
  const next = await browser.start(null);
  assert.deepEqual([next.achievements, next.unlocked], [['blue-discovery'], ['blue-discovery']]);
  assert.deepEqual((await browser.start(null)).unlocked, []);
});

test('what was granted at the start is celebrated, once', async () => {
  const unlocked = [], log = createPlayLog(WATER);
  const reports = createPlayReports({
    log, onUnlock: ids => unlocked.push(ids), setTimeout: () => 1, clearTimeout: () => {},
    ask: async () => ({ session: 's', achievements: ['blue-discovery'], unlocked: ['blue-discovery'] }),
  });
  await reports.start({});
  log.switchTo('blue', { x: 1, z: 2 });
  await reports.flush();
  reports.stop();
  assert.deepEqual(unlocked, [['blue-discovery']]);
});
