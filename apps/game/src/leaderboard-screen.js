import { formatDistance } from './format.js';

const $ = id => document.getElementById(id);
const places = count => `${count} ${count === 1 ? 'place' : 'places'}`;

/**
 * This week's leaderboard. Everybody may look, and sees how far they came themselves. Only players with an account who chose a name
 * are on it.
 *
 * @param ask see ask-server.js
 * @param flush tells the server first what was played until now
 * @param player see player.js
 * @param chooseName asks for the name on the leaderboard, `{ name, isOn, onSaved }`
 */
export function createLeaderboardScreen({ ask, flush, player, chooseName }) {
  const dialog = $('leaderboard');
  let you = null, asked = 0;

  function row({ rank, name, metres, places, isYou }) {
    const line = document.createElement('tr');
    line.classList.toggle('you', isYou);
    if (isYou) line.setAttribute('aria-current', 'true');
    for (const text of [rank, name, formatDistance(metres), places]) line.append(Object.assign(document.createElement('td'), { textContent: text }));
    line.children[1].dir = 'auto';
    return line;
  }

  function showYou() {
    const isMember = player.isSignedIn(), isOn = isMember && Boolean(you.name) && !you.isHidden;
    $('leaderboard-you').textContent = `${you.rank ? `You are number ${you.rank}` : 'You'}: ${formatDistance(you.metres)}, ${places(you.places)}`;
    $('leaderboard-note').textContent = !isMember || isOn ? '' : !player.hasAgreed() ? 'Start a game to join.' : you.isHidden ? 'Your name was hidden. Choose another one.' : '';
    $('leaderboard-sign-in').hidden = isMember;
    $('leaderboard-name').hidden = !isMember || !player.hasAgreed();
    $('leaderboard-name').textContent = isOn ? 'Change name' : 'Choose a name to join';
    $('leaderboard-name').classList.toggle('primary', !isOn);
  }

  async function load() {
    const asking = ++asked;
    $('leaderboard-list').hidden = $('leaderboard-foot').hidden = true;
    $('leaderboard-message').textContent = 'Loading…';
    try {
      await flush();
      const answer = await ask('/api/play/leaderboard');
      if (asking !== asked) return;
      you = answer.you;
      $('leaderboard-rows').replaceChildren(...answer.players.map(row));
      $('leaderboard-list').hidden = !answer.players.length;
      $('leaderboard-message').textContent = answer.players.length ? '' : 'Nobody is on it yet this week.';
      showYou();
      $('leaderboard-foot').hidden = false;
    } catch {
      if (asking === asked) $('leaderboard-message').textContent = 'The leaderboard is not available right now. Try again later.';
    }
  }

  function open() {
    if (!dialog.open) dialog.showModal();
    load();
  }

  for (const id of ['start-leaderboard', 'menu-leaderboard', 'profile-leaderboard']) $(id).addEventListener('click', open);
  $('close-leaderboard').addEventListener('click', () => dialog.close());
  $('leaderboard-sign-in').addEventListener('click', () => dialog.close()); // account-screen.js opens the sign-in
  $('leaderboard-name').addEventListener('click', () => {
    dialog.close();
    chooseName({ name: you.name ?? you.username ?? player.formerName() ?? '', isOn: Boolean(you.name), onSaved: open });
  });
  dialog.addEventListener('keydown', event => event.stopPropagation());

  return {
    open,
    /** The server is there. */
    offer() {
      for (const id of ['start-leaderboard', 'menu-leaderboard', 'profile-leaderboard']) $(id).hidden = false;
    },
  };
}
