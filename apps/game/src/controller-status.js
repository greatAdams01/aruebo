const LINKS = {
  unsupported: ['No board connected', 'This browser cannot connect to the board. Use Chrome or Edge on a laptop or desktop. The keyboard works here.'],
  off: ['No board connected', 'Not connected. The keyboard steers the boat.'],
  opening: ['Choosing a board…', 'Pick the board in the browser’s list.'],
  closing: ['Disconnecting…', 'Disconnecting…'],
  waiting: ['Waiting for tilt…', 'Connected. Waiting for the first tilt reading…'],
  sensor: ['Sensor not answering', 'Connected, but the tilt sensor is not answering. Check its wires.'],
  silent: ['No tilt arriving', 'Connected, but no tilt is arriving. Check the board, or disconnect and pick another port.'],
  lost: ['Board connection lost', 'The connection to the board was lost. Plug it in and connect again.'],
  busy: ['Board did not open', 'The port did not open. Close other programs and tabs that use the board, then try again.'],
};
const CALIBRATIONS = {
  none: ['Press C to calibrate', 'Connected. Hold the board level and press C to calibrate.'],
  running: ['Hold level and still…', 'Hold the board level and still…'],
  done: ['Calibrated', 'Connected and calibrated.'],
  moved: ['Moved. Press C again', 'The board moved. Hold it still and press C again.'],
  tilted: ['Not level. Press C again', 'The board is too far from level. Hold it flat, parts facing up, and press C again.'],
  interrupted: ['Stopped. Press C again', 'The tilt stopped while calibrating. Press C again.'],
};
const CONNECTED = ['waiting', 'live', 'sensor', 'silent'];
const CALM = ['unsupported', 'off', 'opening', 'closing', 'waiting', 'running', 'done'];

/** What to tell the player about the board: `short` while playing, `detail` in the menus. */
export function describeController({ link, calibration }) {
  const [short, detail] = link === 'live' ? CALIBRATIONS[calibration] : LINKS[link];
  return { connected: CONNECTED.includes(link), needsAction: !CALM.includes(link === 'live' ? calibration : link), short, detail };
}

const TILT = {
  off: 'Waiting for the motion sensor…',
  asking: 'Allow motion, so that tilting steers the boat.',
  waiting: 'Waiting for the motion sensor…',
  silent: 'No tilt arriving. The joystick is in the menu.',
};

/** What to tell the player on a phone. `needsAction` keeps it in view. */
export function describePhone({ steering, link, calibration }) {
  if (steering === 'joystick') {
    if (link === 'denied') return { needsAction: false, hint: 'Motion is not allowed, so the joystick steers. To be asked again, close the browser and come back.' };
    if (link === 'missing') return { needsAction: false, hint: 'This browser reports no motion, so the joystick steers.' };
    return { needsAction: false, hint: 'Push the joystick up to go, left or right to steer. Drag the picture to look around.' };
  }
  if (link !== 'live') return { needsAction: true, hint: TILT[link] };
  if (calibration !== 'done') return { needsAction: true, hint: 'Hold your phone comfortably and still for a second…' };
  return { needsAction: false, hint: 'Ready. Tip the top edge away to go, left or right to steer. Drag the picture to look around.' };
}
