/** The game's name on the sides and stern of the player's boat, and on two boards on the banks. */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { FONT, INK, PAPER, YELLOW } from './map-style.js';
import { hullSide, STERN } from './speedboat.js';

/** On dry ground beside the way from Port Harcourt to Okrika, turned towards boats that come along it. */
export const BOARDS = [
  { x: 51.5, z: 34.4, heading: -1.72 }, // ahead on the left at the start
  { x: 1776.2, z: 635.5, heading: -1.43 },  // where the creek nears Okrika
];
export const BOARD = { width: 6, height: 3, foot: 1.4 };  // metres; the foot is the height of its lower edge
const CLEARING = 8;                                       // metres around a board without trees
const GONE = 5, WHOLE = 9;                                // metres from the camera, so a board never hides the boat

/** Whether a tree at this position would hide a board. */
export const isByBoard = (x, z) => BOARDS.some(board => Math.hypot(board.x - x, board.z - z) < CLEARING);

function drawSign() {
  const canvas = Object.assign(document.createElement('canvas'), { width: 1024, height: 512 });
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = INK;
  ctx.fillRect(0, 0, 1024, 512);
  ctx.fillStyle = YELLOW;
  ctx.fillRect(64, 372, 896, 14);
  ctx.textAlign = 'center';
  ctx.fillStyle = PAPER;
  ctx.font = `800 260px ${FONT}`;
  ctx.fillText('Aruebo', 512, 300, 920);
  ctx.font = `700 64px ${FONT}`;
  ctx.fillText('Explore the Niger Delta', 512, 464, 920);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4; // the hull is mostly seen at a slant
  return texture;
}

/** A patch through rows of points from bottom to top, each from left to right as it is read. */
function patch(rows) {
  const across = rows[0].length, index = [];
  for (let i = 0; i + 1 < rows.length; i++) {
    for (let j = 0; j + 1 < across; j++) {
      const a = i * across + j, b = a + 1, c = a + across, d = c + 1;
      index.push(a, b, c, b, d, c);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(rows.flat(2), 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(rows.flatMap((row, i) =>
    row.flatMap((_, j) => [j / (across - 1), i / (rows.length - 1)])), 2));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  return geometry;
}

const PROUD = 0.008; // metres off the paint
const steps = (from, to, count) => Array.from({ length: count + 1 }, (_, i) => from + (to - from) * i / count);

/** On both sides of the hull near the stern, and on the stern on both sides of the engine. */
export function hullNameGeometry() {
  const side = (mirror, from, to) => patch(steps(0.2, 0.9, 4).map(up => steps(from, to, 8).map(s => {
    const [x, y, z] = hullSide(s, up);
    return [mirror * (x + PROUD), y, z];
  })));
  const stern = from => patch([0.1, 0.42].map(y => [from, from + 0.64].map(x => [x, y, STERN + PROUD])));
  return mergeGeometries([side(1, 0.05, 0.23), side(-1, 0.23, 0.05), stern(0.24), stern(-0.88)]);
}

/** Painted on, so it goes into the player's boat and moves with it. */
export const createHullName = sky => new THREE.Mesh(hullNameGeometry(),
  new THREE.MeshStandardMaterial({ map: drawSign(), envMap: sky, roughness: 0.3, envMapIntensity: 0.45 }));

/** The boards on the banks. `heightAt` gives the ground under each. */
export function createBoards(heightAt) {
  const { width, height, foot } = BOARD, middle = foot + height / 2;
  const timber = new THREE.MeshLambertMaterial({ color: 0x5b4632 });
  const frame = mergeGeometries([
    new THREE.BoxGeometry(width + 0.3, height + 0.3, 0.14).translate(0, middle, 0),
    ...[-1, 1].map(side => new THREE.CylinderGeometry(0.14, 0.14, foot + 1, 8).translate(side * width * 0.36, (foot - 1) / 2, 0)),
  ]);
  const panel = new THREE.PlaneGeometry(width, height).translate(0, middle, 0.08), sign = new THREE.MeshBasicMaterial({ map: drawSign() });
  return BOARDS.map(({ x, z, heading }) => {
    const board = new THREE.Group().add(new THREE.Mesh(frame, timber), new THREE.Mesh(panel, sign));
    board.position.set(x, heightAt(x, z), z);
    board.rotation.y = heading;
    return board;
  });
}

/** Show the boards that are near enough to see, and shrink one away as the camera comes up to it, like a tree. */
export function placeBoards(boards, x, z, eye, view) {
  for (const board of boards) {
    board.visible = Math.hypot(board.position.x - x, board.position.z - z) < view;
    board.scale.setScalar(THREE.MathUtils.smoothstep(Math.hypot(board.position.x - eye.x, board.position.z - eye.z), GONE, WHOLE));
  }
}
