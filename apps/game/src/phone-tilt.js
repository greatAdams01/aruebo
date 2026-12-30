const STALE_MS = 500;            // the same as for the board
const FIRST_READING_MS = 3000;   // without a reading by then, there is no sensor or the browser keeps it to itself
const GRAVITY_ONLY_MS = 1000;    // how long to wait for the orientation before making do with the accelerometer
const GRAVITY_SMOOTHING_MS = 150;
const HOLD_MS = 1000;            // how long the phone has to be still to calibrate
const STEADY_DEG = 5;            // most it may move meanwhile
const CALIBRATION_ENDS_MS = 4000; // on a moving bus nobody holds still, so take the average

const DEG = 180 / Math.PI;
const mean = values => values.reduce((sum, value) => sum + value, 0) / values.length;
const spread = values => Math.max(...values) - Math.min(...values);
/** The same angle within ±180° of zero. */
const wrap = degrees => degrees - 360 * Math.round(degrees / 360);

/** Where up is, in the phone's own directions: x to its right edge, y to its top edge and z out of the screen. */
export function upFromOrientation({ beta, gamma }) {
  const b = beta / DEG, g = gamma / DEG;
  return { x: -Math.cos(b) * Math.sin(g), y: Math.sin(b), z: Math.cos(b) * Math.cos(g) };
}

/**
 * How the phone is held, in degrees, for the picture turned by `angle` on the screen. `rise` is how far the picture's top edge
 * points up: 0 lying flat, 90 upright. `roll` is positive with the picture's right side down.
 */
export function holdFrom({ x, y, z }, angle) {
  const cos = Math.cos(angle / DEG), sin = Math.sin(angle / DEG);
  const right = x * cos - y * sin, top = x * sin + y * cos;
  return { rise: Math.atan2(top, z) * DEG, roll: Math.atan2(-right, Math.hypot(top, z)) * DEG };
}

/**
 * Tilt input from the phone's own motion sensor. `view` is the window. Like the board, read() is neutral whenever the tilt is
 * missing or old, and also until the first calibration, because nobody holds a phone level.
 */
export function createPhoneTilt(view, now = () => performance.now()) {
  let link = 'off', openedAt = 0;
  let up = null, upAt = -Infinity, aliveAt = -Infinity, hasOrientation = false;
  let hold = null, level = null, calibration = 'none', calibrationAt = null, held = [];

  const isLive = () => link === 'open' && now() - aliveAt < STALE_MS;

  function collectLevel() {
    const at = now(), rise = held.length ? held[0].rise + wrap(hold.rise - held[0].rise) : hold.rise;
    held.push({ rise, roll: hold.roll, at });
    calibrationAt ??= at;
    const isLate = at - calibrationAt >= CALIBRATION_ENDS_MS;
    if (at - held[0].at < HOLD_MS && !isLate) return;
    const rises = held.map(sample => sample.rise), rolls = held.map(sample => sample.roll);
    if (Math.max(spread(rises), spread(rolls)) > STEADY_DEG && !isLate) {
      held = held.filter(sample => at - sample.at < HOLD_MS);
      return;
    }
    level = { rise: mean(rises), roll: mean(rolls) };
    calibration = 'done';
  }

  function update() {
    aliveAt = now();
    hold = holdFrom(up, view.orientation ?? view.screen.orientation?.angle ?? 0);
    if (calibration === 'running') collectLevel();
  }

  function onOrientation({ beta, gamma }) {
    if (!Number.isFinite(beta) || !Number.isFinite(gamma)) return;
    hasOrientation = true;
    up = upFromOrientation({ beta, gamma });
    update();
  }

  /**
   * Chrome sends no orientation while the phone is still, but motion always, so motion tells that the last orientation holds.
   * Phones without a gyroscope may have no orientation at all. There, gravity itself says where up is.
   */
  function onMotion({ accelerationIncludingGravity: pull }) {
    if (![pull?.x, pull?.y, pull?.z].every(Number.isFinite)) return;
    if (!hasOrientation) {
      if (now() - openedAt < GRAVITY_ONLY_MS) return;
      const part = up ? 1 - Math.exp(-(now() - upAt) / GRAVITY_SMOOTHING_MS) : 1;
      up ??= { x: 0, y: 0, z: 0 };
      up = { x: up.x + (pull.x - up.x) * part, y: up.y + (pull.y - up.y) * part, z: up.z + (pull.z - up.z) * part };
      upAt = now();
    }
    update();
  }

  function calibrate() {
    if (link !== 'open') return;
    calibration = 'running';
    calibrationAt = null;
    held = [];
  }

  return {
    /** Current { pitch, roll } in degrees from the way the phone was held when calibrated. */
    read() {
      if (!isLive() || calibration !== 'done') return { pitch: 0, roll: 0 };
      return { pitch: wrap(level.rise - hold.rise), roll: hold.roll - level.roll };
    },

    /** What to tell the player: `link` for the sensor, `calibration` for the last attempt. */
    status() {
      if (link !== 'open') return { link, calibration };
      if (isLive()) return { link: 'live', calibration };
      if (hold) return { link: 'silent', calibration };
      return { link: now() - openedAt < FIRST_READING_MS ? 'waiting' : 'missing', calibration };
    },

    /** Gets the sensor going and calibrates. iPhones ask the player first, so it must be called from a tap. */
    async start() {
      if (link === 'asking') return;
      if (link !== 'open') {
        const { DeviceOrientationEvent } = view;
        if (!DeviceOrientationEvent) {
          link = 'missing';
          return;
        }
        link = 'asking';
        const answer = await DeviceOrientationEvent.requestPermission?.().catch(() => 'denied') ?? 'granted'; // covers motion too
        if (answer !== 'granted') {
          link = 'denied';
          return;
        }
        view.addEventListener('deviceorientation', onOrientation);
        view.addEventListener('devicemotion', onMotion);
        link = 'open';
      }
      if (!hold) openedAt = now();
      calibrate();
    },

    calibrate,
  };
}
