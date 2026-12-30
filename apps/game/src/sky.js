import * as THREE from 'three';
import { DETAIL } from './detail.js';

/** Towards the sun: west-south-west and 16° up, late on a December afternoon in Port Harcourt. */
export const SUN = new THREE.Vector3(-0.832, 0.276, 0.481).normalize();
export const HAZE = { near: 90, far: 300 }; // metres

const vec3 = values => `vec3(${values.map(v => v.toFixed(4)).join(', ')})`;

/** The clear sky by direction, and the haze that distant things fade into: the sky at the horizon behind them. */
export const HAZE_GLSL = `
  const vec3 SUN = ${vec3(SUN.toArray())};
  vec3 clearSky(vec3 d) {
    float up = max(d.y, 0.0), toSun = max(dot(d, SUN), 0.0), side = 0.5 + 0.5 * dot(normalize(d.xz + 1e-5), normalize(SUN.xz));
    vec3 horizon = mix(vec3(0.66, 0.53, 0.37), vec3(1.10, 0.64, 0.26), side * side);
    vec3 color = mix(horizon, mix(vec3(0.36, 0.42, 0.46), vec3(0.62, 0.50, 0.34), side), smoothstep(0.01, 0.22, up));
    color = mix(color, vec3(0.10, 0.23, 0.38), smoothstep(0.06, 0.60, up));
    return color + vec3(1.0, 0.62, 0.26) * (0.35 * pow(toSun, 6.0) + 0.7 * pow(toSun, 60.0));
  }
  vec3 hazeBehind(vec3 ray) { return clearSky(normalize(vec3(ray.x, 0.0, ray.z))); }
  vec3 haze(vec3 color, vec3 ray) { return mix(color, hazeBehind(ray), smoothstep(${HAZE.near}.0, ${HAZE.far}.0, length(ray))); }`;

// Built-in materials fade into one flat colour, after tone mapping. Here they use the haze above, before it, like the water and the land.
Object.assign(THREE.ShaderChunk, {
  fog_pars_vertex: '#ifdef USE_FOG\n varying vec3 vHazeRay;\n#endif',
  fog_vertex: '#ifdef USE_FOG\n vHazeRay = (vec4(mvPosition.xyz, 0.0) * viewMatrix).xyz;\n#endif',
  fog_pars_fragment: `#ifdef USE_FOG\n varying vec3 vHazeRay;\n ${HAZE_GLSL}\n#endif`,
  tonemapping_fragment: `#ifdef USE_FOG\n gl_FragColor.rgb = haze(gl_FragColor.rgb, vHazeRay);\n#endif\n${THREE.ShaderChunk.tonemapping_fragment}`,
  fog_fragment: '',
});

const vertexShader = `
  varying vec3 vDirection;
  void main() {
    vDirection = position;
    gl_Position = projectionMatrix * viewMatrix * vec4(position + cameraPosition, 1.0);
  }`;

const cloudShader = `
  ${HAZE_GLSL}
  varying vec3 vDirection;
  float hash(vec2 p) { p = fract(p * vec2(0.1031, 0.1130)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x * 7.0 + p.y); }
  float noise(vec2 p) {
    vec2 cell = floor(p), f = fract(p);
    f = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
    return mix(mix(hash(cell), hash(cell + vec2(1, 0)), f.x), mix(hash(cell + vec2(0, 1)), hash(cell + 1.0), f.x), f.y);
  }
  float layers(vec2 p) {
    float sum = 0.0, size = 0.5;
    for (int i = 0; i < 7; i++) {
      sum += size * noise(p);
      p = mat2(1.6, 1.2, -1.2, 1.6) * p + 17.3;
      size *= 0.5;
    }
    return sum;
  }
  float heap(vec2 p) { return smoothstep(0.50, 0.68, layers(p) + 0.16 * (noise(p * 0.35 + 4.0) - 0.5)); }
  void main() {
    vec3 d = normalize(vDirection), color = clearSky(d);
    if (d.y > 0.0) {
      float toSun = max(dot(d, SUN), 0.0);
      vec2 high = d.xz / (d.y + 0.25);
      float streaks = smoothstep(0.42, 0.85, layers(vec2(dot(high, vec2(0.8, 0.6)) * 0.9, dot(high, vec2(-0.6, 0.8)) * 3.2) + 40.0));
      color = mix(color, vec3(1.0, 0.74, 0.50) * (0.95 + 0.5 * pow(toSun, 4.0)), 0.5 * streaks * smoothstep(0.05, 0.3, d.y));

      vec2 low = d.xz / (d.y + 0.13) * 1.1 + 8.0, towardsSun = normalize(SUN.xz) * 0.07;
      float cover = heap(low), shade = 0.0;
      for (int i = 1; i <= 4; i++) shade += 0.25 * heap(low + towardsSun * float(i));
      vec3 lit = vec3(1.30, 0.80, 0.44) * (1.0 + 0.8 * pow(toSun, 8.0)), dark = vec3(0.34, 0.27, 0.27);
      color = mix(color, mix(lit, dark, shade * (0.55 + 0.45 * cover)), 0.88 * cover * smoothstep(0.02, 0.11, d.y));
    }
    gl_FragColor = vec4(color, 1.0);
  }`;

/** The sky with its clouds, painted once. The dome shows it and the water reflects it. */
export function createSky(renderer) {
  const dome = new THREE.Mesh(new THREE.SphereGeometry(10, 32, 24), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, depthTest: false, vertexShader, fragmentShader: cloudShader,
  }));
  dome.frustumCulled = false;
  dome.renderOrder = -1;
  const painting = new THREE.WebGLCubeRenderTarget(DETAIL.skyPixels, {
    type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter,
  });
  new THREE.CubeCamera(0.1, 100, painting).update(renderer, new THREE.Scene().add(dome));
  dome.material.dispose();
  dome.material = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: { sky: { value: painting.texture } },
    vertexShader,
    fragmentShader: `
      uniform samplerCube sky;
      varying vec3 vDirection;
      void main() {
        vec3 d = normalize(vDirection);
        float disc = smoothstep(0.99955, 0.99975, dot(d, ${vec3(SUN.toArray())}));
        gl_FragColor = vec4(textureCube(sky, vec3(d.x, max(d.y, 0.0), d.z)).rgb + disc * vec3(6.0, 4.2, 2.2), 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  return { dome, texture: painting.texture };
}
