import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { migrate, MIGRATIONS } from '../server/migrations.js';
import { isPossible } from '../server/players.js';
import { createBoatState, sailBoat } from '../src/boat.js';
import { BOATS } from '../src/boats.js';
import { createPlayLog } from '../src/play-log.js';
import { createPlayReports } from '../src/play-reports.js';
import { createDatabase, MINUTE, rowsOf, setUp as setUpServer, visit } from './stand-ins.js';

const NOTHING = { seconds: 0, metres: 0, visits: [], from: null, been: [] };
const FULL = { throttle: 1, steer: 0 }, OFF = { throttle: 0, steer: 0 };
/** Water without end, and a place far enough for each boat. */
const WATER = {
  start: { x: 0, z: 0 }, clearance: () => 30, awayFromBank: () => null,
  places: [{ name: 'Start', water: { x: 0, z: 0 } }, { name: 'Green', water: { x: 0, z: -500 } }, { name: 'Blue', water: { x: 0, z: -1200 } }],
};

/** Sails for so many seconds as main.js does. */
function sail(log, boat, seconds, controls = FULL) {
  for (let i = 0; i < seconds * 60; i++) {
    const next = sailBoat(boat, controls, 1 / 60, WATER);
    log.sail(boat, next, 1 / 60, controls.throttle === 0);
    boat = next;
  }
  return boat;
}

test('a blue boat that was found far away is believed at full speed, in this session and in the next', () => {
  const log = createPlayLog(WATER);
  log.placeAt({ x: 0, z: 0 });
  let boat = sail(log, createBoatState({ kind: 'white' }), 100);
  assert.ok(isPossible({ ...log.totals() }, { before: NOTHING, elapsed: 101, world: WATER }));
  const before = { ...NOTHING, ...log.totals() };
  boat = { ...boat, kind: 'blue', speed: 0 };
  log.switchTo('blue');
  sail(log, boat, 100);
  const totals = log.totals();
  assert.ok(totals.metres - before.metres > 100 * 17);
  assert.ok(isPossible({ ...totals, boat: log.boat() }, { before, elapsed: 201, world: WATER }));

  log.clear(1200); // the server says how far the player has been
  sail(log, { ...boat, speed: 18 }, 60);
  assert.ok(log.totals().metres > 60 * 17.9);
  assert.ok(isPossible(log.totals(), { before: { ...NOTHING, been: ['Blue'] }, elapsed: 61, world: WATER }));
});

test('nobody is believed to sail faster than the boats where they have been', () => {
  const claim = (speed, been, visits = []) => isPossible({ seconds: 1000, metres: speed * 1000, visits, boat: 'blue' }, { before: { ...NOTHING, been }, elapsed: 1000, world: WATER });
  assert.deepEqual([claim(15, []), claim(16.5, []), claim(18, []), claim(18, ['Start'])], [true, false, false, false]);
  assert.deepEqual([claim(16.5, ['Green']), claim(18, ['Green'])], [true, false]);
  assert.deepEqual([claim(18, ['Blue']), claim(18, [], [visit('Blue')]), claim(19, ['Blue'])], [true, true, false]);
  for (const boat of ['gold', '', null, 7, 'constructor']) assert.equal(isPossible({ seconds: 10, metres: 10, visits: [], boat }, { before: NOTHING, elapsed: 11, world: WATER }), false, String(boat));
});

test('a boat that was found while the server was away is never refused, it only counts less', () => {
  const log = createPlayLog(WATER);
  log.switchTo('blue');
  log.clear(0); // the server answers at last, and knows of no far place
  sail(log, createBoatState({ kind: 'blue', x: 0, z: 5000, speed: 18, heading: Math.PI }), 100);
  assert.ok(Math.abs(log.totals().metres - 1500) < 20);
  assert.ok(isPossible({ ...log.totals(), boat: log.boat() }, { before: NOTHING, elapsed: 101, world: WATER }));
});

test('every boat can earn the drift from its full speed, and stepping across begins a new one', () => {
  for (const [kind, { top }] of Object.entries(BOATS)) {
    const log = createPlayLog(WATER);
    sail(log, createBoatState({ kind, speed: top }), 5, OFF);
    assert.deepEqual(log.feats(), ['longest-drift'], kind);
  }
  const log = createPlayLog(WATER), boat = sail(log, createBoatState({ kind: 'white', speed: 7 }), 5, OFF);
  log.switchTo('red');
  sail(log, { ...boat, kind: 'red', speed: 7 }, 5, OFF);
  assert.deepEqual(log.feats(), []);
});

test('a report names the boat only after the player has changed it', async () => {
  const log = createPlayLog(WATER), sent = [];
  const reports = createPlayReports({ log, ask: async (path, body) => { sent.push(body); return { session: 's', farthest: 0 }; }, setTimeout: () => 1, clearTimeout() {} });
  await reports.start({ name: 'Boma' });
  sail(log, createBoatState(), 1);
  await reports.flush();
  assert.ok(!('boat' in sent.at(-1)));
  log.switchTo('red');
  await reports.flush();
  assert.equal(sent.at(-1).boat, 'red');
  log.switchTo('white');
  await reports.flush();
  assert.equal(sent.at(-1).boat, 'white');
});

async function setUp(t) {
  const server = await setUpServer(t);
  const play = async (browser, { minutes = 5, metres = 3000, visits = [], boat, name = null } = {}) => {
    const started = await browser.start(name);
    server.later(minutes * MINUTE);
    const { status } = await browser.send('POST', '/api/play/report', { session: started.session, seconds: minutes * 60 - 5, metres, visits, boat });
    return { ...started, status };
  };
  const boatOf = async browser => (await browser.account()).user?.boat ?? null;
  return { ...server, play, boatOf };
}

test('an account has its last boat the next time and on every device, and a guest does not', async t => {
  const { client, open, play, boatOf } = await setUp(t), phone = open(), laptop = open(), guest = open();
  await phone.signIn('google');
  assert.equal(await boatOf(phone), null);
  assert.equal((await play(phone, { boat: 'red' })).status, 200);
  await laptop.signIn('google');
  assert.deepEqual([await boatOf(phone), await boatOf(laptop)], ['red', 'red']);
  await play(laptop); // sailed it, and did not change
  assert.equal(await boatOf(phone), 'red');
  await play(laptop, { boat: 'white' });
  assert.equal(await boatOf(phone), 'white');

  assert.equal((await play(guest, { name: 'Boma', boat: 'red' })).status, 200);
  assert.deepEqual((await rowsOf(client, 'player')).map(({ boat }) => boat), ['white', null]);
  await guest.signIn('twitter');
  assert.equal(await boatOf(guest), null); // what was sailed as a guest is not kept, also after signing up
});

test('a blue boat is kept, and its speed believed, once the player has been far enough', async t => {
  const { open, play, boatOf } = await setUp(t), browser = open();
  await browser.signIn('google');
  assert.equal((await play(browser, { boat: 'blue' })).status, 200); // found while the server was away
  assert.equal(await boatOf(browser), null);
  assert.equal((await play(browser, { metres: 295 * 18 })).status, 409);
  const found = await play(browser, { visits: [visit('Bakana')], boat: 'blue' });
  assert.deepEqual([found.farthest, found.status, await boatOf(browser)], [0, 200, 'blue']);
  const next = await play(browser, { metres: 295 * 18 });
  assert.ok(next.farthest > 1000);
  assert.deepEqual([next.status, await boatOf(browser)], [200, 'blue']);
});

test('deleting the account forgets the boat', async t => {
  const { client, open, play, boatOf } = await setUp(t), browser = open();
  await browser.signIn('google');
  await play(browser, { boat: 'red' });
  await browser.send('POST', '/api/auth/delete-user', {});
  assert.deepEqual((await rowsOf(client, 'player')).map(({ boat }) => boat), [null]);
  await browser.signIn('google');
  assert.equal(await boatOf(browser), null);
});

test('the new step keeps the players from before it, and an older deploy goes on writing', async t => {
  const client = await createDatabase(t), at = '2026-12-29T12:00:00.000Z';
  const add = id => client.execute({ // as server/players.js wrote it then
    sql: 'INSERT INTO "player" ("id", "userId", "registeredAt", "name", "keyHash", "site", "noticeVersion", "createdAt", "lastPlayedAt") VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
    args: [id, null, null, id, id, 'live', 'n', at, at],
  });
  await migrate(client, MIGRATIONS.slice(0, 4));
  await add('before');
  await migrate(client);
  await add('after');
  assert.deepEqual((await rowsOf(client, 'player')).map(({ id, boat }) => [id, boat]), [['before', null], ['after', null]]);
});

test('the page paints the boats in the colours of the game', async () => {
  const styles = String(await readFile(new URL('../src/style.css', import.meta.url)));
  for (const [kind, { topside }] of Object.entries(BOATS)) assert.ok(styles.includes(`#switch[data-boat="${kind}"] i { --hull: #${topside.toString(16)};`), kind);
});
