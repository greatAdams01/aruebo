import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { gameAddress, needsHomeScreen } from '../src/home-screen.js';

const browser = ({ standalone, fills }) => ({
  navigator: { standalone },
  document: { documentElement: fills ? { requestFullscreen() {} } : {} },
});

test('only an iPhone browser that cannot fill the screen shows the way to the Home Screen', () => {
  assert.equal(needsHomeScreen(browser({ standalone: false })), true, 'Safari and Brave on an iPhone');
  assert.equal(needsHomeScreen(browser({ standalone: true })), false, 'opened from the Home Screen');
  assert.equal(needsHomeScreen(browser({ standalone: false, fills: true })), false, 'an iPad fills the screen itself');
  assert.equal(needsHomeScreen(browser({ fills: true })), false, 'Android and computers');
  assert.equal(needsHomeScreen(browser({})), false, 'a browser that is not from Apple');
});

test('the copied link is the game itself', () => {
  const game = 'https://game.example/aruebo/';
  for (const extra of ['', '?sign-in=failed&error=x', '?phone#top', 'index.html']) assert.equal(gameAddress({ href: game + extra }), game);
});

test('the game can be added to a Home Screen', () => {
  const at = path => new URL(`../${path}`, import.meta.url);
  const manifest = JSON.parse(readFileSync(at('public/manifest.webmanifest'), 'utf8')), page = readFileSync(at('index.html'), 'utf8');
  const sideOf = path => {
    const png = readFileSync(at(`public/${path}`));
    assert.equal(png.readUInt32BE(16), png.readUInt32BE(20), `${path} is square`);
    return png.readUInt32BE(16);
  };
  assert.deepEqual([manifest.start_url, manifest.scope], ['./', './'], 'it opens the game, not the website');
  assert.equal(manifest.display, 'fullscreen');
  for (const { src, sizes } of manifest.icons) assert.equal(`${sideOf(src)}x${sideOf(src)}`, sizes);
  assert.match(page, /rel="manifest" href="\.\/manifest\.webmanifest"/);
  const [, icon] = page.match(/rel="apple-touch-icon" href="\.\/([^"]+)"/);
  assert.ok(existsSync(at(`public/${icon}`)));
  assert.equal(sideOf(icon), 180);
  assert.match(page, /viewport-fit=cover/);
});
