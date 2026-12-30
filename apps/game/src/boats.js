/** The boats by colour, for the game and the server. No rendering. */

/**
 * `top` is the full speed ahead in m/s. `beyond` is how far from the start a place has to be to have such a boat at its dock, in
 * metres in a straight line. The server believes in a fast boat only once the player has been that far, see play-rules.js.
 */
export const BOATS = {
  white: { top: 13, beyond: 0, topside: 0xf2ebdd, stripe: 0xffc907 },
  red: { top: 15, beyond: 0, topside: 0xb8432f, stripe: 0xf2ebdd },
  green: { top: 16.5, beyond: 400, topside: 0x3f7d5c, stripe: 0xffc907 },
  blue: { top: 18, beyond: 1000, topside: 0x2f6f8f, stripe: 0xf2ebdd },
};
export const FIRST_BOAT = 'white';

/**
 * The small docks where a blue boat can lie as the game opens, and their places, for the server. The game works them out from the
 * map, see towns.js and fleet.js, and a test compares.
 */
export const BLUE_DOCKS = [
  { place: 'Okochiri', x: 2383, z: 380.7 }, { place: 'Alonchia-Igobama', x: 2262, z: 247.6 }, { place: 'Ogoloma', x: 1639, z: 535.9 },
  { place: 'Kalio Ama', x: 1310.7, z: -42.5 }, { place: 'George Ama', x: 1358.7, z: 140.5 }, { place: 'Snake Island', x: 1648.7, z: 1568.2 },
  { place: 'Bakana', x: -1041.4, z: 97.3 },
];
const AT_DOCK = 2; // metres. A boat that nobody has moved lies where the map puts it.

/** Whether a boat at this spot lies at such a dock, and the player has been to its place. */
export const isAtBlueDock = ({ x, z }, been) => BLUE_DOCKS.some(dock => Math.hypot(dock.x - x, dock.z - z) <= AT_DOCK && been.includes(dock.place));

export const isBoat = kind => typeof kind === 'string' && Object.hasOwn(BOATS, kind);
export const topOf = ({ kind = FIRST_BOAT }) => BOATS[kind].top;

/** Metres in a straight line from the start to where the boat arrives at a place. */
export const farFromStart = ({ water }, start) => Math.hypot(water.x - start.x, water.z - start.z);

/** The full speed of the fastest boat that somebody can have found who has been so many metres from the start. */
export const fastestWithin = metres => Math.max(...Object.values(BOATS).filter(({ beyond }) => beyond <= metres).map(({ top }) => top));
