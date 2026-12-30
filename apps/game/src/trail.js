/** The way ahead as chevrons that lie on the water and flow along the route. No rendering. */

const CHEVRONS = 12, SPACING = 8.5;   // metres from one to the next
const REACH = CHEVRONS * SPACING;     // metres along the route
const FLOW = 4;                       // m/s towards the destination
const SMOOTHING = 14;                 // metres each way over which the route's corners become curves
const SAMPLE = 2;                     // metres between the points that a curve is averaged from
const TIE = 24;                       // metres over which the trail leaves the boat for the route
const FOLLOW = 5, GLOW = 7;           // 1/s at which chevrons move to a new way, and light up or go out
const JUMP = 10;                      // metres; a chevron that is farther off goes out and comes back in its new place
const UNFOLD = 130;                   // m/s at which a new trail runs out from the boat
const DEEPER = 1 / 30;                // how much a chevron is stretched away from the eye per metre, because it is seen so flat
const LEAD = 16;                      // metres along the trail to the point that has to be in view

const share = (value, from, to) => {
  const t = Math.max(0, Math.min(1, (value - from) / (to - from)));
  return t * t * (3 - 2 * t);
};

/** The smooth line from the boat along the points of a route, as a function of the metres along the route. */
export function smoothWay(boat, points) {
  const metres = [0];
  for (let i = 1; i < points.length && metres.at(-1) < REACH + 2 * SMOOTHING; i++) {
    metres.push(metres[i - 1] + Math.hypot(points[i].x - points[i - 1].x, points[i].z - points[i - 1].z));
  }
  const end = metres.at(-1), aside = { x: boat.x - points[0].x, z: boat.z - points[0].z };
  function onRoute(at) {
    let i = 1;
    while (i < metres.length - 1 && metres[i] < at) i++;
    if (metres.length === 1) return points[0];
    const t = Math.max(0, Math.min(1, (at - metres[i - 1]) / (metres[i] - metres[i - 1])));
    return { x: points[i - 1].x + (points[i].x - points[i - 1].x) * t, z: points[i - 1].z + (points[i].z - points[i - 1].z) * t };
  }
  return at => {
    const middle = Math.max(0, Math.min(end, at)), reach = Math.min(SMOOTHING, middle, end - middle), steps = Math.ceil(reach / SAMPLE);
    let x = 0, z = 0, sum = 0;
    for (let i = -steps; i <= steps; i++) {
      const point = onRoute(middle + reach * i / (steps || 1)), weight = steps + 1 - Math.abs(i);
      x += point.x * weight;
      z += point.z * weight;
      sum += weight;
    }
    const tie = 1 - share(middle, 0, TIE);
    return { x: x / sum + aside.x * tie, z: z / sum + aside.z * tie };
  };
}

/** Sets the two axes a point on the water is measured along: abeam of the chevron and ahead of it, stretched away from the eye. */
function face(chevron, eye) {
  const { x, z, sin, cos } = chevron, dx = x - eye.x, dz = z - eye.z, away = Math.hypot(dx, dz) || 1;
  const less = 1 - 1 / (1 + away * DEEPER);
  for (const [axis, ax, az] of [['abeam', cos, sin], ['ahead', sin, -cos]]) {
    const deep = (ax * dx + az * dz) / away * less;
    chevron[axis] = [ax - deep * dx / away, az - deep * dz / away];
  }
}

export function createTrail(world) {
  const chevrons = Array.from({ length: CHEVRONS }, () => ({ x: 0, z: 0, sin: 0, cos: 1, glow: 0, abeam: [1, 0], ahead: [0, -1] }));
  let flowed = 0, unfolded = 0, before = null;

  /**
   * `points` is the route's path from the boat and `eye` the camera. With `still`, for players who asked for less motion, the
   * chevrons do not flow. Returns the point of the trail that has to be in view, or null without a way.
   */
  function update(route, points, boat, eye, dt, still = false) {
    const lead = move(route, points, boat, dt, still);
    for (const chevron of chevrons) face(chevron, eye);
    return lead;
  }

  function move(route, points, boat, dt, still) {
    if (route !== before) unfolded = still ? REACH : 0;
    before = route;
    if (!still) flowed += FLOW * dt;
    unfolded += UNFOLD * dt;
    const fade = 1 - Math.exp(-GLOW * dt);
    if (!points.length) {
      for (const chevron of chevrons) chevron.glow -= chevron.glow * fade;
      return null;
    }
    const way = smoothWay(boat, points), left = route.distance(boat.x, boat.z);

    // Chevrons keep their distance to the destination, so they stay in place while the boat sails past them.
    const first = Math.ceil((left - REACH + flowed) / SPACING);
    for (let n = first; n < first + CHEVRONS; n++) {
      const chevron = chevrons[((n % CHEVRONS) + CHEVRONS) % CHEVRONS], toGo = n * SPACING - flowed, along = left - toGo;
      const { x, z } = way(along), back = way(along - 2), front = way(along + 2);
      const length = Math.hypot(front.x - back.x, front.z - back.z) || 1, sin = (front.x - back.x) / length, cos = (back.z - front.z) / length;
      if (chevron.glow < 0.02) Object.assign(chevron, { x, z, sin, cos });
      const isNear = Math.hypot(x - chevron.x, z - chevron.z) < JUMP;
      if (isNear) {
        const step = 1 - Math.exp(-FOLLOW * dt);
        chevron.x += (x - chevron.x) * step;
        chevron.z += (z - chevron.z) * step;
        const s = chevron.sin + (sin - chevron.sin) * step, c = chevron.cos + (cos - chevron.cos) * step, norm = Math.hypot(s, c) || 1;
        chevron.sin = s / norm;
        chevron.cos = c / norm;
      }
      const glow = isNear ? share(along, 6, 11) * (1 - share(along, REACH * 0.6, REACH - 2)) * share(toGo, 6, 12)
        * share(unfolded - along, 0, 20) * share(world.clearance(chevron.x, chevron.z), 0.5, 2.5) : 0;
      chevron.glow += (glow - chevron.glow) * fade;
    }
    return way(LEAD);
  }

  return { chevrons, update };
}

const MARGIN = 0.14; // radians between the marker showing and going away again, so it does not flicker at the edge of the view

const bearing = (from, to, heading) => {
  const angle = Math.atan2(to.x - from.x, from.z - to.z) - heading;
  return Math.atan2(Math.sin(angle), Math.cos(angle));
};

/**
 * Which side of the screen gets the turn marker: -1 left, 1 right, or 0 while the trail is in view. `eye` is the camera, with
 * half the angle it sees from side to side, `aim` the point to steer for and `before` the last answer.
 */
export function turnSide(eye, boat, lead, aim, before) {
  const off = Math.abs(bearing(eye, lead, eye.heading));
  if (off < eye.halfWidth + (before ? -MARGIN : MARGIN) / 2) return 0;
  const turn = bearing(boat, aim, eye.heading);
  return before && Math.abs(turn) > Math.PI - 0.5 ? before : Math.sign(turn) || 1;
}

const HALF_WIDTH = 1.8, SWEEP = 1.5, THICKNESS = 0.8; // metres, metres back per metre aside, metres each way along the route

/** The chevrons for the water's shader. `trailAt` is x: metres outside the closest chevron, y: how bright it is, z: the light around all of them. */
export const TRAIL_GLSL = `
  uniform vec3 chevrons[${CHEVRONS}]; // x, z, brightness
  uniform vec4 chevronAxes[${CHEVRONS}]; // abeam, ahead
  vec3 trailAt(vec2 xz) {
    vec3 nearest = vec3(1e3, 0.0, 0.0);
    for (int i = 0; i < ${CHEVRONS}; i++) {
      vec2 off = xz - chevrons[i].xy;
      float abeam = abs(dot(off, chevronAxes[i].xy)), ahead = dot(off, chevronAxes[i].zw);
      float arm = (abs(ahead + (abeam - ${(HALF_WIDTH / 2).toFixed(2)}) * ${SWEEP}) - ${THICKNESS}) / ${Math.hypot(1, SWEEP).toFixed(3)};
      float outside = max(arm, abeam - ${HALF_WIDTH});
      if (outside < nearest.x && chevrons[i].z > 0.0) nearest.xy = vec2(outside, chevrons[i].z);
      nearest.z = max(nearest.z, chevrons[i].z * exp(-max(outside, 0.0) * 1.8));
    }
    return nearest;
  }`;
