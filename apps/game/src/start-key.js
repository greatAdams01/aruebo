/**
 * Whether a key press on the start screen means Start Game: Space or Enter with nothing picked. A button, link, field or dialog
 * that has the focus keeps the key to itself.
 */
export function isStartKey({ code, repeat, metaKey, ctrlKey, altKey, shiftKey, target }, { body, isDialogOpen }) {
  if (repeat || metaKey || ctrlKey || altKey || shiftKey || isDialogOpen || target !== body) return false;
  return code === 'Space' || code === 'Enter' || code === 'NumpadEnter';
}
