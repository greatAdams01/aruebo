import { LONGEST_NAME } from './player-name.js';
import { firstStep } from './player.js';

const $ = id => document.getElementById(id);
const TITLES = { join: 'Play Aruebo', name: 'Choose a username', notice: 'Our privacy notice has changed', leaderboard: 'Leaderboard name' };
const MISSING = { name: 'Type at least one letter or number.', agreement: 'Tick the box to play.' };
const NOT_SAVED = { 400: MISSING.name, 422: 'Choose another name.' };
const DID_NOT_WORK = 'That did not work. Check your connection and try again.';

/**
 * How somebody new joins, the username and the box to tick before the first game, the button on the start screen that shows the name,
 * and the dialog for all of these. The same dialog asks for the name on the leaderboard. account-screen.js looks after joining with
 * Google or X.
 *
 * @param player see player.js
 * @param start starts the game
 * @param forget asks the server to forget the guest
 * @param showProfile opens the card behind the name
 * @param saveLeaderboardName tells the server, null to leave
 * @param isPhone whether a keyboard on the screen covers the game
 */
export function createPlayerScreen({ player, start, forget, showProfile, saveLeaderboardName, isPhone }) {
  const dialog = $('player'), form = $('player-form'), input = $('username'), box = $('player-agrees'), joinBox = $('join-agrees');
  let asks = 'name', isOnBoard = false, afterSaving = null, hasTicked = false; // ticked while joining, so not asked twice
  input.maxLength = LONGEST_NAME;

  function render() {
    const name = player.guestName();
    $('start-player').hidden = !name;
    $('start-player').dataset.initial = [...name ?? ''][0]?.toUpperCase() ?? '';
    $('start-player').firstElementChild.textContent = name ?? '';
    const isForBoard = asks === 'leaderboard';
    $('forget-me').hidden = !name || isForBoard;
    $('leave-leaderboard').hidden = !isForBoard || !isOnBoard;
    $('player-public').hidden = !isForBoard;
    $('player-start').textContent = isForBoard ? 'Save' : 'Start Game';
    box.parentElement.hidden = player.hasAgreed() || hasTicked;
  }

  function askToForget(isAsking) {
    $('forget-question').hidden = !isAsking;
    form.hidden = isAsking || asks === 'join';
    $('join').hidden = isAsking || asks !== 'join';
  }

  function open(question, name = player.guestName() ?? '', isTicked = false) {
    asks = question;
    hasTicked = isTicked;
    $('player-title').textContent = TITLES[asks];
    input.hidden = asks === 'notice';
    input.value = name;
    box.checked = isTicked;
    if (asks === 'join') joinBox.checked = false;
    $('player-message').textContent = '';
    render();
    askToForget(false);
    dialog.classList.remove('typing');
    if (!dialog.open) dialog.showModal();
    (asks === 'notice' ? box : asks === 'join' || isPhone ? $('player-title') : input).focus(); // a tap opens the keyboard, not we
  }

  async function saveForBoard(name) {
    const buttons = [$('player-start'), $('leave-leaderboard')];
    for (const button of buttons) button.disabled = true;
    try {
      await saveLeaderboardName(name);
      dialog.close();
      afterSaving();
    } catch ({ status }) {
      $('player-message').textContent = NOT_SAVED[status] ?? DID_NOT_WORK;
    }
    for (const button of buttons) button.disabled = false;
  }

  form.addEventListener('submit', event => {
    event.preventDefault();
    if (asks === 'leaderboard') return saveForBoard(input.value);
    const missing = player.answer({ name: input.value, agrees: box.checked });
    if (missing) {
      $('player-message').textContent = MISSING[missing];
      return (missing === 'name' ? input : box).focus();
    }
    render();
    dialog.close();
    start();
  });
  // The keyboard leaves only the top edge of a phone on its side. The field goes there and stays, or the buttons would jump away from a tap.
  input.addEventListener('focus', () => dialog.classList.add('typing'));
  input.addEventListener('keydown', event => {
    if (!isPhone || event.key !== 'Enter') return;
    event.preventDefault(); // only a tap may ask for the motion sensor and fill the screen, so close the keyboard and show the buttons
    input.blur();
  });
  dialog.addEventListener('keydown', event => event.stopPropagation()); // or the game would act on the letters
  $('start-player').addEventListener('click', showProfile);
  $('change-name').addEventListener('click', () => open('name'));
  $('leave-leaderboard').addEventListener('click', () => saveForBoard(null));
  $('close-player').addEventListener('click', () => {
    if (asks !== 'name' || !hasTicked) return dialog.close();
    open('join');
    joinBox.checked = true;
  });
  joinBox.addEventListener('change', () => { $('player-message').textContent = ''; });
  $('join-guest').addEventListener('click', () => {
    if (joinBox.checked) return open('name', '', true);
    $('player-message').textContent = MISSING.agreement;
    joinBox.focus();
  });
  $('forget-me').addEventListener('click', () => askToForget(true));
  $('keep-me').addEventListener('click', () => askToForget(false));
  $('forget-for-good').addEventListener('click', async ({ target }) => {
    target.disabled = true;
    let message = 'Your data is deleted. To play again, choose a username.';
    try {
      await forget();
      player.forget();
      input.value = '';
      box.checked = false;
    } catch {
      message = DID_NOT_WORK;
    }
    target.disabled = false;
    render();
    askToForget(false);
    $('player-message').textContent = message;
  });
  render();

  /** Starts the game, after asking what has to be asked. */
  function play() {
    const step = firstStep(player);
    if (step) open(step);
    else start();
  }

  return {
    play,
    /** The account answered, or changed. */
    update(user) {
      player.setUser(user);
      render();
      $('change-name').hidden = Boolean(user);
      if (!user || !dialog.open || (asks !== 'name' && asks !== 'join')) return;
      dialog.close(); // somebody who is signed in has a name
      if (!isPhone) play(); // they had pressed Start Game. A phone needs a tap of its own for the motion sensor.
    },
    askLeaderboardName({ name, isOn, onSaved }) {
      [isOnBoard, afterSaving] = [isOn, onSaved];
      open('leaderboard', name);
    },
  };
}
