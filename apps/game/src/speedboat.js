import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { BOATS, FIRST_BOAT } from './boats.js';
import { createDriver } from './driver.js';
import { NOT_REFLECTED } from './layers.js';
import { limb, painted, skin, stack, tube } from './shapes.js';

const INK = 0x181d22, PAPER = 0xf2ebdd, YELLOW = 0xffc907, LINER = 0xcfc6b4, FLOOR = 0x8d8778, STEEL = 0xd8d8d4;
const { lerp, smoothstep } = THREE.MathUtils;

// ---------------------------------------------------------------- hull lines
// Metres, bow towards -z, waterline at rest at y = 0. The banks in boat.js keep clear of a hull 2.2 m wide that reaches
// 3.5 m ahead and 2.9 m behind the middle; test/speedboat.test.js checks that this one stays inside.
export const STERN = 2.15;
const BOW = -3.3, STEM = -2.9; // STEM is where the keel meets the bow
const STATIONS = Array.from({ length: 29 }, (_, i) => 1 - (1 - i / 28) ** 1.35); // from stern to bow, closer together at the bow
const COCKPIT_END = 0.5;                     // share of the length from the stern

const keel = s => [0, -0.34 + 0.76 * Math.max(0, (s - 0.45) / 0.55) ** 2.3, lerp(STERN, STEM, s)];
const chine = s => [0.86 * (1 - Math.max(0, (s - 0.3) / 0.7) ** 2.3), -0.1 + 0.52 * s ** 3, lerp(STERN, STEM, s)];
const sheer = s => [(0.94 + 0.1 * smoothstep(s, 0, 0.4)) * (1 - Math.max(0, (s - 0.35) / 0.65) ** 2.7), 0.56 + 0.3 * s ** 1.6, lerp(STERN, BOW, s)];

/** A point on the side of the hull, from the chine at 0 to the sheer at 1. The bow flares outwards towards the top. */
export function hullSide(s, up) {
  const [low, high] = [chine(s), sheer(s)], flare = up - 0.55 * s ** 2 * up * (1 - up);
  return [lerp(low[0], high[0], flare), lerp(low[1], high[1], up), lerp(low[2], high[2], up)];
}
const inboard = (s, inset, y) => { const [x, top, z] = sheer(s); return [Math.max(0, x - inset), y ?? top, z]; };
const bothSides = (rows, colors) => [skin(rows, colors), skin(rows, colors, { mirrored: true })];
const between = (from, to, count = 14) => Array.from({ length: count + 1 }, (_, i) => lerp(from, to, i / count));
/** A level or cambered surface from side to side. */
const deck = (stations, inset, color, { y, camber = 0 } = {}) => skin(stations.map(s => {
  const [half, top, z] = inboard(s, inset, y);
  return between(-1, 1, 8).map(u => [u * half, top + camber * (1 - u * u) * smoothstep(s, COCKPIT_END, 0.62), z]);
}), color);

function hullGeometry(topside, stripe) {
  const bands = [[0, INK], [0.2, topside], [0.62, stripe], [0.76, topside], [0.9, topside], [1, topside]];
  const cockpit = between(0.02, COCKPIT_END), bow = between(COCKPIT_END, 1, 18);
  const transom = [keel(0), ...bands.map(([up]) => hullSide(0, up))].map(([x, y, z]) => [-x, 0, x].map(across => [across, y, z]));
  return mergeGeometries([
    ...bothSides([keel, chine].map(line => STATIONS.map(line)), INK),
    ...bothSides(bands.map(([up]) => STATIONS.map(s => hullSide(s, up))), bands.map(([, color]) => color)),
    skin(transom, [INK, ...bands.map(([, color]) => color)]),
    ...[1, -1].map(x => tube(STATIONS.map(s => { const [a, b, c] = sheer(s); return [x * (a + 0.012), b - 0.02, c]; }), 0.035, INK)),
    ...bothSides([0, 0.14].map(inset => cockpit.map(s => inboard(s, inset))), PAPER), // side decks
    ...bothSides([inboard, (s, inset) => inboard(s, inset + 0.03, 0.1)].map(line => cockpit.map(s => line(s, 0.14))), LINER),
    deck(bow, 0, PAPER, { camber: 0.09 }),
    deck(between(0, 0.09, 2), 0.02, PAPER), // behind the bench
  ]);
}

function cockpitGeometry() {
  const cushion = (x, y, z, halfWidth, halfDepth, height, color = INK) =>
    stack([[0, halfWidth - 0.03, halfDepth - 0.03], [0.03, halfWidth, halfDepth], [height - 0.04, halfWidth, halfDepth], [height, halfWidth - 0.04, halfDepth - 0.04]], color, { corner: 6 })
      .translate(x, y, z);
  const seat = x => [
    painted(new THREE.BoxGeometry(0.36, 0.3, 0.36).translate(x, 0.25, 0.42), LINER),
    cushion(x, 0.38, 0.4, 0.25, 0.25, 0.12),
    cushion(0, 0, 0, 0.25, 0.06, 0.4).rotateX(0.16).translate(x, 0.44, 0.64),
    cushion(0, 0, 0, 0.18, 0.064, 0.06, YELLOW).rotateX(0.16).translate(x, 0.7, 0.685),
  ];
  return mergeGeometries([
    deck(between(0.02, COCKPIT_END), 0.15, FLOOR, { y: 0.1 }),
    painted(new THREE.BoxGeometry(1.62, 0.3, 0.44).translate(0, 0.25, 1.42), LINER),
    cushion(0, 0.38, 1.4, 0.82, 0.25, 0.12),
    cushion(0, 0.44, 1.66, 0.82, 0.07, 0.24),
    cushion(0, 0.6, 1.66, 0.74, 0.074, 0.05, YELLOW),
    ...[HELM_X, -HELM_X].flatMap(seat),
    painted(new THREE.BoxGeometry(1.58, 0.6, 0.1).translate(0, 0.4, -0.56), LINER), // bulkhead under the deck
    stack([[0, 0.88, 0.2], [0.05, 0.88, 0.21], [0.13, 0.8, 0.13], [0.15, 0.76, 0.1]], INK, { corner: 5 }).translate(0, 0.66, -0.62),
    ...[-0.13, 0.13].map(x => painted(new THREE.CylinderGeometry(0.055, 0.055, 0.03, 16).rotateX(1.05).translate(HELM_X + x, 0.79, -0.455), PAPER)),
  ]);
}

// ---------------------------------------------------------------- windscreen, rails and engine
const HELM_X = 0.42;
const GLASS = between(-1, 1, 24).map(u => u * Math.PI / 2);
const glassEdge = (out, y, back) => GLASS.map(a => [Math.sin(a) * (0.93 - out), y, -0.42 + back - Math.cos(a) * (0.62 - out)]);
const glassFoot = () => glassEdge(0, 0.69, 0), glassTop = () => glassEdge(0.1, 1.04, 0.16);

function steelGeometry() {
  const rail = between(0.6, 0.985, 12).map(s => { const [x, y, z] = inboard(s, 0.1); return [x, y + 0.2 * smoothstep(s, 0.6, 0.68), z]; });
  const posts = [0.71, 0.84].flatMap(s => { const [x, y, z] = inboard(s, 0.1); return [1, -1].map(m => limb([m * x, y, z], [m * x, y + 0.2, z], 0.011, 0.011, STEEL)); });
  return mergeGeometries([
    tube([...rail, ...rail.slice(0, -1).reverse().map(([x, y, z]) => [-x, y, z])], 0.015, STEEL),
    tube(glassTop(), 0.017, STEEL),
    ...posts,
    ...[1, -1].map(x => tube([[x * 0.7, 0.57, 2.0], [x * 0.7, 0.7, 1.99], [x * 0.7, 0.7, 1.84], [x * 0.7, 0.58, 1.83]], 0.014, STEEL)), // grab handles
  ]);
}

/** Outboard engine with its steering pivot at the origin. */
const engineGeometry = () => mergeGeometries([
  painted(new THREE.BoxGeometry(0.3, 0.34, 0.14).translate(0, -0.05, 0.07), INK),
  stack([[-1.05, 0.02, 0.1, 0.3], [-0.7, 0.05, 0.16, 0.3], [-0.1, 0.075, 0.15, 0.29], [0.1, 0.12, 0.2, 0.31]], INK, { corner: 2.6 }),
  stack([[-0.36, 0.13, 0.24, 0.36], [-0.34, 0.13, 0.24, 0.36]], INK, { corner: 3 }),
  stack([[0.06, 0.15, 0.22, 0.33], [0.1, 0.19, 0.27, 0.34], [0.2, 0.205, 0.29, 0.35], [0.24, 0.207, 0.295, 0.35], [0.3, 0.207, 0.297, 0.35], [0.46, 0.198, 0.285, 0.34],
    [0.56, 0.175, 0.255, 0.32], [0.61, 0.13, 0.2, 0.3], [0.625, 0.07, 0.12, 0.29]], [PAPER, PAPER, PAPER, YELLOW, INK], { corner: 3.4 }),
]);

const WHEEL = { radius: 0.17, tilt: -0.5, x: HELM_X, y: 0.93, z: -0.2 };
const TURNS = 1.1;                           // radians of the wheel at full steering
const HAND_ANGLES = [0.5, Math.PI - 0.5];    // on the rim: ten to two

function wheelGeometry() {
  const spokes = [0.35, Math.PI - 0.35, -Math.PI / 2].map(a => limb([0, 0, 0], [Math.cos(a) * WHEEL.radius, Math.sin(a) * WHEEL.radius, 0], 0.014, 0.012, STEEL));
  return mergeGeometries([painted(new THREE.TorusGeometry(WHEEL.radius, 0.018, 8, 28), INK),
    painted(new THREE.CylinderGeometry(0.04, 0.04, 0.04, 14).rotateX(Math.PI / 2), INK), ...spokes, limb([0, 0, 0], [0, 0, -0.26], 0.025, 0.03, INK)]);
}

const paintwork = sky => new THREE.MeshStandardMaterial({ envMap: sky, vertexColors: true, roughness: 0.3, envMapIntensity: 0.45 });
const windscreen = sky => new THREE.Mesh(skin([glassFoot(), glassTop()], 0xffffff), new THREE.MeshStandardMaterial({
  envMap: sky, color: 0x5d7072, roughness: 0.06, transparent: true, opacity: 0.3, depthWrite: false, side: THREE.DoubleSide,
}));

/** Unseen lid over the cockpit. The water is drawn after it, so a wave never shows inside the boat. */
function createLid() {
  const lid = new THREE.Mesh(deck(between(0, COCKPIT_END), 0.05, 0), new THREE.MeshBasicMaterial({ colorWrite: false }));
  lid.position.y = -0.02;
  lid.renderOrder = 1;
  lid.layers.set(NOT_REFLECTED);
  return lid;
}

/** The same speedboat with nobody in it, in other colours and in few meshes, because several are in view at once. */
export function createMooredSpeedboat(topside, stripe, sky = null) {
  const wheel = wheelGeometry().rotateX(WHEEL.tilt).translate(WHEEL.x, WHEEL.y, WHEEL.z);
  const body = new THREE.Mesh(mergeGeometries([
    hullGeometry(topside, stripe), cockpitGeometry(), steelGeometry(), engineGeometry().translate(0, 0.5, STERN), wheel]), paintwork(sky));
  body.castShadow = body.receiveShadow = true;
  return new THREE.Group().add(body, windscreen(sky), createLid());
}

/** Lines from the bow and the stern of a docked speedboat to the posts of its jetty, `out` metres from its middle line on this `side`. */
export const mooringLines = ({ side, out }) => mergeGeometries([[-1.7, -2.36], [1.7, 2.36]].map(([cleat, post]) =>
  tube([[side * 0.86, 0.72, cleat], [side * (0.86 + out + 0.14) / 2, 0.86, (cleat + post) / 2], [side * (out + 0.14), 1.3, post]], 0.022, LINER)));

/** Open speedboat with an outboard engine and its driver at the wheel. `sky` shows in the paint, the steel and the windscreen. */
export function createSpeedboat(sky = null) {
  const boat = new THREE.Group(), paint = paintwork(sky);
  const cloth = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 });
  const steel = new THREE.MeshStandardMaterial({ envMap: sky, vertexColors: true, roughness: 0.22, metalness: 1 });
  const add = (geometry, material, parent = boat) => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.castShadow = mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  };
  const hullOf = kind => hullGeometry(BOATS[kind].topside, BOATS[kind].stripe);
  const hulls = { [FIRST_BOAT]: hullOf(FIRST_BOAT) }, hull = add(hulls[FIRST_BOAT], paint);
  add(cockpitGeometry(), cloth);
  add(steelGeometry(), steel);
  boat.add(windscreen(sky));

  boat.add(createLid());

  const engine = add(engineGeometry(), paint);
  engine.position.set(0, 0.5, STERN);

  const column = new THREE.Group();
  column.position.set(WHEEL.x, WHEEL.y, WHEEL.z);
  column.rotation.x = WHEEL.tilt;
  const wheel = add(wheelGeometry(), cloth, column);
  boat.add(column);

  const { driver, pose } = createDriver(cloth);
  driver.position.set(HELM_X, 0.56, 0.42);
  boat.add(driver);
  const hands = HAND_ANGLES.map(() => new THREE.Vector3());

  /** Turn the wheel and the engine, and move the driver with them. From -1, full port, to 1, full starboard. */
  function steer(turn) {
    engine.rotation.y = turn * 0.45;
    wheel.rotation.z = -turn * TURNS;
    hands.forEach((hand, i) => {
      const angle = HAND_ANGLES[i] - turn * TURNS;
      hand.set(Math.cos(angle) * WHEEL.radius, Math.sin(angle) * WHEEL.radius, 0.03).applyEuler(column.rotation).add(column.position).sub(driver.position);
    });
    pose(turn, hands);
  }
  /** Paint it as one of the BOATS. */
  function paintAs(kind) {
    hull.geometry = hulls[kind] ??= hullOf(kind);
  }
  steer(0);
  return { boat, steer, paintAs };
}
