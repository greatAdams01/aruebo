const KEY = 'aruebo.steer-by';

/** What steers on a phone: the joystick, unless the player picked 'tilt' on this browser. */
export function savedSteering(storage) {
  try { return storage?.getItem(KEY) === 'tilt' ? 'tilt' : 'joystick'; } catch { return 'joystick'; }
}

export function saveSteering(storage, kind) {
  try { storage?.setItem(KEY, kind); } catch { /* blocked: it lasts until the page closes */ }
}
