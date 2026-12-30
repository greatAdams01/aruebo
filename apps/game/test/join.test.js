import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { createPlayer, firstStep } from '../src/player.js';
import { NOTICE_VERSION } from '../src/privacy-notice.js';
import { isStartKey } from '../src/start-key.js';

const createStorage = (items = {}) => ({ getItem: key => items[key] ?? null, setItem: (key, value) => { items[key] = value; }, removeItem: key => { delete items[key]; } });

test('somebody new chooses how to join, and whoever chose before starts at once', () => {
  const storage = createStorage(), player = createPlayer(storage);
  assert.equal(firstStep(player), 'join');
  player.answer({ name: 'Boma', agrees: true });
  assert.equal(firstStep(player), null);
  assert.equal(firstStep(createPlayer(storage)), null);
  player.forget();
  assert.equal(firstStep(player), 'join');
  player.setUser({ name: 'Ada', provider: 'google' });
  assert.equal(firstStep(player), null);
});

test('a guest or account from an older notice is only asked to agree again', () => {
  const guest = createPlayer(createStorage({ 'aruebo.player': JSON.stringify({ name: 'Boma', notice: '2020-01-01' }) }));
  assert.equal(firstStep(guest), 'name');
  const user = createPlayer(createStorage());
  user.setUser({ name: 'Ada', mustAgree: true });
  assert.equal(firstStep(user), 'notice');
  assert.equal(user.answer({ agrees: true }), null);
  assert.deepEqual(user.introduction(), { name: null, agreesTo: NOTICE_VERSION });
});

test('one box stands above the three ways to join, and the name field is not among them', async () => {
  const page = await readFile(new URL('../index.html', import.meta.url), 'utf8');
  const join = page.slice(page.indexOf('<div id="join">'), page.indexOf('<form id="player-form">'));
  assert.equal(join.match(/type="checkbox"/g).length, 1);
  assert.ok(!join.includes('type="text"'));
  assert.ok(join.includes('href="./privacy.html"'));
  const order = ['type="checkbox"', 'Continue with Google', 'Continue with X', 'Join as a Guest'].map(part => join.indexOf(part));
  assert.ok(order.every((at, i) => at > (order[i - 1] ?? 0)), String(order));
});

test('Space and Enter start the game from the start screen only when nothing else wants them', () => {
  const body = {}, screen = { body, isDialogOpen: false };
  for (const code of ['Space', 'Enter', 'NumpadEnter']) assert.ok(isStartKey({ code, target: body }, screen), code);
  for (const code of ['KeyW', 'ArrowUp', 'Escape']) assert.ok(!isStartKey({ code, target: body }, screen), code);
  const space = { code: 'Space', target: body };
  for (const held of ['repeat', 'metaKey', 'ctrlKey', 'altKey', 'shiftKey']) assert.ok(!isStartKey({ ...space, [held]: true }, screen), held);
  assert.ok(!isStartKey({ ...space, target: { tagName: 'BUTTON' } }, screen));
  assert.ok(!isStartKey(space, { body, isDialogOpen: true }));
});
