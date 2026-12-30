const WARM_UP = 120, WINDOW = 90;  // frames
const SLOW_MS = 20;                // 60 frames per second leaves 16.7
const STALL_MS = 250;              // the tab was hidden, or something else stopped the page

/**
 * Drops to the next, lighter level when frames keep coming late. If that does not make them faster, drawing was not the
 * cause (a browser saving battery, for example), so it goes back and leaves the level alone.
 */
export function createQuality(levels, apply) {
  let level = 0, skip = WARM_UP, frames = [], before = Infinity, isSettled = false;
  const go = next => {
    level = next;
    skip = WARM_UP;
    apply(levels[level]);
  };
  apply(levels[0]);
  return {
    level: () => level,
    /** Call with the time since the last frame, for every drawn frame. */
    update(ms) {
      if (isSettled || ms > STALL_MS || skip-- > 0) return;
      frames.push(ms);
      if (frames.length < WINDOW) return;
      const typical = frames.sort((a, b) => a - b)[Math.floor(WINDOW * 0.6)];
      frames = [];
      if (typical < SLOW_MS) before = Infinity;
      else if (typical > before * 0.9) {
        isSettled = true;
        go(level - 1);
      } else if (level + 1 < levels.length) {
        before = typical;
        go(level + 1);
      }
    },
  };
}
