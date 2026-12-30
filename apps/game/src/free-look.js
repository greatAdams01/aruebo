/** Looking around the boat. It only turns the camera: nothing here knows about the boat or its controls. No rendering. */

const BACK_AFTER_S = 3;       // seconds after the last touch until the camera goes back behind the boat
const BACK = 3.2, SET_OFF_S = 0.6; // 1/s of the way back, and seconds until it is that fast
const FOLLOW = 18;            // 1/s at which the camera follows the finger, which smooths the steps of a mouse
const TILTS = 3;              // from level to all the way up in a third of the screen's height
const THERE = 1e-3;           // radians that nobody sees

const clamp = value => Math.max(-1, Math.min(1, value));

export function createFreeLook() {
  let wantedYaw = 0, wantedLift = 0, held = false, idle = 0;
  const look = {
    /** Radians clockwise from the view behind the boat, and the camera's height from -1 (low, looking up) to 1 (high, looking down). */
    yaw: 0,
    lift: 0,
    isAway: () => wantedYaw !== 0 || wantedLift !== 0 || look.yaw !== 0 || look.lift !== 0,
    hold() {
      held = true;
    },
    /** Shares of the screen's width and height. Once across the screen is once around the boat, and right looks right. */
    drag(across, down) {
      wantedYaw += across * 2 * Math.PI;
      wantedLift = clamp(wantedLift + down * TILTS);
    },
    release() {
      held = false;
      idle = 0;
      const turns = Math.round(wantedYaw / (2 * Math.PI)) * 2 * Math.PI; // so that the way back is the short one
      wantedYaw -= turns;
      look.yaw -= turns;
    },
    /** Behind the boat at once. */
    reset() {
      wantedYaw = wantedLift = look.yaw = look.lift = 0;
    },
    /** With `still`, for players who asked for less motion, the camera jumps back instead of gliding. */
    update(dt, still = false) {
      if (!held && look.isAway()) {
        idle += dt;
        if (idle > BACK_AFTER_S) {
          if (still) return look.reset();
          const keep = Math.exp(-dt * BACK * Math.min(1, (idle - BACK_AFTER_S) / SET_OFF_S));
          wantedYaw *= keep;
          wantedLift *= keep;
          if (Math.abs(wantedYaw) < THERE && Math.abs(wantedLift) < THERE) return look.reset();
        }
      }
      const step = 1 - Math.exp(-dt * FOLLOW);
      look.yaw += (wantedYaw - look.yaw) * step;
      look.lift += (wantedLift - look.lift) * step;
    },
  };
  return look;
}
