export const LONGEST_NAME = 24; // characters

/** A username as it is kept, or null when nothing readable is left of it. Any name goes, also one that somebody else has. */
export function cleanName(text) {
  if (typeof text !== 'string') return null;
  const visible = text.normalize('NFC').replace(/[^\P{C}\s\u200C\u200D]/gu, ''); // no control characters, and nothing that turns the text around
  const name = [...visible.replace(/\s+/g, ' ').trim()].slice(0, LONGEST_NAME).join('').trim();
  return /[\p{L}\p{N}\p{P}\p{S}]/u.test(name) ? name : null;
}
