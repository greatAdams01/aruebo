import { MAX_FORWARD } from './boat.js';

const STORAGE_KEY = 'aruebo.muted';
const GLIDE_S = 0.08;  // time constant of every change, so nothing clicks
/** The chime on arrival: up a C major chord, and the top of it held. Each note is [Hz, seconds after the first, seconds long]. */
const CHIME = [[523.25, 0, 0.45], [659.25, 0.11, 0.45], [783.99, 0.22, 0.45], [783.99, 0.36, 1.2], [1046.5, 0.36, 1.2], [1318.51, 0.36, 1.2]];
const clamp = value => (Number.isFinite(value) ? Math.min(1, Math.abs(value)) : 0);

/** Pitch and loudness of the engine and the water for a boat speed in m/s and a throttle in [-1, 1]. */
export function soundLevels(speed, throttle) {
  const way = clamp(speed / MAX_FORWARD), power = clamp(throttle);
  const revs = 0.6 * power + 0.4 * way; // the throttle answers at once, the speed follows
  return {
    engineHz: 38 + 72 * revs,
    engineTone: 260 + 1100 * revs,
    engineGain: 0.07 + 0.1 * revs,
    lapGain: 0.1 + 0.04 * way,
    washGain: 0.22 * way ** 1.5,
    washTone: 700 + 1500 * way,
  };
}

/** The sounds, made in code with Web Audio. `move` takes them to a speed and throttle, and `chime` plays once on top. */
function build(context) {
  const node = (type, settings, to) => {
    const made = context[`create${type}`]();
    for (const [key, value] of Object.entries(settings)) {
      if (made[key]?.setValueAtTime) made[key].value = value;
      else made[key] = value;
    }
    if (to) made.connect(to);
    return made;
  };
  const master = node('Gain', { gain: 0 }, context.destination);

  // Outboard motor: a buzz and its lower octave, pulsing at the firing rate.
  const engine = node('Gain', { gain: 0 }, master);
  const pulse = node('Gain', { gain: 0.7 }, engine);
  const tone = node('BiquadFilter', { type: 'lowpass', Q: 2 }, pulse);
  const buzz = node('Oscillator', { type: 'sawtooth' }, tone);
  const thud = node('Oscillator', { type: 'square' }, tone);
  const firing = node('Oscillator', { type: 'sine' });
  firing.connect(node('Gain', { gain: 0.3 }, pulse.gain));

  // Water: one loop of noise, filtered into slow lapping and the wash along the hull.
  const noise = context.createBuffer(1, context.sampleRate * 4, context.sampleRate);
  const samples = noise.getChannelData(0);
  for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
  const source = node('BufferSource', { buffer: noise, loop: true });
  const lap = node('Gain', { gain: 0 }, master);
  const swell = node('Gain', { gain: 0.6 }, lap);
  source.connect(node('BiquadFilter', { type: 'lowpass', frequency: 480 }, swell));
  const tide = node('Oscillator', { type: 'sine', frequency: 0.27 });
  tide.connect(node('Gain', { gain: 0.4 }, swell.gain));
  const wash = node('Gain', { gain: 0 }, master);
  const spray = node('BiquadFilter', { type: 'bandpass', Q: 0.6 }, wash);
  source.connect(spray);

  for (const running of [buzz, thud, firing, tide, source]) running.start();

  function chime() {
    for (const [frequency, after, length] of CHIME) {
      const at = context.currentTime + after, { gain } = node('Gain', { gain: 0 }, master);
      gain.setValueAtTime(0, at);
      gain.linearRampToValueAtTime(0.16, at + 0.012);
      gain.exponentialRampToValueAtTime(0.001, at + length);
      const note = node('Oscillator', { type: 'triangle', frequency }, gain);
      note.start(at);
      note.stop(at + length);
    }
  }

  function move(speed, throttle, audible) {
    const levels = soundLevels(speed, throttle);
    const glide = (param, value) => param.setTargetAtTime(value, context.currentTime, GLIDE_S);
    glide(master.gain, audible ? 1 : 0);
    glide(buzz.frequency, levels.engineHz);
    glide(thud.frequency, levels.engineHz / 2);
    glide(firing.frequency, levels.engineHz / 4);
    glide(tone.frequency, levels.engineTone);
    glide(engine.gain, levels.engineGain);
    glide(lap.gain, levels.lapGain);
    glide(wash.gain, levels.washGain);
    glide(spray.frequency, levels.washTone);
  }

  return { move, chime };
}

/**
 * Engine and water sound, and the chime on arrival. Nothing is made until start(), which must follow a click or key press
 * for the browser to allow it. `storage` keeps the mute choice between visits.
 */
export function createSound({ Context, storage }) {
  let context = null, sounds = null, muted = false;
  try { muted = storage.getItem(STORAGE_KEY) === 'true'; } catch { /* storage is blocked */ }
  let state = { speed: 0, throttle: 0, audible: true };
  const apply = () => sounds?.move(state.speed, state.throttle, state.audible && !muted);
  const wake = () => context?.resume().catch(() => {});

  return {
    start() {
      if (!Context || context) return wake();
      try {
        context = new Context();
        sounds = build(context);
      } catch {
        context = sounds = null; // the game plays on without sound
        return;
      }
      wake();
      apply();
    },
    /** `audible` is false while the game is paused or out of sight. */
    update(speed, throttle, audible) {
      state = { speed, throttle, audible };
      apply();
    },
    /** A short chime for an arrival. Muted or paused, it is as silent as the rest. */
    chime: () => sounds?.chime(),
    isMuted: () => muted,
    toggleMuted() {
      muted = !muted;
      try { storage.setItem(STORAGE_KEY, String(muted)); } catch { /* kept until the page closes */ }
      wake();
      apply();
    },
  };
}
