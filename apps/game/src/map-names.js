/** Where the names on the full map go, and from which zoom on each one shows. No rendering. */

import { MAX_SCALE } from './map-view.js';

const LARGE = ['city', 'town'];
const HALF_LINE = 9, HALF_DOT = 4;    // CSS pixels from the middle of a line of text and of a place to their edges, with some air
const REPEAT = 420, REPEATS = 3;     // pixels between two names of the same creek, and how many it gets at most
const OVER_WATER = [0.25, 0.9];      // zooms at which a creek's name should lie on the bank

export const placeStyle = place => (LARGE.includes(place.kind) ? 'large' : 'small');

/** A name's box on the screen. `dx` and `dy` are pixels from its place on the map to its middle. */
export const boxOf = ({ x, z, dx, dy, half }, scale) => ({
  left: x * scale + dx - half, right: x * scale + dx + half, top: z * scale + dy - HALF_LINE, bottom: z * scale + dy + HALF_LINE,
});

/** The zooms at which two things that keep their size on the screen are closer than `reach` along one axis. */
function closeAt(apart, offset, reach) {
  if (Math.abs(apart) < 1e-9) return Math.abs(offset) < reach ? [0, Infinity] : [Infinity, 0];
  const middle = -offset / apart, half = Math.abs(reach / apart);
  return [middle - half, middle + half];
}

/** The largest zoom at which a name would cover something else, which shows from `other.from` on, or 0. */
function lastMeeting(name, other) {
  const [left, right] = closeAt(other.x - name.x, other.dx - name.dx, other.half + name.half);
  const [low, high] = closeAt(other.z - name.z, other.dy - name.dy, other.halfHeight + HALF_LINE);
  const last = Math.min(right, high);
  return Math.max(left, low, other.from) < last ? last : 0;
}

/**
 * Names in order of importance. Zooming in never hides or moves one: each keeps its side, and comes in where it covers neither a
 * more important name nor a place. `measure(text, style)` gives the width in pixels. `from` is the smallest zoom that a name shows at.
 */
export function layOutNames(world, measure) {
  const names = [], dots = world.places.filter(p => p.water).map(({ x, z }) => ({ x, z, dx: 0, dy: 0, half: HALF_DOT, halfHeight: HALF_DOT, from: 0 }));

  function fromOf(name) {
    let from = 0;
    for (const other of names) {
      from = Math.max(from, lastMeeting(name, other));
      if (name.creek && other.creek === name.creek) from = Math.max(from, REPEAT / Math.hypot(name.x - other.x, name.z - other.z));
    }
    for (const dot of dots) if (dot.x !== name.x || dot.z !== name.z) from = Math.max(from, lastMeeting(name, dot));
    return from;
  }

  function add(name, spots) {
    let best = null;
    for (const spot of spots) {
      const from = fromOf({ ...name, ...spot });
      if (from < (best?.from ?? MAX_SCALE)) best = { ...name, ...spot, halfHeight: HALF_LINE, from };
    }
    if (best) names.push(best);
  }

  function addPlace(place) {
    const style = placeStyle(place), half = measure(place.name, style) / 2 + 3, { x, z } = place;
    add({ text: place.name, style, place, x, z, half }, [[half + 6, 0], [-half - 6, 0], [0, -14], [0, 14]].map(([dx, dy]) => ({ dx, dy })));
  }

  /** On the bank beside the creek, where the least of the name lies over water. */
  function creekSpots({ name, lines }) {
    const half = measure(name, 'creek') / 2 + 3;
    return lines.flat().flatMap(([lineX, z], i, { length }) => [-1, 1].map(side => {
      let x = lineX;
      while (world.shore(x, z) > 0 && Math.abs(x - lineX) < 200) x += side * 4;
      let wet = 0;
      for (const scale of OVER_WATER) {
        for (let along = 8; along < 2 * half; along += 20) for (const dy of [-6, 6]) wet += world.shore(x + side * along / scale, z + dy / scale) > 0;
      }
      return { x, z, dx: side * (half + 5), dy: 0, half, wet: wet + 12 * Math.abs(i / length - 0.5) };
    })).sort((a, b) => a.wet - b.wet);
  }

  world.places.filter(p => LARGE.includes(p.kind)).forEach(addPlace);
  const creeks = world.creeks.map(creek => ({ name: { text: creek.name, style: 'creek', creek }, spots: creekSpots(creek) }));
  for (const { name, spots } of creeks) add(name, spots);
  world.places.filter(p => !LARGE.includes(p.kind)).forEach(addPlace);
  for (let i = 1; i < REPEATS; i++) for (const { name, spots } of creeks) add(name, spots);
  return names;
}
