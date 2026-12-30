import * as THREE from 'three';

const material = (color, roughness = 0.7) => new THREE.MeshStandardMaterial({ color, roughness });

function part(parent, geometry, mat, x = 0, y = 0, z = 0) {
  const mesh = new THREE.Mesh(geometry, mat);
  mesh.position.set(x, y, z);
  mesh.castShadow = mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

export function createBuoy() {
  const buoy = new THREE.Group();
  part(buoy, new THREE.CylinderGeometry(0.62, 0.5, 0.55, 20), material(0x181d22), 0, 0.08);
  part(buoy, new THREE.CylinderGeometry(0.16, 0.48, 1.35, 20), material(0xffc907, 0.5), 0, 1.0);
  part(buoy, new THREE.SphereGeometry(0.2, 16, 12), material(0xf2ebdd), 0, 1.8);
  return buoy;
}

/** Ring on the water and a column of light above it, where the player is heading. */
export function createDestinationMarker() {
  const marker = new THREE.Group();
  marker.add(new THREE.Mesh(new THREE.TorusGeometry(7, 0.35, 10, 64).rotateX(Math.PI / 2), material(0xffc907, 0.5)));
  const light = new THREE.MeshBasicMaterial({ color: 0xffc907, transparent: true, opacity: 0.3, fog: false, side: THREE.DoubleSide, depthWrite: false });
  marker.add(new THREE.Mesh(new THREE.CylinderGeometry(1.6, 1.6, 40, 32, 1, true).translate(0, 20, 0), light));
  return marker;
}
