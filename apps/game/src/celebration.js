import * as THREE from 'three';
import { DETAIL } from './detail.js';
import { NOT_REFLECTED } from './layers.js';

export const LASTS = 5;            // seconds
const CARRIED = 0.85;              // share of the boat's way that the confetti goes along, so it drifts back past the camera
const DRAG = 1.7, SINKING = 1.5;   // 1/s of speed lost to the air, and m/s at which confetti ends up falling
const GRAVITY = 9.81;
const SHOTS = [0, 0.35, 0.7];      // seconds at which the water leaps up
const COLOURS = [0xffc907, 0xffc907, 0xffc907, 0xffe486]; // the game's yellow, and some of it in the light
const FOAM = 0xe9f1ee;

const between = (from, to) => from + Math.random() * (to - from);

export function throwConfetti() {
  const angle = between(0, 2 * Math.PI), out = between(1, 16); // a phone on its side sees far to both sides, and the card covers the middle
  return { x: Math.cos(angle) * out, z: Math.sin(angle) * out, up: between(3, 12), late: between(0, 0.25), sway: between(0, 7), spin: between(3, 9), size: between(0.8, 1.3) };
}

/** Metres from where the boat was, and the size from 0 to 1, so many seconds after the arrival. */
export function confettiAt({ x, z, up, late, sway }, seconds) {
  const t = Math.max(0, seconds - late), way = (1 - Math.exp(-DRAG * t)) / DRAG;
  const y = 1.2 + (up + SINKING) * way - SINKING * t;
  const flutter = Math.min(1, t) * 0.18 * Math.sin(3 * t + sway);
  return { x: x * way + flutter, y, z: z * way + flutter, size: Math.min(1, 8 * t, 2 * (LASTS - seconds), Math.max(0, 4 * y)) };
}

/** A drop that leaps from the water along the hull, 2.2 m wide and 5.4 m long. */
export function throwDrop() {
  const angle = between(0, 2 * Math.PI), out = between(0.8, 2.4), shot = SHOTS[Math.floor(Math.random() * SHOTS.length)];
  return { x: Math.cos(angle), z: Math.sin(angle), out, up: between(3, 7.5), late: shot + between(0, 0.12), size: between(0.018, 0.05) };
}

/** Metres from the middle of the boat, with z towards the stern, and the size from 0 to 1. */
export function dropAt({ x, z, out, up, late }, seconds) {
  const t = seconds - late, y = up * t - GRAVITY / 2 * t * t;
  return { x: x * (1.1 + out * t), y, z: z * (2.7 + out * t), size: t > 0 && y > 0 ? 1 : 0 };
}

/** Confetti and spray around the boat. Two draw calls while it lasts and none otherwise, and the water does not mirror it. */
export function createCelebration() {
  const group = new THREE.Group(), { confetti, drops } = DETAIL.party;
  const make = (geometry, material, count) => {
    const mesh = new THREE.InstancedMesh(geometry, material, count);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.frustumCulled = false;
    mesh.layers.set(NOT_REFLECTED);
    group.add(mesh);
    return mesh;
  };
  const paper = make(new THREE.PlaneGeometry(0.13, 0.2), new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, toneMapped: false, fog: false }), confetti);
  const water = make(new THREE.IcosahedronGeometry(1, 1).scale(1, 2, 1), new THREE.MeshBasicMaterial({ color: FOAM, transparent: true, opacity: 0.75, depthWrite: false, toneMapped: false, fog: false }), drops);
  for (let i = 0; i < confetti; i++) paper.setColorAt(i, new THREE.Color(COLOURS[i % COLOURS.length]));
  group.visible = false;

  const piece = new THREE.Object3D();
  let pieces = [], splashes = [], seconds = LASTS, last = null;
  const place = (mesh, i) => {
    piece.updateMatrix();
    mesh.setMatrixAt(i, piece.matrix);
  };

  function stop() {
    seconds = LASTS;
    group.visible = false;
  }

  return {
    group,
    stop,
    start(boat) {
      pieces = Array.from({ length: confetti }, throwConfetti);
      splashes = Array.from({ length: drops }, throwDrop);
      seconds = 0;
      last = boat;
      paper.position.set(boat.x, 0, boat.z);
      group.visible = true;
    },
    /** @param height metres that the waves lift the boat */
    update(boat, height, dt) {
      if (!group.visible) return;
      seconds += dt;
      if (seconds >= LASTS) return stop();
      paper.position.x += (boat.x - last.x) * CARRIED;
      paper.position.z += (boat.z - last.z) * CARRIED;
      paper.position.y = height;
      last = boat;
      pieces.forEach((thrown, i) => {
        const { x, y, z, size } = confettiAt(thrown, seconds), turn = thrown.sway + thrown.spin * seconds;
        piece.position.set(x, y, z);
        piece.rotation.set(turn, turn * 0.6, thrown.sway);
        piece.scale.setScalar(size * thrown.size);
        place(paper, i);
      });
      paper.instanceMatrix.needsUpdate = true;

      water.position.set(boat.x, height, boat.z);
      water.rotation.y = -boat.heading;
      piece.rotation.set(0, 0, 0);
      splashes.forEach((thrown, i) => {
        const { x, y, z, size } = dropAt(thrown, seconds);
        piece.position.set(x, y, z);
        piece.scale.setScalar(size * thrown.size);
        place(water, i);
      });
      water.instanceMatrix.needsUpdate = true;
    },
  };
}
