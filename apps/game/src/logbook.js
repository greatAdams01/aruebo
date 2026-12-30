const KEY = 'aruebo.places';

/**
 * The places that were discovered on this browser, for the maps, the card on arrival and the profile. The server counts for itself, see
 * play-log.js, and adds what was played elsewhere. What only this browser knows is never sent: the server could not check it.
 *
 * @param names every place there is
 */
export function createLogbook(storage, names) {
  let reached = new Set();
  try {
    const kept = JSON.parse(storage?.getItem(KEY)) ?? [];
    reached = new Set(names.filter(name => kept.includes(name)));
  } catch { /* blocked or damaged: start again */ }

  function keep() {
    try { storage?.setItem(KEY, JSON.stringify([...reached])); } catch { /* it lasts until the page closes */ }
  }

  return {
    /** Says whether the place is new. */
    add(name) {
      const isNew = !reached.has(name);
      reached.add(name);
      keep();
      return isNew;
    },
    /** Places that the server knows of. */
    addAll(places) {
      for (const name of names) if (places.includes(name)) reached.add(name);
      keep();
    },
    has: name => reached.has(name),
    count: () => reached.size,
    names: () => [...reached],
    /** For whoever plays here next. */
    clear() {
      reached.clear();
      try { storage?.removeItem(KEY); } catch { /* nothing was kept */ }
    },
  };
}
