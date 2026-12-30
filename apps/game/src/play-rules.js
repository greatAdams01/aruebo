/** What counts as play. The game counts with these numbers and the server checks with them. */

import { BOATS, farFromStart, fastestWithin } from './boats.js';

export const VISIT_RANGE = 40;           // metres in a straight line from a place that count as having been there
export const DOCK_RANGE = 10;            // metres from a place's dock that count as having arrived there
export const SHORTEST_TRIP = 50;         // metres along the creeks to a destination when it is picked, or arriving is no trip
const SAILED_PER_TRIP = 20;              // metres that are surely sailed on such a trip, which ends within ARRIVAL_RANGE
const PUSHED = 1.05;                     // times its top speed that a bank can push a boat along
export const MOST_VISITS = 500;          // in one session

/**
 * The least that has to be sailed for a list of visits, in metres. The boat gets from one place to the next by sailing, or it is
 * reset to the start and sails from there.
 *
 * @param visits `{ place, isTrip }` in the order they happened
 * @param from the name of the place where the boat was last, or null for the start
 * @param world its `start` and `places`
 */
export function leastSailed(visits, from, { start, places }) {
  const waterAt = name => places.find(place => place.name === name)?.water ?? start;
  const between = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
  let metres = 0, last = waterAt(from);
  for (const { place } of visits) {
    const here = waterAt(place);
    metres += Math.max(0, Math.min(between(last, here), between(start, here)) - 2 * VISIT_RANGE);
    last = here;
  }
  return Math.max(metres, SAILED_PER_TRIP * visits.filter(({ isTrip }) => isTrip).length);
}

/**
 * How far from the start somebody has been who was at these places, in metres. Fast boats are only found far away, so this limits how
 * fast they can have sailed. Which boat a player says they have proves nothing and is not asked.
 */
export const farthestOf = (names, { start, places }) => Math.max(0, ...places.filter(({ name, water }) => water && names.includes(name)).map(place => farFromStart(place, start)));

/** The m/s that a player can have made who has been so many metres from the start. */
export const fastestFor = farthest => fastestWithin(farthest) * PUSHED;

/** Whether somebody who has been so far can have found such a boat. */
export const canHave = (kind, farthest) => BOATS[kind].beyond <= farthest;
