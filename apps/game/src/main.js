import * as THREE from 'three';
import { showAccount } from './account-screen.js';
import { ACHIEVEMENTS } from './achievements.js';
import { createHullName } from './billboards.js';
import { createAsk } from './ask-server.js';
import { createBadge } from './badges.js';
import { createBirds } from './birds.js';
import { createBoardInput } from './board.js';
import { createBoatState, MAX_FORWARD, sailBoat } from './boat.js';
import { FIRST_BOAT, isBoat, topOf } from './boats.js';
import { chaseView } from './camera.js';
import { createCelebration } from './celebration.js';
import { describeController, describePhone } from './controller-status.js';
import { DETAIL, isPhone } from './detail.js';
import { createFade, SHOWN_MS } from './fade.js';
import { createFleet } from './fleet.js';
import { createFreeLook } from './free-look.js';
import { createGestures } from './gestures.js';
import { formatDistance, formatTime } from './format.js';
import { showHomeScreenGuide } from './home-screen.js';
import { controlsFromTilt, createKeyboardInput, FULL_SCALE_DEG, PHONE_THROTTLE } from './input.js';
import { createJoystick } from './joystick.js';
import { createLand, createMapUniforms } from './land.js';
import { NOT_REFLECTED } from './layers.js';
import { createLeaderboardScreen } from './leaderboard-screen.js';
import { createLogbook } from './logbook.js';
import { loadMap } from './map-loader.js';
import { createMapGround } from './map-ground.js';
import { createMiniMap } from './mini-map.js';
import { createDestinationMarker } from './models.js';
import { ARRIVAL_RANGE, planRoute } from './navigation.js';
import { createOverview } from './overview.js';
import { canHoldLandscape, createWakeLock, holdLandscape } from './phone-screen.js';
import { createPhoneTilt } from './phone-tilt.js';
import { createPlayLog } from './play-log.js';
import { createPlayReports } from './play-reports.js';
import { createPlayer } from './player.js';
import { cleanName } from './player-name.js';
import { createPlayerScreen } from './player-screen.js';
import { showPressedKeys } from './pressed-keys.js';
import { createProfileScreen } from './profile-screen.js';
import { createQuality } from './quality.js';
import { createShare } from './share.js';
import { createSky, HAZE, SUN } from './sky.js';
import { createSound } from './sound.js';
import { createSpeedboat } from './speedboat.js';
import { isStartKey } from './start-key.js';
import { createStage } from './stage.js';
import { savedSteering, saveSteering } from './steering.js';
import { planTowns } from './towns.js';
import { createTrail, turnSide } from './trail.js';
import { createWake } from './wake.js';
import { createWater } from './water.js';
import { createWaves } from './waves.js';
import { createWorld } from './world.js';

const $ = id => document.getElementById(id);

function showError(message) {
  $('error').textContent = message;
  $('error').hidden = false;
  $('play').hidden = $('options').hidden = $('steering').hidden = true;
}

let renderer;
try {
  renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
} catch (err) {
  showError('Aruebo needs WebGL to draw the water. Turn on hardware acceleration or try another browser.');
  throw err;
}
const [world] = await Promise.all([
  loadMap().then(map => createWorld(...map)).catch(err => {
    showError('The creek map did not load. Check your connection and reload the page.');
    throw err;
  }),
  document.fonts.load("700 56px 'Manrope Latin'").catch(() => {}), // the signs and the map are drawn once, on canvases
]);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.3;
renderer.setClearColor(0, 0); // empty in the water's reflection means sky
document.body.prepend(renderer.domElement);

// ---------------------------------------------------------------- scene
const scene = new THREE.Scene();
scene.fog = new THREE.Fog(0, HAZE.near, HAZE.far); // turned on here, drawn by sky.js
const camera = new THREE.PerspectiveCamera(52, 1, 0.1, 1200);
camera.layers.enable(NOT_REFLECTED);

scene.add(new THREE.HemisphereLight(0xd8c4ae, 0x4a4630, 1.9));
const sunlight = new THREE.DirectionalLight(0xffb066, 4.2);
sunlight.castShadow = true;
sunlight.shadow.mapSize.setScalar(DETAIL.shadowPixels);
Object.assign(sunlight.shadow.camera, { left: -7, right: 7, top: 7, bottom: -7, near: 1, far: 60 });
sunlight.shadow.normalBias = 0.03;
scene.add(sunlight, sunlight.target);

const mapUniforms = createMapUniforms(world), waves = createWaves(world), trail = createTrail(world);
const sky = createSky(renderer), wake = createWake(renderer, mapUniforms);
const water = createWater({ sky: sky.texture, wake, mapUniforms, chevrons: trail.chevrons }), towns = planTowns(world), fleet = createFleet(world, towns);
const land = createLand(world, { towns, fleet, mapUniforms, sky: sky.texture }), birds = createBirds(world, land.isBuilt);
sky.dome.layers.set(NOT_REFLECTED);
scene.add(sky.dome, water.mesh, land.group, birds.group);

const { boat: boatModel, steer: steerModel, paintAs } = createSpeedboat(sky.texture);
boatModel.rotation.order = 'YXZ';
boatModel.add(createHullName(sky.texture));
scene.add(boatModel);

const destinationMarker = createDestinationMarker();
const celebration = createCelebration();
scene.add(destinationMarker, celebration.group);
const mapGround = createMapGround(world, mapUniforms);

// ---------------------------------------------------------------- game state
const keyboard = createKeyboardInput(window), board = createBoardInput(navigator.serial);
const phoneTilt = createPhoneTilt(window), joystick = createJoystick($('joystick'), $('joystick').firstElementChild);
const start = { x: world.start.x, z: world.start.z, heading: THREE.MathUtils.degToRad(world.start.heading) };
let boat = createBoatState({ ...start, kind: FIRST_BOAT });
let helm = 0, turn = 0, trim = 0, ride = { height: 0, pitch: 0, roll: 0 }, chaseHeading = boat.heading;

let storage;
try { storage = localStorage; } catch { /* blocked: the choices for mute and steering last until the page closes */ }
const sound = createSound({ Context: window.AudioContext, storage });
const player = createPlayer(storage), playLog = createPlayLog(world, { docks: towns.moorings, onArrive: discover }), ask = createAsk(window.fetch.bind(window));
// `keepalive` lets the last report out of a page that closes.
const playReports = createPlayReports({ ask: (path, body) => ask(path, body, { keepalive: true }), log: playLog, onUnlock });
playLog.placeAt(boat);

let discoveredOnTheWay = null; // the destination, when this trip is the first time that the player arrives there

/** The boat is at this place, so it is on the maps and the profile from now on. */
function discover(name) {
  if (!logbook.add(name)) return;
  if (route && name === destination.name) discoveredOnTheWay = name;
  markDiscovered();
}

function updateMuteButtons() {
  for (const id of ['mute', 'menu-mute']) {
    setText(`${id}-label`, sound.isMuted() ? 'Unmute' : 'Mute');
    $(id).classList.toggle('muted', sound.isMuted());
  }
}

function toggleMuted() {
  sound.toggleMuted();
  updateMuteButtons();
}

function reset() {
  boat = createBoatState({ ...fleet.freeStart(start), kind: boat.kind });
  playLog.placeAt(boat);
  if (route) playLog.headFor(route.distance(boat.x, boat.z)); // the trip starts again from here
  share.withdraw();
  helm = turn = trim = 0;
  chaseHeading = boat.heading;
  look.reset();
  crossed = 1;
  wake.clear();
  celebration.stop();
}

const signed = value => {
  const rounded = Math.round(Math.abs(value));
  return rounded && `${value < 0 ? '−' : '+'}${rounded}`;
};
const setText = (id, text) => { if ($(id).textContent !== text) $(id).textContent = text; };
const toggleBoard = () => (describeController(board.status()).connected ? board.disconnect() : board.connect());

const controllerFade = createFade($('controller-status')), whereaboutsFade = createFade($('whereabouts'));
function showStatus() {
  controllerFade.show();
  whereaboutsFade.show();
  if (isPhone) hintFade.show();
}

const showTilt = tilt => document.querySelectorAll('.tilt-pad').forEach(pad => {
  for (const axis of ['pitch', 'roll']) pad.style.setProperty(`--${axis}`, Math.max(-1, Math.min(1, tilt[axis] / FULL_SCALE_DEG)));
});

function updateController(tilt) {
  const { link, calibration, diagnostic } = board.status();
  const { connected, needsAction, short, detail } = describeController({ link, calibration, diagnostic });
  const source = connected ? 'Tilt controller' : 'Keyboard', says = connected && keyboard.isHeld() ? 'Keyboard steering' : short;
  setText('source', source);
  setText('source-status', says);
  $('controller-status').classList.toggle('keyboard', !connected);
  controllerFade.update(`${source}: ${says}`, needsAction);
  $('source-status').classList.toggle('needs-action', needsAction);
  setText('board-status', detail);
  setText('start-board', link === 'off' || link === 'unsupported' ? '' : detail);
  for (const id of ['connect', 'start-connect']) {
    setText(id, connected ? 'Disconnect board' : 'Connect board');
    $(id).disabled = link === 'opening' || link === 'closing';
  }
  $('connect').classList.toggle('primary', !connected);
  $('board-actions').hidden = link === 'unsupported';
  $('calibrate').disabled = link !== 'live' || calibration === 'running';
  showTilt(tilt);
  setText('pitch', `${signed(tilt.pitch)}°`);
  setText('roll', `${signed(tilt.roll)}°`);
}

// ---------------------------------------------------------------- steering a phone
const HINT_ENDS_AT = 3; // m/s
const hintFade = createFade($('hint')), tipFade = createFade($('level-tip')), wakeLock = createWakeLock(window);
let steering = 'joystick', hasSetOff = false, hasTipped = false;

function steerBy(kind) {
  steering = document.body.dataset.steering = kind;
  for (const button of $('steering').querySelectorAll('button')) button.setAttribute('aria-pressed', button.dataset.steering === kind);
  setText('menu-steering', kind === 'tilt' ? 'Use joystick' : 'Use tilt');
}

function chooseSteering(kind) {
  steerBy(kind);
  saveSteering(storage, kind);
  if (playing && kind === 'tilt') phoneTilt.start();
}

function updatePhone() {
  const { link, calibration } = phoneTilt.status();
  if (playing && steering === 'tilt' && (link === 'denied' || link === 'missing')) steerBy('joystick'); // not remembered, so the next visit tries again
  const { hint, needsAction } = describePhone({ steering, link, calibration });
  hasSetOff ||= Math.abs(boat.speed) > HINT_ENDS_AT;
  setText('hint', hint);
  hintFade.update(hint, needsAction || !hasSetOff);
  if (!hasTipped && playing && !menu.open && steering === 'tilt' && link === 'live' && calibration === 'done') {
    hasTipped = true;
    tipFade.show();
  }
}

function updateSpeed() {
  const speed = Math.abs(boat.speed);
  setText('speed', speed.toFixed(1));
  setText('speed-label', boat.speed < -0.05 ? 'Reverse' : 'Speed');
  $('speed-bar').firstElementChild.style.transform = `scaleX(${speed / topOf(boat)})`;
  if (isPhone) return;
  setText('hint', describeController(board.status()).connected
    ? 'Dip the front edge to go. Tip left or right to steer. Drag to look around.'
    : 'Hold W to go. Steer with A and D. Drag to look around.');
  if (speed > HINT_ENDS_AT) $('hint').classList.add('done');
}

// ---------------------------------------------------------------- other boats
let offered = null; // the boat that is close enough to step into

/** The button for it. It keeps its words while it fades out. */
function updateOffer() {
  const offer = playing ? fleet.offer(boat) : null;
  if (offer === offered) return;
  offered = offer;
  $('switch').classList.toggle('shown', Boolean(offer));
  if (!offer) return;
  $('switch').dataset.boat = offer.kind;
  setText('switch-name', `Switch to ${offer.kind} boat`);
  setText('switch-speed', `${topOf(offer)} m/s`);
}

/** The camera glides over while the player already steers the new boat. */
function switchBoat() {
  if (!offered || document.querySelector('dialog[open]')) return;
  const left = boat;
  boat = fleet.swap(boat, offered);
  paintAs(boat.kind);
  Object.assign(crossing, { x: left.x - boat.x, z: left.z - boat.z });
  crossed = lessMotion.matches ? 1 : 0;
  const swing = chaseHeading - boat.heading;
  chaseHeading = lessMotion.matches ? boat.heading : boat.heading + Math.atan2(Math.sin(swing), Math.cos(swing)); // the short way round
  helm = turn = trim = 0;
  ride = waves.ride(boat, t);
  playLog.switchTo(boat.kind, boat);
  // So it is theirs next time, also when they close the game right away, and a blue boat is celebrated at once.
  if (user || boat.kind === 'blue') playReports.flush();
  updateOffer();
}

/** What an account last sailed. Everybody else has the first boat. */
function takeSavedBoat() {
  if (playing) return;
  boat = { ...boat, kind: isBoat(user?.boat) ? user.boat : FIRST_BOAT };
  paintAs(boat.kind);
}

const EDGE_NOTICE = 15; // metres
function updateWhereabouts() {
  const { left, right, top, bottom } = world.bounds;
  const atEdge = Math.min(boat.x - left, right - boat.x, boat.z - top, bottom - boat.z) < EDGE_NOTICE;
  const { creek, place } = world.nameAt(boat.x, boat.z);
  const names = [atEdge && 'Edge of the map', creek, `Near ${place}`].filter(Boolean);
  setText('creek', names[0]);
  setText('place', place && names.length > 1 ? names.at(-1) : '');
  whereaboutsFade.update(`${$('creek').textContent}, ${$('place').textContent}`, atEdge);
}

// ---------------------------------------------------------------- navigation
const LEFT_BEHIND = 60; // metres from the destination at which the arrival message goes away
const ASIDE = Math.PI / 3;    // radians of looking around from which the turn marker is hidden
let destination = null, route = null, side = 0;
let arrival = null; // the trip that has just ended, until it is celebrated
const unlocks = []; // achievements, until they are celebrated
let unlocksKnown = Promise.resolve(); // the profile with them

const overview = createOverview(world, {
  canvas: $('chart'), ground: mapGround, onPick: sailTo, onMiss: () => showPlaces(false), isStill: () => lessMotion.matches,
  onHover: place => placeButtons.forEach((button, p) => button.classList.toggle('hovered', p === place)),
  isDiscovered: name => logbook.has(name),
});
const placeButtons = new Map(world.places.filter(p => p.water).map(place => {
  const button = Object.assign(document.createElement('button'), { type: 'button', textContent: place.name });
  button.addEventListener('click', () => {
    sailTo(place);
    showPlaces(false);
    overview.showWay(boat, place, wayAhead());
  });
  for (const type of ['pointerenter', 'focus']) button.addEventListener(type, () => overview.hover(place));
  for (const type of ['pointerleave', 'blur']) button.addEventListener(type, () => overview.hover(null));
  const item = document.createElement('li');
  item.append(button);
  $(place.kind === 'neighbourhood' ? 'neighbourhoods' : 'towns').append(item);
  return [place, button];
}));

/** In the list of places. */
function markDiscovered() {
  for (const [{ name }, button] of placeButtons) {
    const isDiscovered = logbook.has(name);
    button.classList.toggle('discovered', isDiscovered);
    if (isDiscovered) button.setAttribute('aria-label', `${name}, discovered`);
    else button.removeAttribute('aria-label');
  }
}

const miniMap = createMiniMap(world, $('mini-map-canvas'));
const wayAhead = () => route?.path(boat.x, boat.z) ?? [];

function sailTo(place) {
  if (route && place === destination) return; // already on the way, and the trip goes on
  discoveredOnTheWay = null;
  destination = place;
  route = place && planRoute(world, place.water);
  if (route) {
    destinationMarker.position.set(route.goal.x, 0, route.goal.z);
    playLog.headFor(route.distance(boat.x, boat.z));
  }
  for (const [p, button] of placeButtons) button.setAttribute('aria-pressed', p === place);
  updateGuide();
}

function updateGuide() {
  const arrived = destination && !route;
  if (arrived && Math.hypot(destination.water.x - boat.x, destination.water.z - boat.z) > LEFT_BEHIND) return sailTo(null);
  const metres = route ? formatDistance(route.distance(boat.x, boat.z)) : '';
  setText('guide-label', !destination ? 'No destination' : arrived ? 'You have arrived' : 'Heading to');
  setText('destination', destination?.name ?? 'Pick one on the map');
  setText('distance', metres);
  $('open-map').classList.toggle('arrived', Boolean(arrived));
  if (!arrived) setText('announcement', '');
  setText('map-destination', !destination ? 'Nowhere picked yet' : arrived ? `You have arrived at ${destination.name}` : `To ${destination.name}`);
  setText('map-distance', metres ? `${metres} along the creeks` : destination ? '' : 'Pick a place to see the way there');
  $('stop').hidden = !route;
}

const logbook = createLogbook(storage, [...placeButtons.keys()].map(({ name }) => name));
const arrivalFade = createFade($('arrival')), unlockedFade = createFade($('unlocked'));
const CARD_MS = SHOWN_MS + 600; // until it has faded out
const ON_ONE_CARD = 3;          // achievements that fit side by side on a small phone
let unlockedUntil = 0, cardUntil = 0;

/** Confetti, a chime and a card that goes away by itself. The boat sails on. */
function celebrate({ name, seconds, metres }) {
  arrival = null;
  $('arrival-new').hidden = !(logbook.add(name) || discoveredOnTheWay === name);
  const facts = { time: formatTime(seconds), sailed: formatDistance(metres), places: `${logbook.count()} of ${placeButtons.size}` };
  setText('arrival-title', `You reached ${name}!`);
  for (const [fact, text] of Object.entries(facts)) setText(`arrival-${fact}`, text);
  setText('announcement', `You reached ${name}! ${$('arrival-new').hidden ? '' : 'New place discovered. '}Trip time ${facts.time}, sailed ${facts.sailed}, places visited ${facts.places}.`);
  arrivalFade.show();
  cheer();
  share.offer({ place: name, metres });
}

function celebrateUnlocks() {
  const news = unlocks.splice(0, ON_ONE_CARD);
  $('unlocked-badges').replaceChildren(...news.map(achievement => createBadge(achievement)));
  setText('unlock-announcement', `Achievement unlocked: ${news.map(({ name }) => name).join(', ')}`);
  unlockedFade.show();
  cheer();
  unlockedUntil = cardUntil;
  // The distance is all they ever sailed, once the server has said it.
  unlocksKnown.then(() => share.offer({ achievements: news, metres: profile.sailed() ?? playLog.totals().metres }));
}

function cheer() {
  cardUntil = performance.now() + CARD_MS;
  sound.chime();
  if (!lessMotion.matches) celebration.start(boat);
}

/** The server has granted them. */
function onUnlock(ids) {
  unlocks.push(...ACHIEVEMENTS.filter(({ id }) => ids.includes(id)));
  unlocksKnown = profile.refresh();
}

/** One card at a time. An achievement also waits when the boat may arrive before its card is gone. */
function celebrateNext() {
  const now = performance.now();
  if (mapDialog.open || now < unlockedUntil) return;
  if (arrival) return celebrate(arrival);
  const isArriving = route && route.distance(boat.x, boat.z) - ARRIVAL_RANGE < Math.abs(boat.speed) * CARD_MS / 1000;
  if (unlocks.length && now >= cardUntil && !isArriving) celebrateUnlocks();
}

function followRoute(dt, t) {
  if (route && route.distance(boat.x, boat.z) <= ARRIVAL_RANGE) {
    const { name } = destination, trip = playLog.arriveAt(name);
    route = null;
    if (trip) {
      arrival = { ...trip, name };
      playReports.flush(); // so it is on the profile right away
    } else setText('announcement', `You have arrived at ${name}`);
    updateGuide();
  }
  celebrateNext();
  destinationMarker.visible = Boolean(route);
  const way = wayAhead(), lead = trail.update(route, way, boat, camera.position, dt, lessMotion.matches);
  miniMap.draw(boat, chaseHeading + look.yaw, destination, way, world.places.filter(({ name, water }) => water && logbook.has(name)));
  // The marker says which way to steer, so it goes by the view behind the boat. While the player looks aside its left and right would mislead.
  const { distance } = chaseView(boat.speed / MAX_FORWARD, 0), halfWidth = Math.atan(Math.tan(camera.fov * Math.PI / 360) * camera.aspect);
  const eye = { x: boat.x - Math.sin(chaseHeading) * distance, z: boat.z + Math.cos(chaseHeading) * distance, heading: chaseHeading, halfWidth };
  side = lead && Math.abs(look.yaw) < ASIDE ? turnSide(eye, boat, lead, route.aim(boat.x, boat.z), side) : 0;
  $('turn').classList.toggle('shown', side !== 0);
  if (side) $('turn').dataset.side = side < 0 ? 'left' : 'right';
  if (!route) return;
  destinationMarker.position.y = waves.heightAt(route.goal.x, route.goal.z, t);
}

$('stop').addEventListener('click', () => sailTo(null));

function updatePanels() {
  updateWhereabouts();
  updateGuide();
}
updatePanels();
setInterval(updatePanels, 250);

// ---------------------------------------------------------------- screens
const menu = $('menu'), mapDialog = $('map');
let playing = false;

function startGame() {
  playing = true;
  document.body.dataset.screen = 'play';
  document.activeElement.blur();
  showStatus();
  playReports.start(player.introduction());
  sound.start();
  if (!isPhone) return;
  wakeLock.set(true);
  if (steering === 'tilt') phoneTilt.start();
}

let user = null; // who is signed in
/** Only a name that the player chose goes on a picture, never the one from Google or X. */
async function nameForCard() {
  if (!user) return player.guestName();
  try {
    const { you } = await ask('/api/play/leaderboard');
    return you.isHidden ? null : you.name ?? you.username ?? player.formerName();
  } catch {
    return player.formerName();
  }
}
const share = createShare({ getName: nameForCard, isPhone });
const profile = createProfileScreen({ ask, logbook, share, placeCount: placeButtons.size, getName: () => user?.name || player.guestName() || 'Player' });
const playerScreen = createPlayerScreen({
  player, start: startGame, isPhone, showProfile: profile.open,
  async forget() {
    await ask('/api/play/forget', {});
    profile.clear();
    share.withdraw();
  },
  async saveLeaderboardName(name) {
    await ask('/api/play/leaderboard-name', { name });
    const shown = cleanName(name);
    if (shown) {
      user = { ...user, name: shown };
      (await accountScreen)?.rename(shown);
    }
  },
});
const leaderboard = createLeaderboardScreen({ ask, player, flush: () => playReports.flush(), chooseName: playerScreen.askLeaderboardName });

/** The pause menu, or from the start screen the same controls without the game's own items. */
function openMenu() {
  menu.dataset.from = playing ? 'play' : 'start';
  $('menu-title').textContent = playing ? 'Paused' : 'Controls';
  $('resume-label').textContent = playing ? 'Resume' : 'Back';
  wakeLock.set(false);
  $('menu-items').classList.remove('lit'); // so the light appears in place, not on its way from the last item
  menu.showModal();
}

function openMap() {
  menu.close();
  showPlaces(false);
  mapDialog.showModal();
  if (isPhone) document.activeElement.blur(); // Safari puts the keyboard's ring around the first button
  overview.open(boat, destination, wayAhead());
}

function showPlaces(shown) {
  markDiscovered();
  const hadFocus = $('places').contains(document.activeElement);
  $('places').hidden = !shown;
  $('open-places').setAttribute('aria-expanded', shown);
  if (shown) $('close-places').focus();
  else if (hadFocus) $('open-places').focus();
}

function resetAndResume() {
  menu.close();
  reset();
}

function calibratePhone() {
  menu.close();
  phoneTilt.start();
}

function swapSteering() {
  menu.close();
  chooseSteering(steering === 'tilt' ? 'joystick' : 'tilt');
}

for (const [id, action] of Object.entries({
  play: playerScreen.play, 'open-controls': openMenu, 'open-menu': openMenu, resume: () => menu.close(),
  'open-map': openMap, 'mini-map': openMap, 'menu-map': openMap, 'close-map': () => mapDialog.close(),
  'open-places': () => showPlaces(true), 'close-places': () => showPlaces(false),
  'find-boat': () => overview.findBoat(boat), 'zoom-in': overview.zoomIn, 'zoom-out': overview.zoomOut, reset: resetAndResume,
  'phone-level': calibratePhone, 'menu-level': calibratePhone, 'menu-steering': swapSteering,
  switch: () => { $('switch').blur(); switchBoat(); }, mute: toggleMuted, 'menu-mute': toggleMuted, connect: toggleBoard, calibrate: () => board.calibrate(),
  // Where the browser cannot connect, the controls say why.
  'start-connect': () => (board.status().link === 'unsupported' ? openMenu() : toggleBoard()),
})) $(id).addEventListener('click', action);

if (isPhone) {
  steerBy(savedSteering(storage));
  for (const button of $('steering').querySelectorAll('button')) button.addEventListener('click', () => chooseSteering(button.dataset.steering));
  $('turn-screen').hidden = !canHoldLandscape(window);
  $('turn-screen').addEventListener('click', () => holdLandscape(window));
  menu.addEventListener('close', () => wakeLock.set(playing));
  // Any tap that starts the game or leads back to the boat. The back gesture leaves full screen, so once is not enough.
  document.addEventListener('click', () => {
    if (playing && !menu.open && !mapDialog.open) holdLandscape(window);
  });
}

const accountScreen = showAccount({
  isPlaying: () => playing,
  showProfile: profile.open,
  onUser(next) {
    user = next;
    takeSavedBoat();
    if (!user && !player.guestName()) profile.clear(); // a sign-in that ran out left its places here
    playerScreen.update(user);
    leaderboard.offer();
    profile.refresh();
  },
  onLeave() {
    user = null;
    takeSavedBoat();
    playerScreen.update(null);
    profile.clear();
    share.withdraw();
    playReports.stop(); // the game goes on, uncounted
  },
});
showHomeScreenGuide(window);

addEventListener('keydown', event => {
  if (event.metaKey || event.ctrlKey || event.altKey) return;
  if (event.code === 'KeyC' && !event.repeat) board.calibrate();
  if (!playing) {
    if (!isStartKey(event, { body: document.body, isDialogOpen: Boolean(document.querySelector('dialog[open]')) })) return;
    event.preventDefault(); // or it would also press what the dialog focuses
    playerScreen.play();
    return;
  }
  if (event.code === 'KeyR') resetAndResume();
  if (event.code === 'KeyE' && !event.repeat) switchBoat();
  if (event.code === 'KeyM' && !event.repeat) openMap();
  if (event.code === 'Escape' && !event.repeat && !menu.open) {
    event.preventDefault(); // or the browser would close the menu again
    openMenu();
  }
});
menu.addEventListener('keydown', event => {
  if (event.code === 'Escape' && event.repeat) event.preventDefault();
  const step = { ArrowDown: 1, ArrowUp: -1 }[event.code];
  if (!step) return;
  event.stopPropagation();
  event.preventDefault();
  const items = [...$('menu-items').children].filter(item => item.offsetParent);
  items.at((items.indexOf(document.activeElement) + step + items.length) % items.length).focus();
});
// One item is lit at a time, whether the player uses the mouse or the arrows.
for (const item of $('menu-items').children) item.addEventListener('pointerenter', () => item.focus());
function lightItem({ target }) {
  const list = $('menu-items');
  list.style.setProperty('--light-top', `${target.offsetTop}px`);
  list.style.setProperty('--light-height', `${target.offsetHeight}px`);
  void list.offsetWidth; // place it before it can glide
  list.classList.add('lit');
}
$('menu-items').addEventListener('focusin', lightItem);
$('menu-items').addEventListener('focusout', event => {
  if (!$('menu-items').contains(event.relatedTarget)) $('menu-items').classList.remove('lit');
});
addEventListener('resize', () => {
  if ($('menu-items').contains(document.activeElement)) lightItem({ target: document.activeElement });
});
showPressedKeys(window, $('keys').querySelectorAll('kbd'));
// Coming back to the boat shows again what had faded.
for (const dialog of [menu, mapDialog]) dialog.addEventListener('close', showStatus);
mapDialog.addEventListener('keydown', event => {
  // The game must not steer or reset behind the map.
  event.stopPropagation();
  if (event.code === 'KeyM' && !event.repeat) mapDialog.close();
  if (event.code === 'Escape' && !$('places').hidden) {
    event.preventDefault(); // or the map would close with the list
    showPlaces(false);
  }
});

// ---------------------------------------------------------------- camera
const ORBIT_SPEED = 0.03;    // rad/s around the boat on the start screen
const SWOOP_S = 2.4;         // from the start screen to behind the boat
const lessMotion = matchMedia('(prefers-reduced-motion: reduce)');
const CROSS_S = 1.2;         // from one boat to another
const crossing = { x: 0, z: 0 }; // metres from the new boat back to the old one
let crossed = 1;             // progress from 0 to 1
let swing = 2.9, swoop = 0;  // radians away from behind the boat, and progress from 0 to 1
const look = createFreeLook();
createGestures(renderer.domElement, {
  canStart: () => playing,
  onStart: look.hold,
  onMove({ dx, dy }) {
    look.drag(dx / stage.width, dy / stage.height);
    document.body.classList.add('looking');
  },
  onEnd() {
    look.release();
    document.body.classList.remove('looking');
  },
});
// Two fingers never zoom the page: on phones they steer and look around, and on the map they zoom the map. Only Safari needs to be told.
if (isPhone) document.addEventListener('gesturestart', event => event.preventDefault());

/** Behind the boat while playing. On the start screen it circles wider, with the boat beside the menu. */
function placeCamera(dt) {
  if (!lessMotion.matches && !playing) swing += ORBIT_SPEED * dt;
  if (swing > Math.PI) swing -= 2 * Math.PI; // so the swoop takes the short way round
  swoop = playing ? Math.min(1, lessMotion.matches ? 1 : swoop + dt / SWOOP_S) : 0;
  const near = THREE.MathUtils.smootherstep(swoop, 0, 1), wide = 1 - near;
  look.update(dt, lessMotion.matches);
  const yaw = chaseHeading + swing * wide + look.yaw;
  const chase = chaseView(boat.speed / MAX_FORWARD, turn, lessMotion.matches, look);
  const distance = chase.distance * near + 17 * wide;
  crossed = Math.min(1, crossed + dt / CROSS_S);
  const behind = 1 - THREE.MathUtils.smootherstep(crossed, 0, 1), x = boat.x + crossing.x * behind, z = boat.z + crossing.z * behind;
  camera.position.set(x - Math.sin(yaw) * distance, chase.height * near + 6.5 * wide, z + Math.cos(yaw) * distance);
  camera.lookAt(x + Math.sin(yaw) * 5, chase.aim * near + 2.2 * wide, z - Math.cos(yaw) * 5);
  camera.rotateZ(-chase.lean * near);
  camera.fov = chase.fov * near + 52 * wide;
  const { width, height } = stage, aside = isPhone || width > 860 ? 0.21 * wide : 0;
  camera.setViewOffset(width, height, -aside * width, 0, width, height);
}

const levels = DETAIL.levels.filter(({ sharpness }) => sharpness <= 1 || devicePixelRatio > 1);
const quality = createQuality(levels, ({ mirror }) => water.setMirrored(mirror));

const MAP_SHARPNESS = 2; // the map costs little to draw, and its thin lines show every pixel
/** Right before drawing, because a new size empties the picture. */
function fitPicture() {
  const ratio = Math.min(devicePixelRatio, mapDialog.open ? MAP_SHARPNESS : levels[quality.level()].sharpness);
  if (ratio !== renderer.getPixelRatio()) renderer.setPixelRatio(ratio);
  if (stage.measure()) renderer.setSize(stage.width, stage.height, false);
}
const stage = createStage(document.body, window);
fitPicture();

const clock = new THREE.Clock();
const upright = matchMedia('(orientation: portrait)');
let t = 0;
function animate() {
  requestAnimationFrame(animate);
  const elapsed = clock.getDelta(), dt = Math.min(elapsed, 0.05);
  if (isPhone && upright.matches) return sound.update(boat.speed, 0, false); // the screen asks to turn the phone, and the game waits
  const chosen = !isPhone ? board : steering === 'tilt' ? phoneTilt : joystick;
  const tilt = (keyboard.isHeld() ? keyboard : chosen).read();
  if (isPhone) updatePhone();
  else updateController(tilt);
  const paused = playing && menu.open;
  const controls = playing && !mapDialog.open && !share.isOpen() ? controlsFromTilt(tilt, chosen === phoneTilt ? PHONE_THROTTLE : undefined) : { throttle: 0, steer: 0 };
  fitPicture();
  if (!paused) advance(dt, elapsed, controls);
  else placeCamera(0); // the phone may have turned meanwhile
  sound.update(boat.speed, controls.throttle, !paused && !document.hidden);
  if (mapDialog.open) return overview.draw(renderer, boat, destination, wayAhead(), dt);
  quality.update(elapsed * 1000);
  water.reflect(renderer, scene, camera);
  renderer.render(scene, camera);
}

/** @param elapsed the real length of the frame, which `dt` limits */
function advance(dt, elapsed, controls) {
  t += dt;
  const before = boat;
  boat = sailBoat(boat, controls, dt, fleet.around(boat));
  if (playing && playLog.sail(before, boat, elapsed, controls.throttle === 0 && !mapDialog.open)) playReports.flush();

  // The hull leans into turns, and the bow rises as the engine pushes and settles as the speed catches up.
  const ease = 1 - Math.exp(-dt * 5), way = boat.speed / topOf(boat);
  turn += (controls.steer * Math.min(1, Math.abs(boat.speed) / 8) - turn) * ease;
  trim += (way * 0.05 + (controls.throttle - way) * 0.09 - trim) * ease;
  helm += (controls.steer - helm) * (1 - Math.exp(-dt * 9));
  const settle = 1 - Math.exp(-dt * 9), rest = waves.ride(boat, t);
  for (const part in ride) ride[part] += (rest[part] - ride[part]) * settle;
  boatModel.position.set(boat.x, ride.height + 0.06, boat.z);
  boatModel.rotation.set(trim + ride.pitch, -boat.heading, ride.roll - turn * 0.28);
  steerModel(helm);

  chaseHeading += (boat.heading - chaseHeading) * (1 - Math.exp(-dt * 2.6));
  placeCamera(dt);
  sunlight.target.position.copy(boatModel.position);
  sunlight.position.copy(boatModel.position).addScaledVector(SUN, 30);

  followRoute(dt, t);
  water.update(boat.x, boat.z, t);
  wake.update(boat, dt);
  celebration.update(boat, ride.height, dt);
  land.update(boat.x, boat.z, t, waves, camera.position);
  birds.update(boat, t, dt);
  updateSpeed();
  updateOffer();
}
// No frames are drawn in a hidden tab, so the sound has to be told here.
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) return;
  sound.update(boat.speed, 0, false);
  playReports.flush();
});
updateMuteButtons();
mapGround.prepare(renderer);
renderer.compile(scene, camera); // also what is not in view yet, or it would hold up a frame later
animate();

$('play-label').textContent = 'Start Game';
$('play').disabled = false;
if (!isPhone) $('play').focus(); // for Enter and Space
