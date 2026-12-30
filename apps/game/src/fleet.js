/** Every boat but the one that the player drives: where it lies, and which one is close enough to step into. No rendering. */

import { createBoatState, HULL_RADIUS, keelOf, roomAround } from './boat.js';
import { BOATS, farFromStart } from './boats.js';

const NEAR_KINDS = ['red', 'white'], FAR_KINDS = ['green', 'red', 'white'];
const BLUES = 2;                           // at a time
const REACH = 4, STILL_IN_REACH = 5;       // metres of water between two hulls at which the player can step across
const SLOW = 1.5, STILL_SLOW = 2.5;        // m/s
const AROUND = 16;                         // metres; no hull or landing farther off can touch the boat
const FREE_WATER = 40;                     // metres down the creek that a reset looks for room

/** The closest point on a line between two points, its distance, and the direction from there. */
function fromLine([a, b], x, z) {
  const dx = b.x - a.x, dz = b.z - a.z, t = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz)));
  const offX = x - a.x - t * dx, offZ = z - a.z - t * dz, distance = Math.hypot(offX, offZ);
  return { distance, away: distance ? { x: offX / distance, z: offZ / distance } : { x: 1, z: 0 } };
}

/** Metres of water between two boats. */
function gapBetween(a, b) {
  const [from, to] = keelOf(a), keel = keelOf(b);
  return Math.min(...[0, 0.25, 0.5, 0.75, 1].map(t => fromLine(keel, from.x + (to.x - from.x) * t, from.z + (to.z - from.z) * t).distance)) - 2 * HULL_RADIUS;
}

/**
 * The boats at the docks as the game opens. The colours belong to the docks and are the same for everybody, except that blue boats take
 * the place of others at two far docks, picked anew each time.
 *
 * @param docks `{ moorings, landings }`, see towns.js
 */
export function createFleet(world, { moorings, landings }, random = Math.random) {
  const remote = moorings.filter(({ place, isTown }) => !isTown && farFromStart(place, world.start) >= BOATS.blue.beyond);
  const blues = Array.from({ length: Math.min(BLUES, remote.length) }, () => remote.splice(Math.floor(random() * remote.length), 1)[0]);
  const boats = moorings.map((mooring, i) => {
    const { x, z, heading, side, out, place } = mooring, kinds = farFromStart(place, world.start) >= BOATS.green.beyond ? FAR_KINDS : NEAR_KINDS;
    return { kind: blues.includes(mooring) ? 'blue' : kinds[i % kinds.length], x, z, heading, dock: { side, out } };
  });
  // A landing is 5 m wide, with its middle 1.2 m behind the front.
  const piles = landings.map(({ x, z, heading }) => {
    const sin = Math.sin(heading), cos = Math.cos(heading), middle = { x: x - 1.2 * sin, z: z - 1.2 * cos };
    return { ...middle, line: [-1.3, 1.3].map(across => ({ x: middle.x + across * cos, z: middle.z - across * sin })), radius: 1.2 };
  });
  let offered = null;

  /** The world with the boats and landings around a boat as banks. A boat that touches one already can leave it, but gets no closer. */
  function around(boat) {
    const near = [...boats, ...piles].filter(({ x, z }) => Math.hypot(x - boat.x, z - boat.z) < AROUND).map(({ line, radius = HULL_RADIUS, ...other }) => {
      const solid = line ?? keelOf(other), room = roomAround(boat, { clearance: (x, z) => fromLine(solid, x, z).distance - radius });
      return { solid, radius: radius + Math.min(0, room) };
    });
    if (!near.length) return world;
    const closest = (x, z) => near.map(({ solid, radius }) => {
      const { distance, away } = fromLine(solid, x, z);
      return { room: distance - radius, away };
    }).reduce((a, b) => (b.room < a.room ? b : a));
    return {
      ...world,
      clearance: (x, z) => Math.min(world.clearance(x, z), closest(x, z).room),
      awayFromBank(x, z) {
        const { room, away } = closest(x, z);
        return room < world.clearance(x, z) ? away : world.awayFromBank(x, z);
      },
    };
  }

  return {
    boats,
    around,
    /** The boat that the player can step into from here, or null. It takes a little more to lose one than to find it, so it does not flicker. */
    offer(boat) {
      const speed = Math.abs(boat.speed);
      const [best] = boats.filter(({ x, z }) => Math.hypot(x - boat.x, z - boat.z) < AROUND).map(other => ({ other, gap: gapBetween(boat, other) }))
        .filter(({ other, gap }) => (other === offered ? gap < STILL_IN_REACH && speed < STILL_SLOW : gap < REACH && speed < SLOW))
        .sort((a, b) => a.gap - b.gap);
      return offered = best?.other ?? null;
    },
    /** The player steps from their boat into another. Theirs stays where it is. Returns the new one, at rest. */
    swap({ kind, x, z, heading }, other) {
      boats[boats.indexOf(other)] = { kind, x, z, heading };
      return createBoatState({ kind: other.kind, x: other.x, z: other.z, heading: other.heading });
    },
    /** The start, or the first place down the creek from it with no boat in the way. */
    freeStart(start) {
      for (let way = 0; way < FREE_WATER; way++) {
        const at = { ...start, x: start.x + Math.sin(start.heading) * way, z: start.z - Math.cos(start.heading) * way };
        if (world.clearance(at.x, at.z) > 0 && boats.every(other => gapBetween(at, other) > 0)) return at;
      }
      return start;
    },
  };
}
