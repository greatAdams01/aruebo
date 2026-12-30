import { FAR_DRIFT } from './achievements.js';
import { fastestWithin, topOf } from './boats.js';
import { ARRIVAL_RANGE } from './navigation.js';
import { DOCK_RANGE, farthestOf, leastSailed, MOST_VISITS, SHORTEST_TRIP, VISIT_RANGE } from './play-rules.js';

const STILL_PLAYING = 60; // seconds a boat may lie still and the time still counts
const LONGEST_FRAME = 1;  // seconds. Longer means that the game was not on the screen.
const MOVES = 0.3;        // m/s
const DOCK_NEARBY = 30;   // metres from where the boat arrives to a dock that places share
const LEFT = 60;          // metres from a place where the boat was put, before arriving there counts

/**
 * Counts what the player does: time, distance, places and trips. It knows nothing of who plays and sends nothing.
 *
 * @param docks where the boats lie as the game opens, `{ x, z, place }`, see towns.js
 * @param onArrive hears the name of a place as the boat arrives at it, whether or not it was the destination
 */
export function createPlayLog(world, { docks = [], onArrive = () => {} } = {}) {
  const places = world.places.filter(place => place.water);
  const near = (a, b, range) => Math.hypot(a.x - b.x, a.z - b.z) <= range;
  const docksOf = new Map(places.map(({ name, water }) => {
    const own = docks.filter(dock => dock.place.name === name);
    return [name, own.length ? own : docks.filter(dock => near(dock, water, DOCK_NEARBY))];
  }));
  const isAt = ({ name, water }, boat) => near(water, boat, ARRIVAL_RANGE) || docksOf.get(name).some(dock => near(dock, boat, DOCK_RANGE));
  let arrivals = new Set(), here = new Set(), held = []; // places arrived at, the ones the boat is at, and the ones it was put at
  let seconds = 0, metres = 0, visits = [], lastPlace = null, placeBefore = null;
  let atRest = 0, trip = null, around = new Set();
  let farthest = 0, chosen = null; // metres from the start that the server knows of, and the boat that was switched to
  let blueAt = null; // where the last blue boat that was switched into lay
  let isClean = true, drift = 0, feats = new Set(); // whether the trip has met no bank, and metres since the engine went off

  const placesAround = ({ x, z }) => new Set(places.filter(({ water }) => Math.hypot(water.x - x, water.z - z) <= VISIT_RANGE).map(({ name }) => name));

  function add(visit) {
    // The server would refuse everything. It happens when a session starts shortly before an arrival.
    if (visits.length === MOST_VISITS || leastSailed([...visits, visit], placeBefore, world) > Math.floor(metres)) return false;
    visits.push(visit);
    lastPlace = visit.place;
    farthest = Math.max(farthest, farthestOf([visit.place], world));
    return true;
  }

  return {
    /** Starts from zero, for a new session. `known` is how far from the start the player has been, as the server knows it. */
    clear(known = 0) {
      farthest = known;
      seconds = metres = drift = 0;
      visits = [];
      arrivals.clear();
      feats.clear();
      placeBefore = lastPlace;
    },
    /** The boat is put somewhere, without sailing. The places there do not count until it has left them. */
    placeAt(boat) {
      around = placesAround(boat);
      held = places.filter(place => near(place.water, boat, VISIT_RANGE));
      here = new Set();
      drift = 0;
    },
    /** The player steps into another boat, which lies at `x` and `z`. It has not drifted yet. */
    switchTo(kind, { x, z } = {}) {
      chosen = kind;
      if (kind === 'blue') blueAt = { x, z };
      drift = 0;
    },
    /** One frame of the game, from one boat to the next. Says whether there is news that the server should have right away. */
    sail(before, boat, elapsed, isCoasting = false) {
      const way = Math.hypot(boat.x - before.x, boat.z - before.z);
      atRest = Math.abs(boat.speed) > MOVES ? 0 : atRest + elapsed;
      if (atRest < STILL_PLAYING) seconds += Math.min(elapsed, LONGEST_FRAME);
      // A fast boat that was found while the server was away counts as one that the server can believe in.
      metres += way * Math.min(1, fastestWithin(farthest) / topOf(boat));
      if (trip) trip = { seconds: trip.seconds + Math.min(elapsed, LONGEST_FRAME), metres: trip.metres + way };
      if (boat.touched) isClean = false;
      drift = isCoasting ? drift + way : 0;
      let isNews = drift >= FAR_DRIFT && !feats.has('longest-drift');
      if (isNews) feats.add('longest-drift');
      const now = placesAround(boat);
      for (const place of now) if (!around.has(place) && add({ place, isTrip: false })) isNews = true;
      around = now;
      held = held.filter(({ water }) => near(water, boat, LEFT));
      const at = new Set(places.filter(place => !held.includes(place) && isAt(place, boat)).map(({ name }) => name));
      for (const name of at) {
        if (!here.has(name)) onArrive(name);
        // A dock can be farther off than a visit, and in a new session the boat may be at a place already.
        if (!arrivals.has(name) && (visits.some(visit => visit.place === name) || add({ place: name, isTrip: false }))) {
          arrivals.add(name);
          isNews = true;
        }
      }
      here = at;
      return isNews;
    },
    /** The player picked a destination that is so many metres away along the creeks. */
    headFor(away) {
      trip = away >= SHORTEST_TRIP ? { seconds: 0, metres: 0 } : null;
      isClean = true;
    },
    /** The time and the way since `headFor`, or null if that was too close for a trip. */
    arriveAt(place) {
      const made = trip;
      if (made && add({ place, isTrip: true }) && isClean) feats.add('clean-run');
      trip = null;
      return made;
    },
    /** Since the last `clear`. */
    totals: () => ({ seconds: Math.ceil(seconds), metres: Math.floor(metres), visits: [...visits] }),
    /** The places that the player arrived at since the last `clear`, all of them among the visits. */
    arrivals: () => [...arrivals],
    /** The kind of boat that the player switched to last, or null. */
    boat: () => chosen,
    /** Where the player last stepped into a blue boat, or null. Like the boat, it is told again in a new session. */
    blueAt: () => blueAt,
    /** What the player did since then that only the game can see, see achievements.js. */
    feats: () => [...feats],
  };
}
