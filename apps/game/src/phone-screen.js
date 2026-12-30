/** Whether the browser can fill the screen and hold it in landscape. iPads can only fill it, and iPhones can do neither. */
export const canHoldLandscape = view => Boolean(view.document.documentElement.requestFullscreen && view.screen.orientation?.lock);

/**
 * Fills the screen and stops it from turning while the player tilts, as far as the browser can. Call it from a tap. Plain 'landscape' would still turn the
 * picture upside down when the far edge dips, so a phone that is already on its side is held the way it is.
 */
export async function holdLandscape(view) {
  const { document, screen } = view;
  if (!document.documentElement.requestFullscreen) return;
  try {
    if (!document.fullscreenElement) await document.documentElement.requestFullscreen({ navigationUI: 'hide' });
    if (canHoldLandscape(view)) await screen.orientation.lock(screen.orientation.type.startsWith('landscape') ? screen.orientation.type : 'landscape');
  } catch { /* the browser said no, and the game works without */ }
}

/** Keeps the screen on while wanted: someone who steers by tilting never touches it. */
export function createWakeLock(view) {
  const { document, navigator } = view;
  let isWanted = false, isAsking = false, lock = null;

  async function update() {
    if (isAsking) return;
    if (!isWanted) {
      lock?.release();
      lock = null;
    } else if (!document.hidden && (!lock || lock.released)) {
      isAsking = true;
      lock = await navigator.wakeLock?.request('screen').catch(() => null) ?? null;
      isAsking = false;
      if (!isWanted) update();
    }
  }
  document.addEventListener('visibilitychange', update); // the browser lets go when the tab is hidden
  return {
    set(wanted) {
      isWanted = wanted;
      update();
    },
  };
}
