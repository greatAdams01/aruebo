/** Where the camera is while the player steers. No rendering. */

const REST = { distance: 7.6, height: 2.75, aim: 0.9, fov: 52 };
const PULL_BACK = 0.6;        // metres farther behind the boat at full speed
const WIDEN = 9;              // degrees more to see at full speed
const LEAN = 0.085;            // radians in the tightest turn
const RISE = 0.35, SINK = 0.11; // radians that looking around lifts the camera over the boat, or lowers it to just above the banks
const LOOK_UP = 1.8;            // metres higher that a lowered camera looks

/**
 * The view from behind the boat. `way` is the share of full speed and `turn` how hard the boat turns, from -1 (port) to 1.
 * Distances are metres, `fov` is in degrees and `lean` in radians, positive with the starboard side down.
 * With `still`, for players who asked for less motion, the horizon stays level and the view keeps its width.
 * `yaw` and `lift` are how far the player looks around, see free-look.js: the camera keeps its distance to the boat. `aim` is the
 * height it looks at.
 */
export function chaseView(way, turn, still = false, { yaw, lift } = { yaw: 0, lift: 0 }) {
  const share = Math.min(1, Math.abs(way)), wide = share * share * (3 - 2 * share);
  const behind = REST.distance + PULL_BACK * wide, reach = Math.hypot(behind, REST.height);
  const angle = Math.atan2(REST.height, behind) + lift * (lift > 0 ? RISE : SINK);
  return {
    distance: reach * Math.cos(angle),
    height: reach * Math.sin(angle),
    aim: REST.aim + LOOK_UP * Math.max(0, -lift),
    fov: REST.fov + (still ? 0 : WIDEN * wide),
    lean: still ? 0 : LEAN * Math.max(-1, Math.min(1, turn)) * Math.cos(yaw),
  };
}
