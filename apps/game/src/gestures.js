const TAP_RANGE = { mouse: 4, touch: 10 };  // CSS pixels a press may wander and still be a tap
const FLING_MS = 100;                       // how far back the speed of a drag is measured, and how long a finger may rest before it leaves

const middleOf = points => ({ x: points.reduce((sum, p) => sum + p.x, 0) / points.length, y: points.reduce((sum, p) => sum + p.y, 0) / points.length });
const spreadOf = ([a, b]) => (b ? Math.hypot(a.x - b.x, a.y - b.y) : 0);

/**
 * Drags, pinches and taps on one element, with the mouse or with fingers. Each finger belongs to the element that it came down
 * on, so another one can hold the joystick or press a button meanwhile. Positions are CSS pixels on the page.
 *
 * `onStart()` first finger down; `onMove({ x, y, dx, dy, factor })` the middle of the fingers, how far it went and by how much
 * they spread; `onTap({ x, y })`; `onEnd({ x, y })` last finger up, with the speed in pixels per second. `canStart()` false
 * leaves a press alone.
 */
export function createGestures(element, { canStart = () => true, onStart, onMove, onTap, onEnd }) {
  const fingers = new Map();
  let start = null, isDrag = false, trail = [];

  function down(event) {
    // Two fingers are enough. Control and a click opens a menu on a Mac, and the browser may never say that it ended.
    if (event.button || event.ctrlKey || fingers.size === 2 || !canStart()) return;
    element.setPointerCapture(event.pointerId);
    fingers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    trail = [];
    if (fingers.size === 2) isDrag = true;
    else {
      start = { x: event.clientX, y: event.clientY, range: TAP_RANGE[event.pointerType] ?? TAP_RANGE.touch };
      isDrag = false;
      onStart?.();
    }
  }

  function move(event) {
    const finger = fingers.get(event.pointerId);
    if (!finger) return;
    if (event.pointerType === 'mouse' && !event.buttons) return up(event); // it was let go where the page could not see it
    if (!isDrag) {
      const dx = event.clientX - start.x, dy = event.clientY - start.y, way = Math.hypot(dx, dy);
      if (way <= start.range) return;
      isDrag = true;
      Object.assign(finger, { x: start.x + dx / way * start.range, y: start.y + dy / way * start.range }); // so the drag does not begin with a jump
    }
    const before = [...fingers.values()].map(p => ({ ...p }));
    Object.assign(finger, { x: event.clientX, y: event.clientY });
    const after = [...fingers.values()], from = middleOf(before), to = middleOf(after);
    trail = [...trail.filter(({ at }) => event.timeStamp - at < FLING_MS), { ...to, at: event.timeStamp }];
    onMove?.({ ...to, dx: to.x - from.x, dy: to.y - from.y, factor: fingers.size === 2 ? spreadOf(after) / (spreadOf(before) || 1) : 1 });
  }

  function up(event) {
    if (!fingers.delete(event.pointerId)) return;
    if (fingers.size) {
      trail = [];
      return;
    }
    const [first] = trail, last = trail.at(-1), rested = event.timeStamp - last?.at >= FLING_MS;
    const seconds = trail.length > 1 && !rested && event.type === 'pointerup' ? (last.at - first.at) / 1000 : 0;
    if (!isDrag && event.type === 'pointerup') onTap?.({ x: event.clientX, y: event.clientY });
    onEnd?.(seconds ? { x: (last.x - first.x) / seconds, y: (last.y - first.y) / seconds } : { x: 0, y: 0 });
  }

  element.addEventListener('pointerdown', down);
  element.addEventListener('pointermove', move);
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) element.addEventListener(type, up);

  return { isHeld: () => fingers.size > 0, isDragging: () => fingers.size > 0 && isDrag };
}
