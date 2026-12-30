import { loadMap } from './map-loader.js';
import { versionFor } from './phone.js';

// Not also `hover: none`: some Samsung phones say that they can hover.
const isTouch = matchMedia('(pointer: coarse)').matches;
document.documentElement.classList.add(versionFor({ isTouch, search: location.search })); // the page shows from here on
loadMap().catch(() => {}); // main.js says what went wrong
import('./main.js');
