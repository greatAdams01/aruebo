/** Turn .cache/osm.json into the game world: public/data/creeks.png and public/data/creeks.json. */
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { crc32, deflateSync } from 'node:zlib';
import {
  BOUNDS, DISTANCE_SCALE, MARGIN, MAX_PLACE_DISTANCE, MIN_WIDTH, NAME_CORRECTIONS, START, WATERFRONTS, toGame,
} from './area.js';
import { CELL, FINE, measureMap, SHORE_RANGE } from '../src/creek-map.js';

const SAIL_CLEARANCE = 3;  // metres from the bank that the boat needs to pass

const { elements } = JSON.parse(await readFile(new URL('../.cache/osm.json', import.meta.url)));
const round = value => Math.round(value * 10) / 10;

const [left, top] = toGame(BOUNDS.west, BOUNDS.north);
const [right, bottom] = toGame(BOUNDS.east, BOUNDS.south);
const originX = Math.floor((left - MARGIN) / CELL) * CELL, originZ = Math.floor((top - MARGIN) / CELL) * CELL;
const width = Math.ceil((right + MARGIN - originX) / CELL), height = Math.ceil((bottom + MARGIN - originZ) / CELL);
const ratio = CELL / FINE, w = width * ratio, h = height * ratio;
const toFine = ({ lon, lat }) => {
  const [x, z] = toGame(lon, lat);
  return [(x - originX) / FINE, (z - originZ) / FINE];
};

// ---------------------------------------------------------------- drawing
/** Even-odd fill, so holes in a multipolygon stay dry. */
function fillRings(grid, rings) {
  const crossings = Array.from({ length: h }, () => []);
  for (const ring of rings) {
    for (let i = 0; i < ring.length; i++) {
      let [x0, y0] = ring[i], [x1, y1] = ring[(i + 1) % ring.length];
      if (y0 === y1) continue;
      if (y0 > y1) [x0, y0, x1, y1] = [x1, y1, x0, y0];
      const last = Math.min(h - 1, Math.ceil(y1 - 0.5) - 1);
      for (let row = Math.max(0, Math.ceil(y0 - 0.5)); row <= last; row++) {
        crossings[row].push(x0 + (row + 0.5 - y0) / (y1 - y0) * (x1 - x0));
      }
    }
  }
  crossings.forEach((xs, row) => {
    xs.sort((a, b) => a - b);
    for (let i = 0; i + 1 < xs.length; i += 2) {
      const from = Math.max(0, Math.ceil(xs[i] - 0.5)), to = Math.min(w, Math.ceil(xs[i + 1] - 0.5));
      if (to > from) grid.fill(1, row * w + from, row * w + to);
    }
  });
}

function strokeLine(grid, points, radius) {
  for (let i = 0; i + 1 < points.length; i++) {
    const [ax, ay] = points[i], [bx, by] = points[i + 1];
    const dx = bx - ax, dy = by - ay, lengthSquared = dx * dx + dy * dy || 1;
    for (let y = Math.max(0, Math.floor(Math.min(ay, by) - radius)); y <= Math.min(h - 1, Math.max(ay, by) + radius); y++) {
      for (let x = Math.max(0, Math.floor(Math.min(ax, bx) - radius)); x <= Math.min(w - 1, Math.max(ax, bx) + radius); x++) {
        const t = Math.min(1, Math.max(0, ((x + 0.5 - ax) * dx + (y + 0.5 - ay) * dy) / lengthSquared));
        if (Math.hypot(x + 0.5 - ax - t * dx, y + 0.5 - ay - t * dy) <= radius) grid[y * w + x] = 1;
      }
    }
  }
}

/** Outer and inner rings of a way or multipolygon. Member ways are joined end to end into closed rings. */
function ringsOf(element) {
  if (element.type === 'way') return [element.geometry.map(toFine)];
  const open = element.members.filter(m => m.type === 'way' && m.geometry).map(m => [...m.geometry]);
  const same = (a, b) => a.lon === b.lon && a.lat === b.lat;
  const rings = [];
  while (open.length) {
    const ring = open.pop();
    while (!same(ring[0], ring.at(-1))) {
      const end = ring.at(-1);
      const next = open.findIndex(part => same(part[0], end) || same(part.at(-1), end));
      if (next < 0) break;
      const [part] = open.splice(next, 1);
      if (!same(part[0], end)) part.reverse();
      ring.push(...part.slice(1));
    }
    rings.push(ring.map(toFine));
  }
  return rings;
}

const water = new Uint8Array(w * h), mangrove = new Uint8Array(w * h), mud = new Uint8Array(w * h);
for (const element of elements) {
  const { natural, wetland, waterway } = element.tags ?? {};
  if (natural === 'water') fillRings(water, ringsOf(element));
  if (wetland === 'mangrove') fillRings(mangrove, ringsOf(element));
  if (wetland === 'tidalflat' || natural === 'mud') fillRings(mud, ringsOf(element));
  if (MIN_WIDTH[waterway]) strokeLine(water, element.geometry.map(toFine), MIN_WIDTH[waterway] / 2 / FINE);
}

/** Cells reachable from the seeds without leaving cells that pass the test. */
function reachable(columns, rows, seeds, passes) {
  const seen = new Uint8Array(columns * rows), queue = seeds.filter(passes);
  for (const i of queue) seen[i] = 1;
  for (let head = 0; head < queue.length; head++) {
    const i = queue[head], x = i % columns;
    for (const next of [x > 0 ? i - 1 : -1, x < columns - 1 ? i + 1 : -1, i - columns, i + columns]) {
      if (next < 0 || next >= seen.length || seen[next] || !passes(next)) continue;
      seen[next] = 1;
      queue.push(next);
    }
  }
  return { seen, queue };
}

// Ponds are left out: water has to join the start or run off the map.
const startCell = (cell, columns) => Math.floor(-originZ / cell) * columns + Math.floor(-originX / cell);
const edges = [...Array(w).keys()].flatMap(x => [x, (h - 1) * w + x])
  .concat([...Array(h).keys()].flatMap(y => [y * w, y * w + w - 1]));
const joined = reachable(w, h, [startCell(FINE, w), ...edges], i => water[i] === 1).seen;

const { shore } = measureMap({ width: w, height: h, water: joined, mangrove, mud });

// ---------------------------------------------------------------- the map file
/** The three drawings below each other, one bit per pixel. The game measures the rest: see src/creek-map.js. */
function encodePng() {
  const drawings = [joined, mangrove, mud], stride = Math.ceil(w / 8), rows = new Uint8Array((stride + 1) * h * drawings.length);
  let above = new Uint8Array(stride);
  drawings.forEach((drawing, d) => {
    for (let y = 0; y < h; y++) {
      const at = (d * h + y) * (stride + 1), row = new Uint8Array(stride);
      for (let x = 0; x < w; x++) row[x >> 3] |= drawing[y * w + x] << (7 - (x & 7));
      rows[at] = 2; // "up" filter: each byte minus the one above it
      row.forEach((byte, i) => { rows[at + 1 + i] = byte - above[i]; });
      above = row;
    }
  });
  const chunk = (type, body) => {
    const bytes = Buffer.concat([Buffer.alloc(4), Buffer.from(type), body, Buffer.alloc(4)]);
    bytes.writeUInt32BE(body.length, 0);
    bytes.writeUInt32BE(crc32(bytes.subarray(4, -4)), bytes.length - 4);
    return bytes;
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(w, 0);
  header.writeUInt32BE(h * drawings.length, 4);
  header.set([1, 0], 8); // 1 bit, grey
  return Buffer.concat([Buffer.from('\x89PNG\r\n\x1a\n', 'latin1'),
    chunk('IHDR', header), chunk('IDAT', deflateSync(rows, { level: 9, memLevel: 9 })), chunk('IEND', Buffer.alloc(0))]);
}

// ---------------------------------------------------------------- places and creek names
const inside = (x, z) => x >= left && x <= right && z >= top && z <= bottom;
const centre = i => [originX + (i % width + 0.5) * CELL, originZ + (Math.floor(i / width) + 0.5) * CELL];
const sailable = reachable(width, height, [startCell(CELL, width)],
  i => shore[i] >= SAIL_CLEARANCE && inside(...centre(i))).queue;
if (!sailable.length) throw new Error('The start is not on open water');

function nearestWater(x, z) {
  let best = null, bestDistance = MAX_PLACE_DISTANCE;
  for (const i of sailable) {
    const [wx, wz] = centre(i), distance = Math.hypot(wx - x, wz - z);
    if (distance < bestDistance) [best, bestDistance] = [{ x: wx, z: wz }, distance];
  }
  return best;
}

const RANK = ['city', 'town', 'suburb', 'quarter', 'village', 'neighbourhood', 'island', 'islet', 'locality', 'hamlet'];
const places = [];
for (const element of elements.filter(e => e.tags?.place && e.tags.name)
  .sort((a, b) => RANK.indexOf(a.tags.place) - RANK.indexOf(b.tags.place) || a.id - b.id)) {
  const { bounds } = element;
  const lon = element.lon ?? (bounds.minlon + bounds.maxlon) / 2, lat = element.lat ?? (bounds.minlat + bounds.maxlat) / 2;
  const [x, z] = toGame(lon, lat).map(round);
  const repeated = places.some(p => p.name === element.tags.name && Math.hypot(p.x - x, p.z - z) < 250);
  if (!inside(x, z) || repeated) continue;
  const osm = `${element.type}/${element.id}`, waterfront = WATERFRONTS[osm];
  places.push({ name: element.tags.name, kind: element.tags.place, osm,
    lon: Number(lon.toFixed(6)), lat: Number(lat.toFixed(6)), x, z,
    water: waterfront ? nearestWater(...toGame(waterfront.lon, waterfront.lat)) : nearestWater(x, z) });
}

const creeks = {};
for (const element of elements) {
  const { waterway, name: osmName } = element.tags ?? {}, name = NAME_CORRECTIONS[osmName] ?? osmName;
  if (!MIN_WIDTH[waterway] || !name) continue;
  let line = [];
  for (const point of [...element.geometry, null]) {
    const [x, z] = point ? toGame(point.lon, point.lat).map(round) : [Infinity, Infinity];
    if (inside(x, z)) line.push([x, z]);
    else {
      if (line.length > 1) (creeks[name] ??= { name, osm: [], lines: [] }).lines.push(line);
      line = [];
    }
  }
  if (creeks[name]) creeks[name].osm.push(`way/${element.id}`);
}

const world = {
  attribution: '© OpenStreetMap contributors',
  licence: 'ODbL 1.0, https://www.openstreetmap.org/copyright',
  distanceScale: DISTANCE_SCALE,
  start: { ...START, x: 0, z: 0 },
  bounds: { left: round(left), right: round(right), top: round(top), bottom: round(bottom) },
  grid: { x: originX, z: originZ, cell: CELL, width, height, shoreRange: SHORE_RANGE },
  places,
  creeks: Object.values(creeks),
};
const list = items => `[\n${items.map(item => `  ${JSON.stringify(item)}`).join(',\n')}\n ]`;
const json = `{\n${Object.entries(world).map(([key, value]) =>
  ` ${JSON.stringify(key)}: ${Array.isArray(value) ? list(value) : JSON.stringify(value)}`).join(',\n')}\n}\n`;

const data = new URL('../public/data/', import.meta.url);
await mkdir(data, { recursive: true });
const png = encodePng();
await writeFile(new URL('creeks.png', data), png);
await writeFile(new URL('creeks.json', data), json);
console.log(`creeks.png: ${width} x ${height} cells, ${Math.round(png.length / 1024)} KB, ${sailable.length} sailable cells`);
console.log(`creeks.json: ${places.length} places (${places.filter(p => p.water).length} by the water), ${world.creeks.length} named creeks`);
