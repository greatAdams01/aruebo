import { FIRST_BOAT, topOf } from './boats.js';

export const MAX_FORWARD = topOf({ kind: FIRST_BOAT }); // m/s, of the boat that everybody starts in
const MAX_REVERSE = 4;        // m/s
const RESPONSE_S = 0.9;       // time constant for speeding up and coasting down
const MAX_TURN = 0.85;        // rad/s at full forward speed
const MAX_STEP_S = 0.05;      // a stalled tab must not make the boat jump

// The hull is three circles along the keel, by distance forward of the middle.
const HULL = [2.4, 0.3, -1.8];
export const HULL_RADIUS = 1.1;
/** The ends of the line through the middles of the circles. */
export const keelOf = ({ x, z, heading }) => [HULL[0], HULL.at(-1)].map(forward => ({ x: x + Math.sin(heading) * forward, z: z - Math.cos(heading) * forward }));
const BOUNCE = 0.3;           // share of the speed into the bank that comes back
const SCRAPE = 4;             // 1/s of speed lost to the bank, times the square of how directly the boat meets it
const BANK_TURN = 1.6;        // rad/s that a touching bow or stern swings clear of the bank
const NOSED_IN_TURN = 0.6;    // rad/s of steering from the motor alone while touching the bank

/** Position in metres, heading in radians clockwise from -z, speed in m/s along the heading, and the `kind` of boat, see boats.js. */
export const createBoatState = (start = {}) => ({ x: 0, z: 0, heading: 0, speed: 0, ...start });

/** Advance the boat by dt seconds. The rudder needs way on, so steering at rest does nothing. Every boat turns as tightly. */
export function stepBoat(boat, { throttle, steer }, dt) {
  if (!Number.isFinite(dt) || dt <= 0) return boat;
  const step = Math.min(dt, MAX_STEP_S);
  const target = throttle * (throttle < 0 ? MAX_REVERSE : topOf(boat));
  const speed = boat.speed + (target - boat.speed) * (1 - Math.exp(-step / RESPONSE_S));
  const heading = boat.heading + steer * MAX_TURN * (speed / MAX_FORWARD) * step;
  return {
    ...(boat.kind && { kind: boat.kind }),
    x: boat.x + Math.sin(heading) * speed * step,
    z: boat.z - Math.cos(heading) * speed * step,
    heading,
    speed,
  };
}

/** The part of the hull with the least room, as its distance forward and the metres it has to spare. */
function tightestPoint(boat, world) {
  return HULL.map(forward => {
    const x = boat.x + Math.sin(boat.heading) * forward, z = boat.z - Math.cos(boat.heading) * forward;
    return { forward, x, z, room: world.clearance(x, z) - HULL_RADIUS };
  }).reduce((a, b) => (b.room < a.room ? b : a));
}

/** Metres of water around the hull, negative on land. */
export const roomAround = (boat, world) => tightestPoint(boat, world).room;
export const isAfloat = (boat, world) => roomAround(boat, world) >= 0;

/** Advance the boat by dt seconds, keeping the whole hull on water. Banks bounce it gently and turn it along the shore, and it is `touched` then. */
export function sailBoat(boat, controls, dt, world) {
  let next = stepBoat(boat, controls, dt);
  let touch = tightestPoint(next, world);
  if (touch.room >= 0) return next;

  const away = world.awayFromBank(touch.x, touch.z) ?? { x: 0, z: 0 };
  const ahead = Math.sin(next.heading) * away.x - Math.cos(next.heading) * away.z;
  const abeam = Math.cos(next.heading) * away.x + Math.sin(next.heading) * away.z;
  const step = Math.min(dt, MAX_STEP_S);
  const rebound = 1 - (1 + BOUNCE) * ahead ** 2;
  let { speed } = next;
  if (speed * ahead < 0) speed *= rebound < 0 ? rebound : Math.exp(-SCRAPE * ahead ** 2 * step);
  const turn = Math.sign(touch.forward) * abeam * BANK_TURN + controls.steer * controls.throttle * NOSED_IN_TURN;
  next = { ...next, speed, heading: next.heading + turn * step, touched: true };

  for (let i = 0; i < 8; i++) {
    touch = tightestPoint(next, world);
    if (touch.room >= 0) return next;
    const push = world.awayFromBank(touch.x, touch.z);
    if (!push) break;
    next = { ...next, x: next.x + push.x * (0.01 - touch.room), z: next.z + push.z * (0.01 - touch.room) };
  }
  return { ...boat, speed: 0, touched: true };
}
