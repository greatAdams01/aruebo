/** The mini-map: the creeks around the boat in a circle that turns so that the way ahead is up. */

import { isPhone } from './detail.js';
import { drawBoat, drawDestination, drawDiscovered, FONT, INK, PAPER, paintGround, strokeRoute } from './map-style.js';

/** CSS pixels across, unless the page shrinks it. The map inside the rim has a radius of RADIUS. */
export const SIZE = isPhone ? 132 : 216;
const RIM = 5, RADIUS = SIZE / 2 - RIM, NORTH_RADIUS = 11;
const SCALE = isPhone ? 0.42 : 0.6;        // CSS pixels per game metre
const BOAT_Y = SIZE / 2 + (isPhone ? 17 : 28); // below the middle, so more of the way ahead shows
const TILE = 128;         // metres
const HEADROOM = 40;      // metres outside the circle that are painted before they come into view

/** The canvas transform [a, b, c, d, e, f] from game metres to CSS pixels, with the boat in place and heading up. */
export function mapTransform({ x, z }, heading) {
  const across = Math.cos(heading) * SCALE, down = Math.sin(heading) * SCALE;
  return [across, -down, down, across, SIZE / 2 - across * x - down * z, BOAT_Y + down * x - across * z];
}

export const toMap = ([a, b, c, d, e, f], { x, z }) => [a * x + c * z + e, b * x + d * z + f];

/** Where the north marker sits on the rim. */
export const northOnRim = heading => {
  const reach = SIZE / 2 - NORTH_RADIUS;
  return [SIZE / 2 - Math.sin(heading) * reach, SIZE / 2 - Math.cos(heading) * reach];
};

/** The tiles, as [column, row], that a circle of game metres around the middle of the mini-map touches. */
export function tilesAround({ x, z }, heading, radius) {
  const ahead = (BOAT_Y - SIZE / 2) / SCALE;
  const middleX = x + Math.sin(heading) * ahead, middleZ = z - Math.cos(heading) * ahead;
  const tiles = [];
  for (let row = Math.floor((middleZ - radius) / TILE); row * TILE < middleZ + radius; row++) {
    for (let column = Math.floor((middleX - radius) / TILE); column * TILE < middleX + radius; column++) {
      const nearX = Math.max(column * TILE, Math.min(middleX, (column + 1) * TILE));
      const nearZ = Math.max(row * TILE, Math.min(middleZ, (row + 1) * TILE));
      if (Math.hypot(nearX - middleX, nearZ - middleZ) < radius) tiles.push([column, row]);
    }
  }
  return tiles;
}

export function createMiniMap(world, canvas) {
  const ctx = canvas.getContext('2d'), tiles = new Map();
  let ratio = 0;

  /** One square of ground at the screen's own resolution, with a pixel to spare on each side to hide the seams. */
  function paintTile(column, row) {
    const metres = 1 / (SCALE * ratio), side = Math.ceil(TILE / metres) + 2;
    const sheet = Object.assign(document.createElement('canvas'), { width: side, height: side });
    const sheetCtx = sheet.getContext('2d'), image = sheetCtx.createImageData(side, side);
    const left = column * TILE - metres, top = row * TILE - metres;
    paintGround(world, image, { left, top, metres, bankWidth: 1.1 / SCALE });
    sheetCtx.putImageData(image, 0, 0);
    return { sheet, left, top, side: side * metres };
  }

  function tileAt([column, row]) {
    const key = `${column},${row}`;
    if (!tiles.has(key)) tiles.set(key, paintTile(column, row));
    return tiles.get(key);
  }

  function fit() {
    const wanted = Math.min(devicePixelRatio, 2);
    if (ratio === wanted) return;
    ratio = wanted;
    canvas.width = canvas.height = Math.round(SIZE * ratio);
    tiles.clear();
  }

  /** heading is the way the view looks. The boat's own heading can differ while it turns. */
  function draw(boat, heading, destination, path, discovered = []) {
    fit();
    const transform = mapTransform(boat, heading);
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.clearRect(0, 0, SIZE, SIZE);
    ctx.save();
    ctx.beginPath();
    ctx.arc(SIZE / 2, SIZE / 2, RADIUS, 0, 2 * Math.PI);
    ctx.clip();

    ctx.save();
    ctx.transform(...transform);
    for (const { sheet, left, top, side } of tilesAround(boat, heading, RADIUS / SCALE).map(tileAt)) {
      ctx.drawImage(sheet, left, top, side, side);
    }
    ctx.restore();
    // At most one tile a frame ahead of time, so that none of them holds up the game.
    const next = tilesAround(boat, heading, RADIUS / SCALE + HEADROOM).find(tile => !tiles.has(`${tile}`));
    if (next) tileAt(next);

    if (path.length) {
      ctx.beginPath();
      [boat, ...path].forEach((point, i) => ctx[i ? 'lineTo' : 'moveTo'](...toMap(transform, point)));
      strokeRoute(ctx, 4);
    }
    for (const { water } of discovered) drawDiscovered(ctx, ...toMap(transform, water));
    if (destination) drawDestination(ctx, ...toMap(transform, destination.water));
    ctx.restore();
    drawBoat(ctx, SIZE / 2, BOAT_Y, boat.heading - heading);

    const [x, y] = northOnRim(heading);
    ctx.beginPath();
    ctx.arc(x, y, NORTH_RADIUS, 0, 2 * Math.PI);
    ctx.fillStyle = PAPER;
    ctx.fill();
    Object.assign(ctx, { fillStyle: INK, font: `800 16px ${FONT}`, textAlign: 'center', textBaseline: 'middle' });
    ctx.fillText('N', x, y + 1);
  }

  return { draw };
}
