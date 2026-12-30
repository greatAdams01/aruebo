# Aruebo

![A speedboat on a mangrove creek, seen from behind, with yellow chevrons on the water that show the way](docs/images/aruebo.jpg)

A 3D boat game for the browser, set on the creeks from Port Harcourt to Okrika in Nigeria's Niger Delta. The creeks follow OpenStreetMap, with real layout and place names, shortened and widened for play. Find your way between 29 places, step from boat to boat, and steer from the keyboard, on a phone, or by tilting a real ESP32 board that you wire up yourself.

This repository has everything it takes to run it:

| Folder | What |
| --- | --- |
| [`apps/game`](apps/game) | the game, made with [three.js](https://threejs.org) and Vite, and its optional server for accounts, statistics and the leaderboard |
| [`firmware`](firmware) | the tilt controller: Arduino C++ for an ESP32 with an MPU6050 or MPU6500 motion sensor |
| [`packages/telemetry`](packages/telemetry) | the validator for what the board sends, used by the game and the recorder |
| [`apps/collector`](apps/collector) | records the board's readings to a file, and simulates a board |
| [`docs`](docs) | wiring, serial protocol, server and how the game works |

It is an early version. There is sailing, navigation, boats to find and achievements, but no missions yet.

## Run the game

You need [Node.js](https://nodejs.org) 22.12 or newer and a browser with WebGL. No account, key or database.

```sh
git clone https://github.com/greatAdams01/aruebo.git
cd aruebo
npm ci
npm run dev
```

Open <http://127.0.0.1:4177>, press Start Game, tick the box and join as a guest with any name.

| Keys | |
| --- | --- |
| W S or ↑ ↓ | forward, reverse |
| A D or ← → | turn |
| M | map: pick a place, and yellow chevrons on the water lead there |
| E | step into the boat beside yours |
| drag the mouse | look around |
| R | reset the boat |
| Esc | pause, and all the controls |

`npm run build` writes the static site to `apps/game/dist`, and `npm run preview` serves it at <http://127.0.0.1:4178>.

**On a phone** the game has its own version, with a joystick or by tilting the phone. Add `?phone` to the address to try it on a computer. To open it on a real phone in the same network, run `npm run dev -- --host` and open the address it prints. Browsers only give a page the phone's motion over `https://`, so tilting the phone does not work that way, but the joystick does.

### What works without a server

As cloned, the game runs in the browser alone. Sailing, the map, navigation, boats, sound and the controller work, and the browser remembers your name and the places you reached. These need the [optional server](#accounts-and-statistics-optional) and stay off until then:

- signing in with Google or X
- achievements, because only the server grants them
- the weekly leaderboard, play statistics, and a profile on more than one device

## Build the tilt controller

The board feels which way it is tilted and sends that over USB ten times a second. The game reads it straight from the browser.

1. **Wire it.** An ESP32-WROOM-32 development board, an MPU6050 or MPU6500 module, five jumper wires and a USB data cable:

   | ESP32 | Sensor |
   | --- | --- |
   | 3V3 | VCC |
   | GND | GND |
   | GPIO21 | SDA |
   | GPIO22 | SCL |
   | GND | AD0 |

   Disconnect USB while you wire, and check that your module takes 3.3 V. The [building guide](docs/prototype.md) has the details, and there is an [exact breadboard layout](docs/breadboard-placement.md).

2. **Upload the firmware** with [PlatformIO](https://docs.platformio.org/en/latest/core/installation/index.html):

   ```sh
   npm run firmware:build
   npm run firmware:upload
   npm run firmware:monitor   # one line of JSON every 100 ms; close it before you play
   ```

   Rather use the Arduino IDE or a browser simulator? There is a [single-file sketch](firmware/arduino/README.md). Set `TIDE_SIMULATION` to 0 in it for a real board.

3. **Play.** Open the game in Chrome, Edge or Brave on a computer, press "Connect board", pick the port, hold the board level and press C to calibrate. Front edge down goes forward, front edge up reverses, and tipping it right or left turns.

[Playing with the tilt controller](docs/controller.md) explains calibration and what to do when something is wrong. The serial protocol is in [Telemetry v1](docs/telemetry.md). The firmware has no Wi-Fi and needs no password or key.

### Without a board

```sh
npm run demo
```

This sends five seconds of simulated readings through the recorder into `data/telemetry.jsonl`. The [building guide](docs/prototype.md#record-hardware-readings) shows how to record a real board.

## Accounts and statistics (optional)

The server is part of the same dev server and switches on when there is an `.env` file:

```sh
cp apps/game/.env.example apps/game/.env
```

It keeps its data in a local file or a [Turso](https://turso.tech) database, and needs your own Google or X app for signing in. [The server](docs/server.md) explains the settings, what is stored and what to change before you let other people play on your copy, starting with the privacy notice in `apps/game/privacy.html`, which is a template.

## Tests

```sh
npm test                       # game, server, telemetry and recorder; needs no network
npm run test:firmware          # tilt maths and sensor driver; needs a C++ compiler
npm run firmware:export:check  # the single-file sketch matches the firmware
npm run firmware:build         # compiles for the ESP32; needs PlatformIO
```

GitHub runs all of them on every push, see [checks.yml](.github/workflows/checks.yml).

## How it works

[How the game works](docs/how-it-works.md) goes through the code: the boat, the map and how to rebuild it, navigation, water, drawing on phones, and where to change what.

## Licence

The code is under the [MIT licence](LICENSE), © 2026 Great Adams.

Map data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), under the [Open Database License](https://opendatacommons.org/licenses/odbl/1-0/). It was changed for play and is not for navigation. The fonts are under the SIL Open Font License. [THIRD-PARTY.md](THIRD-PARTY.md) lists what is not covered by the MIT licence.

Built with Capy (https://capy.ai).
