// Same shaping as controlFromDegrees() in firmware/tilt-controller/include/tilt.h.
export const FULL_SCALE_DEG = 35;
const RANGE = { rest: 8, full: FULL_SCALE_DEG }, BOARD_THROTTLE = { forward: RANGE, reverse: RANGE };
/** Forward and reverse by tilting a phone: full speed with little bending, so the screen stays in view. */
const PHONE_RANGE = { rest: 5, full: 8 };
export const PHONE_THROTTLE = { forward: PHONE_RANGE, reverse: PHONE_RANGE };

function controlFromDegrees(degrees, { rest, full }) {
  const magnitude = Math.min(1, (Math.abs(degrees) - rest) / (full - rest));
  return magnitude > 0 ? Math.sign(degrees) * magnitude : 0;
}

/**
 * Tilt in degrees to throttle and steer in [-1, 1]. Unusable tilt is neutral.
 * Front edge down (positive pitch) is forward, the opposite of the firmware's own `controls.throttle`.
 * `forward` and `reverse` are how far to tip for the throttle. Steering is the same for every input.
 */
export function controlsFromTilt(tilt, { forward, reverse } = BOARD_THROTTLE) {
  if (!Number.isFinite(tilt?.pitch) || !Number.isFinite(tilt?.roll)) return { throttle: 0, steer: 0 };
  return { throttle: controlFromDegrees(tilt.pitch, tilt.pitch < 0 ? reverse : forward), steer: controlFromDegrees(tilt.roll, RANGE) };
}

const KEYS = {
  KeyW: 'forward', ArrowUp: 'forward',
  KeyS: 'back', ArrowDown: 'back',
  KeyA: 'left', ArrowLeft: 'left',
  KeyD: 'right', ArrowRight: 'right',
};

/** Tilt input: read() returns the current { pitch, roll } in degrees; dispose() detaches it. */
export function createKeyboardInput(target) {
  const held = new Set();
  const holds = direction => [...held].some(code => KEYS[code] === direction);
  const axis = (positive, negative) => FULL_SCALE_DEG * (holds(positive) - holds(negative));
  const clear = () => held.clear();

  function onKeyDown(event) {
    // macOS sends no keyup for keys released while Command is held.
    if (event.metaKey || event.ctrlKey || event.altKey) return clear();
    if (!Object.hasOwn(KEYS, event.code)) return;
    event.preventDefault();
    held.add(event.code);
  }
  const onKeyUp = event => held.delete(event.code);

  target.addEventListener('keydown', onKeyDown);
  target.addEventListener('keyup', onKeyUp);
  target.addEventListener('blur', clear);

  return {
    read: () => ({ pitch: axis('forward', 'back'), roll: axis('right', 'left') }),
    isHeld: () => held.size > 0,
    clear,
    dispose() {
      clear();
      target.removeEventListener('keydown', onKeyDown);
      target.removeEventListener('keyup', onKeyUp);
      target.removeEventListener('blur', clear);
    },
  };
}
