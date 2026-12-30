import { ACHIEVEMENTS } from './achievements.js';
import { createBadge } from './badges.js';
import { formatDistance } from './format.js';

const $ = id => document.getElementById(id);

/**
 * The card behind the player's name: the places they marked and sailed to, how far they have been, and their achievements. The server has what was played
 * on every device, this browser also what never got there.
 *
 * @param ask see ask-server.js
 * @param logbook see logbook.js
 * @param placeCount how many places there are
 * @param getName the name of who plays
 * @param share see share.js
 */
export function createProfileScreen({ ask, logbook, placeCount, getName, share }) {
  const dialog = $('profile');
  let sailed = null, achieved = null, asked = 0;
  let picture = null, drawn = 0; // the card to share

  async function preparePicture(reached) {
    const mine = ++drawn;
    const card = reached ? await share.prepare({ reached, placeCount, metres: sailed }) : null;
    if (mine !== drawn) return;
    picture = card;
    $('share-profile').hidden = !card;
  }

  function render() {
    const reached = logbook.names(), name = getName();
    $('profile-name').textContent = name;
    $('profile-name').dataset.initial = [...name][0].toUpperCase();
    $('profile-places').textContent = `${reached.length} of ${placeCount}`;
    $('profile-sailed').parentElement.hidden = sailed === null;
    $('profile-sailed').textContent = formatDistance(sailed ?? 0);
    $('profile-achievements').hidden = achieved === null;
    $('profile-achievements').replaceChildren(...ACHIEVEMENTS.map(achievement => createBadge(achievement, !achieved?.includes(achievement.id))));
    $('profile-reached').replaceChildren(...reached.map(place => Object.assign(document.createElement('li'), { textContent: place })));
    $('profile-reached').hidden = !reached.length;
    $('profile-empty').hidden = reached.length > 0;
    preparePicture(reached.length);
  }

  async function refresh() {
    const asking = ++asked;
    try {
      const { places, metres, achievements = null } = await ask('/api/play/profile');
      if (asking !== asked) return;
      logbook.addAll(places);
      sailed = metres;
      achieved = achievements;
    } catch { /* the card shows what this browser knows */ }
    if (dialog.open) render();
  }

  $('close-profile').addEventListener('click', () => dialog.close());
  for (const id of ['profile-account', 'profile-leaderboard', 'change-name']) $(id).addEventListener('click', () => dialog.close()); // each opens something else
  $('share-profile').addEventListener('click', event => {
    event.stopPropagation(); // see share.js
    dialog.close();
    share.send(picture);
  });
  dialog.addEventListener('keydown', event => event.stopPropagation());

  return {
    refresh,
    /** Metres sailed in all, as the server last said, or null. */
    sailed: () => sailed,
    open() {
      $('share-profile').hidden = true; // until this player's picture is drawn
      render();
      dialog.showModal();
      refresh();
    },
    /** For whoever plays here next. */
    clear() {
      asked++; // an answer that is still on its way is about somebody else
      sailed = achieved = picture = null;
      drawn++;
      $('share-profile').hidden = true;
      logbook.clear();
    },
  };
}
