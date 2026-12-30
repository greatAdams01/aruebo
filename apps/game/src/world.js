/** Map data for the creek world: distance to the bank, land cover, places and creek names. No rendering. */

import { decodeMap } from './creek-map.js';

export { decodeMap };

function distanceToLine(line, x, z) {
  let best = Infinity;
  for (let i = 0; i + 1 < line.length; i++) {
    const [ax, az] = line[i], dx = line[i + 1][0] - ax, dz = line[i + 1][1] - az;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
    best = Math.min(best, Math.hypot(x - ax - t * dx, z - az - t * dz));
  }
  return best;
}

const CREEK_NAME_RANGE = 90, PLACE_NAME_RANGE = 220; // metres

/** x is east and z is south, in game metres from the start. */
export function createWorld(map, { width, height, pixels }) {
  const { grid, bounds, places, creeks } = map;
  if (width !== grid.width || height !== grid.height) throw new Error('creeks.png and creeks.json do not match');

  /** Bilinear sample of one channel, 0 to 255. Channels: 0 bank distance, 1 mangrove, 2 tidal mud. */
  function sample(channel, x, z) {
    const u = Math.max(0, Math.min(width - 1.001, (x - grid.x) / grid.cell - 0.5));
    const v = Math.max(0, Math.min(height - 1.001, (z - grid.z) / grid.cell - 0.5));
    const column = Math.floor(u), row = Math.floor(v), fu = u - column, fv = v - row;
    const at = (row * width + column) * 3 + channel, below = at + width * 3;
    return (pixels[at] * (1 - fu) + pixels[at + 3] * fu) * (1 - fv) + (pixels[below] * (1 - fu) + pixels[below + 3] * fu) * fv;
  }

  /** Metres to the nearest bank: positive on water, negative on land, limited to the stored range. */
  const shore = (x, z) => (sample(0, x, z) - 128) / 127 * grid.shoreRange;

  /** Metres the boat can move before it meets a bank or the edge of the map. */
  const clearance = (x, z) => Math.min(shore(x, z), x - bounds.left, bounds.right - x, z - bounds.top, bounds.bottom - z);

  /** Unit direction away from the nearest bank or map edge, or null where there is no nearest one. */
  function awayFromBank(x, z) {
    const reach = grid.cell / 2;
    const dx = clearance(x + reach, z) - clearance(x - reach, z), dz = clearance(x, z + reach) - clearance(x, z - reach);
    const length = Math.hypot(dx, dz);
    return length > 1e-6 ? { x: dx / length, z: dz / length } : null;
  }

  /** Names for the readout: the creek the boat is in, or null, and the closest place. Beside a named creek, a far place is null. */
  function nameAt(x, z) {
    let creek = null, creekDistance = CREEK_NAME_RANGE;
    for (const { name, lines } of creeks) {
      for (const line of lines) {
        const distance = distanceToLine(line, x, z);
        if (distance < creekDistance) [creek, creekDistance] = [name, distance];
      }
    }
    let place = null, placeDistance = creek ? PLACE_NAME_RANGE : Infinity;
    for (const { name, water } of places) {
      const distance = water ? Math.hypot(water.x - x, water.z - z) : Infinity;
      if (distance < placeDistance) [place, placeDistance] = [name, distance];
    }
    return { creek, place };
  }

  return { ...map, width, height, pixels, sample, shore, clearance, awayFromBank, nameAt };
}
