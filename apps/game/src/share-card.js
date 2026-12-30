import { formatDistance } from './format.js';

export const SIZE = 1080; // pixels, a square

const INK = '#181D22', PAPER = '#F2EBDD', YELLOW = '#FFC907', LINE = '#C8C0B2';
const SANS = "'Manrope Latin', Manrope, Arial, sans-serif", MONO = "'Roboto Mono Latin', ui-monospace, monospace";
const MARGIN = 72, WIDTH = SIZE - 2 * MARGIN;
const WORDMARK = new URL('./wordmark.svg', import.meta.url).href;
const PATTERN = new URL('./carapace.svg', import.meta.url).href;

/** The address of the game as the player has it open. */
export const gameLink = location => new URL('./', location.href).href;

/**
 * What the picture and the post say. `brag` has a `place` or `achievements` or both after an arrival or an achievement, and from
 * the profile the number of places `reached`. `name` and `metres` are left out where they are not known.
 */
export function cardWords({ name, place, reached, placeCount, achievements = [], metres }) {
  const names = achievements.map(achievement => achievement.name);
  const [verb, titles] = place ? ['reached', [place]]
    : reached !== undefined ? ['reached', [`${reached} of ${placeCount} places`]] : ['unlocked', names];
  return {
    lead: name ? `${name} ${verb}` : verb[0].toUpperCase() + verb.slice(1),
    titles,
    badges: place ? achievements : [],
    distance: metres == null ? '' : formatDistance(metres),
    post: `I ${verb} ${titles.join(' and ')} in Aruebo.`,
  };
}

export const xPostLink = (text, link) => `https://x.com/intent/post?${new URLSearchParams({ text, url: link })}`;

const loadImage = url => new Promise(resolve => {
  const image = new Image();
  image.onload = () => resolve(image);
  image.onerror = () => resolve(null); // the card does without it
  image.src = url;
});

/** Writes one line, smaller if that is what it takes to fit. */
function write(context, text, x, y, size, { weight = 800, family = SANS, colour = PAPER, width = WIDTH } = {}) {
  const font = pixels => `${weight} ${pixels}px ${family}`;
  context.font = font(size);
  const wide = context.measureText(text).width;
  if (wide > width) context.font = font(Math.floor(size * width / wide));
  context.fillStyle = colour;
  context.fillText(text, x, y);
}

/** Draws the card and answers with it as a PNG. */
export async function drawCard(words, link, document = window.document) {
  const address = link.replace(/^https?:\/\//, '').replace(/\/$/, '');
  const letters = [words.lead, ...words.titles, address].join('');
  // For letters beyond the game's own, such as ẹ, the browser downloads the whole font first.
  const [wordmark, pattern] = await Promise.all([
    loadImage(WORDMARK), loadImage(PATTERN),
    ...[`800 100px ${SANS}`, `400 30px ${MONO}`].map(font => document.fonts.load(font, letters).catch(() => {})),
  ]);
  const canvas = Object.assign(document.createElement('canvas'), { width: SIZE, height: SIZE });
  const context = canvas.getContext('2d');
  context.fillStyle = INK;
  context.fillRect(0, 0, SIZE, SIZE);

  if (pattern) {
    const tall = SIZE * pattern.height / pattern.width;
    context.globalAlpha = 0.45;
    context.drawImage(pattern, 0, (260 - tall) / 2, SIZE, tall);
    context.globalAlpha = 1;
    const fade = context.createLinearGradient(0, 60, 0, 280);
    fade.addColorStop(0, 'rgb(24 29 34 / 0)');
    fade.addColorStop(1, INK);
    context.fillStyle = fade;
    context.fillRect(0, 60, SIZE, SIZE - 60);
  }
  if (wordmark) context.drawImage(wordmark, MARGIN, 190, 460, 460 * 154 / 727);

  context.textBaseline = 'alphabetic';
  write(context, words.lead, MARGIN, 420, 48, { weight: 600 });
  words.titles.slice(0, 3).forEach((title, i) => write(context, title, MARGIN, 540 + i * 104, words.titles.length > 1 ? 88 : 128));
  let y = 540 + (Math.min(words.titles.length, 3) - 1) * 104 + 56;
  context.fillStyle = YELLOW;
  context.fillRect(MARGIN, y, 96, 8);

  if (words.distance) {
    write(context, 'SAILED', MARGIN, 850, 28, { weight: 400, family: MONO, colour: LINE });
    write(context, words.distance, MARGIN, 930, 80, { colour: YELLOW, width: 360 });
  }
  words.badges.slice(0, 3).forEach(({ name, icon }, i) => {
    const x = 480, top = 930 - 72 - (Math.min(words.badges.length, 3) - 1 - i) * 92;
    context.fillStyle = YELLOW;
    context.beginPath();
    context.roundRect(x, top, 72, 72, [12, 12, 24, 12]);
    context.fill();
    context.save();
    context.translate(x + 12, top + 12);
    context.scale(2, 2); // the icons are drawn on 24 by 24
    Object.assign(context, { strokeStyle: INK, lineWidth: 2, lineCap: 'round', lineJoin: 'round' });
    context.stroke(new window.Path2D(icon));
    context.restore();
    write(context, name, x + 96, top + 50, 40, { width: SIZE - MARGIN - x - 96 });
  });

  context.fillStyle = YELLOW;
  context.fillRect(0, 976, SIZE, SIZE - 976);
  write(context, address, MARGIN, 1038, 32, { weight: 400, family: MONO, colour: INK });
  return new Promise((resolve, reject) => canvas.toBlob(blob => (blob ? resolve(blob) : reject(new Error('No picture'))), 'image/png'));
}
