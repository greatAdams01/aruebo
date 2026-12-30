/** The full map: land and water under a canvas with the creeks, place names, the boat and its route, moved by drags, pinches and the wheel. */

import { createGestures } from './gestures.js';
import { drawBoat, drawDestination, drawDiscovered, FONT, HALO, INK, ORANGE, PAPER as NAME, strokeRoute, YELLOW } from './map-style.js';
import { boxOf, layOutNames, placeStyle } from './map-names.js';
import { createMapView } from './map-view.js';

const CREEK = '#dbe4df', FAINT = '#8d9494';
const PICK_RANGE = 22;                       // CSS pixels from a place that still pick it
const CLOSE = 0.9;                           // pixels per metre at which the map shows the boat's surroundings
const STEP = 1.6;                            // zoom of one press on a button
const WHEEL = 0.0018, TRACKPAD_PINCH = 0.01; // zoom per pixel that the wheel turns
const FADE = 9;                              // 1/s at which names come and go
const LINE = 16, NOTCH = 160;                // pixels in a line, for browsers that count those, and the most one event may turn
const FONTS = { large: `800 15px ${FONT}`, small: `600 12px ${FONT}`, creek: `italic 600 13px ${FONT}`, boat: `800 13px ${FONT}` };

/** `isStill()` is true for players who asked for less motion, and `isDiscovered(name)` for a place that the player has arrived at. */
export function createOverview(world, { canvas, ground, onPick, onMiss, onHover, isStill, isDiscovered = () => false }) {
  const ctx = canvas.getContext('2d'), view = createMapView(world.bounds), creeks = new Path2D(), stamps = new Map();
  const dots = world.places.map(place => ({ place, color: place.water ? NAME : FAINT, radius: place.water ? 3.5 : 2 }));
  let ratio = 0, names = null, hovered = null;
  for (const line of world.creeks.flatMap(creek => creek.lines)) line.forEach(([x, z], i) => creeks[i ? 'lineTo' : 'moveTo'](x, z));

  const measure = (text, style) => {
    ctx.font = FONTS[style];
    return ctx.measureText(text).width;
  };

  /** Text with its dark edge as a picture, because writing it anew for every frame is slow on phones. */
  function stampOf(text, style, color) {
    const key = `${style} ${color} ${text}`;
    if (!stamps.has(key)) {
      const width = Math.ceil(measure(text, style)) + 8, height = 24, sheet = Object.assign(document.createElement('canvas'), { width: width * ratio, height: height * ratio });
      const g = sheet.getContext('2d');
      g.scale(ratio, ratio);
      Object.assign(g, { font: FONTS[style], textAlign: 'center', textBaseline: 'middle', lineJoin: 'round', lineWidth: 4, strokeStyle: HALO, fillStyle: color });
      g.strokeText(text, width / 2, height / 2);
      g.fillText(text, width / 2, height / 2);
      stamps.set(key, { sheet, width, height });
    }
    return stamps.get(key);
  }

  function write(text, style, color, x, y) {
    const { sheet, width, height } = stampOf(text, style, color), whole = value => Math.round(value * ratio) / ratio;
    ctx.drawImage(sheet, whole(x - width / 2), whole(y - height / 2), width, height);
  }

  function fit() {
    const wanted = Math.min(devicePixelRatio, 2);
    if (!view.resize(canvas.clientWidth, canvas.clientHeight) && ratio === wanted) return;
    if (ratio !== wanted) stamps.clear();
    ratio = wanted;
    canvas.width = Math.round(view.width * ratio);
    canvas.height = Math.round(view.height * ratio);
  }

  const isInView = ([x, y], margin) => x > -margin && y > -margin && x < view.width + margin && y < view.height + margin;

  function drawPicked(place) {
    const [x, y] = view.toScreen(place), { dx, dy } = names.find(name => name.place === place) ?? { dx: 0, dy: -20 };
    drawDestination(ctx, x, y);
    const half = measure(place.name, placeStyle(place)) / 2;
    ctx.fillStyle = isDiscovered(place.name) ? ORANGE : YELLOW;
    ctx.beginPath();
    ctx.roundRect(x + dx - half - 6, y + dy - 11, 2 * half + 12, 22, 6);
    ctx.fill();
    Object.assign(ctx, { fillStyle: INK, textAlign: 'center', textBaseline: 'middle' });
    ctx.fillText(place.name, x + dx, y + dy);
  }

  /** Call for every frame while the map is open. */
  function draw(renderer, boat, destination, path, dt) {
    if (!canvas.clientWidth || !canvas.clientHeight) return;
    fit();
    view.update(dt);
    names ??= layOutNames(world, measure).map(name => ({ ...name, shown: 0 }));
    ground.draw(renderer, view);

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    const { scale } = view, [left, top] = view.toScreen({ x: 0, z: 0 });
    ctx.setTransform(ratio * scale, 0, 0, ratio * scale, ratio * left, ratio * top);
    ctx.lineCap = ctx.lineJoin = 'round';
    // Close by the water itself shows the way, so the line steps back.
    const strong = 1 - 0.75 * Math.max(0, Math.min(1, (scale - 0.4) / 0.8));
    for (const [width, alpha] of [[9, 0.16], [2.5, 0.85]]) {
      Object.assign(ctx, { lineWidth: width / scale, globalAlpha: alpha * strong, strokeStyle: CREEK });
      ctx.stroke(creeks);
    }
    ctx.globalAlpha = 1;
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    if (path.length) {
      ctx.beginPath();
      [boat, ...path].forEach((point, i) => ctx[i ? 'lineTo' : 'moveTo'](...view.toScreen(point)));
      strokeRoute(ctx, 3);
    }
    for (const { place, color, radius } of dots) {
      const at = view.toScreen(place);
      if (!isInView(at, 10) || isDiscovered(place.name)) continue;
      ctx.beginPath();
      ctx.arc(...at, radius, 0, 2 * Math.PI);
      Object.assign(ctx, { fillStyle: color, strokeStyle: HALO, lineWidth: 2 });
      ctx.stroke();
      ctx.fill();
    }
    for (const { place } of dots) { // on top of the dots of places nearby
      const at = view.toScreen(place);
      if (isInView(at, 10) && isDiscovered(place.name)) drawDiscovered(ctx, ...at);
    }
    for (const name of names) {
      name.shown += (Number(scale >= name.from) - name.shown) * (1 - Math.exp(-dt * FADE));
      const [x, y] = view.toScreen(name);
      if (name.shown < 0.02 || !isInView([x + name.dx, y + name.dy], name.half)) continue;
      ctx.globalAlpha = name.shown > 0.98 ? 1 : name.shown;
      write(name.text, name.style, name.creek ? CREEK : isDiscovered(name.text) ? ORANGE : name.place.water ? NAME : FAINT, x + name.dx, y + name.dy);
    }
    ctx.globalAlpha = 1;
    for (const place of new Set([destination, hovered])) if (place) drawPicked(place);

    const [x, y] = view.toScreen(boat);
    drawBoat(ctx, x, y, boat.heading);
    write('You', 'boat', NAME, x, y + 22);
  }

  // -------------------------------------------------------------- picking and moving
  /** The closest place, or the one whose name is there. */
  function placeAt(x, y) {
    let best = null, bestDistance = PICK_RANGE;
    for (const { place } of dots) {
      if (!place.water) continue;
      const [px, py] = view.toScreen(place), distance = Math.hypot(px - x, py - y);
      if (distance < bestDistance) [best, bestDistance] = [place, distance];
    }
    const [left, top] = view.toScreen({ x: 0, z: 0 });
    return best ?? names?.find(name => {
      if (!name.place?.water || view.scale < name.from) return false;
      const box = boxOf(name, view.scale);
      return x - left > box.left && x - left < box.right && y - top > box.top && y - top < box.bottom;
    })?.place ?? null;
  }

  const hover = place => {
    if (place === hovered) return;
    hovered = place;
    onHover(place);
  };

  const gestures = createGestures(canvas, {
    onStart: view.stop,
    onMove({ x, y, dx, dy, factor }) {
      hover(null);
      canvas.style.cursor = 'grabbing';
      view.drag(dx, dy, x, y, factor);
    },
    onTap({ x, y }) {
      const place = placeAt(x, y);
      if (place) onPick(place);
      else onMiss();
    },
    onEnd(speed) {
      canvas.style.cursor = '';
      if (!isStill()) view.fling(speed);
    },
  });
  canvas.addEventListener('pointermove', event => {
    if (event.pointerType !== 'mouse' || gestures.isHeld()) return;
    hover(placeAt(event.clientX, event.clientY));
    canvas.style.cursor = hovered ? 'pointer' : '';
  });
  canvas.addEventListener('pointerleave', () => hover(null));

  canvas.addEventListener('wheel', event => {
    event.preventDefault(); // a pinch on a trackpad would zoom the page
    const turned = Math.max(-NOTCH, Math.min(NOTCH, event.deltaY * (event.deltaMode ? LINE : 1)));
    view.zoomBy(event.clientX, event.clientY, Math.exp(-turned * (event.ctrlKey ? TRACKPAD_PINCH : WHEEL)), isStill());
  }, { passive: false });
  // Safari tells of a pinch on a trackpad in its own way. On an iPhone it does so on top of the fingers.
  let spread = 1;
  canvas.addEventListener('gesturestart', () => { spread = 1; });
  canvas.addEventListener('gesturechange', event => {
    if (!gestures.isHeld()) view.drag(0, 0, event.clientX, event.clientY, event.scale / spread);
    spread = event.scale;
  });

  return {
    draw,
    hover,
    /** The whole way to the destination, or the world around the boat. */
    open(boat, destination, path) {
      fit();
      if (destination) view.show([boat, destination, ...path], CLOSE);
      else view.cover(boat);
    },
    showWay: (boat, destination, path) => view.glideTo([boat, destination, ...path], CLOSE, isStill()),
    findBoat: boat => view.glideTo([boat], Math.max(view.scale, CLOSE), isStill()),
    zoomIn: () => view.zoomBy(view.width / 2, view.height / 2, STEP, isStill()),
    zoomOut: () => view.zoomBy(view.width / 2, view.height / 2, 1 / STEP, isStill()),
  };
}
