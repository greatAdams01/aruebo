import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { createAccounts } from '../server/accounts.js';
import { migrate, MIGRATIONS } from '../server/migrations.js';
import { createPlayers } from '../server/players.js';
import { NOTICE_VERSION } from '../src/privacy-notice.js';
import { createBrowser, createDatabase, ENV, MINUTE, ORIGIN, PREVIEW, rowsOf, setUp, visit } from './stand-ins.js';

test('a guest needs a username and nothing else, and is the same one the next time', async t => {
  const { client, later, open } = await setUp(t), browser = open();
  for (const name of [undefined, null, '', ' \u200B ', 7]) assert.equal((await browser.send('POST', '/api/play/start', { name, agreesTo: NOTICE_VERSION })).status, 400);
  assert.equal((await browser.send('POST', '/api/play/start', { name: 'Boma', agreesTo: '2020-01-01' })).status, 403);
  await migrate(client);
  assert.equal((await rowsOf(client, 'player')).length, 0);

  await browser.start('  Boma ');
  later(MINUTE);
  await browser.start('Captain Boma');
  const [player, ...others] = await rowsOf(client, 'player');
  assert.equal(others.length, 0);
  assert.deepEqual([player.name, player.userId, player.site, player.noticeVersion], ['Captain Boma', null, 'live', NOTICE_VERSION]);
  assert.match(player.id, /^[0-9a-f-]{36}$/);
  assert.deepEqual((await rowsOf(client, 'play_session')).map(row => [row.playerId, row.isGuest]), [[player.id, 1], [player.id, 1]]);

  const [key] = browser.cookies.values();
  assert.ok(!JSON.stringify(await rowsOf(client, 'player')).includes(key)); // the database alone lets nobody play as somebody else

  await open().start('Captain Boma'); // names are not unique
  assert.equal((await rowsOf(client, 'player')).length, 2);
});

test('the key of a guest is out of reach for scripts and other sites', async t => {
  const { handle, open } = await setUp(t);
  const response = await open().send('POST', '/api/play/start', { name: 'Boma', agreesTo: NOTICE_VERSION });
  assert.match(response.headers.get('set-cookie'), /^aruebo-guest=[\w-]{43}; Path=\/api; Max-Age=34560000; HttpOnly; Secure; SameSite=Lax$/);
  for (const origin of ['https://evil.test', undefined]) {
    const forged = await handle(new Request(`${ORIGIN}/api/play/start`, { method: 'POST', headers: origin && { origin }, body: JSON.stringify({ name: 'Boma', agreesTo: NOTICE_VERSION }) }));
    assert.equal(forged.status, 403);
  }
});

test('reports add up time, distance, places and trips, and one that comes twice or late does no harm', async t => {
  const { client, later, open } = await setUp(t), browser = open(), { session } = await browser.start();
  later(3 * MINUTE);
  const toOkrika = [visit('Yam Zone'), visit('Okrika'), visit('Okrika', true)];
  assert.equal(await browser.report(session, 60, 700, toOkrika.slice(0, 1)), 200);
  assert.equal(await browser.report(session, 178, 2100, toOkrika), 200);
  assert.equal(await browser.report(session, 178, 2100, toOkrika), 200);
  assert.equal(await browser.report(session, 60, 700, toOkrika.slice(0, 1)), 200);
  const [row] = await rowsOf(client, 'play_session');
  assert.deepEqual([row.seconds, row.metres], [178, 2100]);
  assert.deepEqual((await rowsOf(client, 'visit')).map(({ place, isTrip }) => [place, isTrip]), [['Yam Zone', 0], ['Okrika', 0], ['Okrika', 1]]);
});

test('what no boat can do is refused', async t => {
  const { client, later, open } = await setUp(t), browser = open(), { session } = await browser.start();
  later(2 * MINUTE);
  for (const [why, ...claim] of [
    ['longer than since the start', 200, 100],
    ['too fast', 100, 1600],
    ['not a number', '100', 100], ['not whole', 10.5, 100], ['negative', 10, -5], ['endless', 1e999, 100],
    ['no such place', 100, 1000, [visit('Atlantis')]],
    ['a place that the boat cannot reach', 100, 1000, [visit('Alesa')]],
    ['Okrika is farther away', 100, 1000, [visit('Okrika')]],
    ['there and to the other side of the map', 118, 1500, [visit('Isaka'), visit('Snake Island')]],
    ['trips without sailing', 100, 100, Array(20).fill(visit('Yam Zone', true))],
    ['nonsense', 100, 100, 'Okrika'], ['nonsense', 100, 100, [null]],
    ['too many', 100, 1000, Array(501).fill(visit('Yam Zone'))],
  ]) assert.equal(await browser.report(session, ...claim), 409, why);
  assert.equal(await browser.report('made-up', 1, 1), 409);
  assert.equal(await browser.report(undefined, 1, 1), 409);
  const [row] = await rowsOf(client, 'play_session');
  assert.deepEqual([row.seconds, row.metres, (await rowsOf(client, 'visit')).length], [0, 0, 0]);

  // A list may only grow.
  assert.equal(await browser.report(session, 100, 1000, [visit('Yam Zone')]), 200);
  assert.equal(await browser.report(session, 110, 1100, [visit('Borokiri')]), 409);
});

test('nobody plays twice at a time, or a day in one report', async t => {
  const { later, open } = await setUp(t), browser = open();
  const { session: first } = await browser.start(), { session: second } = await browser.start();
  later(MINUTE);
  assert.equal(await browser.report(first, 60, 500), 409);
  assert.equal(await browser.report(second, 60, 500), 200);
  later(24 * 60 * MINUTE);
  assert.equal(await browser.report(second, 24 * 60 * 60, 500), 409);
  assert.equal(await browser.report(second, 60 + 3000, 9000), 200);
});

test('a guest who signs up takes everything along, and the next guest there is a new one', async t => {
  const { client, later, open } = await setUp(t), browser = open();
  const { session } = await browser.start('Boma');
  later(2 * MINUTE);
  await browser.report(session, 100, 1200, [visit('Isaka'), visit('Isaka', true)]);
  await browser.signIn('google');
  assert.equal((await browser.account()).user.name, 'Boma'); // the name they chose
  assert.ok(![...browser.cookies.keys()].includes('aruebo-guest'));

  const [player] = await rowsOf(client, 'player'), [user] = await rowsOf(client, 'user');
  assert.deepEqual([player.userId, player.registeredAt, player.keyHash, player.name], [user.id, user.createdAt, null, 'Boma']);
  assert.equal(await browser.report(session, 110, 1300, [visit('Isaka'), visit('Isaka', true)]), 200); // the game that went on in another tab
  await browser.start(null);
  assert.deepEqual((await rowsOf(client, 'play_session')).map(row => [row.playerId, row.isGuest]), [[player.id, 1], [player.id, 0]]);

  await browser.send('POST', '/api/auth/sign-out', {});
  await browser.start('Ibim');
  assert.deepEqual((await rowsOf(client, 'player')).map(({ name, userId }) => [name, userId]), [['Boma', user.id], ['Ibim', null]]);
});

test('signing in on a second device adds what was played there to the same player', async t => {
  const { client, open } = await setUp(t), phone = open(), laptop = open();
  await phone.signIn('google');
  await phone.start(null);
  await laptop.start('Boma');
  await laptop.signIn('google');
  assert.equal((await laptop.account()).user.name, 'Ada Okrika');
  const [own, guest] = await rowsOf(client, 'player');
  assert.deepEqual([own.name, own.mergedInto, guest.name, guest.keyHash, guest.mergedInto], [null, null, null, null, own.id]);
  assert.deepEqual((await rowsOf(client, 'play_session')).map(({ playerId }) => playerId), [own.id, own.id]);
});

test('a player who agreed to an older notice is asked before anything is kept', async t => {
  const { client, open } = await setUp(t), browser = open();
  await browser.start('Boma');
  await browser.signIn('google');
  await client.execute(`UPDATE "user" SET "noticeVersion" = '2026-12-29'`);
  assert.deepEqual((await browser.account()).user, { name: 'Ada Okrika', provider: 'google', mustAgree: true });
  assert.equal((await rowsOf(client, 'player'))[0].userId, null);
  await browser.start(null);
  assert.deepEqual((await browser.account()).user, { name: 'Boma', provider: 'google' });
  assert.equal((await rowsOf(client, 'user'))[0].noticeVersion, NOTICE_VERSION);
  assert.equal((await rowsOf(client, 'player')).length, 1);
});

test('a player who comes back and ticks the box to sign in is not asked a second time', async t => {
  const { client, open } = await setUp(t), browser = open();
  await browser.signIn('google');
  await browser.send('POST', '/api/auth/sign-out', {});
  await client.execute(`UPDATE "user" SET "noticeVersion" = '2026-12-29T12:00'`);
  await browser.signIn('google');
  assert.deepEqual((await browser.account()).user, { name: 'Ada Okrika', provider: 'google' });
  assert.deepEqual((await rowsOf(client, 'user')).map(({ noticeVersion }) => noticeVersion), [NOTICE_VERSION]);
});

test('deleted players leave numbers behind but no name, and cannot go on', async t => {
  const { client, later, open } = await setUp(t), guest = open(), member = open();
  await member.signIn('google');
  const { session: guestSession } = await guest.start('Boma'), { session: memberSession } = await member.start(null);
  later(MINUTE);
  await guest.report(guestSession, 50, 400);
  await member.report(memberSession, 50, 500);
  assert.equal((await guest.send('POST', '/api/play/forget', {})).status, 200);
  assert.equal((await member.send('POST', '/api/auth/delete-user', {})).status, 200);

  for (const player of await rowsOf(client, 'player')) assert.deepEqual([player.name, player.keyHash, Boolean(player.deletedAt)], [null, null, true]);
  assert.deepEqual((await rowsOf(client, 'play_session')).map(({ metres }) => metres), [400, 500]);
  assert.equal(await guest.report(guestSession, 55, 450), 409);
  assert.equal(await member.report(memberSession, 55, 550), 409);
  assert.equal((await member.send('POST', '/api/play/start', { name: null, agreesTo: NOTICE_VERSION })).status, 400);
  await guest.start('Boma');
  await member.signIn('google');
  await member.start(null);
  assert.equal((await rowsOf(client, 'player')).filter(({ deletedAt }) => !deletedAt).length, 2);
  assert.equal((await open().send('POST', '/api/play/forget', {})).status, 200); // nobody to forget
});

test('the username of a guest who has not come back for 400 days is erased', async t => {
  const { client, later, open } = await setUp(t), old = open(), member = open();
  await old.start('Boma');
  await member.signIn('google');
  await member.start(null);
  later(401 * 24 * 60 * MINUTE);
  await open().start('Ibim');
  assert.deepEqual((await rowsOf(client, 'player')).map(({ name, deletedAt }) => [name, deletedAt]), [[null, null], [null, null], ['Ibim', null]]);
});

test('play on a deploy preview is marked, and its guests are strangers on the live site', async t => {
  const { client, open } = await setUp(t), preview = open(PREVIEW), live = open();
  await preview.start('Tester');
  for (const [name, value] of preview.cookies) live.cookies.set(name, value);
  await live.start('Tester');
  assert.deepEqual((await rowsOf(client, 'player')).map(({ site }) => site), ['preview', 'live']);
});

test('without its database the server says so, and the game can try again', async t => {
  t.mock.method(console, 'error', () => {});
  const browser = createBrowser(createAccounts({ env: ENV, connect: () => { throw new Error('down'); } }));
  assert.equal((await browser.send('POST', '/api/play/start', { name: 'Boma', agreesTo: NOTICE_VERSION })).status, 503);
});

test('the new step leaves accounts from before it as they were', async t => {
  const client = await createDatabase(t);
  await migrate(client, MIGRATIONS.slice(0, 1));
  await client.execute(`INSERT INTO "user" VALUES ('u', 'Ada', 'ada@example.com', 1, NULL, '2026-12-29', '2026-12-29', '2026-12-29')`);
  await migrate(client);
  const [user] = await rowsOf(client, 'user');
  assert.deepEqual([user.name, user.deletedAt], ['Ada', null]);
});

/** The saved questions by their titles. */
async function readQueries() {
  const file = await readFile(new URL('../server/queries.sql', import.meta.url), 'utf8');
  return Object.fromEntries(file.split(/^-- ## /m).slice(1).map(part => [part.slice(0, part.indexOf('\n')), part.slice(part.indexOf('\n'))]));
}

test('the saved queries count what happened, guests and registered players apart, and leave previews out', async t => {
  const { client, later, open } = await setUp(t);
  const DAY = 24 * 60 * MINUTE, sail = async (browser, name, visits) => {
    const { session } = await browser.start(name);
    later(5 * MINUTE);
    assert.equal(await browser.report(session, 240, 3000, visits), 200);
  };
  const convert = open(), loyal = open(), once = open(), member = open(), tester = open(PREVIEW);
  await sail(convert, 'Boma', [visit('Okrika'), visit('Okrika', true)]);
  await sail(loyal, 'Ibim');
  await sail(once, 'Tonye');
  await sail(tester, 'Tester', [visit('Okrika'), visit('Okrika', true)]);
  later(DAY);
  await convert.signIn('google');
  await sail(convert, null);
  await sail(loyal, 'Ibim', [visit('Isaka')]);
  await once.send('POST', '/api/play/forget', {});
  later(MINUTE);
  await member.signIn('twitter');
  later(MINUTE);
  await sail(member, null);
  later(40 * DAY);

  const queries = await readQueries(), ask = async title => (await client.execute(queries[title])).rows.map(row => ({ ...row }));
  assert.deepEqual(await ask('Players so far'), [
    { type: 'guest', players: 1, deleted: 1 }, { type: 'registered', players: 2, deleted: 0 },
  ]);
  assert.deepEqual(await ask('Days'), [
    { day: '2025-01-07', type: 'guest', players: 1, sessions: 1, hours: 0.1, km: 3, trips: 0 },
    { day: '2025-01-07', type: 'registered', players: 2, sessions: 2, hours: 0.1, km: 6, trips: 0 },
    { day: '2025-01-06', type: 'guest', players: 3, sessions: 3, hours: 0.2, km: 9, trips: 1 },
  ]);
  assert.deepEqual(await ask('Engagement'), [
    { type: 'guest', players: 3, sessions: 4, sessions_per_player: 1.3, minutes_per_session: 4, km_per_session: 3, trips_per_session: 0.25, places_per_player: 0.7 },
    { type: 'registered', players: 2, sessions: 2, sessions_per_player: 1, minutes_per_session: 4, km_per_session: 3, trips_per_session: 0, places_per_player: 0 },
  ]);
  assert.deepEqual(await ask('Retention'), [
    { first_week: '2025-01-06', started_as: 'guest', players: 3, next_day: 67, within_7_days: 67, within_30_days: 67 },
    { first_week: '2025-01-06', started_as: 'registered', players: 1, next_day: 0, within_7_days: 0, within_30_days: 0 },
  ]);
  assert.deepEqual(await ask('From guest to registered'), [{ first_week: '2025-01-06', guests: 3, registered: 1, percent: 33.3, days_until: 1 }]);
  assert.deepEqual(await ask('Places'), [{ place: 'Okrika', players: 1, trips: 1 }, { place: 'Isaka', players: 1, trips: 0 }]);
});

test('two servers cannot give one account two players', async t => {
  const { client, open } = await setUp(t), browser = open();
  await browser.signIn('google');
  const user = (await rowsOf(client, 'user'))[0], players = createPlayers(client);
  const start = () => players.start({ user, key: null, name: null, site: 'live', noticeVersion: NOTICE_VERSION });
  await Promise.allSettled([start(), start()]);
  assert.equal((await rowsOf(client, 'player')).length, 1);
});
