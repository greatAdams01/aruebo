/** The waves on the creeks: one formula for the drawn surface and for everything that floats on it. No rendering. */

// Direction x, direction z, wavelength (m), height from trough to crest (m).
const WAVES = [
  [0.86, -0.51, 27, 0.32],
  [0.42, -0.91, 16, 0.25],
  [0.99, 0.12, 9.5, 0.17],
  [0.17, -0.98, 6.3, 0.11],
  [0.93, -0.37, 4.1, 0.065],
];
const PEAK = 1.3;             // 0 is a plain sine; higher makes crests narrower and troughs wider
const PACE = 0.7;             // share of the speed of real waves this long
const SHELTER = 0.3;          // share of the wave height left at the bank
const SHELTER_WIDTH = 10;     // metres from the bank at which the waves are whole

const shape = phase => Math.exp(PEAK * (Math.sin(phase) - 1));
const LEVEL = Array.from({ length: 64 }, (_, i) => shape(i / 64 * 2 * Math.PI)).reduce((a, b) => a + b) / 64;

const components = WAVES.map(([dx, dz, length, height]) => {
  const k = 2 * Math.PI / length;
  return { kx: dx * k, kz: dz * k, omega: Math.sqrt(9.81 * k) * PACE, amplitude: height / (1 - Math.exp(-2 * PEAK)) };
});

export const WAVE_UNIFORM = components.map(w => [w.kx, w.kz, w.omega, w.amplitude]);

/** The same surface as `createWaves` for shaders that have `uniform float time` and `uniform vec4 waves[]`. */
export const WAVE_GLSL = `
  uniform float time;
  uniform vec4 waves[${WAVES.length}];
  float shelter(float shore) { return mix(${SHELTER}, 1.0, smoothstep(0.0, ${SHELTER_WIDTH.toFixed(1)}, shore)); }
  float waveHeight(vec2 xz, float shore) {
    float height = 0.0;
    for (int i = 0; i < ${WAVES.length}; i++) {
      height += waves[i].w * (exp(${PEAK} * (sin(dot(waves[i].xy, xz) + waves[i].z * time) - 1.0)) - ${LEVEL});
    }
    return height * shelter(shore);
  }
  // Waves too small for a pixel of this size (m) fade out of the slope and into the roughness instead.
  vec2 waveSlope(vec2 xz, float shore, float pixel, inout float roughness) {
    vec2 slope = vec2(0.0);
    float share = shelter(shore);
    for (int i = 0; i < ${WAVES.length}; i++) {
      float phase = dot(waves[i].xy, xz) + waves[i].z * time;
      float steepness = share * waves[i].w * ${PEAK}, k = length(waves[i].xy);
      float seen = 1.0 - smoothstep(0.8, 3.0, pixel * k);
      slope += seen * steepness * cos(phase) * exp(${PEAK} * (sin(phase) - 1.0)) * waves[i].xy;
      roughness += (1.0 - seen) * 0.12 * steepness * steepness * k * k;
    }
    return slope;
  }`;

const HULL = { ahead: 2.3, abeam: 0.95 }; // metres from the middle at which the hull feels the water

export function createWaves(world) {
  /** Metres above still water. Waves are lower near a bank, so they never wash over it. */
  function heightAt(x, z, t) {
    const near = Math.max(0, Math.min(1, world.shore(x, z) / SHELTER_WIDTH));
    const share = SHELTER + (1 - SHELTER) * near * near * (3 - 2 * near);
    return share * components.reduce((sum, w) => sum + w.amplitude * (shape(w.kx * x + w.kz * z + w.omega * t) - LEVEL), 0);
  }

  /** How a hull rests on the waves: its height, bow-up pitch and starboard-up roll in radians. It does not move the boat. */
  function ride({ x, z, heading }, t) {
    const sin = Math.sin(heading), cos = Math.cos(heading);
    const at = (ahead, abeam) => heightAt(x + sin * ahead + cos * abeam, z - cos * ahead + sin * abeam, t);
    const bow = at(HULL.ahead, 0), stern = at(-HULL.ahead, 0), starboard = at(0, HULL.abeam), port = at(0, -HULL.abeam);
    return {
      height: (bow + stern + starboard + port) / 4,
      pitch: Math.atan2(bow - stern, 2 * HULL.ahead),
      roll: Math.atan2(starboard - port, 2 * HULL.abeam),
    };
  }

  return { heightAt, ride };
}
