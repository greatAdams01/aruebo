import test from 'node:test';
import assert from 'node:assert/strict';
import { canHoldLandscape, createWakeLock, holdLandscape } from '../src/phone-screen.js';

const settle = () => new Promise(resolve => setImmediate(resolve));

function browser({ type = 'landscape-primary', refuses = false } = {}) {
  const calls = [];
  const document = { fullscreenElement: null, documentElement: {
    async requestFullscreen() {
      if (refuses) throw new TypeError('Permissions check failed');
      calls.push('full screen');
      document.fullscreenElement = this;
    },
  } };
  return { calls, view: { document, screen: { orientation: { type, lock: async to => calls.push(to) } } } };
}

test('the game fills the screen, and holds a phone on its side the way it is', async () => {
  for (const type of ['landscape-primary', 'landscape-secondary']) {
    const { calls, view } = browser({ type });
    await holdLandscape(view);
    assert.deepEqual(calls, ['full screen', type]);
    await holdLandscape(view);
    assert.deepEqual(calls, ['full screen', type, type], 'full screen is asked for once');
  }
});

test('an upright phone is turned to landscape, either way round', async () => {
  const { calls, view } = browser({ type: 'portrait-primary' });
  await holdLandscape(view);
  assert.deepEqual(calls, ['full screen', 'landscape']);
});

test('an iPad fills the screen, though it cannot hold it in landscape', async () => {
  const { calls, view } = browser();
  delete view.screen.orientation.lock;
  await holdLandscape(view);
  assert.deepEqual(calls, ['full screen']);
  assert.equal(canHoldLandscape(view), false);
});

test('a browser that cannot or will not is left alone', async () => {
  const iPhone = { document: { documentElement: {} }, screen: { orientation: { type: 'landscape-primary' } } };
  assert.equal(canHoldLandscape(iPhone), false);
  await holdLandscape(iPhone);
  assert.equal(canHoldLandscape({ document: { documentElement: { requestFullscreen() {} } }, screen: {} }), false);
  await holdLandscape(browser({ refuses: true }).view);
});

test('the screen stays on while playing, also after the tab was hidden, and may sleep in the menu', async () => {
  const document = Object.assign(new EventTarget(), { hidden: false }), locks = [];
  const wakeLock = createWakeLock({ document, navigator: { wakeLock: { async request() {
    const lock = { released: false, release() { this.released = true; } };
    locks.push(lock);
    return lock;
  } } } });
  const awake = () => locks.filter(lock => !lock.released).length;
  const turnTab = async hidden => {
    document.hidden = hidden;
    if (hidden) locks.forEach(lock => lock.release()); // as browsers do
    document.dispatchEvent(new Event('visibilitychange'));
    await settle();
  };
  wakeLock.set(true);
  wakeLock.set(true);
  await settle();
  assert.equal(awake(), 1);
  await turnTab(true);
  assert.equal(awake(), 0);
  await turnTab(false);
  assert.equal(awake(), 1);
  wakeLock.set(false);
  await settle();
  assert.equal(awake(), 0);
  await turnTab(false);
  assert.equal(awake(), 0);
  wakeLock.set(true);
  wakeLock.set(false); // before the browser answered
  await settle();
  assert.equal(awake(), 0);
});

test('a browser without a wake lock, or one that refuses, does no harm', async () => {
  const document = Object.assign(new EventTarget(), { hidden: false });
  createWakeLock({ document, navigator: {} }).set(true);
  createWakeLock({ document, navigator: { wakeLock: { request: async () => { throw new Error('low battery'); } } } }).set(true);
  await settle();
});
