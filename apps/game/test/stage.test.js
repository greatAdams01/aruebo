import test from 'node:test';
import assert from 'node:assert/strict';
import { createStage } from '../src/stage.js';

function browser(clientWidth, clientHeight) {
  let notify;
  class ResizeObserver {
    constructor(callback) { notify = callback; }
    observe() {}
  }
  const page = { clientWidth, clientHeight };
  const view = { ResizeObserver, innerWidth: 390, innerHeight: 302 }; // left over from before
  return { page, stage: createStage(page, view), resizeTo(width, height) {
    Object.assign(page, { clientWidth: width, clientHeight: height });
    notify();
  } };
}

test('the picture fills the page, whatever the window says its size is', () => {
  const { stage } = browser(750, 301);
  assert.equal(stage.measure(), true);
  assert.deepEqual([stage.width, stage.height], [750, 301]);
});

test('it follows when the phone turns and when the browser bars come and go', () => {
  const { stage, resizeTo } = browser(390, 755);
  stage.measure();
  for (const [width, height] of [[750, 301], [750, 346], [750, 301]]) {
    resizeTo(width, height);
    assert.equal(stage.measure(), true);
    assert.deepEqual([stage.width, stage.height], [width, height]);
  }
});

test('nothing is resized without need, because that empties the picture', () => {
  const { stage, resizeTo } = browser(844, 390);
  stage.measure();
  assert.equal(stage.measure(), false);
  resizeTo(844, 390);
  assert.equal(stage.measure(), false);
  resizeTo(0, 0); // the browser hides the page for a moment
  assert.equal(stage.measure(), false);
  assert.deepEqual([stage.width, stage.height], [844, 390]);
});
