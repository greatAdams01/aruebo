import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/**
 * A skin through rows of points, smooth both ways. `colors` has one colour, or one for each band between two rows.
 * With `closed` the last point of a row joins the first.
 */
export function skin(rows, colors, { closed = false, mirrored = false } = {}) {
  const across = rows[0].length, cells = closed ? across : across - 1, side = mirrored ? -1 : 1, index = [];
  for (let i = 0; i + 1 < rows.length; i++) {
    for (let j = 0; j < cells; j++) {
      const a = i * across + j, b = i * across + (j + 1) % across, c = a + across, d = b + across;
      index.push(...(mirrored ? [a, c, b, b, c, d] : [a, b, c, b, d, c]));
    }
  }
  const smooth = new THREE.BufferGeometry();
  smooth.setAttribute('position', new THREE.Float32BufferAttribute(rows.flat().flatMap(([x, y, z]) => [x * side, y, z]), 3));
  smooth.setIndex(index);
  smooth.computeVertexNormals();
  return painted(smooth, colors, cells * 6);
}

/** A geometry of three.js in one colour, or in `colors` that each cover `run` corners, ready to merge with others. */
export function painted(geometry, colors, run = Infinity) {
  const flat = geometry.index ? geometry.toNonIndexed() : geometry, bands = [colors].flat().map(hex => new THREE.Color(hex).toArray());
  flat.deleteAttribute('uv');
  flat.setAttribute('color', new THREE.Float32BufferAttribute(
    Array.from({ length: flat.attributes.position.count }, (_, i) => bands[Math.min(bands.length - 1, Math.floor(i / run))]).flat(), 3));
  return flat;
}

/**
 * A closed body from soft rectangles stacked upwards: [height, half width, half depth, middle z = 0]. `corner` 2 is an
 * ellipse, higher is squarer.
 */
export function stack(sections, colors, { corner = 4, sides = 24 } = {}) {
  const soften = v => Math.sign(v) * Math.abs(v) ** (2 / corner);
  const ring = ([y, halfWidth, halfDepth, z = 0], size = 1) => Array.from({ length: sides }, (_, i) => {
    const angle = i / sides * 2 * Math.PI;
    return [soften(Math.cos(angle)) * halfWidth * size, y, z - soften(Math.sin(angle)) * halfDepth * size];
  });
  const bands = [colors].flat();
  return mergeGeometries([
    skin(sections.map(section => ring(section)), bands, { closed: true }),
    skin([ring(sections.at(-1)), ring(sections.at(-1), 0)], bands.at(-1), { closed: true }),
    skin([ring(sections[0], 0), ring(sections[0])], bands[0], { closed: true }),
  ]);
}

/** A round bar through points, for rails and frames. */
export function tube(points, radius, color, { closed = false, sides = 6 } = {}) {
  const curve = new THREE.CatmullRomCurve3(points.map(p => new THREE.Vector3(...p)), closed);
  return painted(new THREE.TubeGeometry(curve, points.length * 3, radius, sides, closed), color);
}

/** A limb with round ends between two points. */
export function limb(from, to, startRadius, endRadius, color) {
  const start = new THREE.Vector3(...from), along = new THREE.Vector3(...to).sub(start), length = along.length();
  const cap = (radius, y, first) => new THREE.SphereGeometry(radius, 12, 5, 0, 2 * Math.PI, first, Math.PI / 2).translate(0, y, 0);
  const parts = [cap(endRadius, length, 0), new THREE.CylinderGeometry(endRadius, startRadius, length, 12, 1, true).translate(0, length / 2, 0),
    cap(startRadius, 0, Math.PI / 2)].map(part => painted(part, color));
  return mergeGeometries(parts)
    .applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), along.normalize()))
    .translate(...from);
}

/** A straight open bar between two points, for thin things that are never seen from close by. */
export function stick(from, to, startRadius, endRadius, color, sides = 5) {
  const start = new THREE.Vector3(...from), along = new THREE.Vector3(...to).sub(start), length = along.length();
  return painted(new THREE.CylinderGeometry(endRadius, startRadius, length, sides, 1, true).translate(0, length / 2, 0), color)
    .applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), along.normalize()))
    .translate(...from);
}
