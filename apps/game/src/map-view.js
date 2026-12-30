/** Which part of the world the full map shows: panning, zooming and gliding there. No rendering. */

const PADDING = 28;            // CSS pixels around the whole world
export const MAX_SCALE = 2.5;  // CSS pixels per game metre
const FOLLOW = 16;             // 1/s at which a zoom from the wheel or a button catches up
const FRICTION = 4.5;          // 1/s at which the map slows down after a flick
const SLOW = 12, FAST = 4000;  // pixels per second at which it stands still, and the most a flick gives
const GLIDE_S = 0.6;

const clamp = (value, low, high) => Math.max(low, Math.min(high, value));

export function createMapView({ left, right, top, bottom }) {
  const across = right - left, down = bottom - top;
  const view = {
    width: 0,
    height: 0,
    /** CSS pixels per game metre, and the place in the middle of the screen. */
    scale: 1,
    x: (left + right) / 2,
    z: (top + bottom) / 2,
    toScreen: ({ x, z }) => [view.width / 2 + (x - view.x) * view.scale, view.height / 2 + (z - view.z) * view.scale],
    toWorld: (x, y) => ({ x: view.x + (x - view.width / 2) / view.scale, z: view.z + (y - view.height / 2) / view.scale }),
  };
  let motion = null; // moves the map on by dt seconds, and returns true when it is done

  const minScale = () => Math.max(1e-3, Math.min((view.width - 2 * PADDING) / across, (view.height - 2 * PADDING) / down));
  const inRange = scale => clamp(scale, minScale(), Math.max(minScale(), MAX_SCALE));

  /** The whole world sits in the middle. The closer the map is, the farther it can be pulled, until every place can be in the middle. */
  function limit() {
    view.scale = inRange(view.scale);
    const loose = Math.min(1, view.scale / minScale() - 1);
    const reach = (world, screen) => Math.max(0, (world * view.scale - screen + screen * loose) / 2) / view.scale;
    const [aside, along] = [reach(across, view.width), reach(down, view.height)], x = (left + right) / 2, z = (top + bottom) / 2;
    view.x = clamp(view.x, x - aside, x + aside);
    view.z = clamp(view.z, z - along, z + along);
  }

  function pan(dx, dy) {
    view.x -= dx / view.scale;
    view.z -= dy / view.scale;
    limit();
  }

  /** Whatever is at (x, y) on the screen stays there. */
  function zoom(x, y, scale) {
    const spot = view.toWorld(x, y);
    view.scale = inRange(scale);
    view.x = spot.x - (x - view.width / 2) / view.scale;
    view.z = spot.z - (y - view.height / 2) / view.scale;
    limit();
  }

  /** The view that has all points in it, clear of the buttons at the edges, but no closer than `closest`. */
  function around(points, closest) {
    const xs = points.map(p => p.x), zs = points.map(p => p.z), [x0, x1, z0, z1] = [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)];
    const aside = Math.min(120, view.width * 0.2), above = Math.min(90, view.height / 3);
    const scale = Math.min(closest, (view.width - 2 * aside) / (x1 - x0 || 1), (view.height - 2 * above) / (z1 - z0 || 1));
    return { x: (x0 + x1) / 2, z: (z0 + z1) / 2, scale: inRange(scale) };
  }

  return Object.assign(view, {
    /** True when the size changed. What was in the middle stays there. */
    resize(width, height) {
      if (width === view.width && height === view.height) return false;
      Object.assign(view, { width, height });
      limit();
      return true;
    },
    /** With the fingers, so at once. */
    drag(dx, dy, x, y, factor) {
      motion = null;
      pan(dx, dy);
      if (factor !== 1) zoom(x, y, view.scale * factor);
    },
    /** From the wheel or a button, so it glides. Several in a row add up. */
    zoomBy(x, y, factor, still = false) {
      const goal = inRange((motion?.goal ?? view.scale) * factor);
      motion = dt => {
        zoom(x, y, still ? goal : view.scale * (goal / view.scale) ** (1 - Math.exp(-dt * FOLLOW)));
        return Math.abs(goal / view.scale - 1) < 1e-3;
      };
      motion.goal = goal;
    },
    /** The map runs on after a flick, at this speed in pixels per second. */
    fling({ x, y }) {
      const speed = Math.hypot(x, y), start = Math.min(1, FAST / (speed || 1));
      if (speed < SLOW * 10) return;
      let vx = x * start, vy = y * start;
      motion = dt => {
        const slower = Math.exp(-dt * FRICTION), way = (1 - slower) / FRICTION;
        pan(vx * way, vy * way);
        vx *= slower;
        vy *= slower;
        return Math.hypot(vx, vy) < SLOW;
      };
    },
    stop() {
      motion = null;
    },
    show(points, closest) {
      motion = null;
      Object.assign(view, around(points, closest));
      limit();
    },
    /** Like show(), but on the way there the map stays in view. */
    glideTo(points, closest, still = false) {
      const from = { x: view.x, z: view.z, scale: view.scale }, to = around(points, closest), ratio = to.scale / from.scale;
      let t = 0;
      motion = dt => {
        t = still ? 1 : Math.min(1, t + dt / GLIDE_S);
        const eased = t * t * (3 - 2 * t);
        view.scale = from.scale * ratio ** eased;
        // On the screen the way goes past evenly although the scale changes.
        const share = Math.abs(ratio - 1) < 0.01 ? eased : (1 / view.scale - 1 / from.scale) / (1 / to.scale - 1 / from.scale);
        view.x = from.x + (to.x - from.x) * share;
        view.z = from.z + (to.z - from.z) * share;
        limit();
        return t === 1;
      };
    },
    /** Fills the screen with the world around a place. */
    cover(point) {
      motion = null;
      Object.assign(view, { x: point.x, z: point.z, scale: Math.max(view.width / across, view.height / down) });
      limit();
    },
    update(dt) {
      if (motion?.(dt)) motion = null;
    },
  });
}
