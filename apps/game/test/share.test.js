import assert from 'node:assert/strict';
import test from 'node:test';
import { ACHIEVEMENTS } from '../src/achievements.js';
import { cardWords, gameLink, xPostLink } from '../src/share-card.js';
import { createShare, OFFERED_MS } from '../src/share.js';

const [crossing] = ACHIEVEMENTS;

test('the card says who, what and how far', () => {
  assert.deepEqual(cardWords({ name: 'Ada', place: 'Okrika', metres: 2140, achievements: [crossing] }),
    { lead: 'Ada reached', titles: ['Okrika'], badges: [crossing], distance: '2.1 km', post: 'I reached Okrika in Aruebo.' });
  assert.deepEqual(cardWords({ name: 'Ada', achievements: [crossing], metres: 900 }),
    { lead: 'Ada unlocked', titles: ['First Crossing'], badges: [], distance: '900 m', post: 'I unlocked First Crossing in Aruebo.' });
  assert.deepEqual(cardWords({ name: null, reached: 3, placeCount: 29, metres: null }),
    { lead: 'Reached', titles: ['3 of 29 places'], badges: [], distance: '', post: 'I reached 3 of 29 places in Aruebo.' });
});

test('the link is the address the game is open at', () => {
  assert.equal(gameLink({ href: 'https://aruebo.test/aruebo/?phone#x' }), 'https://aruebo.test/aruebo/');
  assert.equal(gameLink({ href: 'https://aruebo.test/aruebo/index.html' }), 'https://aruebo.test/aruebo/');
  const post = new URL(xPostLink('I reached Okrika & more.', 'https://aruebo.test/aruebo/'));
  assert.equal(post.origin + post.pathname, 'https://x.com/intent/post');
  assert.deepEqual(Object.fromEntries(post.searchParams), { text: 'I reached Okrika & more.', url: 'https://aruebo.test/aruebo/' });
});

/** Just enough of the page for share.js. */
function standInForPage(t) {
  const elements = new Map();
  const element = () => {
    const listeners = {};
    return {
      hidden: true, open: false, src: '',
      addEventListener: (type, listener) => { listeners[type] = listener; },
      click: () => listeners.click({ stopPropagation() {} }),
      blur() {},
      showModal() { this.open = true; },
      close() { this.open = false; },
    };
  };
  globalThis.document = { getElementById: id => elements.get(id) ?? elements.set(id, element()).get(id) };
  globalThis.window = { location: { href: 'https://aruebo.test/aruebo/' }, File };
  t.after(() => { delete globalThis.document; delete globalThis.window; });
  return id => globalThis.document.getElementById(id);
}

function setUp(t, { isPhone = true, share = async () => {}, canShare = () => true } = {}) {
  const $ = standInForPage(t), drawn = [], shared = [];
  const sharing = createShare({
    isPhone,
    getName: () => 'Ada',
    draw: async words => { drawn.push(words); return new Blob(['png']); },
    navigator: { canShare, share: data => { shared.push(data); return share(data); } },
  });
  t.after(() => sharing.withdraw()); // or its timer keeps the tests waiting
  return { $, sharing, drawn, shared };
}

test('a phone hands the picture to its share menu, and only at a tap', async t => {
  const { $, sharing, shared } = setUp(t);
  await sharing.offer({ place: 'Okrika', metres: 2140 });
  assert.equal($('share').hidden, false);
  assert.equal(shared.length, 0);
  $('share').click();
  assert.equal(shared[0].files[0].type, 'image/png');
  assert.equal(shared[0].text, 'I reached Okrika in Aruebo. https://aruebo.test/aruebo/');
  assert.equal($('share-card').open, false);
});

test('computers, and phones that cannot share a picture, get a download and a post on X', async t => {
  for (const options of [{ isPhone: false }, { canShare: () => false }]) {
    const { $, sharing, shared } = setUp(t, options);
    await sharing.offer({ place: 'Okrika', metres: 2140 });
    $('share').click();
    assert.equal(shared.length, 0);
    assert.equal($('share-card').open, true);
    assert.match($('share-download').href, /^blob:/);
    assert.match($('share-x').href, /^https:\/\/x\.com\/intent\/post\?/);
  }
});

test('closing the share menu is the end of it, and a menu that fails leaves the download', async t => {
  for (const [name, opens] of [['AbortError', false], ['NotAllowedError', true]]) {
    const { $, sharing } = setUp(t, { share: async () => { throw Object.assign(new Error(), { name }); } });
    const card = await sharing.prepare({ place: 'Okrika' });
    await sharing.send(card);
    assert.equal($('share-card').open, opens, name);
  }
});

test('the button goes away by itself, and an achievement on arrival joins the same card', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { $, sharing, drawn } = setUp(t);
  await sharing.offer({ place: 'Okrika', metres: 2140 });
  t.mock.timers.tick(6000);
  await sharing.offer({ achievements: [crossing], metres: 9000 });
  assert.deepEqual([drawn.at(-1).titles, drawn.at(-1).badges, drawn.at(-1).distance], [['Okrika'], [crossing], '2.1 km']);
  t.mock.timers.tick(OFFERED_MS);
  assert.equal($('share').hidden, true);
  await sharing.offer({ achievements: [crossing], metres: 9000 });
  assert.deepEqual(drawn.at(-1).titles, ['First Crossing']);
});

test('a withdrawn offer does not come back when its picture is ready', async t => {
  const { $, sharing } = setUp(t);
  const offering = sharing.offer({ place: 'Okrika', metres: 2140 });
  sharing.withdraw();
  await offering;
  assert.equal($('share').hidden, true);
});
