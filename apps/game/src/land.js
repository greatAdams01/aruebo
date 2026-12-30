import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { createBoards, isByBoard, placeBoards } from './billboards.js';
import { BOATS } from './boats.js';
import { DETAIL } from './detail.js';
import { NOT_REFLECTED, ONLY_REFLECTED } from './layers.js';
import { FONT } from './map-style.js';
import { createBuoy } from './models.js';
import { HAZE, HAZE_GLSL } from './sky.js';
import { stick } from './shapes.js';
import { createMooredSpeedboat, mooringLines } from './speedboat.js';
import { HOUSE, JETTY, LANDING, hasSign, random, signSpot } from './towns.js';

const SIZE = 640, SEGMENTS = DETAIL.landCells;
const CELL = SIZE / SEGMENTS;
export const VIEW = HAZE.far + 10;    // metres, where the haze has closed in

/** The map as a texture for the land and water shaders: red is bank distance, green mangrove, blue tidal mud. */
export function createMapUniforms(world) {
  const { grid, width, height, pixels } = world;
  const rgba = new Uint8Array(width * height * 4).fill(255);
  for (let i = 0; i < width * height; i++) for (let c = 0; c < 3; c++) rgba[i * 4 + c] = pixels[i * 3 + c];
  const texture = new THREE.DataTexture(rgba, width, height);
  texture.minFilter = texture.magFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return {
    map: { value: texture },
    mapArea: { value: new THREE.Vector4(grid.x, grid.z, 1 / (width * grid.cell), 1 / (height * grid.cell)) },
    shoreRange: { value: grid.shoreRange },
  };
}

export const MAP_GLSL = `
  uniform sampler2D map;
  uniform vec4 mapArea;
  uniform float shoreRange;
  vec4 mapAt(vec2 xz) { return texture2D(map, (xz - mapArea.xy) * mapArea.zw); }
  float shoreAt(vec2 xz) { return (mapAt(xz).r * 255.0 - 128.0) / 127.0 * shoreRange; }`;

// Bank profile: a short step out of the water, then a slow rise. groundHeight() is the same curve for trees and signs.
const LAND_GLSL = `
  float groundHeight(float shore) {
    if (shore > 0.0) return -min(shore * 0.35, 3.0);
    return 0.5 * clamp(-shore / 1.8, 0.0, 1.0) + 0.9 * smoothstep(2.0, 18.0, -shore);
  }`;
export const groundHeight = shore => (shore > 0 ? -Math.min(shore * 0.35, 3)
  : 0.5 * Math.min(1, -shore / 1.8) + 0.9 * THREE.MathUtils.smoothstep(-shore, 2, 18));

function createGround(mapUniforms) {
  const material = new THREE.ShaderMaterial({
    uniforms: { ...mapUniforms },
    vertexShader: `
      ${MAP_GLSL}
      ${LAND_GLSL}
      varying vec3 vWorld;
      void main() {
        vec4 world = modelMatrix * vec4(position, 1.0);
        world.y = groundHeight(shoreAt(world.xz));
        vWorld = world.xyz;
        gl_Position = projectionMatrix * viewMatrix * world;
      }`,
    fragmentShader: `
      ${MAP_GLSL}
      ${HAZE_GLSL}
      varying vec3 vWorld;
      float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float noise(vec2 p) {
        vec2 cell = floor(p), f = smoothstep(0.0, 1.0, fract(p));
        return mix(mix(hash(cell), hash(cell + vec2(1, 0)), f.x), mix(hash(cell + vec2(0, 1)), hash(cell + 1.0), f.x), f.y);
      }
      void main() {
        vec4 cover = mapAt(vWorld.xz);
        float inland = -shoreAt(vWorld.xz);
        float patches = noise(vWorld.xz * 0.12) * 0.65 + noise(vWorld.xz * 0.9) * 0.35;
        vec3 mud = mix(vec3(0.20, 0.135, 0.085), vec3(0.32, 0.23, 0.15), patches);
        vec3 ground = mix(vec3(0.30, 0.27, 0.11), vec3(0.20, 0.27, 0.09), patches);
        vec3 forest = mix(vec3(0.035, 0.10, 0.045), vec3(0.075, 0.17, 0.06), patches);
        vec3 color = mix(mix(ground, forest, cover.g), mud, cover.b);
        color = mix(mud, color, smoothstep(1.2, 5.0, inland + patches * 2.0));
        color *= 0.55 + 0.45 * smoothstep(-0.2, 0.5, vWorld.y);
        color *= vec3(1.12, 0.88, 0.62);
        gl_FragColor = vec4(haze(color, vWorld - cameraPosition), 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(SIZE, SIZE, SEGMENTS, SEGMENTS).rotateX(-Math.PI / 2), material);
  mesh.frustumCulled = false;
  return mesh;
}

// ---------------------------------------------------------------- trees
function tinted(geometry, hex, x = 0, y = 0, z = 0) {
  const flat = (geometry.index ? geometry.toNonIndexed() : geometry).translate(x, y, z);
  flat.deleteAttribute('uv');
  const color = new THREE.Color(hex), count = flat.attributes.position.count;
  flat.setAttribute('color', new THREE.BufferAttribute(Float32Array.from({ length: count * 3 }, (_, i) => color.toArray()[i % 3]), 3));
  return flat;
}

const FOLIAGE = [0x2c4a22, 0x48702e, 0x76923c].map(hex => new THREE.Color(hex)); // in the shade, in between, in the light
const BARK = 0x5c4d3e;

/** An uneven clump of leaves, darker below than on top. `floor` and `top` are the heights of the whole plant's foliage. */
function clump([radius, x, y, z], floor, top, detail) {
  const leaves = tinted(new THREE.IcosahedronGeometry(radius, detail).scale(1, 0.74, 1), 0, x, y, z), { position, color } = leaves.attributes;
  const corner = new THREE.Vector3(), middle = new THREE.Vector3(x, y, z), shade = new THREE.Color();
  for (let i = 0; i < position.count; i++) {
    corner.fromBufferAttribute(position, i);
    const bulge = 0.84 + 0.34 * random(Math.round(corner.x * 50), Math.round(corner.z * 50), Math.round(corner.y * 50));
    corner.sub(middle).multiplyScalar(bulge).add(middle);
    position.setXYZ(i, ...corner);
  }
  for (let i = 0; i < position.count; i += 3) {
    const height = (position.getY(i) + position.getY(i + 1) + position.getY(i + 2)) / 3;
    const light = THREE.MathUtils.clamp((height - floor) / (top - floor) + (random(i, radius, x) - 0.5) * 0.35, 0, 1) * 2;
    shade.lerpColors(FOLIAGE[light < 1 ? 0 : 1], FOLIAGE[light < 1 ? 1 : 2], light % 1);
    for (let c = 0; c < 3; c++) color.setXYZ(i + c, ...shade);
  }
  return leaves;
}

const CROWN = [[1.75, 0.1, 5, 0], [1.45, 1.75, 4.2, 0.5], [1.4, -1.5, 4.4, -0.9], [1.3, -0.7, 3.8, 1.6], [1.3, 0.7, 3.9, -1.75], [1.15, 0.4, 6.1, 0.4],
  [0.95, 1.5, 5.3, -0.9], [1, -1.2, 5.5, 0.7], [0.85, 1.4, 3.3, 1.7], [0.85, -2.2, 3.4, 0.4], [0.8, 0.9, 5.4, 1.4]];

/** Mangrove on arching prop roots. Far away it does without the bends in the roots and the smaller facets. */
function mangroveGeometry(isFar = false) {
  const roots = Array.from({ length: isFar ? 4 : 8 }, (_, i) => {
    const count = isFar ? 4 : 8, angle = (i + random(i, 1, 3) * 0.6) / count * 2 * Math.PI, reach = 1.2 + random(i, 2, 3) * 0.7, top = 1.3 + random(i, 3, 3) * 0.9;
    const at = (out, y) => [Math.cos(angle) * out, y, Math.sin(angle) * out];
    return isFar ? [stick(at(0.05, top), at(reach, -0.3), 0.09, 0.07, BARK, 4)]
      : [stick(at(0.05, top), at(reach * 0.72, top * 0.62), 0.08, 0.065, BARK, 4), stick(at(reach * 0.72, top * 0.62), at(reach, -0.3), 0.065, 0.05, BARK, 4)];
  }).flat();
  return mergeGeometries([...roots, stick([0, 1, 0], [0, 4.6, 0], 0.17, 0.12, BARK, 4),
    ...CROWN.map((leaves, i) => clump(leaves, 2.6, 7.2, isFar && i > 1 ? 0 : 1)).slice(0, isFar ? 8 : CROWN.length)]);
}

/** What is left to see of a mangrove from far away on a phone: a crown of a few facets, dark down to the ground. */
const mangroveOutline = () => mergeGeometries([[2.1, 0.1, 5, 0], [1.7, 1.5, 4, 0.6], [1.7, -1.4, 4.1, -0.5], [1.3, 0, 2, 0]]
  .map(leaves => clump(leaves, 2.6, 7.2, 0)));

/** Young mangrove with leaves down to the mud. */
const SAPLING = [[0.64, 0, 1, 0], [0.55, 0.5, 0.4, 0.25], [0.55, -0.45, 0.45, 0.25], [0.5, 0.05, 0.3, -0.55], [0.4, 0.45, 0.8, -0.3], [0.36, -0.4, 0.95, -0.25]];
const saplingGeometry = (isFar = false) => mergeGeometries([
  ...(isFar ? [] : [0, 1, 2].map(i => stick([0, 0.8, 0], [Math.cos(i * 2.1) * 0.5, -0.3, Math.sin(i * 2.1) * 0.5], 0.04, 0.03, BARK, 4))),
  ...SAPLING.map(leaves => clump(leaves, 0, 1.8, isFar ? 0 : 1))]);

const saplingOutline = () => mergeGeometries([[0.8, 0.2, 0.75, 0.1], [0.65, -0.35, 0.5, -0.2]].map(leaves => clump(leaves, 0, 1.8, 0)));

function palmGeometry() {
  const fronds = Array.from({ length: 8 }, (_, i) => tinted(
    new THREE.ConeGeometry(0.42, 3.4, 4).scale(1, 1, 0.18).rotateZ(-1.95 - (i % 2) * 0.3).translate(1.5, -0.35 - (i % 2) * 0.35, 0)
      .rotateY(i * Math.PI / 4), i % 2 ? 0x5a8f3a : 0x477a34, 0, 8.2));
  return mergeGeometries([tinted(new THREE.CylinderGeometry(0.13, 0.24, 8.4, 6), 0x80664a, 0, 4.1), ...fronds]);
}

/** Trees and houses shrink away as they come near the camera, so they never hide the boat. Nothing shows beyond the haze. */
function sceneryMaterial(gone, whole) {
  const material = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
  material.onBeforeCompile = shader => {
    shader.vertexShader = shader.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      float range = distance((modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xz, cameraPosition.xz);
      transformed *= smoothstep(${gone.toFixed(1)}, ${whole.toFixed(1)}, range) * step(range, ${VIEW}.0);`);
  };
  material.customProgramCacheKey = () => `scenery ${gone} ${whole}`; // or three.js would use the first distances for all
  return material;
}

const TREE_SPACING = 7;       // metres
const MANGROVE_SPACING = 3.5;
const GROVE = 56;             // metres across, planted and drawn together

/** The trees of one grove by kind, as { x, z, inland, size, turn, shade }. The same for every player. */
export function plantGrove(world, isBuilt, column, row) {
  const trees = { mangrove: [], sapling: [], palm: [] };
  const scatter = (spacing, choose) => {
    const across = GROVE / spacing;
    for (let a = column * across; a < (column + 1) * across; a++) {
      for (let b = row * across; b < (row + 1) * across; b++) {
        const x = (a + random(a, b, 1) * 0.9) * spacing, z = (b + random(a, b, 2) * 0.9) * spacing, inland = -world.shore(x, z);
        const kind = inland > 1.6 && choose(inland, world.sample(1, x, z) > 128, random(a, b, 3));
        if (!kind || world.sample(2, x, z) > 100 || isBuilt(x, z)) continue;
        trees[kind].push({ x, z, inland, size: 0.75 + random(a, b, 4) * 0.55, turn: random(a, b, 5) * 6.28, shade: random(a, b, 6) });
      }
    }
  };
  scatter(TREE_SPACING, (inland, isMangrove, chance) => inland >= 3 && !isMangrove && chance < 0.1 && 'palm');
  // Thickest along the water, where the boat sees them. Behind the first rows only the crowns show.
  scatter(MANGROVE_SPACING, (inland, isMangrove, chance) => {
    if (!isMangrove) return null;
    if (inland >= 3 && chance < (inland < 14 ? 0.55 : 0.2)) return 'mangrove';
    return inland < 7 && chance < 0.95 && 'sapling';
  });
  return trees;
}

/** Every kind of tree with all its detail, with less, and with the least. */
export function treeGeometries() {
  const palm = palmGeometry();
  return {
    mangrove: [mangroveGeometry(), mangroveGeometry(true), mangroveOutline()],
    sapling: [saplingGeometry(), saplingGeometry(true), saplingOutline()],
    palm: [palm, palm, palm],
  };
}

/** Trees around the boat, planted a grove at a time as the haze opens, so no single frame has much to do. */
function createTrees(world, isBuilt) {
  const tall = sceneryMaterial(6, 13), low = sceneryMaterial(3, 6), geometries = treeGeometries();
  const group = new THREE.Group(), groves = new Map(), reach = Math.ceil(VIEW / GROVE);
  const position = new THREE.Vector3(), turn = new THREE.Quaternion(), size = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
  const matrix = new THREE.Matrix4(), tint = new THREE.Color();

  /** Each kind twice: with all detail for close by, and with less for far away and for the reflection. */
  function plant(column, row) {
    const sphere = new THREE.Sphere(new THREE.Vector3((column + 0.5) * GROVE, 5, (row + 0.5) * GROVE), GROVE * 0.71 + 12);
    return Object.entries(plantGrove(world, isBuilt, column, row)).filter(([, trees]) => trees.length).map(([kind, trees]) => {
      const [near, far] = [DETAIL.trees.near, DETAIL.trees.far].map(shape => geometries[kind][shape]).map(geometry => new THREE.InstancedMesh(geometry, kind === 'sapling' ? low : tall, trees.length));
      trees.forEach((tree, i) => {
        near.setMatrixAt(i, matrix.compose(position.set(tree.x, groundHeight(-tree.inland), tree.z), turn.setFromAxisAngle(up, tree.turn), size.setScalar(tree.size)));
        near.setColorAt(i, tint.setRGB(0.82 + tree.shade * 0.4, 0.86 + tree.shade * 0.24, 0.9));
      });
      far.instanceMatrix = near.instanceMatrix;
      far.instanceColor = near.instanceColor;
      near.boundingSphere = far.boundingSphere = sphere;
      return { near, far };
    });
  }

  function update(x, z) {
    const range = ({ column, row }) => Math.hypot(Math.max(0, Math.abs((column + 0.5) * GROVE - x) - GROVE / 2),
      Math.max(0, Math.abs((row + 0.5) * GROVE - z) - GROVE / 2));
    for (const [key, grove] of groves) {
      const away = range(grove);
      for (const { near, far } of grove.kinds) {
        near.visible = away < DETAIL.trees.range;
        far.layers.set(near.visible ? ONLY_REFLECTED : away < DETAIL.mirror.trees ? 0 : NOT_REFLECTED);
      }
      if (away < VIEW + GROVE) continue;
      for (const mesh of grove.kinds.flatMap(kind => [kind.near, kind.far])) {
        group.remove(mesh);
        mesh.dispose();
      }
      groves.delete(key);
    }
    const middle = { column: Math.floor(x / GROVE), row: Math.floor(z / GROVE) };
    for (let column = middle.column - reach; column <= middle.column + reach; column++) {
      for (let row = middle.row - reach; row <= middle.row + reach; row++) {
        const key = `${column},${row}`;
        if (groves.has(key) || range({ column, row }) >= VIEW) continue;
        const kinds = plant(column, row);
        for (const { near, far } of kinds) {
          near.layers.set(NOT_REFLECTED);
          near.visible = false;
          group.add(near, far);
        }
        groves.set(key, { column, row, kinds });
      }
    }
  }
  return { group, update };
}

// ---------------------------------------------------------------- houses and jetties
const box = (hex, [width, height, depth], x, y, z) => tinted(new THREE.BoxGeometry(width, height, depth), hex, x, y, z);

/** Stilt house facing +z, with its floor 0.9 m above the ground. */
function houseGeometry(walls, roof, trim) {
  const width = 5.6, depth = 4.2, floor = 0.9, height = 2.3, eaves = floor + height, rise = 1.3;
  const gable = new THREE.Shape([[-HOUSE.depth / 2, 0], [HOUSE.depth / 2, 0], [0, rise]].map(([x, y]) => new THREE.Vector2(x, y)));
  const stilts = [-1, 0, 1].flatMap(x => [-1, 1].map(z => box(0x5b4632, [0.2, 1.9, 0.2], x * 2.5, -0.05, z * 1.8)));
  const front = depth / 2 + 0.03;
  return mergeGeometries([...stilts,
    box(0x7a5c40, [width + 0.4, 0.16, HOUSE.depth - 0.3], 0, floor - 0.08, 0.15),
    box(walls, [width, height, depth], 0, floor + height / 2, 0),
    box(trim, [0.95, 1.8, 0.06], 0, floor + 0.9, front),
    ...[-1.75, 1.75].map(x => box(trim, [1, 0.85, 0.06], x, floor + 1.35, front)),
    ...[-1, 1].map(x => box(0x5b4632, [0.12, height, 0.12], x * 2.7, floor + height / 2, 2.75)),
    tinted(new THREE.ExtrudeGeometry(gable, { depth: HOUSE.width, bevelEnabled: false }).translate(0, 0, -HOUSE.width / 2).rotateY(Math.PI / 2),
      roof, 0, eaves, 0),
  ]);
}

/** Wooden landing with its front edge at the origin, facing +z, and a walkway back to the bank unless it stands out on the water. */
function jettyGeometry(hasWalkway = true) {
  const deck = 0.95, landing = LANDING, plank = 0.6, walkway = hasWalkway ? JETTY.length - landing : 0;
  const planks = Array.from({ length: landing / plank }, (_, i) =>
    box(i % 2 ? 0x8a6a48 : 0x99784f, [JETTY.width, 0.12, plank], 0, deck, -(i + 0.5) * plank));
  const walk = Array.from({ length: walkway / plank }, (_, i) =>
    box(i % 2 ? 0x99784f : 0x8a6a48, [1.7, 0.12, plank], 0, deck, -landing - (i + 0.5) * plank));
  const post = (x, z, top) => tinted(new THREE.CylinderGeometry(0.12, 0.12, top + 0.8, 6), 0x4d3a29, x, (top - 0.8) / 2, z);
  const posts = [-1, 1].flatMap(x => [post(x * (JETTY.width / 2 - 0.14), -0.14, 1.65), post(x * (JETTY.width / 2 - 0.14), -landing + 0.14, deck),
    ...(hasWalkway ? [post(x * 0.7, -landing - walkway / 2, deck), post(x * 0.7, -JETTY.length + 0.2, deck)] : [])]);
  return mergeGeometries([...planks, ...walk, ...posts]);
}

function createTowns({ houses, jetties, landings }, world) {
  const group = new THREE.Group(), matrix = new THREE.Matrix4();
  const add = (geometry, material, items, heightOf) => {
    const mesh = new THREE.InstancedMesh(geometry, material, items.length);
    items.forEach((item, i) => mesh.setMatrixAt(i, matrix.makeRotationY(item.heading).setPosition(item.x, heightOf(item), item.z)));
    mesh.frustumCulled = false;
    group.add(mesh);
  };
  const houseMaterial = sceneryMaterial(5, 9);
  [[0xe3cfa0, 0x8f4a32, 0x4a6b6e], [0x7fa8a3, 0x8d8f8c, 0xf2ebdd], [0xc98a63, 0x6e6259, 0x3b4a4f]].forEach((colors, kind, kinds) =>
    add(houseGeometry(...colors), houseMaterial, houses.filter((_, i) => i % kinds.length === kind), h => groundHeight(world.shore(h.x, h.z))));
  const timber = sceneryMaterial(0, 0.1);
  add(jettyGeometry(), timber, jetties, () => 0);
  add(jettyGeometry(false), timber, landings, () => 0);
  return group;
}

// ---------------------------------------------------------------- place names and the map edge
function createSign(name) {
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  const font = `700 56px ${FONT}`;
  ctx.font = font;
  canvas.width = Math.ceil(ctx.measureText(name).width) + 64;
  canvas.height = 96;
  ctx.fillStyle = '#f2ebdd';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = '#ffc907';
  ctx.fillRect(0, 84, canvas.width, 12);
  ctx.fillStyle = '#181d22';
  ctx.font = font;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(name, canvas.width / 2, 44);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const board = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture }));
  board.scale.set(canvas.width / canvas.height * 2.1, 2.1, 1);
  board.position.y = 4.6;
  const post = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 4.4, 8), new THREE.MeshLambertMaterial({ color: 0x5b4632 }));
  post.position.y = 1.6;
  return new THREE.Group().add(post, board);
}

function createSigns(world) {
  return world.places.filter(place => hasSign(world, place)).map(place => {
    const sign = createSign(place.name), { x, z } = signSpot(world, place);
    sign.position.set(x, groundHeight(world.shore(x, z)), z);
    return sign;
  });
}

const EDGE_BUOY_SPACING = 14;

function createEdgeBuoys(world) {
  const { left, right, top, bottom } = world.bounds, buoys = [];
  const add = (x, z) => {
    if (world.shore(x, z) < 2) return;
    const buoy = createBuoy();
    buoy.position.set(x, 0, z);
    buoys.push(buoy);
  };
  for (let x = left; x <= right; x += EDGE_BUOY_SPACING) for (const z of [top, bottom]) add(x, z);
  for (let z = top; z <= bottom; z += EDGE_BUOY_SPACING) for (const x of [left, right]) add(x, z);
  return buoys;
}

/** The boats that nobody drives, wherever they lie. The ones that have not left their dock are tied to it. */
function createMoored(fleet, sky) {
  const group = new THREE.Group(), models = {}, shown = [], rope = new THREE.MeshLambertMaterial({ vertexColors: true });
  for (const kind in BOATS) models[kind] = createMooredSpeedboat(BOATS[kind].topside, BOATS[kind].stripe, sky);

  function show(boat) {
    const model = models[boat.kind].clone();
    if (boat.dock) model.add(new THREE.Mesh(mooringLines(boat.dock), rope));
    model.rotation.order = 'YXZ';
    model.position.set(boat.x, 0, boat.z);
    model.rotation.y = -boat.heading;
    group.add(model);
    return { boat, model };
  }

  function update(x, z, t, waves) {
    fleet.boats.forEach((boat, i) => {
      if (shown[i]?.boat !== boat) {
        if (shown[i]) group.remove(shown[i].model);
        shown[i] = show(boat);
      }
      const { model } = shown[i];
      model.visible = Math.hypot(boat.x - x, boat.z - z) < VIEW;
      if (!model.visible) return;
      const ride = waves.ride(boat, t);
      model.position.y = ride.height + 0.06;
      model.rotation.x = ride.pitch;
      model.rotation.z = ride.roll;
    });
  }
  return { group, update };
}

/** Banks, trees, town houses and jetties, the boats of the fleet, place signs, billboards and the buoys that mark the edge of the map, drawn around the boat. */
export function createLand(world, { towns, fleet, mapUniforms, sky }) {
  const group = new THREE.Group();
  const isBuilt = (x, z) => towns.isBuilt(x, z) || isByBoard(x, z);
  const ground = createGround(mapUniforms), trees = createTrees(world, isBuilt);
  const signs = createSigns(world), buoys = createEdgeBuoys(world), moored = createMoored(fleet, sky);
  const boards = createBoards((x, z) => groundHeight(world.shore(x, z)));
  group.add(ground, trees.group, createTowns(towns, world), ...signs, ...buoys, moored.group, ...boards);
  return {
    group,
    isBuilt,
    update(x, z, t, waves, eye) {
      placeBoards(boards, x, z, eye, VIEW);
      ground.position.set(Math.round(x / CELL) * CELL, 0, Math.round(z / CELL) * CELL);
      trees.update(x, z);
      for (const item of [...signs, ...buoys]) item.visible = Math.hypot(item.position.x - x, item.position.z - z) < VIEW;
      for (const buoy of buoys) if (buoy.visible) buoy.position.y = waves.heightAt(buoy.position.x, buoy.position.z, t);
      moored.update(x, z, t, waves);
    },
  };
}
