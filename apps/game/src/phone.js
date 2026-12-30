/**
 * Who gets what: 'phone' is the game with touch and tilt controls and the lighter drawing, for phones and tablets, and 'desktop'
 * the one for the keyboard and the board. `?phone` in the address opens the phone version on any device, to try it out.
 */
export function versionFor({ isTouch, search }) {
  return isTouch || new URLSearchParams(search).has('phone') ? 'phone' : 'desktop';
}
