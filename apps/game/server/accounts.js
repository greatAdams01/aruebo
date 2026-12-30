import { createClient } from '@libsql/client';
import { NOTICE_VERSION } from '../src/privacy-notice.js';
import { createAuth } from './auth.js';
import { migrate } from './migrations.js';
import { createPlayers, NO_GUEST, readGuestKey } from './players.js';

const NEEDED = ['TURSO_DATABASE_URL', 'TURSO_AUTH_TOKEN', 'BETTER_AUTH_SECRET', 'BETTER_AUTH_URL'];
const PROVIDERS = { google: ['GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET'], twitter: ['TWITTER_CLIENT_ID', 'TWITTER_CLIENT_SECRET'] };
const DATABASE_PATIENCE = 6000; // ms, less than the game waits

/** What the game uses of Better Auth. The rest of it stays shut. */
const OPEN = ['POST /sign-in/social', 'POST /sign-out', 'GET /callback/google', 'GET /callback/twitter'];

const json = (body, { status = 200, headers } = {}) => {
  const response = Response.json(body, { status, headers });
  response.headers.set('cache-control', 'private, no-store');
  return response;
};

/** What the game sent, or an empty object when that is nothing sensible. */
const readBody = async request => Object(await request.json().catch(() => null));

const inTime = (promise, ms) => {
  let timer;
  const late = new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('The database took too long.')), ms); });
  return Promise.race([promise, late]).finally(() => clearTimeout(timer));
};

/**
 * Answers /api/account, /api/auth/* and /api/play/*. Without its settings or its database it says that there is no sign-in, and the
 * game hides it.
 *
 * @param env the settings, normally process.env
 * @param connect makes a database client from `{ url, authToken }`, by default one for Turso or a local file
 */
export function createAccounts({ env, connect = createClient }) {
  const setting = name => env[name]?.trim();
  const needed = setting('TURSO_DATABASE_URL')?.startsWith('file:') ? NEEDED.filter(name => name !== 'TURSO_AUTH_TOKEN') : NEEDED;
  const missing = needed.filter(name => !setting(name));
  const providers = {};
  for (const [provider, names] of Object.entries(PROVIDERS)) {
    const [clientId, clientSecret] = names.map(setting);
    if (clientId && clientSecret) providers[provider] = { clientId, clientSecret };
    else missing.push(...names.filter(name => !setting(name)));
  }
  const isSetUp = needed.every(setting) && URL.canParse(setting('BETTER_AUTH_URL')) && Object.keys(providers).length > 0;
  const origin = isSetUp && new URL(setting('BETTER_AUTH_URL')).origin;

  let opening = null;
  /** Kept while the server runs, but not after a failure, so the next request tries again. */
  function open() {
    opening ??= (async () => {
      const client = connect({ url: setting('TURSO_DATABASE_URL'), authToken: setting('TURSO_AUTH_TOKEN') });
      await inTime(migrate(client), DATABASE_PATIENCE);
      return { client, players: createPlayers(client), auth: createAuth({ client, origin, secret: setting('BETTER_AUTH_SECRET'), ...providers }) };
    })().catch(err => {
      opening = null;
      throw err;
    });
    return opening;
  }

  /** Who is signed in. Only the address in BETTER_AUTH_URL has accounts, see `signInAt`. The headers keep a sign-in alive that is in use. */
  async function findUser(auth, request) {
    if (new URL(request.url).origin !== origin || !request.headers.has('cookie')) return { user: null };
    const { headers, response } = await auth.api.getSession({ headers: request.headers, returnHeaders: true });
    return { user: response?.user ?? null, headers };
  }

  /** Who is signed in, and what the game may offer. `signInAt` is the only address that Google and X send players back to. */
  async function describe(request) {
    const nothing = { providers: [], signInAt: null, user: null, missing };
    if (!isSetUp) return json({ ...nothing, database: 'not tried' });
    try {
      const { client, players, auth } = await open();
      return await inTime((async () => {
        const offer = { providers: Object.keys(providers), signInAt: origin, missing, database: 'ok' };
        const { user, headers } = await findUser(auth, request);
        if (!user) return json({ ...offer, user: null }, { headers });
        const hasAgreed = user.noticeVersion === NOTICE_VERSION, guestKey = readGuestKey(request);
        if (guestKey && hasAgreed) {
          await players.claim(user, guestKey);
          headers.append('set-cookie', NO_GUEST);
        }
        const { rows: [known] } = await client.execute({
          sql: 'SELECT a."providerId", coalesce(u."leaderboardName", p."name") AS "name", p."boat" FROM "account" a JOIN "user" u ON u."id" = a."userId" LEFT JOIN "player" p ON p."userId" = u."id" WHERE u."id" = ?', args: [user.id],
        });
        return json({ ...offer, user: { name: known?.name ?? user.name, provider: known?.providerId ?? null, ...(known?.boat && { boat: known.boat }), ...(!hasAgreed && { mustAgree: true }) } }, { headers });
      })(), DATABASE_PATIENCE);
    } catch (err) {
      console.error('Accounts are off:', err.code ?? err.name); // not the message, which may hold the database's address
      return json({ ...nothing, database: 'not reached' });
    }
  }

  const ACTIONS = {
    /** A session begins. `agreesTo` is the notice under which the player ticked the box, which also says that they are 13 or over. */
    async 'POST /api/play/start'(request, { client, players, auth }) {
      const { name, agreesTo } = await readBody(request);
      if (agreesTo !== NOTICE_VERSION) return json({ message: 'The privacy notice has changed.' }, { status: 403 });
      const { user } = await findUser(auth, request);
      if (user && user.noticeVersion !== NOTICE_VERSION) await client.execute({ sql: 'UPDATE "user" SET "noticeVersion" = ? WHERE "id" = ?', args: [NOTICE_VERSION, user.id] });
      const site = new URL(request.url).origin === origin ? 'live' : 'preview';
      const started = await players.start({ user, key: readGuestKey(request), name, site, noticeVersion: NOTICE_VERSION });
      if (!started) return json({ message: 'A username is needed.' }, { status: 400 });
      return json({ session: started.session, farthest: started.farthest, achievements: started.achievements, unlocked: started.unlocked }, { headers: started.cookie ? { 'set-cookie': started.cookie } : {} });
    },
    async 'POST /api/play/report'(request, { players }) {
      const taken = await players.report(await readBody(request));
      return taken ? json({ ok: true, ...taken }) : json({ message: 'This session is over.' }, { status: 409 });
    },
    async 'GET /api/play/profile'(request, { players, auth }) {
      const { user } = await findUser(auth, request);
      return json(await players.readProfile({ user, key: readGuestKey(request) }));
    },
    async 'GET /api/play/leaderboard'(request, { players, auth }) {
      const { user } = await findUser(auth, request);
      return json(await players.readLeaderboard({ user, key: readGuestKey(request) }));
    },
    /** `name` is what everybody will see, or null to leave the leaderboard. */
    async 'POST /api/play/leaderboard-name'(request, { players, auth }) {
      const { name } = await readBody(request), { user } = await findUser(auth, request);
      if (!user) return json({ message: 'Nobody is signed in.' }, { status: 401 });
      if (name !== null && user.noticeVersion !== NOTICE_VERSION) return json({ message: 'The privacy notice has changed.' }, { status: 403 });
      const wrong = await players.setLeaderboardName(user, name);
      return wrong ? json({ message: 'Choose another name.' }, { status: wrong === 'empty' ? 400 : 422 }) : json({ ok: true });
    },
    async 'POST /api/play/forget'(request, { players }) {
      const key = readGuestKey(request);
      if (key) await players.forgetGuest(key);
      return json({ ok: true }, { headers: { 'set-cookie': NO_GUEST } });
    },
    async 'POST /api/auth/delete-user'(request, { players, auth }) {
      const { user } = await findUser(auth, request);
      if (!user) return json({ message: 'Nobody is signed in.' }, { status: 401 });
      await players.deleteUser(user.id);
      const { headers } = await auth.api.signOut({ headers: request.headers, returnHeaders: true }); // takes the cookies away
      return json({ success: true }, { headers });
    },
  };

  return async function handle(request) {
    const { pathname, origin: here } = new URL(request.url), asked = `${request.method} ${pathname}`, act = ACTIONS[asked];
    if (asked === 'GET /api/account') return describe(request);
    if (!act && !OPEN.includes(asked.replace(' /api/auth', ' '))) return json({ message: 'Not found' }, { status: 404 });
    if (!isSetUp) return json({ message: 'Accounts are not set up.' }, { status: 503 });
    if (act && request.method !== 'GET' && request.headers.get('origin') !== here) return json({ message: 'Not from another site.' }, { status: 403 });
    try {
      const opened = await open();
      if (act) return await inTime(act(request, opened), DATABASE_PATIENCE);
      return await opened.auth.handler(request);
    } catch (err) {
      console.error('Accounts are off:', err.code ?? err.name);
      if (!act && request.method === 'GET') return Response.redirect(`${origin}/?sign-in=failed`, 302);
      return json({ message: 'This is not available right now.' }, { status: 503 });
    }
  };
}
