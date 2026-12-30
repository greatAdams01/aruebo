import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { createBoatState, sailBoat } from '../src/boat.js';
import { controlsFromTilt } from '../src/input.js';
import { ARRIVAL_RANGE, planRoute } from '../src/navigation.js';
import { createTrail, smoothWay, turnSide } from '../src/trail.js';
import { createWorld, decodeMap } from '../src/world.js';

const data = file => readFile(new URL(`../public/data/${file}`, import.meta.url));
const world = createWorld(JSON.parse(await data('creeks.json')), await decodeMap(new Uint8Array(await data('creeks.png'))));
const start = createBoatState({ heading: world.start.heading * Math.PI / 180 });
const waterside = world.places.filter(p => p.water).map(({ name, water }) => ({ name, water, route: planRoute(world, water) }));
const okrika = waterside.find(p => p.name === 'Okrika').route;
const DT = 1 / 60, HALF_WIDTH = 0.7;

const eyeOf = ({ x, z, heading }) => ({ x: x - Math.sin(heading) * 7.6, z: z + Math.cos(heading) * 7.6, heading, halfWidth: HALF_WIDTH });
const show = (trail, route, boat, seconds, still) => {
  let lead;
  for (let t = 0; t < seconds; t += DT) lead = trail.update(route, route?.path(boat.x, boat.z) ?? [], boat, eyeOf(boat), DT, still);
  return lead;
};
const lit = trail => trail.chevrons.filter(c => c.glow > 0.1);
const apart = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

/** Sail to a place steering for the point of the trail that has to be in view. */
function follow(route, boat, limit, eachStep = () => {}) {
  const trail = createTrail(world);
  let seconds = 0;
  for (; seconds < limit && route.distance(boat.x, boat.z) > ARRIVAL_RANGE; seconds += DT) {
    const lead = trail.update(route, route.path(boat.x, boat.z), boat, eyeOf(boat), DT);
    eachStep(trail, boat);
    const wanted = Math.atan2(lead.x - boat.x, boat.z - lead.z), error = Math.atan2(Math.sin(wanted - boat.heading), Math.cos(wanted - boat.heading));
    boat = sailBoat(boat, controlsFromTilt({ pitch: 35, roll: Math.abs(error) < 0.08 ? 0 : Math.sign(error) * 35 }), DT, world);
  }
  return { boat, seconds };
}

test('following the chevrons leads to every waterside place, and none of them ever lights up on land', () => {
  for (const { name, route } of waterside) {
    const { seconds } = follow(route, start, 600, (trail, boat) => {
      for (const { x, z } of lit(trail)) assert.ok(world.shore(x, z) > 0.5, `${name}: a chevron at ${x}, ${z}, boat at ${boat.x}, ${boat.z}`);
    });
    assert.ok(seconds < 600, `did not arrive at ${name}`);
  }
});

test('the trail curves with the route: no sharp corners, and never closer than 2 m to a bank', () => {
  for (const { name, route } of waterside) {
    const points = route.path(start.x, start.z);
    for (let i = 0; i < points.length - 30; i += 9) {
      const way = smoothWay(points[i], points.slice(i));
      let before = null;
      for (let at = 0; at <= 100; at += 4) {
        const here = way(at), next = way(at + 4), heading = Math.atan2(next.x - here.x, here.z - next.z);
        assert.ok(world.clearance(here.x, here.z) > 2, `${name}: ${here.x}, ${here.z}`);
        const bend = before === null ? 0 : Math.abs(Math.atan2(Math.sin(heading - before), Math.cos(heading - before)));
        assert.ok(bend < 0.6, `${name}: turns ${bend} rad in 4 m at ${here.x}, ${here.z}`);
        before = heading;
      }
    }
  }
});

test('chevrons point along the trail and flow towards the destination, evenly spaced', () => {
  const trail = createTrail(world);
  show(trail, okrika, start, 3);
  const before = trail.chevrons.map(c => ({ ...c }));
  assert.ok(lit(trail).length >= 6);
  show(trail, okrika, start, 0.5);
  trail.chevrons.forEach((now, i) => {
    if (before[i].glow < 0.1 || now.glow < 0.1) return;
    const moved = apart(now, before[i]), ahead = (now.x - before[i].x) * now.sin - (now.z - before[i].z) * now.cos;
    assert.ok(moved > 1.5 && moved < 2.5 && ahead > moved * 0.95, `moved ${moved} m, ${ahead} m of it ahead`);
  });
  const line = lit(trail).sort((a, b) => apart(a, start) - apart(b, start));
  for (let i = 1; i < line.length; i++) assert.ok(apart(line[i], line[i - 1]) > 6 && apart(line[i], line[i - 1]) < 9.5);
});

test('with less motion the chevrons stay in place and are there at once', () => {
  const trail = createTrail(world);
  show(trail, okrika, start, 0.6, true);
  const before = trail.chevrons.map(c => ({ ...c }));
  assert.ok(lit(trail).length >= 6);
  show(trail, okrika, start, 2, true);
  trail.chevrons.forEach((now, i) => assert.ok(apart(now, before[i]) < 0.05));
});

test('chevrons stay in place while the boat sails past them', () => {
  const trail = createTrail(world);
  show(trail, okrika, start, 2, true);
  const points = okrika.path(start.x, start.z);
  const before = trail.chevrons.map(c => ({ ...c }));
  show(trail, okrika, { ...start, ...points[2] }, 2, true);
  const kept = trail.chevrons.filter((c, i) => c.glow > 0.5 && before[i].glow > 0.5 && apart(c, start) > 45);
  assert.ok(kept.length >= 2);
  for (const c of kept) assert.ok(apart(c, before[trail.chevrons.indexOf(c)]) < 1.5);
});

test('a new destination or a reset moves the trail without sweeping it across the land, and no destination puts it out', () => {
  const trail = createTrail(world), elsewhere = waterside.find(p => p.name === 'Isaka').route, far = { ...start, ...okrika.path(start.x, start.z)[90] };
  show(trail, okrika, start, 2);
  for (const [route, boat] of [[elsewhere, start], [okrika, start], [okrika, far], [okrika, start]]) {
    for (let t = 0; t < 1.5; t += DT) {
      show(trail, route, boat, DT);
      for (const { x, z } of lit(trail)) assert.ok(world.shore(x, z) > 0.5);
    }
    assert.ok(lit(trail).length >= 5);
    for (const c of lit(trail)) assert.ok(apart(c, boat) < 110);
  }
  assert.equal(show(trail, null, start, 1.5), null);
  assert.equal(lit(trail).length, 0);
});

test('the turn marker shows only while the trail is out of view, on the side to turn to', () => {
  for (let k = 0; k < 60; k++) {
    const point = okrika.path(start.x, start.z)[k * 8], trail = createTrail(world);
    if (okrika.distance(point.x, point.z) < 40) break;
    const lead = show(trail, okrika, { ...start, ...point }, 0.1), aim = okrika.aim(point.x, point.z);
    const way = Math.atan2(aim.x - point.x, point.z - aim.z);
    const side = turn => { const boat = { ...point, heading: way + turn }; return turnSide(eyeOf(boat), boat, lead, aim, 0); };
    assert.equal(side(0), 0);
    assert.equal(side(2.4), -1, 'the way is to the left behind');
    assert.equal(side(-2.4), 1, 'the way is to the right behind');
  }
});

test('the turn marker does not flicker between sides or at the edge of the view', () => {
  const boat = { x: 0, z: 0, heading: 0 }, at = angle => ({ x: Math.sin(angle) * 16, z: -Math.cos(angle) * 16 });
  const seen = (angle, before) => turnSide(eyeOf(boat), boat, at(angle), at(angle), before);
  assert.equal(seen(Math.PI - 0.1, 1), 1);
  assert.equal(seen(-Math.PI + 0.1, 1), 1);
  assert.equal(seen(-2.2, 1), -1);
  let changes = 0, side = 0;
  for (let i = 0; i < 400; i++) {
    const next = seen(1.02 + 0.06 * Math.sin(i / 7), side);
    changes += next !== side;
    side = next;
  }
  assert.ok(changes <= 1, `changed ${changes} times`);
});
