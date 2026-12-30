import { cleanName } from './player-name.js';
import { NOTICE_VERSION } from './privacy-notice.js';

const KEY = 'aruebo.player';

/** What Start Game shows first: the three ways to join for somebody new, else the player's question, or null. */
export function firstStep(player) {
  const question = player.question();
  return question === 'name' && !player.guestName() ? 'join' : question;
}

/**
 * Who plays on this browser: somebody who is signed in, or a guest with a username. Nobody plays before they have ticked the box
 * that says they are 13 or over and accept the current privacy notice. The name and that answer are kept here, so the game starts
 * without the server too. The key that makes a guest the same one next time is a cookie, which only the server reads.
 */
export function createPlayer(storage) {
  let guest = null, user = null, formerName = null;
  try {
    const { name, notice } = JSON.parse(storage?.getItem(KEY)) ?? {};
    if (cleanName(name)) guest = { name: cleanName(name), notice };
  } catch { /* blocked or damaged: ask for the name again */ }

  function keep(next) {
    guest = next;
    try {
      if (guest) storage?.setItem(KEY, JSON.stringify(guest));
      else storage?.removeItem(KEY);
    } catch { /* it lasts until the page closes */ }
  }

  const hasAgreed = () => (user ? !user.mustAgree : guest?.notice === NOTICE_VERSION);

  return {
    /** What the server said about the account, or null. A guest who signs in is no guest any more. */
    setUser(next) {
      user = next;
      formerName = user && (guest?.name ?? formerName);
      if (user) keep(null);
    },
    isSignedIn: () => Boolean(user),
    /** Of the guest who signed in while this page was open, or null. */
    formerName: () => formerName,
    guestName: () => (user ? null : guest?.name ?? null),
    hasAgreed,
    /** What to ask before the game starts: 'name', 'notice' when it changed since the player signed up, or null. */
    question: () => (hasAgreed() ? null : user ? 'notice' : 'name'),
    /** The answer to it, or a new name. Says what is still missing, 'name' or 'agreement', or null. */
    answer({ name, agrees }) {
      if (!user && !cleanName(name)) return 'name';
      if (!agrees && !hasAgreed()) return 'agreement';
      if (user) user = { ...user, mustAgree: false };
      else keep({ name: cleanName(name), notice: NOTICE_VERSION });
      return null;
    },
    forget: () => keep(null),
    /** What the server gets to know when the game starts, or null before the player has agreed. */
    introduction: () => (hasAgreed() ? { name: user ? null : guest.name, agreesTo: NOTICE_VERSION } : null),
  };
}
