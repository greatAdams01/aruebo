import { validateSample } from '@aruebo/telemetry';

const BAUD_RATE = 115200;
const STALE_MS = 500;           // five missed samples at the firmware's 10 Hz
const FIRST_SAMPLE_MS = 3000;   // the board may restart when the port opens
const MAX_LINE = 4096;          // a sample is about 450 characters
const CALIBRATION_SAMPLES = 10; // one second, which also lets the firmware's smoothing settle
const STEADY_DEG = 5;           // most the board may move while calibrating
const MAX_LEVEL_DEG = 30;       // beyond this the board is not being held level

const mean = values => values.reduce((sum, value) => sum + value, 0) / values.length;
const spread = values => Math.max(...values) - Math.min(...values);

/**
 * Tilt input from the ESP32 board over Web Serial. `serial` is navigator.serial, or undefined
 * where the browser has none. read() is neutral whenever the board's tilt is missing or old.
 */
export function createBoardInput(serial, now = () => performance.now()) {
  let link = serial ? 'off' : 'unsupported';
  let port = null, reader = null, reading = null, openedAt = 0;
  let tilt = null, tiltAt = -Infinity, deviceStatusAt = -Infinity;
  let diagnostic = null;
  let level = null, calibration = 'none', held = [];

  const isLive = () => link === 'open' && now() - tiltAt < STALE_MS;

  function forgetTilt() {
    tilt = null;
    tiltAt = deviceStatusAt = -Infinity;
    diagnostic = null;
  }

  function collectLevel() {
    held.push(tilt);
    if (held.length < CALIBRATION_SAMPLES) return;
    const pitches = held.map(sample => sample.pitch), rolls = held.map(sample => sample.roll);
    const average = { pitch: mean(pitches), roll: mean(rolls) };
    if (Math.max(spread(pitches), spread(rolls)) > STEADY_DEG) calibration = 'moved';
    else if (Math.max(Math.abs(average.pitch), Math.abs(average.roll)) > MAX_LEVEL_DEG) calibration = 'tilted';
    else {
      level = average;
      calibration = 'done';
    }
  }

  function receiveLine(line) {
    let message;
    try {
      message = JSON.parse(line);
      if (message?.type === 'device.status') {
        deviceStatusAt = now();
        const { type, ...fields } = message;
        diagnostic = { ...diagnostic, ...fields };
        return;
      }
      validateSample(message);
    } catch {
      return; // boot text, noise or a line cut short
    }
    if (calibration === 'running' && !isLive()) calibration = 'interrupted';
    tilt = message.tiltDeg;
    tiltAt = now();
    if (calibration === 'running') collectLevel();
  }

  /** Reads until the player disconnects or the board is gone. */
  async function readPort() {
    const decoder = new TextDecoder();
    let text = '', cancelled = false;
    while (port.readable && !cancelled) {
      reader = port.readable.getReader();
      try {
        while (!cancelled) {
          const { value, done } = await reader.read();
          cancelled = done;
          const lines = (text + decoder.decode(value, { stream: true })).split('\n');
          text = lines.pop().slice(-MAX_LINE);
          lines.forEach(receiveLine);
        }
      } catch {
        // After a framing or parity error the port offers a new stream; after unplugging, none.
      } finally {
        reader.releaseLock();
      }
    }
    link = cancelled ? 'closing' : 'lost';
    forgetTilt();
    await port.close().catch(() => {});
    if (link === 'closing') link = 'off';
  }

  return {
    /** Current { pitch, roll } in degrees from the calibrated level position. */
    read() {
      if (!isLive() || calibration === 'running') return { pitch: 0, roll: 0 };
      return { pitch: tilt.pitch - (level?.pitch ?? 0), roll: tilt.roll - (level?.roll ?? 0) };
    },

    /** What to tell the player: `link` for the connection, `calibration` for the last attempt, `diagnostic` from the board's last status line. */
    status() {
      if (link !== 'open') return { link, calibration, diagnostic };
      if (isLive()) return { link: 'live', calibration, diagnostic };
      if (!tilt && now() - openedAt < FIRST_SAMPLE_MS) return { link: 'waiting', calibration, diagnostic };
      return { link: deviceStatusAt > tiltAt ? 'sensor' : 'silent', calibration, diagnostic };
    },

    /** Opens the browser's port picker, so it must be called from a click or key press. */
    async connect() {
      if (!['off', 'lost', 'busy'].includes(link)) return;
      link = 'opening';
      try {
        port = await serial.requestPort();
      } catch {
        link = 'off'; // the player closed the picker
        return;
      }
      try {
        await port.open({ baudRate: BAUD_RATE });
      } catch {
        link = 'busy';
        return;
      }
      link = 'open';
      openedAt = now();
      calibration = level ? 'done' : 'none';
      reading = readPort();
    },

    async disconnect() {
      if (link !== 'open') return;
      await reader.cancel().catch(() => {});
      await reading;
    },

    /** Takes the next second of tilt as level. The boat gets neutral tilt meanwhile. */
    calibrate() {
      if (!isLive() || calibration === 'running') return;
      calibration = 'running';
      held = [];
    },
  };
}
