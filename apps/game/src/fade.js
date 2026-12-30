export const SHOWN_MS = 5000;

/** Puts the class `faded` on an element a while after what it says last changed. `stay` keeps it in view. */
export function createFade(element) {
  let last, pinned = false, timer;

  function show() {
    clearTimeout(timer);
    element.classList.remove('faded');
    if (!pinned) timer = setTimeout(() => element.classList.add('faded'), SHOWN_MS);
  }

  function update(says, stay = false) {
    if (says === last && stay === pinned) return;
    last = says;
    pinned = stay;
    show();
  }

  return { show, update };
}
