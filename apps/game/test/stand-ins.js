import { generateKeyPairSync, sign } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createClient } from '@libsql/client';
import { createAccounts } from '../server/accounts.js';
import { NOTICE_VERSION } from '../src/privacy-notice.js';

export const ORIGIN = 'https://aruebo.test';
export const ENV = {
  TURSO_DATABASE_URL: 'libsql://db.test', TURSO_AUTH_TOKEN: 'db-token', BETTER_AUTH_SECRET: 'a secret that is only for the tests, 40+', BETTER_AUTH_URL: ORIGIN,
  GOOGLE_CLIENT_ID: 'google-id', GOOGLE_CLIENT_SECRET: 'google-secret', TWITTER_CLIENT_ID: 'x-id', TWITTER_CLIENT_SECRET: 'x-secret',
};
export const AGREED = { agreesTo: NOTICE_VERSION };

/** A database in a file, because in memory each transaction of the client would get its own. */
export async function createDatabase(t) {
  const folder = await mkdtemp(path.join(tmpdir(), 'aruebo-'));
  const client = createClient({ url: `file:${path.join(folder, 'test.db')}` });
  t.after(async () => {
    client.close();
    await rm(folder, { recursive: true, force: true });
  });
  return client;
}

const googleKey = generateKeyPairSync('rsa', { modulusLength: 2048 });

/** What Google says about a player, signed the way Google signs it. */
export function googleToken() {
  const now = Math.floor(Date.now() / 1000);
  const said = [{ alg: 'RS256', kid: 'k' }, {
    iss: 'https://accounts.google.com', aud: ENV.GOOGLE_CLIENT_ID, sub: 'g-1', iat: now, exp: now + 3600,
    name: 'Ada Okrika', email: 'Ada@example.com', email_verified: true, picture: 'https://pictures.test/ada.png',
  }].map(part => Buffer.from(JSON.stringify(part)).toString('base64url')).join('.');
  return `${said}.${sign('sha256', said, googleKey.privateKey).toString('base64url')}`;
}

/** Google and X as far as the sign-in needs them. */
export function standInForProviders(t) {
  const answers = {
    'https://www.googleapis.com/oauth2/v3/certs': { keys: [{ ...googleKey.publicKey.export({ format: 'jwk' }), kid: 'k', alg: 'RS256', use: 'sig' }] },
    'https://oauth2.googleapis.com/token': { access_token: 'google-access', refresh_token: 'google-refresh', id_token: googleToken(), expires_in: 3600, token_type: 'Bearer', scope: 'openid email profile' },
    'https://api.x.com/2/oauth2/token': { access_token: 'x-access', expires_in: 7200, token_type: 'bearer', scope: 'users.read tweet.read' },
    'https://api.x.com/2/users/me': { data: { id: '42', name: 'Boma', username: 'boma', profile_image_url: 'https://pictures.test/boma.png' } },
  };
  t.mock.method(globalThis, 'fetch', async input => {
    const answer = answers[String(input.url ?? input).split('?')[0]];
    return answer ? Response.json(answer) : new Response('', { status: 404 });
  });
}

/** A browser that keeps cookies, with one player in it. */
export function createBrowser(handle, origin = ORIGIN) {
  const cookies = new Map();
  const send = async (method, url, body) => {
    const headers = { origin, 'user-agent': 'Test phone', 'x-forwarded-for': '102.89.1.2', 'x-nf-client-connection-ip': '102.89.1.2' };
    if (cookies.size) headers.cookie = [...cookies].map(pair => pair.join('=')).join('; ');
    if (body) headers['content-type'] = 'application/json';
    const response = await handle(new Request(new URL(url, origin), { method, headers, body: body && JSON.stringify(body) }));
    for (const line of response.headers.getSetCookie()) {
      const [pair] = line.split(';'), at = pair.indexOf('=');
      if (/max-age=0/i.test(line)) cookies.delete(pair.slice(0, at));
      else cookies.set(pair.slice(0, at), pair.slice(at + 1));
    }
    return response;
  };
  const startSignIn = (provider, additionalData = AGREED) => send('POST', '/api/auth/sign-in/social', {
    provider, additionalData, callbackURL: '/', errorCallbackURL: '/?sign-in=failed', disableRedirect: true,
  });
  return {
    cookies, send, startSignIn,
    account: async () => (await send('GET', '/api/account')).json(),
    async signIn(provider) {
      const { url } = await (await startSignIn(provider)).json();
      return send('GET', `/api/auth/callback/${provider}?code=c&state=${new URL(url).searchParams.get('state')}`);
    },
  };
}

export const rowsOf = async (client, table) => (await client.execute(`SELECT * FROM "${table}"`)).rows;

export const MINUTE = 60_000;
export const PREVIEW = 'https://deploy-preview-1--aruebo.test';

/** A server whose clock the test turns, on a Monday morning. */
export async function setUp(t) {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2025-01-06T09:00:00Z') });
  const client = await createDatabase(t);
  standInForProviders(t);
  const handle = createAccounts({ env: ENV, connect: () => client });
  const later = ms => t.mock.timers.setTime(Date.now() + ms);
  const open = origin => {
    const browser = createBrowser(handle, origin);
    return {
      ...browser,
      start: async (name = 'Boma', agreesTo = NOTICE_VERSION) => (await browser.send('POST', '/api/play/start', { name, agreesTo })).json(),
      report: async (session, seconds, metres, visits = []) => (await browser.send('POST', '/api/play/report', { session, seconds, metres, visits })).status,
    };
  };
  return { client, handle, later, open };
}
export const visit = (place, isTrip = false) => ({ place, isTrip });
