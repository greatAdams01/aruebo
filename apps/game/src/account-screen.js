import { createAccount, readReturn } from './account.js';

const NAMES = { google: 'Google', twitter: 'X' };
const DID_NOT_WORK = 'That did not work. Check your connection and try again.';
const $ = id => document.getElementById(id);

/**
 * The account buttons on the start screen and in the pause menu, and the dialog behind them. They stay hidden while accounts are
 * off, and nothing here can stop the game. Answers with `rename`, for a new name on those buttons, or nothing while accounts are off.
 *
 * @param isPlaying whether a trip would be lost by leaving the page
 * @param onUser hears who is signed in, `{ name, provider }` or null
 * @param showProfile opens the card behind the name of somebody who is signed in
 * @param onLeave hears that the player signed out or deleted the account
 */
export async function showAccount({ isPlaying, onUser, onLeave, showProfile }) {
  const account = createAccount({ fetch: window.fetch.bind(window), location });
  const dialog = $('account'), box = $('account-agrees'), providerButtons = [...$('providers').children];
  const joinBox = $('join-agrees'), joinButtons = [...$('join-choices').querySelectorAll('[data-provider]')];
  const { hasFailed, address } = readReturn(location);
  history.replaceState(history.state, '', address + location.hash);
  let offer = await account.load(), isBusy = false;
  if (!offer) {
    for (const button of joinButtons) button.hidden = true; // only the guest's way is left
    return;
  }
  onUser(offer.user);

  function render() {
    const { providers, signInAt, user } = offer, worksHere = signInAt === location.origin, name = user?.name || 'Player';
    for (const id of ['start-account', 'menu-account']) {
      $(id).hidden = false;
      $(id).classList.toggle('signed-in', Boolean(user));
      $(id).dataset.initial = [...name][0].toUpperCase();
      $(id).firstElementChild.textContent = user ? name : 'Sign in';
    }
    $('profile-account').hidden = false;
    $('profile-account').textContent = user ? 'Account' : 'Sign in';
    $('account-title').textContent = user ? name : 'Sign in';
    $('signed-out').hidden = Boolean(user);
    $('signed-in').hidden = !user;
    $('signed-in-with').textContent = user ? `Signed in with ${NAMES[user.provider] ?? 'your account'}.` : '';
    $('close-account').textContent = user ? 'Close' : 'Not now';
    $('sign-in-note').textContent = !worksHere ? `Sign-in only works at ${new URL(signInAt).host}.`
      : isPlaying() ? 'Signing in leaves the game, so this trip ends.' : '';
    $('join-note').textContent = worksHere ? '' : `Google and X work only at ${new URL(signInAt).host}.`;
    $('join-guest').disabled = isBusy; // or a sign-in that is on its way would take the game away
    for (const button of [...providerButtons, ...joinButtons]) {
      button.hidden = !providers.includes(button.dataset.provider);
      button.disabled = isBusy || !worksHere;
    }
    for (const id of ['sign-out', 'delete-account', 'delete-for-good']) $(id).disabled = isBusy;
  }

  function askToDelete(asks) {
    $('delete-question').hidden = !asks;
    $('account-actions').hidden = asks;
  }

  function open(message = '') {
    box.checked = false;
    askToDelete(false);
    $('account-message').textContent = message;
    render();
    if (!dialog.open) dialog.showModal();
  }

  /** Runs one request at a time and says how it went. */
  async function run(request, done, says = 'account-message') {
    isBusy = true;
    $(says).textContent = '';
    render();
    let message = done;
    const before = offer.user;
    try {
      await request();
      if (done) offer = { ...offer, user: null };
    } catch {
      message = DID_NOT_WORK;
      offer = await account.load() ?? offer; // the sign-in may have ended meanwhile
    }
    if (before && !offer.user) onLeave();
    isBusy = !message; // on the way to Google or X
    askToDelete(false);
    $(says).textContent = message ?? '';
    render();
  }

  for (const id of ['start-account', 'menu-account']) $(id).addEventListener('click', () => (offer.user ? showProfile() : open()));
  for (const id of ['profile-account', 'leaderboard-sign-in']) $(id).addEventListener('click', () => open());
  box.addEventListener('change', () => { $('account-message').textContent = ''; });
  for (const button of providerButtons) {
    button.addEventListener('click', () => {
      if (box.checked) return run(() => account.signIn(button.dataset.provider));
      $('account-message').textContent = 'Tick the box to sign in.';
      box.focus();
    });
  }
  for (const button of joinButtons) {
    button.addEventListener('click', () => {
      if (joinBox.checked) return run(() => account.signIn(button.dataset.provider), undefined, 'player-message');
      $('player-message').textContent = 'Tick the box to play.';
      joinBox.focus();
    });
  }
  $('sign-out').addEventListener('click', () => run(account.signOut, 'You are signed out.'));
  $('delete-account').addEventListener('click', () => askToDelete(true));
  $('keep-account').addEventListener('click', () => askToDelete(false));
  $('delete-for-good').addEventListener('click', () => run(account.deleteAccount, 'Your account is deleted.'));
  $('close-account').addEventListener('click', () => dialog.close());
  dialog.addEventListener('keydown', event => event.stopPropagation()); // or the game would act on the keys as well
  // Back from Google's or X's page with the browser's own button.
  addEventListener('pageshow', event => {
    if (!event.persisted) return;
    isBusy = false;
    render();
  });

  render();
  if (hasFailed && !offer.user && !isPlaying()) open('The sign-in did not finish. Try again, or play without an account.');
  return {
    rename(name) {
      if (offer.user) offer = { ...offer, user: { ...offer.user, name } };
      render();
    },
  };
}
