import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { createAccount, readReturn } from '../src/account.js';
import { NOTICE_VERSION } from '../src/privacy-notice.js';

function setUp(answer, search = '') {
  const asked = [], visited = [];
  const fetch = async (path, { body } = {}) => {
    asked.push([path, body && JSON.parse(body)]);
    return typeof answer === 'function' ? answer() : answer;
  };
  return { asked, visited, account: createAccount({ fetch, location: { pathname: '/aruebo/', search, assign: url => visited.push(url) } }) };
}

test('it says what the server offers', async () => {
  const offer = { providers: ['google'], signInAt: 'https://aruebo.test', user: null };
  assert.deepEqual(await setUp(Response.json(offer)).account.load(), offer);
});

test('whatever is wrong with the server, there is just no account', async () => {
  for (const answer of [
    new Response('Not found', { status: 404 }), new Response('', { status: 502 }), new Response('<!DOCTYPE html>'), Response.json({}), Response.json({ providers: [] }),
    () => { throw new TypeError('offline'); },
  ]) assert.equal(await setUp(answer).account.load(), null);
});

test('signing in passes on what the player ticked, and keeps the address', async () => {
  const { account, asked, visited } = setUp(Response.json({ url: 'https://accounts.google.com/x' }), '?phone=');
  await account.signIn('google');
  assert.deepEqual(asked, [['/api/auth/sign-in/social', {
    provider: 'google', callbackURL: '/aruebo/?phone=', errorCallbackURL: '/aruebo/?phone=&sign-in=failed',
    additionalData: { agreesTo: NOTICE_VERSION },
  }]]);
  assert.deepEqual(visited, ['https://accounts.google.com/x']);
});

test('a refused sign-in stays in the game', async () => {
  const { account, visited } = setUp(Response.json({}, { status: 400 }));
  await assert.rejects(account.signIn('google'));
  assert.deepEqual(visited, []);
});

test('coming back from a sign-in cleans the address, and only a failure is worth a word', () => {
  const read = search => readReturn({ pathname: '/aruebo/', search });
  assert.deepEqual(read('?phone=&sign-in=failed&error=state_mismatch&error_description=x'), { hasFailed: true, address: '/aruebo/?phone=' });
  assert.deepEqual(read('?sign-in=failed&error=access_denied'), { hasFailed: false, address: '/aruebo/' });
  assert.deepEqual(read('?phone'), { hasFailed: false, address: '/aruebo/?phone' });
  assert.deepEqual(read(''), { hasFailed: false, address: '/aruebo/' });
});

test('the privacy notice carries the date that players agree to', async () => {
  const page = await readFile(new URL('../privacy.html', import.meta.url), 'utf8');
  assert.ok(page.includes(`<time datetime="${NOTICE_VERSION}">`));
});
