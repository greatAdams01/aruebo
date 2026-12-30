/** A list item with the achievement's icon and name. While it is `locked` it also says how to earn it. */
export function createBadge({ name, how, icon }, locked = false) {
  const badge = document.createElement('li'), says = (tag, text) => Object.assign(document.createElement(tag), { textContent: text });
  badge.className = locked ? 'badge locked' : 'badge';
  badge.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${icon}" /></svg>`;
  badge.append(says('strong', name));
  if (locked) badge.append(says('span', how));
  return badge;
}
