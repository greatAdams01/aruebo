import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { limb, painted, stack } from './shapes.js';

const SKIN = 0x5b3a27, SHIRT = 0xf2ebdd, VEST = 0xffc907, STRAP = 0x181d22, SHORTS = 0x2f4550, CAP = 0x96432b;
const UPPER_ARM = 0.3, FOREARM = 0.29;             // metres
const SHOULDER = new THREE.Vector3(0.215, 0.5, -0.02);
const ELBOW_OUT = new THREE.Vector3(0.55, -1, 0.1); // where the right elbow points
const HEAD = new THREE.Vector3(0, 0.62, -0.03);

const torsoGeometry = () => mergeGeometries([
  stack([[-0.1, 0.15, 0.12], [0.1, 0.16, 0.115], [0.3, 0.19, 0.12], [0.46, 0.21, 0.115], [0.53, 0.17, 0.09], [0.57, 0.075, 0.07], [0.66, 0.062, 0.065]],
    [SHORTS, SHIRT, SHIRT, SHIRT, SHIRT, SKIN], { corner: 2.6 }),
  // Life jacket: three padded bands with straps between them, open at the neck and arms.
  stack([[0.02, 0.17, 0.13], [0.04, 0.2, 0.165], [0.16, 0.21, 0.175], [0.175, 0.195, 0.16], [0.2, 0.195, 0.16], [0.215, 0.215, 0.18], [0.32, 0.22, 0.18],
    [0.335, 0.205, 0.165], [0.36, 0.205, 0.165], [0.375, 0.215, 0.175], [0.47, 0.19, 0.155], [0.55, 0.14, 0.12], [0.56, 0.1, 0.1]],
  [VEST, VEST, VEST, STRAP, VEST, VEST, VEST, STRAP, VEST], { corner: 3 }),
]);

const headGeometry = () => mergeGeometries([
  stack([[-0.03, 0.05, 0.06, -0.02], [0.0, 0.085, 0.1, -0.025], [0.07, 0.1, 0.122, -0.01], [0.15, 0.104, 0.128, 0], [0.22, 0.095, 0.12, 0.005], [0.26, 0.06, 0.08, 0.005]],
    SKIN, { corner: 2.3 }),
  painted(new THREE.SphereGeometry(0.022, 8, 6).translate(0, 0.095, -0.135), SKIN),
  ...[-1, 1].map(side => painted(new THREE.SphereGeometry(0.03, 8, 6).scale(0.5, 1, 0.8).translate(side * 0.104, 0.115, 0.01), SKIN)),
  // Sunglasses, then a cap with its peak to the front.
  stack([[0.115, 0.095, 0.05, -0.09], [0.125, 0.1, 0.053, -0.09], [0.15, 0.1, 0.053, -0.09], [0.16, 0.095, 0.05, -0.09]], STRAP, { corner: 3 }),
  stack([[0.175, 0.112, 0.138, 0.002], [0.2, 0.114, 0.14, 0.002], [0.25, 0.104, 0.128, 0.004], [0.285, 0.075, 0.095, 0.006], [0.3, 0.03, 0.04, 0.006]], CAP, { corner: 2.2 }),
  stack([[0.176, 0.085, 0.1, -0.13], [0.19, 0.082, 0.095, -0.13]], CAP, { corner: 2.6 }),
]);

const legsGeometry = () => mergeGeometries([-1, 1].flatMap(side => [
  limb([side * 0.09, 0, 0], [side * 0.13, 0.05, -0.36], 0.09, 0.075, SHORTS),
  limb([side * 0.13, 0.05, -0.36], [side * 0.13, -0.4, -0.46], 0.058, 0.042, SKIN),
  limb([side * 0.13, -0.42, -0.45], [side * 0.14, -0.42, -0.6], 0.045, 0.04, STRAP),
]));

/** Seated helmsman facing -z, with the hips at the origin. */
export function createDriver(material) {
  const driver = new THREE.Group(), body = new THREE.Group();
  const add = (geometry, parent) => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.castShadow = mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  };
  add(legsGeometry(), driver);
  add(torsoGeometry(), body);
  const head = add(headGeometry(), body);
  head.position.copy(HEAD);
  driver.add(body);

  const straight = new THREE.Vector3(0, 1, 0);
  const arms = [1, -1].map(side => ({
    side,
    upper: add(limb([0, 0, 0], [0, UPPER_ARM, 0], 0.066, 0.052, SHIRT), driver),
    fore: add(mergeGeometries([limb([0, 0, 0], [0, FOREARM - 0.03, 0], 0.046, 0.034, SKIN), limb([0, FOREARM - 0.03, 0], [0, FOREARM + 0.05, 0], 0.045, 0.04, SKIN)]), driver),
  }));
  const shoulder = new THREE.Vector3(), elbow = new THREE.Vector3(), reach = new THREE.Vector3(), out = new THREE.Vector3();

  /** Bend one arm so that its hand is at `hand`, as far as it reaches. */
  function hold({ side, upper, fore }, hand) {
    shoulder.copy(SHOULDER).setX(side * SHOULDER.x).applyEuler(body.rotation);
    reach.copy(hand).sub(shoulder);
    const distance = Math.min(reach.length(), UPPER_ARM + FOREARM - 0.001);
    reach.normalize();
    const along = (UPPER_ARM ** 2 - FOREARM ** 2 + distance ** 2) / (2 * distance), bend = Math.sqrt(Math.max(0, UPPER_ARM ** 2 - along ** 2));
    out.copy(ELBOW_OUT).setX(side * ELBOW_OUT.x);
    out.addScaledVector(reach, -out.dot(reach)).normalize();
    elbow.copy(shoulder).addScaledVector(reach, along).addScaledVector(out, bend);
    upper.position.copy(shoulder);
    upper.quaternion.setFromUnitVectors(straight, out.copy(elbow).sub(shoulder).normalize());
    fore.position.copy(elbow);
    fore.quaternion.setFromUnitVectors(straight, out.copy(shoulder).addScaledVector(reach, distance).sub(elbow).normalize());
  }

  return {
    driver,
    /** Lean and look into a turn from -1 (port) to 1 (starboard), with the hands, [right, left], where the wheel has them. */
    pose(turn, hands) {
      body.rotation.set(-0.1, -turn * 0.12, -turn * 0.12);
      head.rotation.set(0.06, -turn * 0.45, turn * 0.06);
      arms.forEach((arm, i) => hold(arm, hands[i]));
    },
  };
}
