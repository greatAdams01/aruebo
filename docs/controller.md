# Playing with the tilt controller

The controller is the ESP32 board with an MPU6050 or MPU6500 sensor from the [building guide](prototype.md), running `firmware/tilt-controller`. The game only reads from it. It never writes to the board or changes its firmware.

## Connect

1. Use Chrome, Edge or Brave on a computer. The page must be on `https://`, `http://127.0.0.1` or `http://localhost`.
2. Close other programs that use the board, such as `npm run firmware:monitor`.
3. Plug the board in with a USB **data** cable. Hold it with the parts facing up and the edge that the sensor's X arrow points to away from you. That edge is the front.
4. Press "Connect board" on the start screen or in the pause menu and pick the port in the browser's list. It has the name of the board's USB chip, for example "CP2102 USB to UART Bridge Controller".
5. Hold the board level and [calibrate](#calibrate).

While playing, the panel at the top right shows the connection and the live tilt. In the square, up is front edge down, and the shaded middle is the deadzone. The pause menu shows the same tilt larger, with pitch and roll in degrees.

Safari has no Web Serial. Where it is missing, "Connect board" opens the controls, which say so, and the keyboard still works.

## Directions

| Board | Keys | Tilt | Boat |
| --- | --- | --- | --- |
| front edge down | W or ↑ | pitch above 0° | forward |
| front edge up | S or ↓ | pitch below 0° | reverse |
| right side down | D or → | roll above 0° | turn right |
| left side down | A or ← | roll below 0° | turn left |

Nothing happens through 8°, and 35° is full power. A held steering key replaces the board's tilt. If the directions are swapped, the front edge is not the one the X arrow points to: turn the board.

## Calibrate

The sensor is rarely mounted perfectly flat, and nobody holds a board perfectly level. Calibration makes the way you hold the board now count as level.

1. Hold the board the way you want to play, close to level.
2. Press C, or "Calibrate" in the pause menu, and keep the board still for one second.
3. The panel says "Calibrated".

The game averages ten samples and subtracts that pitch and roll from every later reading. It keeps the previous level and says why if the board moves more than 5° meanwhile, is more than 30° from level, or stops sending. The calibration lasts until the page is reloaded. It is not stored on the board.

## When something is wrong

The boat gets neutral tilt whenever the last good sample is 500 ms old or more, so it coasts to a stop. The keyboard works in every case.

| Pause menu | Cause | What to do |
| --- | --- | --- |
| "This browser cannot connect…" | no Web Serial | use Chrome or Edge on a computer |
| "The port did not open…" | another program or tab has the port | close it and connect again |
| "…no tilt is arriving…" | wrong port, other firmware, or the board stopped sending | pick another port, or check the board |
| "…the tilt sensor is not answering…" | the firmware reports a sensor problem | check the sensor's wires with USB unplugged, see the [building guide](prototype.md#if-the-sensor-is-not-detected) |
| "The connection to the board was lost…" | unplugged, or the board lost power | plug it in and press "Connect board" |

## What the game reads

The board writes one JSON object per line at 115200 baud, 8 data bits, no parity, 1 stop bit. [Telemetry v1](telemetry.md) defines every field.

- `imu.sample` arrives at about 10 Hz. The game uses only `tiltDeg.pitch` and `tiltDeg.roll`, after the shared validator in `packages/telemetry` accepts the whole sample.
- `device.status` carries diagnostics. If a sensor read fails, samples pause and status lines continue until the sensor is back.
- Every other line is skipped: ESP32 boot text, noise, and lines cut short when the port opens. A line longer than 4096 characters is dropped.

The firmware's own `controls.throttle` is positive with the front edge *up*. The game ignores `controls` and turns `tiltDeg` into its own, in `controlsFromTilt()` in `apps/game/src/input.js`. The code for the board is `apps/game/src/board.js`.
