import assert from 'node:assert/strict';
import test from 'node:test';
import { createMapView, MAX_SCALE } from '../src/map-view.js';

const BOUNDS = { left: -1090, right: 2793, top: -1086, bottom: 1836 }, DT = 1 / 60;
const SCREENS = [[1440, 900], [844, 390], [568, 231], [1024, 768]];
const open = ([width, height], at = { x: 0, z: 0 }) => {
  const view = createMapView(BOUNDS);
  view.resize(width, height);
  view.cover(at);
  return view;
};
const run = (view, seconds, eachFrame = () => {}) => { for (let t = 0; t < seconds; t += DT) { view.update(DT); eachFrame(); } };
const near = (a, b, by) => a.forEach((value, i) => assert.ok(Math.abs(value - b[i]) <= by, `${a} is not ${b}`));
const corners = [{ x: BOUNDS.left, z: BOUNDS.top }, { x: BOUNDS.right, z: BOUNDS.bottom }];

test('it opens with the whole screen full of the world, and the boat in view', () => {
  for (const screen of SCREENS) {
    const view = open(screen), [[left, top], [right, bottom]] = corners.map(view.toScreen);
    assert.ok((right - left) >= screen[0] - 0.01 && (bottom - top) >= screen[1] - 0.01);
    const [x, y] = view.toScreen({ x: 0, z: 0 });
    assert.ok(x > 60 && y > 60 && x < screen[0] - 60 && y < screen[1] - 60, `${x}, ${y} on ${screen}`);
  }
});

test('a drag keeps the place under the finger, and a pinch the place between the fingers', () => {
  const view = open([1440, 900], { x: 800, z: 300 });
  view.drag(0, 0, 720, 450, 2);
  const at = view.toWorld(500, 400);
  view.drag(60, -30, 560, 370, 1);
  near(view.toScreen(at), [560, 370], 1e-6);
  view.drag(0, 0, 560, 370, 1.7);
  near(view.toScreen(at), [560, 370], 1e-6);
});

test('zooming out ends with the whole world in the middle, and zooming in at a limit', () => {
  for (const screen of SCREENS) {
    const view = open(screen);
    for (let i = 0; i < 40; i++) view.drag(30, 10, 100, 100, 0.8);
    const [[left, top], [right, bottom]] = corners.map(view.toScreen);
    near([left, top], [screen[0] - right, screen[1] - bottom], 0.01);
    assert.ok(left >= 27.9 && top >= 27.9);
    for (let i = 0; i < 40; i++) view.drag(0, 0, 100, 100, 1.4);
    assert.equal(view.scale, MAX_SCALE);
  }
});

test('close by, every place on the map can be pulled to the middle, and the world never gets lost', () => {
  for (const place of corners) {
    const view = open([844, 390]);
    view.drag(0, 0, 422, 195, 3);
    for (let i = 0; i < 400; i++) view.drag((view.x - place.x) * 0.2, (view.z - place.z) * 0.2, 0, 0, 1);
    near(view.toScreen(place), [422, 195], 1);
    for (let i = 0; i < 100; i++) view.drag((view.x - place.x || Math.sign(-place.x)) * 50, 200 * Math.sign(-place.z), 0, 0, 1);
    const [x, y] = view.toScreen(place);
    assert.ok(x >= -1 && x <= 845 && y >= -1 && y <= 391);
  }
});

test('turns of the wheel add up and glide to their zoom, with the place under the pointer where it was', () => {
  const view = open([1440, 900], { x: 800, z: 300 }), start = view.scale, at = view.toWorld(900, 500);
  let before = start;
  for (let i = 0; i < 4; i++) {
    view.zoomBy(900, 500, 1.2);
    run(view, 0.05, () => {
      assert.ok(view.scale > before && view.scale / before < 1.25);
      before = view.scale;
      near(view.toScreen(at), [900, 500], 1e-6);
    });
  }
  run(view, 1);
  near([view.scale / start], [1.2 ** 4], 0.01);
});

test('a flick slows down and stops, a slow one does not run on, and a touch stops it', () => {
  const view = open([844, 390], { x: 800, z: 300 });
  view.drag(0, 0, 422, 195, 3);
  const { x } = view;
  let before = x, step = Infinity;
  view.fling({ x: -900, y: 0 });
  run(view, 3, () => {
    assert.ok(view.x - before <= step + 1e-9);
    [step, before] = [view.x - before, view.x];
  });
  assert.equal(step, 0);
  assert.ok((view.x - x) * view.scale > 150 && (view.x - x) * view.scale < 250);
  const rest = view.x;
  view.fling({ x: 60, y: 0 });
  run(view, 1);
  assert.equal(view.x, rest);
  view.fling({ x: 900, y: 0 });
  run(view, 0.1);
  view.stop();
  const stopped = view.x;
  run(view, 1);
  assert.ok(stopped < rest && view.x === stopped);
});

test('it glides to the boat or a whole route without a jump, and jumps there with less motion', () => {
  const way = [{ x: 0, z: 0 }, { x: -100, z: 900 }, { x: 1680, z: 401 }];
  for (const screen of SCREENS) {
    for (const points of [way, [way[0]]]) {
      const view = open(screen, { x: 2000, z: 1000 }), still = open(screen, { x: 2000, z: 1000 });
      let before = view.toScreen(way[0]);
      view.glideTo(points, 0.9);
      run(view, 0.7, () => {
        const now = view.toScreen(way[0]);
        assert.ok(Math.hypot(now[0] - before[0], now[1] - before[1]) < screen[0] * 0.12);
        before = now;
      });
      for (const [x, y] of points.map(view.toScreen)) assert.ok(x > 0 && y > 0 && x < screen[0] && y < screen[1]);
      still.glideTo(points, 0.9, true);
      still.update(DT);
      near([still.x, still.z, still.scale], [view.x, view.z, view.scale], 1e-6);
      assert.ok(view.scale <= 0.9);
    }
  }
});

test('turning the phone or resizing the window keeps the middle', () => {
  const view = open([844, 390], { x: 800, z: 300 });
  view.drag(0, 0, 422, 195, 2);
  const { x, z } = view;
  assert.equal(view.resize(844, 390), false);
  assert.equal(view.resize(750, 301), true);
  near([view.x, view.z], [x, z], 1e-6);
});
