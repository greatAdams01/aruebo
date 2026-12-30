import assert from 'node:assert/strict';
import test from 'node:test';
import { getMigrations } from 'better-auth/db/migration';
import { createAccounts } from '../server/accounts.js';
import { authOptions } from '../server/auth.js';
import { migrate, MIGRATIONS } from '../server/migrations.js';
import { NOTICE_VERSION } from '../src/privacy-notice.js';
import { AGREED, createBrowser, createDatabase, ENV, googleToken, ORIGIN, rowsOf, standInForProviders } from './stand-ins.js';

test('the migrations give Better Auth every table and column it asks for', async t => {
  const client = await createDatabase(t);
  await migrate(client);
  const { toBeCreated, toBeAdded } = await getMigrations(authOptions({ client, origin: ORIGIN, secret: ENV.BETTER_AUTH_SECRET }));
  assert.deepEqual([toBeCreated, toBeAdded], [[], []]);
});

test('migrations run once each, also when two servers start together, and a broken one leaves nothing behind', async t => {
  const client = await createDatabase(t);
  await migrate(client);
  await migrate(client);
  assert.deepEqual((await rowsOf(client, 'migration')).map(({ name }) => name), MIGRATIONS.map(({ name }) => name));

  // The second server read the list before the first one was done.
  let isLate = true;
  const late = { ...client, batch: client.batch.bind(client), execute: async sql => {
    if (isLate && /^SELECT/.test(sql)) return isLate = false, { rows: [] };
    return client.execute(sql);
  } };
  await migrate(late);
  assert.equal(isLate, false);

  const broken = [...MIGRATIONS, { name: '0002-broken', statements: ['CREATE TABLE "half" ("id" text)', 'nonsense'] }];
  await assert.rejects(migrate(client, broken));
  assert.equal((await client.execute(`SELECT name FROM sqlite_master WHERE name = 'half'`)).rows.length, 0);
  assert.equal((await rowsOf(client, 'migration')).length, MIGRATIONS.length);
});

test('signing in with Google keeps the name, email and Google number, and nothing else about the player', async t => {
  const client = await createDatabase(t);
  standInForProviders(t);
  const browser = createBrowser(createAccounts({ env: ENV, connect: () => client }));
  const guest = await browser.account();
  assert.deepEqual(guest, { providers: ['google', 'twitter'], signInAt: ORIGIN, missing: [], database: 'ok', user: null });
  assert.equal(browser.cookies.size, 0); // guests get no cookie

  const { url } = await (await browser.startSignIn('google')).json();
  assert.equal(new URL(url).searchParams.get('redirect_uri'), `${ORIGIN}/api/auth/callback/google`);

  const back = await browser.signIn('google');
  assert.equal(back.status, 302);
  assert.equal(back.headers.get('location'), '/');
  assert.deepEqual((await browser.account()).user, { name: 'Ada Okrika', provider: 'google' });

  const [user] = await rowsOf(client, 'user'), [account] = await rowsOf(client, 'account'), [session] = await rowsOf(client, 'session');
  assert.deepEqual([user.name, user.email, user.image, user.noticeVersion], ['Ada Okrika', 'ada@example.com', null, NOTICE_VERSION]);
  assert.equal(account.accountId, 'g-1');
  for (const column of ['accessToken', 'refreshToken', 'idToken', 'password']) assert.equal(account[column], null, column);
  assert.deepEqual([session.ipAddress, session.userAgent], [null, null]);
  assert.equal((await rowsOf(client, 'verification')).length, 0);
});

test('signing in with X asks for no email address', async t => {
  const client = await createDatabase(t);
  standInForProviders(t);
  const browser = createBrowser(createAccounts({ env: ENV, connect: () => client }));
  const { url } = await (await browser.startSignIn('twitter')).json();
  assert.equal(new URL(url).searchParams.get('scope'), 'users.read tweet.read');
  assert.equal(new URL(url).searchParams.get('redirect_uri'), `${ORIGIN}/api/auth/callback/twitter`);
  assert.equal((await browser.signIn('twitter')).headers.get('location'), '/');
  assert.deepEqual((await browser.account()).user, { name: 'Boma', provider: 'twitter' });
  const [user] = await rowsOf(client, 'user');
  assert.match(user.email, /42.*\.invalid$/); // the column may not be empty, so Better Auth makes up an address that cannot exist
});

test('signing in again finds the same account, and signing out ends the session', async t => {
  const client = await createDatabase(t);
  standInForProviders(t);
  const handle = createAccounts({ env: ENV, connect: () => client });
  const phone = createBrowser(handle), laptop = createBrowser(handle);
  await phone.signIn('google');
  await laptop.signIn('google');
  assert.equal((await rowsOf(client, 'user')).length, 1);
  const [account] = await rowsOf(client, 'account');
  assert.equal(account.accessToken, null);

  assert.equal((await phone.send('POST', '/api/auth/sign-out', {})).status, 200);
  assert.equal((await phone.account()).user, null);
  assert.equal((await laptop.account()).user.name, 'Ada Okrika');
});

test('deleting the account erases who the player was and shuts every sign-in, but keeps the marked row', async t => {
  const client = await createDatabase(t);
  standInForProviders(t);
  const handle = createAccounts({ env: ENV, connect: () => client });
  const phone = createBrowser(handle), laptop = createBrowser(handle);
  await phone.signIn('google');
  await laptop.signIn('google');
  await client.execute(`UPDATE "session" SET "createdAt" = '2026-01-01T00:00:00.000Z'`);

  assert.equal((await phone.send('POST', '/api/auth/delete-user', {})).status, 200);
  for (const table of ['account', 'session', 'verification']) assert.equal((await rowsOf(client, table)).length, 0, table);
  const [user, ...others] = await rowsOf(client, 'user');
  assert.equal(others.length, 0);
  assert.deepEqual([user.name, user.email, user.emailVerified, user.image], ['', `${user.id}@deleted.invalid`, 0, null]);
  assert.ok(Date.parse(user.deletedAt));
  assert.equal(phone.cookies.size, 0);
  assert.equal((await phone.account()).user, null);
  assert.equal((await laptop.account()).user, null);
  assert.equal((await phone.send('POST', '/api/auth/delete-user', {})).status, 401);

  // With the same Google account the player is somebody new.
  await phone.signIn('google');
  assert.equal((await phone.account()).user.name, 'Ada Okrika');
  const active = (await rowsOf(client, 'user')).filter(({ deletedAt }) => !deletedAt);
  assert.equal(active.length, 1);
  assert.notEqual(active[0].id, user.id);
});

test('nobody signs in without confirming their age and agreeing to the current notice', async t => {
  const client = await createDatabase(t);
  standInForProviders(t);
  const browser = createBrowser(createAccounts({ env: ENV, connect: () => client }));
  for (const said of [undefined, {}, { agreesTo: true }, { agreesTo: '2020-01-01' }, { isOldEnough: true, agreesToNotice: true, noticeVersion: '2026-12-29T12:00' }]) {
    assert.equal((await browser.startSignIn('google', said ?? null)).status, 400);
  }
  // Better Auth also takes a genuine token from Google without the way through Google's page. The game has no use for that.
  const direct = await browser.send('POST', '/api/auth/sign-in/social', { provider: 'google', idToken: { token: googleToken() }, additionalData: AGREED });
  assert.equal(direct.status, 400);
  assert.equal((await direct.json()).code, 'AGREEMENT_NEEDED');
  assert.equal((await rowsOf(client, 'user')).length, 0);
});

test('a sign-in that was cancelled or not started here leads back to the game', async t => {
  const client = await createDatabase(t);
  standInForProviders(t);
  const browser = createBrowser(createAccounts({ env: ENV, connect: () => client }));
  const { url } = await (await browser.startSignIn('google')).json();
  const cancelled = await browser.send('GET', `/api/auth/callback/google?error=access_denied&state=${new URL(url).searchParams.get('state')}`);
  assert.equal(cancelled.headers.get('location'), '/?sign-in=failed&error=access_denied');
  const stranger = await browser.send('GET', '/api/auth/callback/google?code=c&state=made-up');
  assert.match(stranger.headers.get('location'), /^https:\/\/aruebo\.test\/\?sign-in=failed/);
  assert.equal((await rowsOf(client, 'user')).length, 0);
});

test('other sites can neither sign players out nor send them elsewhere', async t => {
  const client = await createDatabase(t);
  standInForProviders(t);
  const handle = createAccounts({ env: ENV, connect: () => client }), browser = createBrowser(handle);
  await browser.signIn('google');
  const cookie = [...browser.cookies].map(pair => pair.join('=')).join('; ');
  const forged = await handle(new Request(`${ORIGIN}/api/auth/delete-user`, {
    method: 'POST', headers: { cookie, origin: 'https://evil.test', 'content-type': 'application/json' }, body: '{}',
  }));
  assert.equal(forged.status, 403);
  const elsewhere = await browser.send('POST', '/api/auth/sign-in/social', { provider: 'google', additionalData: AGREED, callbackURL: 'https://evil.test/' });
  assert.equal(elsewhere.status, 403);
  assert.equal((await rowsOf(client, 'user')).length, 1);
});

test('only what the game uses is open', async t => {
  const client = await createDatabase(t);
  const browser = createBrowser(createAccounts({ env: ENV, connect: () => client }));
  for (const [method, url] of [['POST', '/api/auth/sign-up/email'], ['GET', '/api/auth/get-session'], ['POST', '/api/auth/update-user'], ['GET', '/api/auth/callback/github'], ['POST', '/api/account'], ['GET', '/api/auth']]) {
    assert.equal((await browser.send(method, url, method === 'POST' ? {} : undefined)).status, 404, url);
  }
});

test('a provider without its keys is not offered', async t => {
  const client = await createDatabase(t);
  const browser = createBrowser(createAccounts({ env: { ...ENV, TWITTER_CLIENT_SECRET: ' ' }, connect: () => client }));
  const { providers, missing } = await browser.account();
  assert.deepEqual([providers, missing], [['google'], ['TWITTER_CLIENT_SECRET']]);
  assert.ok((await browser.startSignIn('twitter')).status >= 400);
});

test('without settings there is no sign-in, and the answer names what is missing but no value', async () => {
  const connect = () => assert.fail('nothing to connect to');
  for (const env of [{}, { ...ENV, TURSO_AUTH_TOKEN: undefined }, { ...ENV, BETTER_AUTH_URL: 'not an address' }, { ...ENV, GOOGLE_CLIENT_ID: '', TWITTER_CLIENT_ID: '' }]) {
    const browser = createBrowser(createAccounts({ env, connect }));
    const response = await browser.send('GET', '/api/account'), text = await response.text();
    assert.equal(response.status, 200);
    assert.deepEqual(JSON.parse(text).providers, []);
    for (const value of Object.values(ENV)) assert.ok(!text.includes(value));
    assert.equal((await browser.startSignIn('google')).status, 503);
  }
});

test('a database in a local file needs no token', async t => {
  const client = await createDatabase(t);
  const env = { ...ENV, TURSO_DATABASE_URL: 'file:aruebo.db', TURSO_AUTH_TOKEN: undefined };
  const { providers, missing, database } = await createBrowser(createAccounts({ env, connect: () => client })).account();
  assert.deepEqual([providers, missing, database], [['google', 'twitter'], [], 'ok']);
});

test('a database that cannot be reached turns sign-in off until it is back', async t => {
  t.mock.method(console, 'error', () => {});
  const client = await createDatabase(t);
  let isDown = true;
  const connect = () => {
    if (isDown) throw new Error('libsql://db.test refused db-token');
    return client;
  };
  const browser = createBrowser(createAccounts({ env: ENV, connect }));
  const off = await browser.account();
  assert.deepEqual([off.providers, off.user, off.database], [[], null, 'not reached']);
  assert.equal((await browser.startSignIn('google')).status, 503);
  assert.equal((await browser.send('GET', '/api/auth/callback/google?code=c&state=s')).headers.get('location'), `${ORIGIN}/?sign-in=failed`);
  assert.ok(!JSON.stringify(console.error.mock.calls.map(call => call.arguments)).includes('db.test'));
  isDown = false;
  assert.deepEqual((await browser.account()).providers, ['google', 'twitter']);
});

test('a deploy preview shows sign-in but says where it works', async t => {
  const client = await createDatabase(t);
  const handle = createAccounts({ env: ENV, connect: () => client });
  const { signInAt, user } = await (await handle(new Request('https://deploy-preview-1--aruebo.test/api/account', { headers: { cookie: 'a=b' } }))).json();
  assert.deepEqual([signInAt, user], [ORIGIN, null]);
});
