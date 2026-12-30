import { createHash, randomBytes, randomUUID } from 'node:crypto';
import map from '../public/data/creeks.json' with { type: 'json' };
import { ACHIEVEMENTS, CROSSING, FEATS } from '../src/achievements.js';
import { isAtBlueDock, isBoat } from '../src/boats.js';
import { cleanName } from '../src/player-name.js';
import { canHave, farthestOf, fastestFor, leastSailed, MOST_VISITS } from '../src/play-rules.js';
import { isOffensive, nameKey } from './name-rules.js';

const DAY = 24 * 60 * 60 * 1000; // ms
const GUEST_DAYS = 400;          // the longest that browsers keep a cookie
const LONGEST_SILENCE = 3600;    // seconds of play that one report can add
const COOKIE = 'aruebo-guest';
const AHEAD = 60 * 60 * 1000;    // ms that Port Harcourt is ahead of UTC, all year
const DRIFT = 30;                // metres in one report that a boat may move while its clock stands still
const ON_THE_BOARD = 20;         // players

const hash = key => createHash('sha256').update(key).digest('hex');
const isCount = value => Number.isSafeInteger(value) && value >= 0;

export const readGuestKey = request => request.headers.get('cookie')?.match(new RegExp(`(?:^|; )${COOKIE}=([\\w-]{20,64})(?:;|$)`))?.[1] ?? null;

/** Scripts cannot read it, and it stays away from requests that other sites make. */
const cookieFor = (key, days) => `${COOKIE}=${key}; Path=/api; Max-Age=${days * DAY / 1000}; HttpOnly; Secure; SameSite=Lax`;
export const NO_GUEST = cookieFor('', 0);

/** When the week began: on Monday at midnight in Port Harcourt. */
export function weekStart(ms) {
  const day = Math.floor((ms + AHEAD) / DAY); // since 1 January 1970, a Thursday
  return (day - (day + 3) % 7) * DAY - AHEAD;
}

/**
 * The start of a query for `score`, what each player did in the week that began at ?1. Of sessions that ran at the same time only the
 * one that went farthest counts: whoever played as a guest in several browsers and then signed in has one boat, not several.
 */
const SCORE = `WITH week AS (SELECT *, rowid AS "number" FROM "play_session" WHERE "startedAt" >= ?1),
  counted AS (
    SELECT * FROM week s WHERE NOT EXISTS (
      SELECT 1 FROM "play_session" o WHERE o."playerId" = s."playerId" AND o."startedAt" >= ?1 AND o."startedAt" < s."lastSeenAt" AND o."lastSeenAt" > s."startedAt"
        AND (o."metres", s."number") > (s."metres", o.rowid))
  ),
  score AS (
    SELECT c."playerId", sum(c."metres") AS "metres",
      (SELECT count(DISTINCT v."place") FROM week w JOIN "visit" v ON v."sessionId" = w."id" WHERE w."playerId" = c."playerId" AND v."isTrip") AS "places"
    FROM counted c GROUP BY c."playerId"
  )`;

/** The places that players discovered: they arrived there, whether or not it was the chosen destination. */
const DISCOVERED = `(SELECT "sessionId", "place", "at", "number" FROM "visit" WHERE "isTrip"
  UNION ALL SELECT "sessionId", "place", "at", 0 FROM "arrival")`;

/** What a player has done since the beginning, see achievements.js. */
const readFacts = id => ({
  sql: `SELECT coalesce(sum("metres"), 0) AS "metres", max("drifted") AS "drifted", max("cleanRun") AS "cleanRun", max("blueFoundAt") AS "blue",
      (SELECT count(DISTINCT v."place") FROM ${DISCOVERED} v JOIN "play_session" s ON s."id" = v."sessionId" WHERE s."playerId" = ?1) AS "places",
      EXISTS (SELECT 1 FROM "visit" v JOIN "play_session" s ON s."id" = v."sessionId" WHERE s."playerId" = ?1 AND v."place" = ?2) AS "crossed"
    FROM "play_session" WHERE "playerId" = ?1`,
  args: [id, CROSSING],
});
/** Every place where the player of a session has ever been. */
const readBeen = session => ({
  sql: `SELECT DISTINCT v."place" FROM "visit" v JOIN "play_session" o ON o."id" = v."sessionId"
    WHERE o."playerId" = (SELECT "playerId" FROM "play_session" WHERE "id" = ?)`,
  args: [session],
});
/** Records on this session that the player stepped into a blue boat, once for each player. */
const grantBlue = (session, at, condition = '1') => ({
  sql: `UPDATE "play_session" SET "blueFoundAt" = ? WHERE "id" = ? AND ${condition} AND NOT EXISTS
    (SELECT 1 FROM "play_session" o WHERE o."playerId" = "play_session"."playerId" AND o."blueFoundAt" IS NOT NULL)`,
  args: [at, session],
});
/** An account keeps only a boat that was switched to, so a saved blue one proves it, also from before there was the achievement. */
const HAS_BLUE = `EXISTS (SELECT 1 FROM "player" p WHERE p."id" = "play_session"."playerId" AND p."boat" = 'blue')`;
const namesOf = visits => visits.map(({ place }) => place);
const achievementsFrom = facts => ACHIEVEMENTS.filter(({ isEarned }) => isEarned(facts)).map(({ id }) => id);

/**
 * Whether a boat can have done this. All numbers count from the start of the session.
 *
 * @param before what the server knows: `seconds`, `metres`, `visits`, the `from` of leastSailed, and `been`, the places of earlier sessions
 * @param elapsed seconds since the session started, by the server's clock
 */
export function isPossible({ seconds, metres, visits, arrivals = [], feats = [], boat, blueAt }, { before, elapsed, world = map }) {
  const isPlace = name => world.places.some(place => place.name === name && place.water);
  const fastest = () => fastestFor(farthestOf([...before.been ?? [], ...namesOf(visits)], world));
  return isCount(seconds) && isCount(metres) && Array.isArray(visits) && visits.length <= MOST_VISITS
    && visits.every(visit => isPlace(visit?.place) && typeof visit.isTrip === 'boolean')
    && seconds <= elapsed + 1 && seconds - before.seconds <= LONGEST_SILENCE
    && metres <= seconds * fastest() && metres - before.metres <= (seconds - before.seconds + 1) * fastest() + DRIFT
    && before.visits.every(({ place, isTrip }, i) => visits[i]?.place === place && visits[i].isTrip === isTrip)
    && leastSailed(visits, before.from, world) <= metres
    && Array.isArray(arrivals) && arrivals.length <= MOST_VISITS && arrivals.every(place => visits.some(visit => visit.place === place))
    && (boat === undefined || isBoat(boat))
    && (blueAt === undefined || (Number.isFinite(blueAt?.x) && Number.isFinite(blueAt?.z)))
    && Array.isArray(feats) && feats.every(feat => Object.hasOwn(FEATS, feat) && FEATS[feat]({ metres, visits }));
}

/** The players and what they did, in the database. A `user` here is somebody who is signed in, see auth.js. */
export function createPlayers(client, { now = Date.now } = {}) {
  const run = (sql, ...args) => client.execute({ sql, args });
  const first = async (sql, ...args) => (await run(sql, ...args)).rows[0] ?? null;
  const time = (ago = 0) => new Date(now() - ago).toISOString();

  /**
   * The player of somebody who is signed in, or null if there is none yet. Whatever this browser did as a guest becomes theirs: the
   * guest turns into their player, or if they have one already, the guest's sessions move there.
   */
  async function claim(user, key) {
    const own = await first('SELECT "id" FROM "player" WHERE "userId" = ?', user.id);
    const guest = key && await first('SELECT "id" FROM "player" WHERE "keyHash" = ? AND "userId" IS NULL', hash(key));
    if (!guest) return own?.id ?? null;
    if (!own) {
      await run('UPDATE "player" SET "userId" = ?, "registeredAt" = ?, "keyHash" = NULL WHERE "id" = ?', user.id, new Date(user.createdAt).toISOString(), guest.id);
      return guest.id;
    }
    await client.batch([
      { sql: 'UPDATE "play_session" SET "playerId" = ? WHERE "playerId" = ?', args: [own.id, guest.id] },
      { sql: 'UPDATE "player" SET "mergedInto" = ?, "name" = NULL, "keyHash" = NULL WHERE "id" = ?', args: [own.id, guest.id] },
    ], 'write');
    return own.id;
  }

  /** The player who asks, or null if they have not played yet. */
  const find = async ({ user, key }) => (user ? await first('SELECT "id" FROM "player" WHERE "userId" = ?', user.id)
    : key && await first('SELECT "id" FROM "player" WHERE "keyHash" = ?', hash(key)))?.id ?? null;

  const isHidden = async name => Boolean(await first('SELECT 1 FROM "hidden_name" WHERE "key" = ?', nameKey(name)));

  return {
    claim,

    /** The places that the player discovered, the first one first, all the metres they sailed, and their achievements. */
    async readProfile(who) {
      const id = await find(who);
      const { rows } = await run(`SELECT v."place" FROM ${DISCOVERED} v JOIN "play_session" s ON s."id" = v."sessionId" WHERE s."playerId" = ? GROUP BY v."place" ORDER BY min(v."at"), min(v."number")`, id);
      const { rows: [facts] } = await client.execute(readFacts(id));
      return { places: rows.map(({ place }) => place), metres: facts.metres, achievements: achievementsFrom(facts) };
    },

    /**
     * This week's players by distance, and `you`, who may not be among them. Only whoever has an account on the live site and chose a
     * name is, unless that name is hidden.
     */
    async readLeaderboard({ user, key }) {
      const since = new Date(weekStart(now())).toISOString(), id = await find({ user, key });
      const { rows } = await run(`${SCORE}, ranked AS (
          SELECT p."id", u."leaderboardName" AS "name", s."metres", s."places", rank() OVER (ORDER BY s."metres" DESC) AS "rank"
          FROM score s JOIN "player" p ON p."id" = s."playerId" JOIN "user" u ON u."id" = p."userId"
          WHERE p."site" = 'live' AND p."deletedAt" IS NULL AND u."deletedAt" IS NULL AND u."leaderboardName" IS NOT NULL AND s."metres" > 0
            AND u."leaderboardKey" NOT IN (SELECT "key" FROM "hidden_name")
        ) SELECT * FROM ranked WHERE "rank" <= ?2 OR "id" = ?3 ORDER BY "rank", "id"`, since, ON_THE_BOARD, id);
      const mine = await first(`${SCORE} SELECT * FROM score WHERE "playerId" = ?2`, since, id);
      const chosen = user && await first('SELECT u."leaderboardName" AS "name", p."name" AS "username" FROM "user" u LEFT JOIN "player" p ON p."userId" = u."id" WHERE u."id" = ?', user.id);
      return {
        players: rows.filter(({ rank }) => rank <= ON_THE_BOARD).map(({ rank, name, metres, places, id: whose }) => ({ rank, name, metres, places, isYou: whose === id })),
        you: {
          metres: mine?.metres ?? 0, places: mine?.places ?? 0, rank: rows.find(({ id: whose }) => whose === id)?.rank ?? null,
          ...(chosen && { name: chosen.name, username: chosen.username, isHidden: Boolean(chosen.name) && await isHidden(chosen.name) }),
        },
      };
    },

    /** Puts the user on the leaderboard under this name, or takes them off it with null. Says what is wrong with a name, 'empty' or 'refused'. */
    async setLeaderboardName(user, text) {
      const name = cleanName(text);
      if (text !== null) {
        if (!name) return 'empty';
        if (isOffensive(name) || await isHidden(name)) return 'refused';
      }
      await run('UPDATE "user" SET "leaderboardName" = ?, "leaderboardKey" = ?, "updatedAt" = ? WHERE "id" = ?', name, name && nameKey(name), time(), user.id);
      return null;
    },

    /** Starts a session, for the user or else for the guest with this key, who is made if need be. Null without a name for the guest. */
    async start({ user, key, name, site, noticeVersion }) {
      const at = time(), session = randomUUID(), guestName = cleanName(name);
      let id, cookie = key && NO_GUEST;
      const statements = [];
      const create = (...values) => {
        statements.push({ sql: 'INSERT INTO "player" ("id", "userId", "registeredAt", "name", "keyHash", "site", "noticeVersion", "createdAt", "lastPlayedAt") VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)', args: [...values, site, noticeVersion, at, at] });
        return values[0];
      };
      if (user) id = await claim(user, key) ?? create(randomUUID(), user.id, new Date(user.createdAt).toISOString(), null, null);
      else {
        if (!guestName) return null;
        id = key && (await first('SELECT "id" FROM "player" WHERE "keyHash" = ? AND "site" = ?', hash(key), site))?.id;
        if (id) statements.push({ sql: 'UPDATE "player" SET "name" = ? WHERE "id" = ?', args: [guestName, id] });
        else {
          key = randomBytes(32).toString('base64url');
          id = create(randomUUID(), null, null, guestName, hash(key));
        }
        cookie = cookieFor(key, GUEST_DAYS);
        // Their browsers have lost the key by now, so nobody can come back as them or ask to be deleted.
        statements.push({ sql: 'UPDATE "player" SET "name" = NULL, "keyHash" = NULL WHERE "keyHash" IS NOT NULL AND "lastPlayedAt" < ?', args: [time(GUEST_DAYS * DAY)] });
      }
      const answers = await client.batch([
        ...statements,
        { sql: 'UPDATE "player" SET "lastPlayedAt" = ?, "noticeVersion" = ? WHERE "id" = ?', args: [at, noticeVersion, id] },
        { sql: 'INSERT INTO "play_session" ("id", "playerId", "isGuest", "startedAt", "lastSeenAt") VALUES (?, ?, ?, ?, ?)', args: [session, id, user ? 0 : 1, at, at] },
        grantBlue(session, at, HAS_BLUE),
        readBeen(session),
        readFacts(id),
      ], 'write');
      const unlocked = answers.at(-3).rowsAffected ? ['blue-discovery'] : [];
      return { session, cookie, farthest: farthestOf(namesOf(answers.at(-2).rows), map), achievements: achievementsFrom(answers.at(-1).rows[0]), unlocked };
    },

    /**
     * Takes the totals of a session. Null when they are impossible or the session is over: another one of the same player started
     * since, so nobody can play twice at a time, or the player is deleted. `isOver` asks for a new session, because a new week began.
     * `feats` is empty in reports of older games. `boat` is the kind that the player switched to last. It is kept for accounts, so that
     * they have it the next time. `blueAt` is where a blue boat lay that they stepped into. A claim that the server cannot prove
     * is left out, and the rest of the report still counts.
     */
    async report({ session, seconds, metres, visits, arrivals = [], feats = [], boat, blueAt }) {
      if (typeof session !== 'string') return null;
      const [[known], kept, been] = (await client.batch([
        { sql: `SELECT s.*, p."deletedAt",
            NOT EXISTS (SELECT 1 FROM "play_session" WHERE "playerId" = s."playerId" AND rowid > s.rowid) AS "isLatest",
            (SELECT v."place" FROM "visit" v JOIN "play_session" o ON o."id" = v."sessionId" WHERE o."playerId" = s."playerId" AND o.rowid < s.rowid
              ORDER BY o.rowid DESC, v."number" DESC LIMIT 1) AS "from"
          FROM "play_session" s JOIN "player" p ON p."id" = s."playerId" WHERE s."id" = ?`, args: [session] },
        { sql: 'SELECT "place", "isTrip" FROM "visit" WHERE "sessionId" = ? ORDER BY "number"', args: [session] },
        readBeen(session),
      ], 'read')).map(({ rows }) => rows);
      if (!known || known.deletedAt || !known.isLatest) return null;
      const isOver = Date.parse(known.startedAt) < weekStart(now());
      if (isCount(seconds) && seconds < known.seconds) return { isOver }; // overtaken by a later report

      const before = { ...known, visits: kept.map(({ place, isTrip }) => ({ place, isTrip: Boolean(isTrip) })), been: namesOf(been) };
      if (!isPossible({ seconds, metres, visits, arrivals, feats, boat, blueAt }, { before, elapsed: (now() - Date.parse(known.startedAt)) / 1000 })) return null;
      const keepsBoat = boat && !known.isGuest && canHave(boat, farthestOf([...before.been, ...namesOf(visits)], map));
      const at = time(), mark = feat => (feats.includes(feat) ? 1 : null);
      const answers = await client.batch([
        {
          sql: 'UPDATE "play_session" SET "seconds" = max("seconds", ?), "metres" = max("metres", ?), "lastSeenAt" = ?, "drifted" = coalesce(?, "drifted"), "cleanRun" = coalesce(?, "cleanRun") WHERE "id" = ?',
          args: [seconds, metres, at, mark('longest-drift'), mark('clean-run'), session],
        },
        ...visits.slice(kept.length).map(({ place, isTrip }, i) => ({
          sql: 'INSERT OR IGNORE INTO "visit" VALUES (?, ?, ?, ?, ?)', args: [session, kept.length + i, place, isTrip ? 1 : 0, at],
        })),
        ...arrivals.map(place => ({ sql: 'INSERT OR IGNORE INTO "arrival" VALUES (?, ?, ?)', args: [session, place, at] })),
        ...(keepsBoat ? [{ sql: 'UPDATE "player" SET "boat" = ? WHERE "id" = ?', args: [boat, known.playerId] }] : []),
        ...(blueAt && isAtBlueDock(blueAt, [...before.been, ...namesOf(visits)]) ? [grantBlue(session, at)] : []),
        readFacts(known.playerId),
      ], 'write');
      return { isOver, achievements: achievementsFrom(answers.at(-1).rows[0]) };
    },

    /** Marks the guest as deleted and forgets the name and the key. What was played stays, and belongs to nobody. */
    forgetGuest: key => run('UPDATE "player" SET "deletedAt" = ?, "name" = NULL, "keyHash" = NULL WHERE "keyHash" = ?', time(), hash(key)),

    /** The same for an account: its name, email address, number at Google or X and every sign-in go, the marked rows stay. */
    async deleteUser(id) {
      const at = time();
      await client.batch([
        { sql: 'UPDATE "user" SET "name" = \'\', "email" = "id" || \'@deleted.invalid\', "emailVerified" = 0, "image" = NULL, "leaderboardName" = NULL, "leaderboardKey" = NULL, "deletedAt" = ?, "updatedAt" = ? WHERE "id" = ?', args: [at, at, id] },
        { sql: 'UPDATE "player" SET "deletedAt" = ?, "name" = NULL, "keyHash" = NULL, "boat" = NULL WHERE "userId" = ?', args: [at, id] },
        { sql: 'DELETE FROM "account" WHERE "userId" = ?', args: [id] },
        { sql: 'DELETE FROM "session" WHERE "userId" = ?', args: [id] },
      ], 'write');
    },
  };
}
