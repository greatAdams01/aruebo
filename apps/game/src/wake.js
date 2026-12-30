import * as THREE from 'three';
import { DETAIL } from './detail.js';
import { MAP_GLSL } from './land.js';

// The wake lives in a patch of water around the boat, about 100 m across.
const { cells: CELLS, metres: CELL, longestStep: MAX_STEP_S } = DETAIL.wake;
const SPEED = 4.2;                   // m/s at which the wake spreads

/**
 * Ripples and foam from the boat, on a grid that moves with it. Every step the hull presses on the water and the propeller
 * churns up foam; the ripples then spread by the wave equation and come back from the banks.
 * Texture channels: height (m), its rate of change, foam.
 */
export function createWake(renderer, mapUniforms) {
  const target = () => new THREE.WebGLRenderTarget(CELLS, CELLS, { type: THREE.HalfFloatType, depthBuffer: false });
  let now = target(), next = target();
  const origin = new THREE.Vector2(), last = { x: 0, z: 0 };
  let isEmpty = true;

  const material = new THREE.ShaderMaterial({
    depthTest: false,
    depthWrite: false,
    uniforms: {
      ...mapUniforms,
      before: { value: null },
      scroll: { value: new THREE.Vector2() },
      origin: { value: origin },
      boat: { value: new THREE.Vector4() }, // x, z, sine and cosine of the heading
      speed: { value: 0 },
      step: { value: 0 },
    },
    vertexShader: 'void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: `
      ${MAP_GLSL}
      uniform sampler2D before;
      uniform vec2 scroll, origin;
      uniform vec4 boat;
      uniform float speed, step;
      vec3 at(ivec2 cell) {
        return any(lessThan(cell, ivec2(0))) || any(greaterThanEqual(cell, ivec2(${CELLS}))) ? vec3(0.0) : texelFetch(before, cell, 0).xyz;
      }
      float blob(vec2 p, vec2 size) { p /= size; return exp(-dot(p, p)); }
      void main() {
        ivec2 cell = ivec2(gl_FragCoord.xy) + ivec2(scroll);
        vec3 here = at(cell);
        vec3 near = at(cell + ivec2(1, 0)) + at(cell - ivec2(1, 0)) + at(cell + ivec2(0, 1)) + at(cell - ivec2(0, 1));
        vec3 corner = at(cell + ivec2(1, 1)) + at(cell - ivec2(1, 1)) + at(cell + ivec2(1, -1)) + at(cell + ivec2(-1, 1));
        vec3 bend = (4.0 * near + corner - 20.0 * here) / 6.0;

        vec2 xz = origin + gl_FragCoord.xy * ${CELL.toFixed(2)};
        vec2 off = xz - boat.xy, hull = vec2(off.x * boat.w + off.y * boat.z, off.x * boat.z - off.y * boat.w); // abeam, ahead
        float push = abs(speed) / 13.0, ahead = speed < 0.0 ? -hull.y : hull.y;

        float rate = here.y + bend.x * ${(SPEED * SPEED / CELL / CELL).toFixed(1)} * step;
        rate -= here.x * 22.0 * step;
        rate += step * 38.0 * push * (blob(vec2(hull.x, ahead - 1.6), vec2(0.8, 0.9)) - blob(vec2(hull.x, ahead + 0.9), vec2(0.8, 0.9)));
        rate *= exp(-0.55 * step);
        float height = (here.x + rate * step) * exp(-0.12 * step);

        float foam = (here.z + bend.z * ${(0.08 / CELL / CELL).toFixed(1)} * step) * exp(-0.42 * step);
        foam += step * push * push * (10.0 * blob(vec2(hull.x, ahead + 2.6), vec2(0.7, 0.8)) + 3.0 * blob(vec2(abs(hull.x) - 1.0, ahead - 0.2), vec2(0.3, 1.2)));
        foam += step * 4.0 * smoothstep(0.12, 0.32, abs(height)) * smoothstep(0.8, 2.5, abs(rate));

        vec2 edge = min(gl_FragCoord.xy, ${CELLS}.0 - gl_FragCoord.xy);
        float open = smoothstep(0.0, ${(8 / CELL).toFixed(1)}, min(edge.x, edge.y)) * smoothstep(-0.2, 0.6, shoreAt(xz));
        gl_FragColor = vec4(height * open, rate * open, min(foam, 1.0) * open, 1.0);
      }`,
  });
  const scene = new THREE.Scene().add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material)), camera = new THREE.Camera();
  scene.children[0].frustumCulled = false;
  const uniforms = {
    wake: { value: now.texture },
    wakeArea: { value: new THREE.Vector3(0, 0, 1 / (CELLS * CELL)) },
  };

  function clear() {
    for (const each of [now, next]) {
      renderer.setRenderTarget(each);
      renderer.clear();
    }
    renderer.setRenderTarget(null);
    isEmpty = true;
  }

  return {
    uniforms,
    clear,
    update({ x, z, heading, speed }, dt) {
      if (isEmpty) Object.assign(last, { x, z });
      const steps = Math.ceil(dt / MAX_STEP_S), { boat, scroll, before, step } = material.uniforms;
      step.value = dt / steps;
      material.uniforms.speed.value = speed;
      for (let i = 1; i <= steps; i++) {
        const px = last.x + (x - last.x) * i / steps, pz = last.z + (z - last.z) * i / steps;
        const left = (Math.round(px / CELL) - CELLS / 2) * CELL, top = (Math.round(pz / CELL) - CELLS / 2) * CELL;
        if (isEmpty) origin.set(left, top);
        scroll.value.set(Math.round((left - origin.x) / CELL), Math.round((top - origin.y) / CELL));
        origin.set(left, top);
        boat.value.set(px, pz, Math.sin(heading), Math.cos(heading));
        before.value = now.texture;
        renderer.setRenderTarget(next);
        renderer.render(scene, camera);
        [now, next] = [next, now];
        isEmpty = false;
      }
      renderer.setRenderTarget(null);
      Object.assign(last, { x, z });
      uniforms.wake.value = now.texture;
      uniforms.wakeArea.value.set(origin.x, origin.y, 1 / (CELLS * CELL));
    },
  };
}
