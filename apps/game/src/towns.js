/** Where the invented houses, jetties and docked speedboats are: a waterfront in the towns, a small dock everywhere else. No rendering. */

import { roomAround } from './boat.js';

const TOWNS = ['Port Harcourt', 'Okrika'];
const WATERFRONT = 150;              // metres of bank each way from the town's landfall
const DOCK = { nearest: 10, best: 16, farthest: 30 }; // metres from where the boat arrives to the boat at a small dock
const SIGN_INLAND = 2.5;

const JETTY_SPACING = 26;            // metres along the bank
export const JETTY = { width: 5, length: 9 };
const HOUSE_SPACING = 10;            // metres along the bank
const HOUSE_ROWS = [8, 18.5, 29];    // metres inland from the bank
export const HOUSE = { width: 7, depth: 6 };  // roof edge to roof edge
const MOORINGS = 4;                   // docked speedboats in each town
const MOORING_OUT = [1.2, 2.8];      // metres from the front of a jetty to the middle line of its speedboat
const MOORING_ROOM = 0.15;           // metres of water between a docked speedboat and the bank
const WAY_OUT = { ahead: 2, abeam: 7.5 }; // metres to the bank that are wanted 8 to 20 m ahead of a boat at a small dock, and 8 m to its side
/** Docks that are put by hand. At Bakana boats come round a bend along the bank that would be chosen. */
const DOCK_AT = { Bakana: { x: -1044, z: 97 } };
/** A landing on piles for a place that is out on the water, with no bank to build on. Metres from its front edge to the back one. */
export const LANDING = 2.4;

const HOUSE_GAP = 9.3;               // metres between house centres, more than a house measures corner to corner
const JETTY_GAP = 7.5;               // metres from a house centre to the middle line of a jetty
const SIGN_GAP = { house: 9, jetty: 6 };
const TREE_GAP = { house: 6.5, jetty: 5, sign: 6 };

/** Repeatable noise in [0, 1). */
export const random = (a, b, salt) => {
  const value = Math.sin(a * 127.1 + b * 311.7 + salt * 74.7) * 43758.5453;
  return value - Math.floor(value);
};

const distance = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

/** Where a place's sign stands: on the bank beside its sailable point, or on the town's side of the water for a town. */
export function signSpot(world, place) {
  let { x, z } = TOWNS.includes(place.name) ? landfall(world, place) : place.water;
  const length = Math.hypot(place.x - x, place.z - z) || 1;
  for (let i = 0; i < 200 && world.shore(x, z) > -SIGN_INLAND; i++) {
    const away = world.awayFromBank(x, z);
    x += away ? -away.x : (place.x - x) / length;
    z += away ? -away.z : (place.z - z) / length;
  }
  return { x, z };
}

/** A place OSM puts out on the water has no bank of its own to mark. */
export const hasSign = (world, place) => Boolean(place.water) && world.shore(place.x, place.z) < 2;

/** Where a straight line from a place's sailable point to the place itself comes ashore: the town's own side of the water. */
function landfall(world, { x, z, water }) {
  const length = Math.hypot(x - water.x, z - water.z);
  let gone = 0;
  const at = () => ({ x: water.x + (x - water.x) * gone / length, z: water.z + (z - water.z) * gone / length });
  while (gone < length && world.shore(at().x, at().z) > 0) gone++;
  return at();
}

/** Points a metre apart along the waterline both ways from a spot on the bank, with the direction to the water. */
function traceBank(world, from, reach = WATERFRONT) {
  const points = [];
  for (const side of [-1, 1]) {
    let { x, z } = from;
    for (let i = 0; i <= reach; i++) {
      for (let settle = 0; settle < 4; settle++) {
        const away = world.awayFromBank(x, z), shore = world.shore(x, z);
        if (!away) return points;
        x -= away.x * shore;
        z -= away.z * shore;
      }
      const away = world.awayFromBank(x, z);
      if (!away) break;
      points[reach + side * i] = { x, z, away };
      x += away.z * side;
      z -= away.x * side;
    }
  }
  return points.filter(Boolean);
}

/** Corners and edge middles of a footprint. Its front is +z before turning by the heading. */
export function footprint({ x, z, heading }, width, front, back) {
  const sin = Math.sin(heading), cos = Math.cos(heading);
  return [-1, 0, 1].flatMap(across => [front, (front + back) / 2, back].map(along => ({
    x: x + across * width / 2 * cos + along * sin,
    z: z - across * width / 2 * sin + along * cos,
  })));
}
export const houseFootprint = house => footprint(house, HOUSE.width, HOUSE.depth / 2, -HOUSE.depth / 2);
export const jettyFootprint = jetty => footprint(jetty, JETTY.width, 0, -JETTY.length);

const alongJetty = ({ x, z, heading }) => [0, 0.5, 1].map(t => ({ x: x - Math.sin(heading) * JETTY.length * t, z: z - Math.cos(heading) * JETTY.length * t }));

/** A jetty from a point on the bank. On a bulging bank its corners reach the water first, so it is pulled back until they do not. */
function jettyAt({ x, z, away }, isDry) {
  for (let back = 0; back < 2; back += 0.1) {
    const jetty = { x: x - away.x * back, z: z - away.z * back, heading: Math.atan2(away.x, away.z) };
    if (isDry(jettyFootprint(jetty))) return jetty;
  }
}

/**
 * Where a speedboat lies alongside a jetty, or undefined if the bank is in the way. It is afloat, so somebody can step into it and sail
 * off, and points the way with more water ahead. `out` is how far its middle line is from the jetty and `side` where it has the jetty,
 * 1 for starboard. `ahead` and `abeam` are the metres to the bank there, see WAY_OUT.
 */
function mooringAt(jetty, world) {
  const sin = Math.sin(jetty.heading), cos = Math.cos(jetty.heading);
  for (let out = MOORING_OUT[0]; out <= MOORING_OUT[1]; out += 0.1) {
    const x = jetty.x + sin * out, z = jetty.z + cos * out, abeam = world.clearance(x + sin * 8, z + cos * 8);
    const [best] = [1, -1].map(side => {
      const heading = Math.atan2(-side * cos, -side * sin);
      return { x, z, heading, side, out, abeam, ahead: Math.min(...[8, 14, 20].map(way => world.clearance(x + Math.sin(heading) * way, z - Math.cos(heading) * way))) };
    }).filter(mooring => roomAround(mooring, world) >= MOORING_ROOM).sort((a, b) => b.ahead - a.ahead);
    if (best) return best;
  }
}

/** What speaks against a small dock, in metres: too near or far from where the boat arrives, or too little water to sail off. */
const flawsOf = (mooring, { name, water }) => (DOCK_AT[name] ? distance(mooring, DOCK_AT[name]) * 10 : Math.abs(distance(mooring, water) - DOCK.best))
  + 6 * (Math.max(0, WAY_OUT.ahead - mooring.ahead) + Math.max(0, WAY_OUT.abeam - mooring.abeam));

/** The closest point on the bank, or null far out on the water. */
function nearestBank(world, { x, z }) {
  for (let i = 0; i < 8; i++) {
    const away = world.awayFromBank(x, z), shore = world.shore(x, z);
    if (!away || shore > world.grid.shoreRange - 1) return null;
    x -= away.x * shore;
    z -= away.z * shore;
  }
  return { x, z };
}

/**
 * Houses in rows behind the bank, and jetties that end at the waterline, so the boat has the same water with and without them. The
 * docked speedboats lie alongside. Positions are fixed by the map: every player sees the same towns and docks.
 */
export function planTowns(world) {
  const houses = [], jetties = [], landings = [], moorings = [];
  const signs = world.places.filter(p => hasSign(world, p)).map(p => signSpot(world, p));
  const isDry = points => points.every(p =>
    world.shore(p.x, p.z) <= 0 && world.sample(1, p.x, p.z) < 128 && world.sample(2, p.x, p.z) < 100);
  const isClearOfSigns = jetty => alongJetty(jetty).every(p => signs.every(s => distance(s, p) > SIGN_GAP.jetty));

  for (const name of TOWNS) {
    const place = world.places.find(p => p.name === name), bank = traceBank(world, landfall(world, place));

    for (let i = JETTY_SPACING / 2; i < bank.length; i += JETTY_SPACING) {
      const jetty = jettyAt(bank[i], isDry);
      if (jetty && isClearOfSigns(jetty)) jetties.push(jetty);
    }

    HOUSE_ROWS.forEach((inland, row) => {
      for (let i = row * 3; i < bank.length; i += HOUSE_SPACING) {
        const { x, z, away } = bank[i], depth = inland + (random(x, z, 1) - 0.5) * 2;
        const house = {
          x: x - away.x * depth,
          z: z - away.z * depth,
          heading: Math.atan2(away.x, away.z) + (random(x, z, 2) - 0.5) * 0.3,
        };
        if (isDry(houseFootprint(house)) && world.shore(house.x, house.z) < 1 - HOUSE_ROWS[0]
          && houses.every(h => distance(h, house) > HOUSE_GAP)
          && jetties.every(j => alongJetty(j).every(p => distance(p, house) > JETTY_GAP))
          && signs.every(s => distance(s, house) > SIGN_GAP.house)) houses.push(house);
      }
    });

    // The jetties closest to where the boat arrives get the speedboats.
    const docked = jetties.toSorted((a, b) => distance(a, place.water) - distance(b, place.water)).map(jetty => mooringAt(jetty, world))
      .filter(mooring => mooring && distance(mooring, place.water) > DOCK.nearest);
    moorings.push(...docked.slice(0, MOORINGS).map(mooring => ({ ...mooring, place, isTown: true })));
  }

  // One dock is enough for places that share it. It may stand on mud or in a clearing in the mangrove.
  const arrivals = world.places.filter(place => place.water).map(({ water }) => water);
  const isFree = jetty => isClearOfSigns(jetty) && alongJetty(jetty).every(p => houses.every(h => distance(h, p) > JETTY_GAP) && jetties.every(j => distance(j, p) > JETTY_SPACING / 2));
  for (const place of world.places) {
    if (!place.water || moorings.some(m => distance(m, place.water) < DOCK.farthest)) continue;
    const bank = nearestBank(world, DOCK_AT[place.name] ?? place.water);
    const isLand = points => points.every(p => world.shore(p.x, p.z) <= 0);
    if (!bank) {
      // The landing stands behind the arrival point as seen from the start, with its boat on the side towards it.
      const back = Math.hypot(place.water.x - world.start.x, place.water.z - world.start.z), x = (place.water.x - world.start.x) / back, z = (place.water.z - world.start.z) / back;
      const landing = { x: place.water.x + x * DOCK.best, z: place.water.z + z * DOCK.best, heading: Math.atan2(-x, -z) };
      landings.push(landing);
      moorings.push({ ...mooringAt(landing, world), place });
      continue;
    }
    const built = traceBank(world, bank, DOCK.farthest).map(point => jettyAt(point, isLand)).filter(jetty => jetty && isFree(jetty));
    const [best] = [...jetties.filter(jetty => distance(jetty, place.water) < DOCK.farthest + JETTY.length), ...built]
      .map(jetty => ({ jetty, mooring: mooringAt(jetty, world) }))
      .filter(({ mooring }) => mooring && distance(mooring, place.water) < DOCK.farthest && arrivals.every(arrival => distance(mooring, arrival) > DOCK.nearest))
      .map(dock => ({ ...dock, flaws: flawsOf(dock.mooring, place) })).sort((a, b) => a.flaws - b.flaws);
    if (!jetties.includes(best.jetty)) jetties.push(best.jetty);
    moorings.push({ ...best.mooring, place });
  }

  /** Whether a tree at this position would grow into a house or a jetty, or hide a sign. */
  const isBuilt = (x, z) => houses.some(h => distance(h, { x, z }) < TREE_GAP.house)
    || jetties.some(j => alongJetty(j).some(p => distance(p, { x, z }) < TREE_GAP.jetty))
    || signs.some(s => distance(s, { x, z }) < TREE_GAP.sign);

  return { houses, jetties, landings, moorings, isBuilt };
}
