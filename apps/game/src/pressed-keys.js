/** Puts the class `down` on each key cap while its key is held. */
export function showPressedKeys(target, caps) {
  const byCode = new Map([...caps].map(cap => [cap.dataset.code, cap]));
  const releaseAll = () => byCode.forEach(cap => cap.classList.remove('down'));

  // Captured, because the menu keeps the arrow keys from travelling further.
  target.addEventListener('keydown', event => {
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    byCode.get(event.code)?.classList.add('down');
  }, true);
  target.addEventListener('keyup', event => {
    // macOS sends no keyup for a key let go while Command is held.
    if (event.key === 'Meta') releaseAll();
    else byCode.get(event.code)?.classList.remove('down');
  }, true);
  target.addEventListener('blur', releaseAll);
}
