/** How much is drawn. Phones get less of what costs most to draw and is hardest to see on a small screen. */

const DESKTOP = {
  waterCells: 256,                                    // across the surface of the water, and of the land
  landCells: 256,
  rippleCells: 256,                                   // across the tile of wind ripples
  wake: { cells: 512, metres: 0.2, longestStep: 1 / 55 }, // the patch of ripples behind the boat; longer steps would make them unstable
  trees: { near: 0, far: 1, range: 80 },              // which of the shapes in land.js, and metres to a grove from which it gets the far ones
  mirror: { scale: 0.5, samples: 4, trees: Infinity, birds: true }, // of the screen's resolution; metres to the last grove in it
  skyPixels: 1024,                                    // each side of the sky's cube
  shadowPixels: 1024,
  party: { confetti: 220, drops: 420 },               // pieces in the air on arrival
  // Best first. Sharper than 1.5 costs the M1 about 3 ms of the 16.7 in a frame and is hard to see in motion.
  levels: [{ sharpness: 1.5, mirror: true }, { sharpness: 1, mirror: true }, { sharpness: 1, mirror: false }],
};

const PHONE = {
  waterCells: 128,
  landCells: 160,
  rippleCells: 128,
  wake: { cells: 256, metres: 0.4, longestStep: 1 / 28 },
  trees: { near: 1, far: 2, range: 60 },
  mirror: { scale: 0.4, samples: 0, trees: 130, birds: false },
  skyPixels: 512,
  shadowPixels: 512,
  party: { confetti: 120, drops: 200 },
  levels: [{ sharpness: 1.5, mirror: true }, { sharpness: 1, mirror: true }, { sharpness: 1, mirror: false }, { sharpness: 0.75, mirror: false }],
};

export const isPhone = globalThis.document?.documentElement.classList.contains('phone') ?? false;
export const DETAIL = isPhone ? PHONE : DESKTOP;
