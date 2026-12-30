import { decodeMap } from './creek-map.js';

/** Works out the map away from the page, which would stand still meanwhile. */
addEventListener('message', async ({ data }) => {
  const map = await decodeMap(data);
  postMessage(map, { transfer: [map.pixels.buffer] });
});
