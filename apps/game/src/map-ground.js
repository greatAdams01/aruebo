import * as THREE from 'three';
import { MAP_GLSL } from './land.js';
import { BANK, DEEP, LAND, MANGROVE, SHALLOW } from './map-style.js';

const FADE_OUT = '330.0'; // metres

const color = bytes => `vec3(${bytes.map(byte => (byte / 255).toFixed(4))})`;

/**
 * Land and water of the full map, drawn by the graphics chip so that every zoom is sharp and costs the same. The same picture as
 * paintGround() in map-style.js paints for the mini-map.
 */
export function createMapGround({ bounds, grid }, mapUniforms) {
  const uniforms = {
    ...mapUniforms,
    corner: { value: new THREE.Vector2() },  // of the screen, in the world
    metres: { value: 1 },                    // across a pixel of the picture
    pixels: { value: 1 },                    // from top to bottom
    bankWidth: { value: 1 },
  };
  const material = new THREE.ShaderMaterial({
    uniforms, depthTest: false, depthWrite: false,
    vertexShader: 'void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: `
      ${MAP_GLSL}
      uniform vec2 corner;
      uniform float metres, pixels, bankWidth;
      bool within(vec2 at, vec4 area) { return at.x > area.x && at.x < area.y && at.y > area.z && at.y < area.w; }
      void main() {
        vec2 at = corner + vec2(gl_FragCoord.x, pixels - gl_FragCoord.y) * metres;
        bool mapped = within(at, vec4(${[grid.x, grid.x + grid.width * grid.cell, grid.z, grid.z + grid.height * grid.cell].map(n => n.toFixed(1))}));
        float shore = mapped ? shoreAt(at) : -shoreRange, cover = mapped ? mapAt(at).g : 0.0;
        vec3 base = shore > 0.0 ? mix(${color(SHALLOW)}, ${color(DEEP)}, min(1.0, shore / 24.0)) : mix(${color(LAND)}, ${color(MANGROVE)}, cover);
        base = mix(base, ${color(BANK)}, exp(-pow(shore / bankWidth, 2.0)) * 0.75);
        // Where the boat cannot go it is darker, and fades out before the data ends.
        vec4 bounds = vec4(${[bounds.left, bounds.right, bounds.top, bounds.bottom].map(n => n.toFixed(1))});
        float beyond = max(max(bounds.x - at.x, at.x - bounds.y), max(bounds.z - at.y, at.y - bounds.w));
        gl_FragColor = vec4(mix(${color(LAND)}, base, beyond < 0.0 ? 1.0 : 0.4 * max(0.0, 1.0 - beyond / ${FADE_OUT})), 1.0);
      }`,
  });
  const screen = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material), scene = new THREE.Scene().add(screen), camera = new THREE.Camera();
  screen.frustumCulled = false;
  return {
    /** Call once ahead of time, so that the map opens without a pause. */
    prepare: renderer => renderer.compile(scene, camera),
    draw(renderer, view) {
      const { x, z } = view.toWorld(0, 0), ratio = renderer.getPixelRatio();
      uniforms.corner.value.set(x, z);
      uniforms.metres.value = 1 / (view.scale * ratio);
      uniforms.pixels.value = renderer.domElement.height;
      uniforms.bankWidth.value = 1.1 / view.scale;
      renderer.render(scene, camera);
    },
  };
}
