import * as THREE from 'three';
import { DETAIL } from './detail.js';
import { MAP_GLSL } from './land.js';
import { ONLY_REFLECTED } from './layers.js';
import { HAZE_GLSL } from './sky.js';
import { TRAIL_GLSL } from './trail.js';
import { WAVE_GLSL, WAVE_UNIFORM } from './waves.js';

const REACH = 320, SEGMENTS = DETAIL.waterCells; // metres each way from the boat, and cells across
const FINE = 0.2;                    // cell size at the boat as a share of an even grid; cells grow with the distance
const RIPPLE_CELLS = DETAIL.rippleCells;
const CELL = DETAIL.wake.metres;

/** Wind ripples too small for the mesh, as a tile that repeats without a seam: slope along x and z, then height. */
function createRipples() {
  const pixels = new Uint8Array(RIPPLE_CELLS ** 2 * 4).fill(255), sums = new Float32Array(RIPPLE_CELLS ** 2 * 3);
  const random = i => { const v = Math.sin(i * 127.1 + 11.7) * 43758.5453; return v - Math.floor(v); };
  for (let i = 0; i < 28; i++) {
    const waves = 3 + 19 * (i / 28) ** 1.4, angle = (random(i) - 0.5) * 2.6 - 0.5, phase = random(i + 50) * 6.28;
    const kx = Math.round(waves * Math.cos(angle)), kz = Math.round(waves * Math.sin(angle)), size = 1 / Math.hypot(kx, kz) ** 1.1;
    for (let at = 0; at < RIPPLE_CELLS ** 2; at++) {
      const turn = (kx * (at % RIPPLE_CELLS) + kz * Math.floor(at / RIPPLE_CELLS)) / RIPPLE_CELLS * 2 * Math.PI + phase;
      const slope = size * Math.cos(turn);
      sums[at * 3] += slope * kx;
      sums[at * 3 + 1] += slope * kz;
      sums[at * 3 + 2] += size * Math.sin(turn);
    }
  }
  const most = [0, 1, 2].map(c => sums.reduce((peak, v, i) => (i % 3 === c ? Math.max(peak, Math.abs(v)) : peak), 0));
  most[0] = most[1] = Math.max(most[0], most[1]);
  sums.forEach((v, i) => { pixels[Math.floor(i / 3) * 4 + i % 3] = Math.round(127.5 + 127.5 * v / most[i % 3]); });
  const texture = new THREE.DataTexture(pixels, RIPPLE_CELLS, RIPPLE_CELLS);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  return texture;
}

/** Square grid with small cells in the middle and large ones at the rim. */
function createSurface() {
  const geometry = new THREE.PlaneGeometry(2, 2, SEGMENTS, SEGMENTS).rotateX(-Math.PI / 2), { position } = geometry.attributes;
  const spread = u => REACH * u * (FINE + (1 - FINE) * u * u);
  for (let i = 0; i < position.count; i++) position.setXYZ(i, spread(position.getX(i)), 0, spread(position.getZ(i)));
  return geometry;
}

const WAKE_GLSL = `
  uniform sampler2D wake;
  uniform vec3 wakeArea;
  vec3 wakeAt(vec2 xz) {
    vec2 uv = (xz - wakeArea.xy) * wakeArea.z;
    return any(greaterThan(abs(uv - 0.5), vec2(0.5))) ? vec3(0.0) : textureLod(wake, uv, 0.0).xyz;
  }`;

const vertexShader = `
  ${MAP_GLSL}
  ${WAVE_GLSL}
  ${WAKE_GLSL}
  uniform mat4 mirrorMatrix;
  varying vec3 vWorld;
  varying vec4 vMirror;
  void main() {
    vec4 world = modelMatrix * vec4(position, 1.0);
    vMirror = mirrorMatrix * world;
    world.y = waveHeight(world.xz, shoreAt(world.xz)) + wakeAt(world.xz).x;
    world.y = max(world.y, 0.03 - clamp(shoreAt(world.xz) * 0.35, 0.0, 3.0)); // a trough never bares the creek bed
    vWorld = world.xyz;
    gl_Position = projectionMatrix * viewMatrix * world;
  }`;

const fragmentShader = `
  ${MAP_GLSL}
  ${WAVE_GLSL}
  ${WAKE_GLSL}
  ${HAZE_GLSL}
  ${TRAIL_GLSL}
  uniform sampler2D ripples, mirror;
  uniform samplerCube sky;
  uniform float mirrored;
  varying vec3 vWorld;
  varying vec4 vMirror;
  const vec3 YELLOW = vec3(1.0, 0.584, 0.002); // the game's yellow, linear
  void main() {
    vec2 xz = vWorld.xz;
    vec3 ray = vWorld - cameraPosition, view = -normalize(ray);
    float range = length(ray), shore = shoreAt(xz);
    vec2 across = dFdx(xz), along = dFdy(xz);
    float pixel = sqrt(max(dot(across, across), dot(along, along)));

    float roughness = 0.0012;
    vec2 slope = waveSlope(xz, shore, pixel, roughness);
    vec4 fine = texture2D(ripples, xz / 5.3 + time * vec2(-0.045, 0.06)), broad = texture2D(ripples, xz.yx / 14.0 + time * vec2(0.022, -0.026));
    vec4 patches = texture2D(ripples, xz / 97.0 + time * vec2(-0.002, 0.003));
    float gust = 0.55 + 0.9 * smoothstep(0.3, 0.75, patches.b);
    slope += gust * ((fine.xy - 0.5) * 0.34 + (broad.yx - 0.5) * 0.30);
    roughness += 0.004 * gust * smoothstep(0.02, 0.6, pixel);

    vec3 trail = wakeAt(xz);
    vec2 east = vec2(${CELL.toFixed(2)}, 0.0), south = east.yx;
    slope += vec2(wakeAt(xz + east).x - wakeAt(xz - east).x, wakeAt(xz + south).x - wakeAt(xz - south).x) / ${(2 * CELL).toFixed(2)};

    vec3 normal = normalize(vec3(-slope.x, 1.0, -slope.y));
    float facing = max(dot(normal, view), 0.03), blur = sqrt(roughness);
    float fresnel = 0.02 + 0.98 * pow(1.0 - facing, 5.0 * exp(-2.7 * blur)) / (1.0 + 22.7 * pow(blur, 1.5));

    vec3 bounce = reflect(-view, normal);
    bounce.y = abs(bounce.y) + 0.01;
    vec3 reflection = textureLod(sky, bounce, clamp(2.0 + blur * 16.0, 0.0, 6.0)).rgb;
    vec2 uv = vMirror.xy / vMirror.w + slope * vec2(0.10, 0.16) * smoothstep(0.0, 6.0, shore + 2.0);
    vec4 scene = texture2D(mirror, uv);
    reflection = mix(reflection, scene.rgb, scene.a * mirrored);

    // Peat and silt: little light comes back out, most of it through the crests that face the sun.
    float height = vWorld.y, through = max(dot(normalize(view.xz), -normalize(SUN.xz)), 0.0);
    vec3 body = mix(vec3(0.030, 0.034, 0.014), vec3(0.085, 0.078, 0.030), smoothstep(-0.25, 0.45, height) * (0.6 + 0.6 * through));
    body = mix(vec3(0.17, 0.115, 0.055), body, smoothstep(-0.5, 9.0, shore));
    vec3 color = mix(body, reflection, fresnel);

    vec3 half_ = normalize(view + SUN);
    vec2 miss = -half_.xz / half_.y - slope;
    float spread = 2.0 * (roughness + 0.0016);
    color += vec3(1.0, 0.70, 0.36) * min(0.05 * exp(-dot(miss, miss) / spread) / spread, 6.0) * (0.02 + 0.98 * pow(1.0 - max(dot(half_, view), 0.0), 5.0)) * 3.0;

    float lace = smoothstep(0.22, 0.78, 0.5 * texture2D(ripples, xz / 4.7 + slope * 0.06).b + 0.5 * texture2D(ripples, mat2(0.8, 0.6, -0.6, 0.8) * xz / 2.9 - time * 0.01).b);
    float lap = shore + 0.5 * sin(time * 0.9 + xz.x * 0.21 + xz.y * 0.17) + slope.x * 2.0;
    float edge = 0.42 * smoothstep(1.1, 0.1, abs(lap - 0.35));
    float foam = smoothstep(0.0, 0.35, max(trail.z, edge) - 0.95 * lace + 0.12);
    foam = max(foam * smoothstep(0.02, 0.2, max(trail.z, edge)), 0.35 * smoothstep(0.1, 1.0, trail.z));
    color = mix(color, vec3(0.80, 0.68, 0.52) * (0.45 + 0.5 * lace + 0.8 * max(dot(normal, SUN), 0.0)), 0.88 * foam);

    gl_FragColor = vec4(haze(color, ray), 1.0);
    #include <tonemapping_fragment>

    // After tone mapping, which would bleach the yellow. The dark edge keeps it readable where the sun is on the water.
    vec3 trailHere = trailAt(xz);
    float outside = trailHere.x, soft = max(fwidth(outside), 0.02), beside = max(outside, 0.0);
    float lit = trailHere.y * (1.0 - smoothstep(-soft, soft, outside)), light = 0.9 + 1.2 * dot(slope, SUN.xz);
    gl_FragColor.rgb = mix(gl_FragColor.rgb, vec3(0.009, 0.012, 0.016), trailHere.y * 0.8 * exp(-beside * beside * 3.0));
    gl_FragColor.rgb += YELLOW * trailHere.z * 0.42;
    vec3 heart = mix(YELLOW, vec3(1.0, 0.78, 0.22), smoothstep(0.12, 0.42, -outside));
    gl_FragColor.rgb = mix(gl_FragColor.rgb, heart * clamp(light, 0.86, 1.0), lit);
    #include <colorspace_fragment>
  }`;

/** What the still water mirrors: the scene drawn once more from below the surface, without the water itself. */
function createReflection(water) {
  const target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: DETAIL.mirror.samples });
  const eye = new THREE.PerspectiveCamera(), matrix = new THREE.Matrix4();
  const toTexture = new THREE.Matrix4().set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1);
  eye.layers.enable(ONLY_REFLECTED);
  const forward = new THREE.Vector3(), size = new THREE.Vector2(), surface = new THREE.Plane(), clip = new THREE.Vector4(), corner = new THREE.Vector4();

  function draw(renderer, scene, camera) {
    renderer.getDrawingBufferSize(size).multiplyScalar(DETAIL.mirror.scale).round();
    if (target.width !== size.x || target.height !== size.y) target.setSize(size.x, size.y);

    camera.updateMatrixWorld();
    camera.getWorldDirection(forward);
    eye.position.copy(camera.position).setY(-camera.position.y);
    eye.up.set(0, 1, 0).applyQuaternion(camera.quaternion);
    eye.up.y *= -1;
    eye.lookAt(eye.position.x + forward.x, eye.position.y - forward.y, eye.position.z + forward.z);
    eye.updateMatrixWorld();
    eye.projectionMatrix.copy(camera.projectionMatrix);
    matrix.copy(toTexture).multiply(eye.projectionMatrix).multiply(eye.matrixWorldInverse);

    // Cut off what is under water by tilting the near plane onto the surface (Lengyel's oblique projection).
    surface.set(THREE.Object3D.DEFAULT_UP, 0.1).applyMatrix4(eye.matrixWorldInverse);
    clip.set(surface.normal.x, surface.normal.y, surface.normal.z, surface.constant);
    const p = eye.projectionMatrix.elements;
    corner.set((Math.sign(clip.x) + p[8]) / p[0], (Math.sign(clip.y) + p[9]) / p[5], -1, (1 + p[10]) / p[14]);
    clip.multiplyScalar(2 / clip.dot(corner));
    [p[2], p[6], p[10], p[14]] = [clip.x, clip.y, clip.z + 1, clip.w];
    eye.projectionMatrixInverse.copy(eye.projectionMatrix).invert();

    water.visible = false;
    renderer.shadowMap.autoUpdate = false;
    renderer.setRenderTarget(target);
    renderer.render(scene, eye);
    renderer.setRenderTarget(null);
    renderer.shadowMap.autoUpdate = true;
    water.visible = true;
  }
  return { texture: target.texture, matrix, draw };
}

/** Water that stays under the boat while its waves and banks stay fixed to the world. */
export function createWater({ sky, wake, mapUniforms, chevrons }) {
  const uniforms = {
    ...mapUniforms,
    ...wake.uniforms,
    time: { value: 0 },
    waves: { value: WAVE_UNIFORM.map(w => new THREE.Vector4(...w)) },
    ripples: { value: createRipples() },
    sky: { value: sky },
    mirror: { value: null },
    mirrorMatrix: { value: null },
    mirrored: { value: 1 },
    chevrons: { value: chevrons.map(() => new THREE.Vector3()) },
    chevronAxes: { value: chevrons.map(() => new THREE.Vector4()) },
  };
  const mesh = new THREE.Mesh(createSurface(), new THREE.ShaderMaterial({ uniforms, vertexShader, fragmentShader }));
  mesh.frustumCulled = false;
  mesh.renderOrder = 2; // after the lid on the boat
  const reflection = createReflection(mesh);
  uniforms.mirror.value = reflection.texture;
  uniforms.mirrorMatrix.value = reflection.matrix;
  return {
    mesh,
    update(x, z, t) {
      mesh.position.set(x, 0, z);
      uniforms.time.value = t;
      chevrons.forEach(({ x, z, glow, abeam, ahead }, i) => {
        uniforms.chevrons.value[i].set(x, z, glow);
        uniforms.chevronAxes.value[i].set(...abeam, ...ahead);
      });
    },
    /** Call before drawing the scene. */
    reflect(renderer, scene, camera) {
      if (uniforms.mirrored.value) reflection.draw(renderer, scene, camera);
    },
    /** Without the mirror the water still reflects the sky, but not the banks and the boat. */
    setMirrored(on) {
      uniforms.mirrored.value = Number(on);
    },
  };
}
