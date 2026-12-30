/** Routes along the creeks to one destination. No rendering. */

/** Metres from the destination, along the creeks, that count as arriving. */
export const ARRIVAL_RANGE = 20;

const MIN_ROOM = 3;       // metres to the bank everywhere on a route
const BANK_COST = 12;     // higher keeps routes closer to the middle of a channel
const LOOK_AHEAD = 45;    // metres along the route to the point the direction marker aims at
const SIGHT_STEP = 2;     // metres between checks that the way to that point is water
const BUCKET = 4;         // metres of cost per queue bucket

/** Moves between cells, in cells, with the cells each one crosses. The knight's moves keep open water from zigzagging. */
const MOVES = [
  { dx: 1, dy: 0, crossed: [] },
  { dx: 1, dy: 1, crossed: [] },
  { dx: 2, dy: 1, crossed: [[1, 0], [1, 1]] },
  { dx: 1, dy: 2, crossed: [[0, 1], [1, 1]] },
];
const quarterTurns = (dx, dy) => [[dx, dy], [-dy, dx], [-dx, -dy], [dy, -dx]];

/** Search outwards from the goal over every cell the boat fits through, so the way there is known from anywhere. */
export function planRoute(world, goal) {
  const { grid, width, height } = world, { cell } = grid;
  const indexOf = (x, z) => Math.floor((z - grid.z) / cell) * width + Math.floor((x - grid.x) / cell);
  const centre = i => ({ x: grid.x + (i % width + 0.5) * cell, z: grid.z + (Math.floor(i / width) + 0.5) * cell });
  const offset = ([dx, dy]) => dy * width + dx;
  const steps = MOVES.flatMap(({ dx, dy, crossed }) => [0, 1, 2, 3].map(turn => ({
    by: offset(quarterTurns(dx, dy)[turn]),
    length: Math.hypot(dx, dy) * cell,
    crossed: crossed.map(([cx, cy]) => offset(quarterTurns(cx, cy)[turn])),
  })));
  const room = Float32Array.from({ length: width * height }, (_, i) => {
    const { x, z } = centre(i);
    return world.clearance(x, z);
  });

  const cost = new Float64Array(width * height).fill(Infinity), metres = new Float64Array(width * height).fill(Infinity);
  const next = new Int32Array(width * height).fill(-1);
  const goalCell = indexOf(goal.x, goal.z), buckets = [[goalCell]];
  cost[goalCell] = metres[goalCell] = 0;
  for (let b = 0; b < buckets.length; b++) {
    for (const i of buckets[b] ?? []) {
      if (Math.floor(cost[i] / BUCKET) < b) continue;
      for (const { by, length, crossed } of steps) {
        const to = i + by;
        if (!(room[to] >= MIN_ROOM) || crossed.some(c => room[i + c] < MIN_ROOM)) continue;
        const total = cost[i] + length * (1 + BANK_COST / room[to]);
        if (total >= cost[to]) continue;
        cost[to] = total;
        metres[to] = metres[i] + length;
        next[to] = i;
        (buckets[Math.floor(total / BUCKET)] ??= []).push(to);
      }
    }
  }

  /** The routed cell closest to a position. A boat against the bank can be outside them all by a cell or two. */
  function nearestCell(x, z) {
    const here = indexOf(x, z);
    let best = -1, bestDistance = Infinity;
    for (let dy = -3; dy <= 3; dy++) {
      for (let dx = -3; dx <= 3; dx++) {
        const i = here + dy * width + dx, at = centre(i), distance = Math.hypot(at.x - x, at.z - z);
        if (cost[i] < Infinity && distance < bestDistance) [best, bestDistance] = [i, distance];
      }
    }
    return best;
  }

  function isClear(from, to) {
    const length = Math.hypot(to.x - from.x, to.z - from.z), room = Math.min(MIN_ROOM, world.clearance(from.x, from.z)) - 0.01;
    for (let d = SIGHT_STEP; d < length; d += SIGHT_STEP) {
      const t = d / length;
      if (world.clearance(from.x + (to.x - from.x) * t, from.z + (to.z - from.z) * t) < room) return false;
    }
    return true;
  }

  return {
    goal,
    /** Metres left along the creeks, or Infinity where no route starts. */
    distance(x, z) {
      const i = nearestCell(x, z);
      return i < 0 ? Infinity : metres[i];
    },
    /** Points from a position to the goal, or an empty array where no route starts. */
    path(x, z) {
      const points = [];
      for (let i = nearestCell(x, z); i >= 0; i = next[i]) points.push(centre(i));
      return points;
    },
    /** The point to steer for: as far along the route as the boat can go in a straight line over water. */
    aim(x, z) {
      let i = nearestCell(x, z);
      if (i < 0) return null;
      const from = { x, z }, farthest = metres[i] - LOOK_AHEAD;
      let best = centre(next[i] < 0 ? i : next[i]);
      for (i = next[i]; i >= 0 && metres[i] > farthest; i = next[i]) {
        const point = centre(i);
        if (isClear(from, point)) best = point;
      }
      return best;
    },
  };
}
