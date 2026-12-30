# How the game works

All paths are in `apps/game`. The movement, map, navigation and rules know nothing about drawing, so the tests in `test/` run them in Node.

## Steering

The keyboard (`src/input.js`), the [board](controller.md) (`src/board.js`), the phone's tilt (`src/phone-tilt.js`) and the joystick (`src/joystick.js`) all offer `read()`, which returns `{ pitch, roll }` in degrees, front edge down and right side down positive. `src/main.js` calls it once per frame. An input returns `{ pitch: 0, roll: 0 }` when it has nothing current to say. To add another controller, give it a `read()`.

`controlsFromTilt()` in `src/input.js` turns that into throttle and steering in [-1, 1]: zero through 8°, full at 35°. The throttle of a tilted phone uses 5° and 8°, so that the screen stays in view.

## Boat

`sailBoat()` in `src/boat.js` moves the boat and keeps the whole hull on water. It checks three circles along the keel against the distance to the bank. Head-on the boat bounces back, at an angle it turns along the shore, and the edge of the map behaves like a bank. Steering scales with speed, and in reverse the heading turns the opposite way.

`src/boats.js` has the four colours and their speeds, and `src/fleet.js` where the other boats lie and how the player steps into one: within 4 m and below 1.5 m/s. Red boats lie at docks everywhere, green ones 400 m or more from the start, and two blue ones at far docks, picked anew each time.

## Map

The map covers 4.690–4.795° N and 6.985–7.125° E, about 15.5 × 11.7 km, from OpenStreetMap. Layout, directions and names are real. These things were changed for play:

| Change | Value |
| --- | --- |
| Distances shortened | 4 real metres are 1 game metre, everywhere and in every direction |
| Narrow channels widened | `river` lines are at least 32 game metres wide, `stream` lines at least 18 |
| Left out | water that does not join the creeks, ditches and drains, real bridges, piers and buildings |
| Invented | every house, jetty, dock, boat, bird and tree, bank heights and water depths. Mangroves grow where OpenStreetMap maps mangrove |
| Names | as OpenStreetMap spells them, except "Okirka Creek", which is Okrika Creek here |

The generated files are committed, so the game and tests run without a download. To rebuild them, which needs only Node and the internet:

```sh
npm run map
```

`pipeline/fetch-osm.js` downloads the area through the Overpass API into `.cache/osm.json`, and `pipeline/build-map.js` writes the two files. The bounds, scale, widths, start, name corrections and the date of the OpenStreetMap data are in `pipeline/area.js`.

- `public/data/creeks.png` holds three black and white drawings below each other: water, mangrove and tidal mud. `src/creek-map.js` works out the distance to the bank from them in a worker when the game starts.
- `public/data/creeks.json` holds the places, creeks, bounds and start, in game metres from the start with `x` east and `z` south. `water` is the closest point to a place that the boat can sail to.

`src/world.js` puts both together. `src/towns.js` finds spots for houses, jetties and docks.

The credit to OpenStreetMap is on the start screen, in the pause menu and on the full map. Keep it there.

## Navigation

`planRoute(world, goal)` in `src/navigation.js` searches outwards from the destination over the water, so it knows the way from everywhere and a wrong turn needs no new search. `src/trail.js` puts the chevrons along the route, and `src/water.js` draws them as part of the water's surface.

`src/mini-map.js` draws the circle and `src/overview.js` the full map, with `src/map-view.js` for its zoom, `src/map-ground.js` for land and water and `src/map-names.js` for the names.

A trip is finished within 20 m of the destination, measured along the creeks. A place counts as discovered on any arrival, chosen or not. `src/play-log.js` decides, and `src/logbook.js` remembers it in the browser.

## Drawing

- **Waves.** `src/waves.js` holds one list of waves for the drawn water and for everything that floats. Change heights, lengths and directions there.
- **Wake and reflections.** `src/wake.js` keeps ripples and foam around the boat on the graphics card. `src/water.js` draws the banks, houses and boats a second time, mirrored, at half resolution.
- **Models.** There are no model files: `src/speedboat.js`, `src/driver.js`, `src/land.js`, `src/birds.js` and `src/billboards.js` build everything from code.
- **Sound.** `src/sound.js` makes the engine, water and chime with the Web Audio API. There are no recordings.
- **Frame rate.** `src/detail.js` says how much is drawn on computers and on phones, and `src/quality.js` lowers the resolution and leaves out reflections when frames come late.
- **Look.** Colours and type are in `src/tokens.css`, everything else in `src/style.css`.

With the system's reduced-motion setting the camera does not swoop or lean, and there is no confetti.

The letters in `src/fonts/*.woff2` are cut from the full fonts in `src/full-fonts`. For any other letter, such as `ẹ`, the browser downloads the full font. To cut them again, with `pip install fonttools brotli`, from the repository root:

```sh
FONTS=apps/game/src/fonts FULL=apps/game/src/full-fonts
LETTERS="U+0020-007E,U+00A0-00FF,U+2010-2026,U+2190-2193,U+2212"
pyftsubset $FULL/Manrope-Variable.ttf --unicodes=$LETTERS --layout-features='*' --flavor=woff2 --output-file=$FONTS/Manrope-latin.woff2
fonttools varLib.instancer $FULL/RobotoMono-Variable.ttf wght=400 -o /tmp/RobotoMono-400.ttf
pyftsubset /tmp/RobotoMono-400.ttf --unicodes=$LETTERS --layout-features='*' --flavor=woff2 --output-file=$FONTS/RobotoMono-latin-400.woff2
```

## Phones

`src/phone.js` picks the phone version for devices whose main pointer is touch, or with `?phone` in the address. It is played with the phone on its side, with a joystick or by tilting. `src/phone-screen.js` fills the screen and holds it in landscape where the browser can. iPhones cannot, so `src/home-screen.js` explains how to put the game on the Home Screen instead.

Phone tilt is worked out from the direction of gravity, because the angles that browsers report jump when a phone is held upright on its side. The way the phone is held when the game starts counts as level, and "Reset tilt" takes a new one.

## Players

Everybody ticks a box before their first game: 13 or over, and accepting the privacy notice. `src/player.js` keeps the name and that answer in the browser. [The server](server.md) is optional.
