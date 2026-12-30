/** Download the area from OpenStreetMap through the Overpass API into .cache/osm.json. */
import { mkdir, writeFile } from 'node:fs/promises';
import { BOUNDS, OSM_DATE } from './area.js';

const PAD = 0.03;
const box = [BOUNDS.south - PAD, BOUNDS.west - PAD, BOUNDS.north + PAD, BOUNDS.east + PAD].map(v => v.toFixed(3));
const query = `
[out:json][timeout:170][date:"${OSM_DATE}"][bbox:${box}];
(
  way[waterway];
  way[natural=water]; relation[natural=water];
  way[natural~"^(wetland|mud)$"]; relation[natural=wetland];
  node[place][name]; way[place][name]; relation[place][name];
);
out geom;`;

const response = await fetch('https://overpass-api.de/api/interpreter', {
  method: 'POST',
  headers: { 'User-Agent': 'aruebo-creek-pipeline/1.0 (https://github.com/greatAdams01/aruebo)' },
  body: new URLSearchParams({ data: query }),
});
if (!response.ok) throw new Error(`Overpass answered ${response.status}: ${(await response.text()).slice(0, 400)}`);
const data = await response.json();
if (data.remark) throw new Error(`Overpass returned a partial result: ${data.remark}`);

const cache = new URL('../.cache/', import.meta.url);
await mkdir(cache, { recursive: true });
await writeFile(new URL('osm.json', cache), JSON.stringify(data));
console.log(`.cache/osm.json: ${data.elements.length} elements as of ${OSM_DATE}`);
