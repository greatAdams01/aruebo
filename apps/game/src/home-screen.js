const $ = id => document.getElementById(id);

/** Whether only a start from the Home Screen gets rid of the browser's bars: on iPhones, where pages cannot fill the screen. */
export const needsHomeScreen = ({ document, navigator }) => navigator.standalone === false && !document.documentElement.requestFullscreen;

/** The address of the game itself, without a sign-in's leftovers or other extras. */
export const gameAddress = ({ href }) => new URL('.', href).href;

/** The "Full screen" button on the start screen and the steps behind it, where they help. */
export function showHomeScreenGuide(view) {
  if (!needsHomeScreen(view)) return;
  const dialog = $('home-screen'), address = gameAddress(view.location);
  $('open-home-screen').hidden = false;
  $('open-home-screen').addEventListener('click', () => {
    $('copy-address').textContent = 'Copy link';
    dialog.showModal();
  });
  $('close-home-screen').addEventListener('click', () => dialog.close());
  $('copy-address').addEventListener('click', async () => {
    try {
      await view.navigator.clipboard.writeText(address);
      $('copy-address').textContent = 'Link copied';
    } catch {
      $('copy-address').textContent = address;
    }
  });
}
