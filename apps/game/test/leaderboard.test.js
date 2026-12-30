import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { migrate, MIGRATIONS } from '../server/migrations.js';
import { isOffensive, nameKey } from '../server/name-rules.js';
import { isPossible, weekStart } from '../server/players.js';
import { NOTICE_VERSION } from '../src/privacy-notice.js';
import { createDatabase, MINUTE, ORIGIN, PREVIEW, rowsOf, setUp as setUpServer, visit } from './stand-ins.js';

const HOUR = 60 * MINUTE;
const trip = place => [visit(place), visit(place, true)];

async function setUp(t) {
  const server = await setUpServer(t);
  const open = origin => {
    const browser = server.open(origin);
    const read = async path => (await browser.send('GET', path)).json();
    return {
      ...browser,
      profile: () => read('/api/play/profile'),
      board: () => read('/api/play/leaderboard'),
      choose: async name => (await browser.send('POST', '/api/play/leaderboard-name', { name })).status,
      /** Plays for five minutes. */
      async sail(metres, visits = [], name = 'Boma') {
        const { session } = await browser.start(name);
        server.later(5 * MINUTE);
        assert.equal(await browser.report(session, 290, metres, visits), 200);
      },
    };
  };
  return { ...server, open };
}

test('a place that was marked and sailed to is on the profile, one that was only passed is not', async t => {
  const { open } = await setUp(t), browser = open();
  assert.deepEqual(await browser.profile(), { places: [], metres: 0, achievements: [] });
  await browser.sail(3000, [visit('Yam Zone'), ...trip('Okrika')]);
  await browser.sail(2000, [...trip('Okrika')]);
  await browser.sail(3500, [...trip('Isaka')]);
  assert.deepEqual(await browser.profile(), { places: ['Okrika', 'Isaka'], metres: 8500, achievements: ['first-crossing'] });
  assert.deepEqual(await open().profile(), { places: [], metres: 0, achievements: [] });
});

test('the places of a guest move to the account, also to one that has its own', async t => {
  const { open } = await setUp(t), phone = open(), laptop = open();
  await phone.sail(3000, trip('Okrika'));
  await phone.signIn('google');
  await phone.account();
  assert.deepEqual((await phone.profile()).places, ['Okrika']);
  await laptop.sail(3000, trip('Isaka'));
  await laptop.signIn('google');
  await laptop.account();
  for (const browser of [phone, laptop]) assert.deepEqual(await browser.profile(), { places: ['Okrika', 'Isaka'], metres: 6000, achievements: ['first-crossing'] });

  await phone.send('POST', '/api/auth/sign-out', {});
  assert.deepEqual((await phone.profile()).places, []);
});

test('only signed-in players who chose a name are on the leaderboard, and everybody can look', async t => {
  const { open } = await setUp(t), ada = open(), boma = open(), guest = open();
  await ada.sail(2500, trip('Okrika'), 'Ibim');
  await ada.signIn('google');
  await boma.signIn('twitter');
  await boma.sail(3500, [], null);
  await guest.sail(3900, trip('Isaka'));

  const before = await ada.board();
  assert.deepEqual(before, { players: [], you: { metres: 0, places: 0, rank: null, name: null, username: null, isHidden: false } }); // their guest has not moved yet
  assert.equal((await ada.account()).user.name, 'Ibim');
  assert.deepEqual((await ada.board()).you, { metres: 2500, places: 1, rank: null, name: null, username: 'Ibim', isHidden: false });
  assert.deepEqual((await boma.board()).you, { metres: 3500, places: 0, rank: null, name: null, username: null, isHidden: false }); // nobody suggests the name at X

  assert.equal(await ada.choose(' Creek  Queen '), 200);
  assert.equal(await boma.choose('Tide'), 200);
  const players = [{ rank: 1, name: 'Tide', metres: 3500, places: 0 }, { rank: 2, name: 'Creek Queen', metres: 2500, places: 1 }];
  assert.deepEqual(await guest.board(), { players: players.map(row => ({ ...row, isYou: false })), you: { metres: 3900, places: 1, rank: null } });
  const { players: seen, you } = await ada.board();
  assert.deepEqual([seen.map(({ isYou }) => isYou), you.rank, you.name], [[false, true], 2, 'Creek Queen']);
  assert.equal((await ada.account()).user.name, 'Creek Queen');
  for (const secret of ['Ada', 'Okrika"', 'example.com', 'Ibim']) assert.ok(!JSON.stringify(await guest.board()).includes(secret), secret);

  assert.equal(await ada.choose(null), 200); // leaves
  assert.deepEqual((await guest.board()).players.map(({ name }) => name), ['Tide']);
});

test('a name needs an account, the current notice, a letter and decency', async t => {
  const { client, handle, open } = await setUp(t), guest = open(), member = open();
  await guest.start('Boma');
  assert.equal(await guest.choose('Boma'), 401);
  await member.signIn('google');
  for (const [name, status] of [['', 400], ['  ', 400], [undefined, 400], [7, 400], ['F.u.c.k', 422], ['Boma', 200]]) assert.equal(await member.choose(name), status, String(name));

  await client.execute(`UPDATE "user" SET "noticeVersion" = '2026-12-29T14:00'`);
  assert.equal(await member.choose('Ibim'), 403);
  assert.equal(await member.choose(null), 200); // leaving is always possible
  const forged = await handle(new Request(`${ORIGIN}/api/play/leaderboard-name`, { method: 'POST', headers: { origin: 'https://evil.test' }, body: '{"name":"x"}' }));
  assert.equal(forged.status, 403);
});

test('the week begins on Monday at midnight in Port Harcourt, and a game that goes on then gets a new session', async t => {
  for (const [moment, start] of [
    ['2025-01-05T22:59:59.999Z', '2024-12-29T23:00:00.000Z'], ['2025-01-05T23:00:00Z', '2025-01-05T23:00:00.000Z'],
    ['2025-01-12T22:59:59Z', '2025-01-05T23:00:00.000Z'], ['2026-12-29T13:00:00Z', '2026-12-27T23:00:00.000Z'],
  ]) assert.equal(new Date(weekStart(Date.parse(moment))).toISOString(), start);

  const { later, open } = await setUp(t), browser = open();
  await browser.signIn('google');
  await browser.choose('Boma');
  const report = async (session, seconds, metres) => (await browser.send('POST', '/api/play/report', { session, seconds, metres, visits: [] })).json();
  later(6 * 24 * HOUR + 13 * HOUR + 50 * MINUTE); // Sunday, 23:50
  const { session } = await browser.start(null);
  later(5 * MINUTE);
  assert.deepEqual(await report(session, 300, 3000), { ok: true, isOver: false, achievements: [] });
  later(10 * MINUTE);
  assert.deepEqual(await report(session, 900, 9000), { ok: true, isOver: true, achievements: [] });
  assert.deepEqual((await browser.board()).players, []);
  const { session: next } = await browser.start(null);
  later(MINUTE);
  assert.deepEqual(await report(next, 60, 600), { ok: true, isOver: false, achievements: [] });
  assert.deepEqual((await browser.board()).players.map(({ metres }) => metres), [600]);
  assert.equal((await browser.profile()).metres, 9600);
});

test('guests who sailed side by side and become one player count once, one after the other they all count', async t => {
  const { later, open } = await setUp(t), browsers = [open(), open(), open()], sessions = [];
  for (const browser of browsers) sessions.push((await browser.start('Boma')).session);
  later(5 * MINUTE);
  for (const [i, browser] of browsers.entries()) assert.equal(await browser.report(sessions[i], 290, [3000, 3900, 3900][i]), 200);
  for (const browser of browsers) {
    await browser.signIn('google');
    await browser.account();
  }
  await browsers[0].choose('Boma');
  assert.deepEqual((await browsers[0].board()).players.map(({ metres }) => metres), [3900]);
  await browsers[0].sail(1000, [], null);
  assert.deepEqual((await browsers[0].board()).players.map(({ metres }) => metres), [4900]);
});

test('a slow start is no credit for a leap later on', () => {
  const world = { start: { x: 0, z: 0 }, places: [] }, before = { seconds: 3000, metres: 100, visits: [], from: null };
  assert.equal(isPossible({ seconds: 3060, metres: 900, visits: [] }, { before, elapsed: 3100, world }), true);
  assert.equal(isPossible({ seconds: 3060, metres: 1100, visits: [] }, { before, elapsed: 3100, world }), false);
  assert.equal(isPossible({ seconds: 3000, metres: 120, visits: [] }, { before, elapsed: 3100, world }), true); // drifting in a boat left alone
});

test('deleted accounts and players of previews are not on the leaderboard', async t => {
  const { client, open } = await setUp(t), member = open(), tester = open(PREVIEW), other = open();
  await member.signIn('google');
  await member.sail(3000, [], null);
  await member.choose('Boma');
  await other.signIn('twitter');
  await other.sail(2000, [], null);
  await other.choose('Tide');
  await client.execute(`UPDATE "player" SET "site" = 'preview' WHERE "userId" = (SELECT "id" FROM "user" WHERE "leaderboardName" = 'Tide')`);
  await tester.sail(2500, trip('Okrika'), 'Tester');
  assert.deepEqual(await tester.board(), { players: [{ rank: 1, name: 'Boma', metres: 3000, places: 0, isYou: false }], you: { metres: 2500, places: 1, rank: null } });

  await member.send('POST', '/api/auth/delete-user', {});
  assert.deepEqual((await tester.board()).players, []);
  const [deleted] = (await rowsOf(client, 'user')).filter(({ deletedAt }) => deletedAt);
  assert.deepEqual([deleted.leaderboardName, deleted.leaderboardKey], [null, null]);
});

test('twenty players are shown, those with the same distance share a place, and whoever is further down learns theirs', async t => {
  const { client, open } = await setUp(t), member = open();
  await member.signIn('google');
  await member.sail(100, [], null);
  await member.choose('Last');
  for (let i = 1; i <= 24; i++) {
    const at = new Date().toISOString(), metres = i <= 2 ? 9000 : 9000 - i;
    await client.batch([
      { sql: 'INSERT INTO "user" ("id", "name", "email", "emailVerified", "createdAt", "updatedAt", "noticeVersion", "leaderboardName", "leaderboardKey") VALUES (?, ?, ?, 0, ?, ?, ?, ?, ?)', args: [`u${i}`, 'x', `u${i}@x.test`, at, at, NOTICE_VERSION, `Player ${i}`, `player${i}`] },
      { sql: 'INSERT INTO "player" ("id", "userId", "site", "noticeVersion", "createdAt", "lastPlayedAt") VALUES (?, ?, ?, ?, ?, ?)', args: [`p${i}`, `u${i}`, 'live', NOTICE_VERSION, at, at] },
      { sql: 'INSERT INTO "play_session" ("id", "playerId", "isGuest", "startedAt", "lastSeenAt", "seconds", "metres") VALUES (?, ?, 0, ?, ?, 900, ?)', args: [`s${i}`, `p${i}`, at, at, metres] },
    ], 'write');
  }
  const { players, you } = await member.board();
  assert.deepEqual([players.length, players.slice(0, 3).map(({ rank }) => rank), players.at(-1).name, you.rank], [20, [1, 1, 3], 'Player 20', 25]);
});

test('the saved query hides a name for good, however it is written, and another one takes it back', async t => {
  const { client, open } = await setUp(t), member = open(), other = open();
  await member.signIn('google');
  await member.sail(3000, [], null);
  await member.choose('Big Bómà');
  const file = await readFile(new URL('../server/queries.sql', import.meta.url), 'utf8');
  const run = (title, name) => client.execute(file.split(`-- ## ${title}\n`)[1].split('-- ## ')[0].replace(name ? "'NAME HERE'" : /$^/, `'${name}'`));

  assert.deepEqual((await run('Leaderboard names')).rows.map(({ name, state }) => [name, state]), [['Big Bómà', 'shown']]);
  await run('Hide a name', 'Big Bómà');
  await run('Hide a name', 'Big Bómà');
  assert.deepEqual((await run('Leaderboard names')).rows.map(({ state }) => state), ['hidden']);
  const { players, you } = await member.board();
  assert.deepEqual([players, you.rank, you.isHidden], [[], null, true]);
  await other.signIn('twitter');
  for (const browser of [member, other]) assert.equal(await browser.choose('BIG-boma'), 422);
  await run('Show a hidden name again', 'Big Bómà');
  assert.equal((await member.board()).players.length, 1);
  await run('Hide a name', 'Big Bómà');
  assert.equal(await member.choose('Ibim'), 200);
  assert.deepEqual((await member.board()).players.map(({ name }) => name), ['Ibim']);
});

test('offensive names are refused, also when they are disguised', () => {
  for (const name of [
    'fuck', 'FUUUCK you', 'f u c k', 'F.u.c.k', 'f_u-c k', 'fück', 'f*ck', 'fuсk', 'motherfucker', 'xXfuckerXx', 'N1gger', 'nigga4life', 'N I G G A', 'sh1t', '$hit', 'a55', 'shit!', 'sh!t', 'big ass', 'B1tch', 'Hitler 88',
    'Boko Haram', 'pedo', 'P3nis', 'Ashawo', 'àṣẹ́wó', 'Werey dey', 'dan iska', 'c u n t', 'Ofe mmanu', 'pornstar',
  ]) assert.equal(isOffensive(name), true, name);
});

test('ordinary names pass, with those of Nigeria and of this game first', () => {
  for (const name of [
    'Boma', 'Ibim', 'Tonye', 'Shittu', 'Kike', 'Kikelomo', 'Titi', 'Titilayo', 'Nazir', 'Nazifi', 'Dick Tiger', 'Dickson', 'Dikko', 'Niger Delta', 'Nigeria 1', 'Big Niger', 'Super Eagles', 'Canal King', 'Analise',
    'Boma 455', '455', 'Bass Player', 'Captain Cassava', 'Peacock', 'Essex', 'Scunthorpe', 'Grape', 'Cumin', 'Assurance', 'Obo', 'Okon', 'Uwa', 'Amaka', 'Wankasa', 'Ọ̀ṣun Bóma', 'محمد', '王', '🚤', 'A B C', 'Creek Queen',
    'Port Harcourt', 'Snake Island', 'NEPA', 'Mass Effect', 'Sussex', 'Therapist', 'As Is', 'O\'Neil', '***',
  ]) assert.equal(isOffensive(name), false, name);
  assert.equal(nameKey('Big  Bómà!'), nameKey('BIG boma'));
  assert.notEqual(nameKey('🚤'), nameKey('🚣'));
});

test('the new step only adds to what players already have', async t => {
  const client = await createDatabase(t);
  await migrate(client, MIGRATIONS.slice(0, 2));
  await client.execute(`INSERT INTO "user" ("id", "name", "email", "emailVerified", "createdAt", "updatedAt", "noticeVersion") VALUES ('u', 'Ada', 'ada@example.com', 1, 'x', 'x', 'x')`);
  await migrate(client);
  await client.execute(`INSERT INTO "user" ("id", "name", "email", "emailVerified", "createdAt", "updatedAt", "noticeVersion") VALUES ('v', 'Boma', 'v@example.com', 1, 'x', 'x', 'x')`); // as a deploy from before does
  assert.deepEqual((await rowsOf(client, 'user')).map(({ name, leaderboardName }) => [name, leaderboardName]), [['Ada', null], ['Boma', null]]);
});
