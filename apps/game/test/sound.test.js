import test from 'node:test';
import assert from 'node:assert/strict';
import { MAX_FORWARD } from '../src/boat.js';
import { createSound, soundLevels } from '../src/sound.js';

/** Just enough Web Audio to see what was asked for. The first gain made is the master. */
function fakeAudio() {
  const made = [];
  const param = () => ({ value: 0, setValueAtTime() {}, setTargetAtTime(value) { this.value = value; }, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {} });
  const node = () => ({ gain: param(), frequency: param(), Q: param(), to: null, connect(to) { this.to = to; }, start() {}, stop(at) { this.endsAt = at; } });
  class Context {
    constructor() { made.push(this); this.gains = []; this.oscillators = []; this.sampleRate = 100; this.currentTime = 0; }
    createGain() { const gain = node(); this.gains.push(gain); return gain; }
    createOscillator() { const oscillator = node(); this.oscillators.push(oscillator); return oscillator; }
    createBiquadFilter() { return node(); }
    createBufferSource() { return node(); }
    createBuffer(channels, length) { const data = new Float32Array(length); return { getChannelData: () => data }; }
    resume() { return Promise.resolve(); }
  }
  return { Context, made, volume: () => made[0].gains[0].gain.value };
}

function memory(initial = {}) {
  const items = new Map(Object.entries(initial));
  return { getItem: key => items.get(key) ?? null, setItem: (key, value) => items.set(key, value) };
}

test('the engine rises with throttle and with speed, forward or reverse', () => {
  const idle = soundLevels(0, 0), power = soundLevels(0, 1), full = soundLevels(MAX_FORWARD, 1);
  for (const key of ['engineHz', 'engineGain', 'engineTone']) {
    assert.ok(idle[key] < power[key] && power[key] < full[key], key);
  }
  assert.deepEqual(soundLevels(-4, -1), soundLevels(4, 1));
});

test('the wash along the hull is silent at rest and grows with speed', () => {
  assert.equal(soundLevels(0, 1).washGain, 0);
  assert.ok(soundLevels(5, 0).washGain < soundLevels(10, 0).washGain);
  assert.ok(soundLevels(0, 0).lapGain > 0);
});

test('unusable input is treated as rest', () => {
  assert.deepEqual(soundLevels(NaN, undefined), soundLevels(0, 0));
});

test('there is no sound until start, and one audio context after it', () => {
  const audio = fakeAudio(), sound = createSound({ Context: audio.Context, storage: memory() });
  sound.update(5, 1, true);
  sound.toggleMuted();
  sound.toggleMuted();
  assert.equal(audio.made.length, 0);
  sound.start();
  sound.start();
  assert.equal(audio.made.length, 1);
  assert.equal(audio.volume(), 1);
});

test('pausing and muting silence the game', () => {
  const audio = fakeAudio(), sound = createSound({ Context: audio.Context, storage: memory() });
  sound.start();
  sound.update(5, 1, false);
  assert.equal(audio.volume(), 0);
  sound.update(5, 1, true);
  assert.equal(audio.volume(), 1);
  sound.toggleMuted();
  assert.equal(audio.volume(), 0);
});

test('the chime is short and goes through the master, so muting and pausing silence it too', () => {
  const audio = fakeAudio(), sound = createSound({ Context: audio.Context, storage: memory() });
  sound.chime(); // before the start there is nothing to hear
  assert.equal(audio.made.length, 0);
  sound.start();
  const [{ gains, oscillators }] = audio.made, before = oscillators.length;
  sound.chime();
  const notes = oscillators.slice(before);
  assert.ok(notes.length >= 4);
  for (const note of notes) assert.ok(note.to !== gains[0].gain && gains.some(gain => gain.gain === note.to && gain.to === gains[0]) && note.endsAt < 2);
});

test('the mute choice is remembered', () => {
  const storage = memory(), audio = fakeAudio();
  createSound({ Context: audio.Context, storage }).toggleMuted();
  const next = createSound({ Context: audio.Context, storage });
  assert.equal(next.isMuted(), true);
  next.start();
  assert.equal(audio.volume(), 0);
  next.toggleMuted();
  assert.equal(createSound({ Context: audio.Context, storage }).isMuted(), false);
});

test('blocked storage and missing Web Audio do not stop the game', () => {
  const sound = createSound({ Context: undefined, storage: undefined });
  sound.start();
  sound.update(1, 1, true);
  sound.toggleMuted();
  assert.equal(sound.isMuted(), true);
});
