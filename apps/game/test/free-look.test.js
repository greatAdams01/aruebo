import assert from 'node:assert/strict';
import test from 'node:test';
import { chaseView } from '../src/camera.js';
import { createFreeLook } from '../src/free-look.js';

const DT = 1 / 60;
const run = (look, seconds, eachFrame = () => {}) => { for (let t = 0; t < seconds; t += DT) { look.update(DT); eachFrame(); } };
const near = (actual, expected, by) => assert.ok(Math.abs(actual - expected) <= by, `${actual} is not ${expected}`);

function looking(across, down = 0) {
  const look = createFreeLook();
  look.hold();
  for (let i = 0; i < 30; i++) {
    look.drag(across / 30, down / 30);
    look.update(DT);
  }
  run(look, 0.5);
  return look;
}

test('once across the screen is once around the boat, and right looks right', () => {
  near(looking(1).yaw, 2 * Math.PI, 0.01);
  near(looking(0.25).yaw, Math.PI / 2, 0.01);
  near(looking(-0.25).yaw, -Math.PI / 2, 0.01);
});

test('looking up and down stops at both ends', () => {
  assert.equal(Math.round(looking(0, 2).lift * 100), 100);
  assert.equal(Math.round(looking(0, -2).lift * 100), -100);
});

test('the view stays as long as the finger is down, and for 3 seconds after', () => {
  const look = looking(0.3), away = look.yaw;
  run(look, 20);
  near(look.yaw, away, 0.01);
  look.release();
  run(look, 2.9);
  near(look.yaw, away, 0.01);
  run(look, 3);
  assert.deepEqual([look.yaw, look.lift, look.isAway()], [0, 0, false]);
});

test('it eases back the short way round, without a jolt and without overshooting', () => {
  for (const across of [0.5, 0.9, -0.7, 2.3]) {
    const look = looking(across, 0.2);
    look.release();
    assert.ok(Math.abs(look.yaw) <= Math.PI + 0.01);
    const side = Math.sign(look.yaw);
    let before = look.yaw, speed = 0;
    run(look, 7, () => {
      const now = (before - look.yaw) * side / DT;
      assert.ok(look.yaw * side >= 0 && now > -0.01, 'it only goes home');
      assert.ok(Math.abs(now - speed) < 0.6, `from ${speed} to ${now} rad/s in one frame`);
      [before, speed] = [look.yaw, now];
    });
    assert.equal(look.yaw, 0);
  }
});

test('a new touch on the way back takes over from there', () => {
  const look = looking(0.4);
  look.release();
  run(look, 3.8);
  const at = look.yaw;
  assert.ok(at > 0.1 && at < 2.4);
  look.hold();
  run(look, 5);
  near(look.yaw, at, 0.4);
  assert.ok(look.yaw > 0.05);
});

test('with less motion it jumps back, and a reset is behind the boat at once', () => {
  const look = looking(0.4);
  look.release();
  for (let t = 0; t < 2.9; t += DT) look.update(DT, true);
  assert.ok(look.yaw > 2);
  for (let t = 0; t < 0.2; t += DT) look.update(DT, true);
  assert.equal(look.yaw, 0);
  const other = looking(0.4, 0.3);
  other.reset();
  assert.deepEqual([other.yaw, other.lift, other.isAway()], [0, 0, false]);
});

test('nothing moves while the game is paused', () => {
  const look = looking(0.4), at = look.yaw;
  look.release();
  for (let i = 0; i < 1000; i++) look.update(0);
  assert.equal(look.yaw, at - 0);
});

test('looking around keeps the distance to the boat, stays above the banks, and changes nothing behind the boat', () => {
  const reach = ({ distance, height }) => Math.hypot(distance, height), rest = chaseView(1, 0.5);
  assert.deepEqual(chaseView(1, 0.5, false, { yaw: 0, lift: 0 }), rest);
  for (let lift = -1; lift <= 1; lift += 0.1) {
    const view = chaseView(1, 0.5, false, { yaw: 2, lift });
    near(reach(view), reach(rest), 1e-9);
    assert.ok(view.height > 1.7 && view.height < 6, `${view.height} m up; the land rises to 1.4 m`);
  }
  near(chaseView(1, 1, false, { yaw: Math.PI, lift: 0 }).lean, -chaseView(1, 1).lean, 1e-9);
});
