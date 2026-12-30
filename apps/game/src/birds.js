import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { DETAIL } from './detail.js';
import { groundHeight, VIEW } from './land.js';
import { NOT_REFLECTED } from './layers.js';
import { painted, stack, stick } from './shapes.js';
import { random } from './towns.js';

const WHITE = 0xf4efe4, BILL = 0xe3a233, LEGS = 0x2b2622;

// ---------------------------------------------------------------- where they are
const FLOCKS = 12, WRAP = VIEW + 25;     // metres from the boat, beyond the haze, at which a flock comes round again
const FLOCK_SPEED = 8;                   // m/s
const LOWEST = 15, HIGHEST = 27;         // metres above the water, clear of the trees and the houses
const ROOST = 0.9;                       // radians clockwise from north: the way they all go in the evening, more or less

const wrap = value => ((value + WRAP) % (2 * WRAP) + 2 * WRAP) % (2 * WRAP) - WRAP;

/** The flying birds around a boat at time t, as { x, y, z, heading }. Each flock is a loose V that crosses the sky. */
export function flockBirds(boat, t) {
  return Array.from({ length: FLOCKS }, (_, flock) => {
    const pick = salt => random(flock, 7, salt), heading = ROOST + (pick(1) - 0.5) * 0.9, sin = Math.sin(heading), cos = Math.cos(heading);
    const sway = Math.sin(t * 0.11 + flock * 2) * 9, gone = t * FLOCK_SPEED * (0.9 + pick(2) * 0.25);
    const x = boat.x + wrap(pick(3) * 2 * WRAP + sin * gone + cos * sway - boat.x);
    const z = boat.z + wrap(pick(4) * 2 * WRAP - cos * gone + sin * sway - boat.z);
    const y = LOWEST + 1.5 + pick(5) * (HIGHEST - LOWEST - 3);
    return Array.from({ length: 5 + Math.floor(pick(6) * 7) }, (_, i) => {
      const side = i % 2 ? 1 : -1, row = Math.ceil(i / 2), own = salt => random(flock, i, salt + 10) - 0.5;
      const behind = row * 1.9 + own(1) * 1.2 + Math.sin(t * 0.5 + i) * 0.3, abeam = side * row * 1.7 + own(2) * 1.2;
      return { x: x - sin * behind + cos * abeam, y: y + own(3) * 1.6 + Math.sin(t * 0.7 + i * 1.9) * 0.3, z: z + cos * behind + sin * abeam, heading };
    });
  }).flat();
}

const STRETCH = 45;                      // metres of map that have one group of standing birds at most
const GROUPS = 0.55;                     // share of the stretches with a bank that have one

/** Birds standing on the mud at the water's edge, as { x, z, heading }. The same for every player. */
export function planPerches(world, isBuilt) {
  const { left, right, top, bottom } = world.bounds, perches = [];
  for (let a = 0; a < (right - left) / STRETCH; a++) {
    for (let b = 0; b < (bottom - top) / STRETCH; b++) {
      if (random(a, b, 21) > GROUPS) continue;
      const middle = settle(world, left + (a + random(a, b, 22)) * STRETCH, top + (b + random(a, b, 23)) * STRETCH);
      if (!middle) continue;
      const { away } = middle, count = 1 + Math.floor(random(a, b, 24) ** 2 * 5);
      for (let i = 0; i < count; i++) {
        const along = (i - (count - 1) / 2) * 1.8 + random(a, b, 25 + i) * 0.8;
        const spot = settle(world, middle.x + away.z * along, middle.z - away.x * along);
        if (spot && !isBuilt(spot.x, spot.z)) perches.push({ x: spot.x, z: spot.z, heading: random(a, b, 35 + i) * 6.28 });
      }
    }
  }
  return perches;
}

const STANDS = 0.9;                      // metres inland from the waterline

function settle(world, x, z) {
  if (Math.abs(world.shore(x, z)) > world.grid.shoreRange - 2) return null;
  let away;
  for (let i = 0; i < 4; i++) {
    away = world.awayFromBank(x, z);
    if (!away) return null;
    const off = world.shore(x, z) + STANDS;
    x -= away.x * off;
    z -= away.z * off;
  }
  const { left, right, top, bottom } = world.bounds;
  return Math.abs(world.shore(x, z) + STANDS) < 0.3 && x > left && x < right && z > top && z < bottom ? { x, z, away } : null;
}

// ---------------------------------------------------------------- what they look like
/** Egret with its bill to -z and its feet at the origin. */
const standingGeometry = () => mergeGeometries([
  ...[-1, 1].map(side => stick([side * 0.05, 0, 0.02], [side * 0.045, 0.5, 0.04], 0.012, 0.016, LEGS)),
  painted(new THREE.SphereGeometry(1, 8, 6).scale(0.13, 0.16, 0.3).rotateX(0.55).translate(0, 0.6, 0.06), WHITE),
  painted(new THREE.ConeGeometry(0.08, 0.3, 6).rotateX(2.2).translate(0, 0.44, 0.3), WHITE),
  stick([0, 0.68, -0.13], [0, 0.86, -0.24], 0.06, 0.04, WHITE),
  stick([0, 0.86, -0.24], [0, 1.1, -0.15], 0.04, 0.032, WHITE),
  painted(new THREE.SphereGeometry(1, 8, 6).scale(0.045, 0.045, 0.08).translate(0, 1.12, -0.18), WHITE),
  painted(new THREE.ConeGeometry(0.018, 0.17, 5).rotateX(-Math.PI / 2 - 0.12).translate(0, 1.1, -0.33), BILL),
]);

/** The same egret in the air, heading for -z, with its neck drawn in and its legs behind. The material beats the wings. */
function flyingGeometry() {
  const wing = side => {
    const at = [[0.06, -0.16], [0.4, -0.24], [0.85, -0.06], [0.06, 0.16], [0.4, 0.13], [0.74, 0.12]].map(([x, z]) => [side * x, 0.05, z]);
    const corners = [0, 3, 1, 1, 3, 4, 1, 4, 2, 2, 4, 5].flatMap(i => at[i]);
    const geometry = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(corners, 3));
    geometry.computeVertexNormals();
    return painted(geometry, WHITE);
  };
  return mergeGeometries([wing(1), wing(-1),
    stack([[-0.36, 0.02, 0.02], [-0.2, 0.08, 0.08], [0.08, 0.11, 0.11], [0.26, 0.07, 0.09, -0.02], [0.34, 0.045, 0.06, -0.05], [0.44, 0.035, 0.04, -0.03]],
      WHITE, { corner: 2, sides: 8 }).rotateX(-Math.PI / 2),
    painted(new THREE.ConeGeometry(0.02, 0.17, 5).rotateX(-Math.PI / 2).translate(0, 0.03, -0.52), BILL),
    stick([0, -0.01, 0.3], [0, 0, 0.72], 0.018, 0.014, LEGS)]);
}

const time = { value: 0 };

const plumage = (emissive = 0x2a2620) => new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, side: THREE.DoubleSide, emissive });

/** Wings that beat, each bird with its own `beat` in radians. */
function beatingPlumage() {
  const material = plumage(0x6b6256);
  material.onBeforeCompile = shader => {
    shader.uniforms.time = time;
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nuniform float time;\nattribute float beat;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
      float reach = abs(position.x) - 0.12;
      if (reach > 0.0) {
        float phase = time * 15.0 + beat, angle = 0.12 + 0.62 * sin(phase), tip = max(reach - 0.28, 0.0);
        transformed.x = sign(position.x) * (0.12 + reach * cos(angle));
        transformed.y += reach * sin(angle) + tip * 0.7 * sin(phase - 1.1);
      }`);
  };
  return material;
}

// ---------------------------------------------------------------- taking off
const STARTLED = 20;                     // metres from the boat, and up to half as much again
const CLIMB = 17, CLIMB_S = 7;           // metres up, and the seconds that takes
const FLIGHT_SPEED = 10;                 // m/s

/** Where a startled bird is, seconds after take-off. */
export function flight({ x, z, flown }) {
  const { seconds, heading } = flown, way = FLIGHT_SPEED * (seconds - 1.2 * (1 - Math.exp(-seconds / 1.2)));
  return {
    x: x + Math.sin(heading) * way,
    y: 0.6 + CLIMB * THREE.MathUtils.smoothstep(seconds, 0, CLIMB_S),
    z: z - Math.cos(heading) * way,
    heading,
  };
}

const SIZE = 1.25, MOST = 400;           // drawn at once, of each kind

/** Egrets: flocks on their way to the roost, and others on the banks that fly up when the boat comes close. */
export function createBirds(world, isBuilt) {
  const group = new THREE.Group(), perches = planPerches(world, isBuilt);
  const beats = new THREE.InstancedBufferAttribute(new Float32Array(MOST), 1);
  const standing = new THREE.InstancedMesh(standingGeometry(), plumage(), MOST);
  const flying = new THREE.InstancedMesh(flyingGeometry().setAttribute('beat', beats), beatingPlumage(), MOST);
  standing.frustumCulled = flying.frustumCulled = false;
  if (!DETAIL.mirror.birds) for (const mesh of [standing, flying]) mesh.layers.set(NOT_REFLECTED);
  group.add(standing, flying);
  const matrix = new THREE.Matrix4(), scale = new THREE.Vector3(SIZE, SIZE, SIZE);
  const put = (mesh, { x, y, z, heading }, beat) => {
    if (mesh.count === MOST) return;
    if (mesh === flying) beats.setX(mesh.count, beat);
    mesh.setMatrixAt(mesh.count++, matrix.makeRotationY(-heading).scale(scale).setPosition(x, y, z));
  };

  function update(boat, t, dt) {
    const away = ({ x, z }) => Math.hypot(x - boat.x, z - boat.z);
    time.value = t;
    standing.count = flying.count = 0;
    flockBirds(boat, t).forEach((bird, i) => { if (away(bird) < VIEW) put(flying, bird, i * 1.7); });
    perches.forEach((bird, i) => {
      const range = away(bird);
      if (!bird.flown && range < STARTLED * (1 + 0.5 * random(i, 1, 40))) {
        // Out over the water and away from the boat.
        const open = world.awayFromBank(bird.x, bird.z);
        bird.flown = { seconds: 0, heading: Math.atan2((bird.x - boat.x) / range + open.x * 0.8, -(bird.z - boat.z) / range - open.z * 0.8) };
      }
      if (!bird.flown) {
        if (range < VIEW) put(standing, { ...bird, y: groundHeight(world.shore(bird.x, bird.z)) });
        return;
      }
      bird.flown.seconds += dt;
      const now = flight(bird);
      if (away(now) < VIEW) put(flying, now, i * 1.7);
      else if (range > VIEW) bird.flown = null;
    });
    standing.instanceMatrix.needsUpdate = flying.instanceMatrix.needsUpdate = beats.needsUpdate = true;
  }
  return { group, update };
}
