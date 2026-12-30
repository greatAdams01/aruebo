/**
 * The map file and what the game measures from it. The file holds only drawn shapes, which keeps the download small; the
 * distance to the bank is worked out from them when the game loads. No rendering.
 */

export const CELL = 4;            // game metres per cell of the map
export const FINE = 2;            // game metres per pixel of the drawn shapes
export const SHORE_RANGE = 32;    // distances to the bank run from -32 m (land) to +32 m (water)

const RATIO = CELL / FINE;
const PNG_HEADER_BYTES = 8;

/**
 * The shapes in the 1-bit PNG written by pipeline/build-map.js: water, mangrove and tidal mud, one below the other, one byte
 * per pixel. A canvas can alter pixels, and the banks depend on them.
 */
async function decodeShapes(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), parts = [];
  let width, height, depth;
  for (let at = PNG_HEADER_BYTES; at < bytes.length;) {
    const length = view.getUint32(at), type = String.fromCharCode(...bytes.subarray(at + 4, at + 8));
    if (type === 'IHDR') [width, height, depth] = [view.getUint32(at + 8), view.getUint32(at + 12) / 3, bytes[at + 16]];
    if (type === 'IDAT') parts.push(bytes.subarray(at + 8, at + 8 + length));
    at += length + 12;
  }
  const inflated = new Blob(parts).stream().pipeThrough(new DecompressionStream('deflate'));
  const rows = new Uint8Array(await new Response(inflated).arrayBuffer()), stride = Math.ceil(width / 8);
  const pixels = new Uint8Array(width * height * 3), row = new Uint8Array(stride);
  for (let y = 0; y < height * 3; y++) {
    const from = y * (stride + 1);
    if (depth !== 1 || rows[from] !== 2) throw new Error('creeks.png must come from pipeline/build-map.js');
    for (let i = 0; i < stride; i++) row[i] += rows[from + 1 + i];
    for (let x = 0; x < width; x++) pixels[y * width + x] = row[x >> 3] >> (7 - (x & 7)) & 1;
  }
  const [water, mangrove, mud] = [0, 1, 2].map(i => pixels.subarray(i * width * height, (i + 1) * width * height));
  return { width, height, water, mangrove, mud };
}

const REACH = SHORE_RANGE / FINE + 1; // pixels after which a distance is out of range
const FAR = REACH ** 2;

/** Metres from every pixel to the nearest pixel of the other kind: positive on water, negative on land. */
export function measureBanks(water, width, height) {
  // Along the columns first. Then only the pixels with something in reach have to look along their row.
  const down = new Uint8Array(width * height).fill(REACH);
  for (let at = width; at < down.length; at++) down[at] = water[at] === water[at - width] ? Math.min(REACH, down[at - width] + 1) : 1;
  for (let at = down.length - 1 - width; at >= 0; at--) down[at] = Math.min(down[at], water[at] === water[at + width] ? down[at + width] + 1 : 1);
  const metres = Float32Array.from({ length: FAR + 1 }, (_, squared) => Math.min(SHORE_RANGE, (Math.sqrt(squared) - 0.5) * FINE));
  const shore = new Float32Array(width * height), inReach = new Uint16Array(width + 1);
  // Squared, one row at a time, with room at both ends for looking past the edge.
  const toLand = new Uint16Array(width + 2 * REACH).fill(FAR), toWater = new Uint16Array(width + 2 * REACH).fill(FAR);
  for (let y = 0; y < height; y++) {
    const row = y * width;
    for (let x = 0; x < width; x++) {
      const isWater = water[row + x] === 1, squared = down[row + x] ** 2;
      toLand[x + REACH] = isWater ? squared : 0;
      toWater[x + REACH] = isWater ? 0 : squared;
      inReach[x + 1] = inReach[x] + Number(squared < FAR || (x > 0 && water[row + x] !== water[row + x - 1]));
    }
    for (let x = 0; x < width; x++) {
      const isWater = water[row + x] === 1, along = isWater ? toLand : toWater, middle = x + REACH;
      let nearest = along[middle];
      if (inReach[Math.min(width, middle + 1)] > inReach[Math.max(0, x - REACH)]) {
        for (let across = 1, squared = 1; squared < nearest; across++, squared = across * across) {
          nearest = Math.min(nearest, squared + along[middle - across], squared + along[middle + across]);
        }
      }
      shore[row + x] = isWater ? metres[nearest] : -metres[nearest];
    }
  }
  return shore;
}

/** Average the pixels around each cell of the map, `reach` pixels beyond it, which also rounds off the stair steps of the drawing. */
export function downsample(pixels, width, height, reach) {
  const columns = width / RATIO, rows = height / RATIO, averages = new Float32Array(columns * rows);
  const inColumn = new Float64Array(width), sums = new Float64Array(width + 1);
  const add = (y, sign) => { for (let x = 0, at = y * width; x < width; x++, at++) inColumn[x] += sign * pixels[at]; };
  let top = 0, bottom = 0;
  for (let row = 0; row < rows; row++) {
    for (; bottom < Math.min(height, (row + 1) * RATIO + reach); bottom++) add(bottom, 1);
    for (; top < row * RATIO - reach; top++) add(top, -1);
    for (let x = 0; x < width; x++) sums[x + 1] = sums[x] + inColumn[x];
    for (let column = 0; column < columns; column++) {
      const left = Math.max(0, column * RATIO - reach), right = Math.min(width, (column + 1) * RATIO + reach);
      averages[row * columns + column] = (sums[right] - sums[left]) / ((right - left) * (bottom - top));
    }
  }
  return averages;
}

/** Three bytes per cell: distance to the bank (128 is the bank, higher is water), mangrove and tidal mud. */
export function measureMap({ width, height, water, mangrove, mud }) {
  const shore = downsample(measureBanks(water, width, height), width, height, 1);
  const cover = [downsample(mangrove, width, height, 4), downsample(mud, width, height, 2)];
  const pixels = new Uint8Array(shore.length * 3);
  for (let i = 0; i < shore.length; i++) {
    pixels[i * 3] = Math.round(128 + shore[i] / SHORE_RANGE * 127);
    pixels[i * 3 + 1] = Math.fround(cover[0][i] * 255);
    pixels[i * 3 + 2] = Math.fround(cover[1][i] * 255);
  }
  return { width: width / RATIO, height: height / RATIO, pixels, shore };
}

/** The bytes of creeks.png as the map. */
export const decodeMap = async bytes => measureMap(await decodeShapes(bytes));
