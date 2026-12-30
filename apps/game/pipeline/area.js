/** Everything that decides which part of OpenStreetMap becomes the game world, and how it is changed for play. */

// The world, in degrees. The boat is stopped at these edges.
export const BOUNDS = { south: 4.690, north: 4.795, west: 6.985, east: 7.125 };

// The Port Harcourt waterfront, where Akubiakri Creek begins, 190 m from the ferry terminal OSM maps as node 9756977070.
// It is x = 0, z = 0 in the game. Heading is in degrees clockwise from north and points down the creek.
export const START = { lon: 7.0243037, lat: 4.7559838, heading: 143 };

// Real metres per game metre. The same factor applies everywhere, so shapes and directions stay true.
export const DISTANCE_SCALE = 4;

// Narrowest channel in game metres, by OSM waterway class. Classes left out are used only where OSM maps their banks.
export const MIN_WIDTH = { river: 32, stream: 18 };

// Places further than this from sailable water, in game metres, get no sailable point.
export const MAX_PLACE_DISTANCE = 150;

// Game metres of land and water kept beyond the bounds so the banks do not end in view.
export const MARGIN = 340;

// Names that differ from OpenStreetMap, as local people spell them.
export const NAME_CORRECTIONS = { 'Okirka Creek': 'Okrika Creek' };

// Where to arrive when the closest water is the wrong side of town. OSM puts Port Harcourt's point near its north shore.
export const WATERFRONTS = { 'node/27565065': START };

// Pin the OSM snapshot so a rebuild gives the same map. Change it to pick up newer mapping.
export const OSM_DATE = '2026-12-28T00:00:00Z';

const M_PER_DEG_LAT = 111320;
const M_PER_DEG_LON = M_PER_DEG_LAT * Math.cos(START.lat * Math.PI / 180);

/** Longitude and latitude to game metres: x is east, z is south. */
export const toGame = (lon, lat) => [
  (lon - START.lon) * M_PER_DEG_LON / DISTANCE_SCALE,
  (START.lat - lat) * M_PER_DEG_LAT / DISTANCE_SCALE,
];
