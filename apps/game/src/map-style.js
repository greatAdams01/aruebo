/** How the creeks and the boat look on the overview map and the mini-map. */

// The game's ink, paper and yellow, and sage for the creeks.
export const LAND = [16, 20, 23], MANGROVE = [27, 36, 34], SHALLOW = [60, 80, 77], DEEP = [90, 115, 109], BANK = [120, 145, 139];
export const PAPER = '#f2ebdd', INK = '#181d22', YELLOW = '#ffc907', ORANGE = '#ff8a1f', HALO = 'rgba(16, 20, 23, 0.85)';
export const FONT = "'Manrope Latin', Manrope, Arial, sans-serif"; // as in style.css

const mix = (a, b, t) => a + (b - a) * Math.max(0, Math.min(1, t));

/** Fill an image with land and water. left and top are the world position of its corner, metres the size of a pixel. */
export function paintGround(world, { data, width, height }, { left, top, metres, bankWidth }) {
  const { bounds, grid } = world;
  for (let py = 0, at = 0; py < height; py++) {
    const z = top + (py + 0.5) * metres;
    for (let px = 0; px < width; px++, at += 4) {
      const x = left + (px + 0.5) * metres;
      const mapped = x > grid.x && z > grid.z && x < grid.x + grid.width * grid.cell && z < grid.z + grid.height * grid.cell;
      const shore = mapped ? world.shore(x, z) : -grid.shoreRange, cover = mapped ? world.sample(1, x, z) / 255 : 0;
      const inWorld = x > bounds.left && x < bounds.right && z > bounds.top && z < bounds.bottom;
      const bank = Math.exp(-((shore / bankWidth) ** 2)) * 0.75, bright = inWorld ? 1 : 0.4;
      for (let c = 0; c < 3; c++) {
        const base = shore > 0 ? mix(SHALLOW[c], DEEP[c], shore / 24) : mix(LAND[c], MANGROVE[c], cover);
        data[at + c] = mix(LAND[c], mix(base, BANK[c], bank), bright);
      }
      data[at + 3] = 255;
    }
  }
}

/** The way, over a dark edge that keeps it readable on the water. ctx holds the path. */
export function strokeRoute(ctx, width) {
  for (const [lineWidth, strokeStyle] of [[width * 2, HALO], [width, YELLOW]]) {
    Object.assign(ctx, { lineWidth, strokeStyle, lineJoin: 'round', lineCap: 'round' });
    ctx.stroke();
  }
}

export function drawDestination(ctx, x, y) {
  ctx.beginPath();
  ctx.arc(x, y, 7, 0, 2 * Math.PI);
  Object.assign(ctx, { lineWidth: 2.5, strokeStyle: YELLOW });
  ctx.stroke();
}

/** A place that the player has discovered: an orange dot with a tick, so it does not rely on the colour. */
export function drawDiscovered(ctx, x, y) {
  ctx.beginPath();
  ctx.arc(x, y, 7, 0, 2 * Math.PI);
  Object.assign(ctx, { fillStyle: ORANGE, strokeStyle: HALO, lineWidth: 2, lineJoin: 'round', lineCap: 'round' });
  ctx.stroke();
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(x - 3.5, y + 0.2);
  ctx.lineTo(x - 1, y + 2.7);
  ctx.lineTo(x + 3.7, y - 2.5);
  Object.assign(ctx, { strokeStyle: INK, lineWidth: 2 });
  ctx.stroke();
}

/** The boat as an arrow. angle is clockwise from the top of the map. */
export function drawBoat(ctx, x, y, angle) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.beginPath();
  [[0, -13], [8.5, 9], [0, 4.5], [-8.5, 9]].forEach(([dx, dy], i) => ctx[i ? 'lineTo' : 'moveTo'](dx, dy));
  ctx.closePath();
  Object.assign(ctx, { fillStyle: PAPER, strokeStyle: '#bd6044', lineWidth: 3, lineJoin: 'round' });
  ctx.stroke();
  ctx.fill();
  ctx.restore();
}
