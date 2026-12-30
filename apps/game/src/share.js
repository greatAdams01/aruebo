import { cardWords, drawCard, gameLink, xPostLink } from './share-card.js';

export const OFFERED_MS = 20_000; // how long the Share button stays after an arrival or achievement

const $ = id => document.getElementById(id);

/**
 * Sharing a picture card. The picture is drawn before anybody asks for it, because browsers only open the share menu right at a
 * tap. Nothing is posted or uploaded: phones hand the picture to their own share menu, everything else offers it for download,
 * beside a post on X that the player sends.
 *
 * @param getName answers with the name the player chose, or null
 */
export function createShare({ getName, isPhone, draw = drawCard, navigator = window.navigator }) {
  const dialog = $('share-card'), button = $('share');
  let brag = null, offered = null, drawn = 0, timer;

  /** The card for `cardWords`, without the name, or null when it cannot be drawn. */
  async function prepare(about) {
    try {
      const words = cardWords({ ...about, name: await getName() }), link = gameLink(window.location);
      const file = new window.File([await draw(words, link)], 'aruebo.png', { type: 'image/png' });
      return { file, link, post: words.post };
    } catch {
      return null;
    }
  }

  function show({ file, link, post }) {
    URL.revokeObjectURL($('share-picture').src);
    $('share-picture').src = $('share-download').href = URL.createObjectURL(file);
    $('share-picture').alt = post;
    $('share-x').href = xPostLink(post, link);
    if (!dialog.open) dialog.showModal();
  }

  /** Call it right from the tap. */
  async function send(card) {
    const data = { files: [card.file], text: `${card.post} ${card.link}` };
    if (!isPhone || !navigator.canShare?.(data)) return show(card);
    try {
      await navigator.share(data);
    } catch (err) {
      if (err.name !== 'AbortError') show(card); // not closed by the player, so the picture can still be saved
    }
  }

  function withdraw() {
    drawn++;
    clearTimeout(timer);
    brag = offered = null;
    button.hidden = true;
  }

  button.addEventListener('click', event => {
    event.stopPropagation(); // or the phone would go full screen behind the share menu
    button.blur();
    send(offered);
  });
  $('close-share').addEventListener('click', () => dialog.close());
  dialog.addEventListener('keydown', event => event.stopPropagation());

  return {
    prepare,
    send,
    withdraw,
    isOpen: () => dialog.open,
    /** Shows the button for a while. What is earned meanwhile goes on the same card. */
    async offer({ achievements = [], metres, ...news }) {
      brag = brag && !news.place
        ? { ...brag, achievements: [...brag.achievements, ...achievements], metres: brag.place ? brag.metres : metres }
        : { ...news, achievements, metres };
      const mine = ++drawn;
      clearTimeout(timer);
      timer = setTimeout(withdraw, OFFERED_MS);
      const card = await prepare(brag);
      if (mine !== drawn || !card) return;
      offered = card;
      button.hidden = false;
    },
  };
}
