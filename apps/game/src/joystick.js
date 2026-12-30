import { FULL_SCALE_DEG } from './input.js';

const FULL_AT = 0.75; // of the way to the rim, so that full throttle leaves room to steer
const clamp = value => Math.max(-1, Math.min(1, value));

/** Tilt input from a joystick under the thumb. `pad` takes the touches, and the stick moves in the circle at its middle. */
export function createJoystick(pad, circle) {
  let finger = null, tilt = { pitch: 0, roll: 0 };

  function place(x, y) {
    circle.style.setProperty('--x', x);
    circle.style.setProperty('--y', y);
    tilt = { pitch: FULL_SCALE_DEG * clamp(-y / FULL_AT) || 0, roll: FULL_SCALE_DEG * clamp(x / FULL_AT) || 0 };
  }

  function follow(event) {
    if (event.pointerId !== finger) return;
    const { left, top, width } = circle.getBoundingClientRect(), radius = width / 2;
    const x = (event.clientX - left) / radius - 1, y = (event.clientY - top) / radius - 1;
    const beyond = Math.max(1, Math.hypot(x, y));
    place(x / beyond, y / beyond);
  }

  function letGo(event) {
    if (event.pointerId !== finger) return;
    finger = null;
    pad.classList.remove('held');
    place(0, 0);
  }

  pad.addEventListener('pointerdown', event => {
    if (finger !== null) return;
    finger = event.pointerId;
    pad.setPointerCapture(finger);
    pad.classList.add('held');
    follow(event);
  });
  pad.addEventListener('pointermove', follow);
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) pad.addEventListener(type, letGo);

  return { read: () => tilt };
}
