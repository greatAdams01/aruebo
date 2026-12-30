/**
 * The database, step by step. The first request after a deploy runs the steps the database has not had yet, in this order.
 *
 * Never change or remove a step that has been deployed, add a new one. Deploy previews and the live site share one database, and an
 * older deploy may still be running, so a step may only add: new tables, new indexes, and new columns that may be empty.
 */
export const MIGRATIONS = [
  {
    name: '0001-accounts',
    // As Better Auth 1.7 asks for them, with `noticeVersion` and the last index added. A test compares.
    statements: [
      `CREATE TABLE "user" (
        "id" text NOT NULL PRIMARY KEY, "name" text NOT NULL, "email" text NOT NULL UNIQUE, "emailVerified" integer NOT NULL, "image" text,
        "createdAt" date NOT NULL, "updatedAt" date NOT NULL, "noticeVersion" text NOT NULL)`,
      `CREATE TABLE "session" (
        "id" text NOT NULL PRIMARY KEY, "expiresAt" date NOT NULL, "token" text NOT NULL UNIQUE, "createdAt" date NOT NULL, "updatedAt" date NOT NULL,
        "ipAddress" text, "userAgent" text, "userId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE)`,
      `CREATE TABLE "account" (
        "id" text NOT NULL PRIMARY KEY, "accountId" text NOT NULL, "providerId" text NOT NULL, "userId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
        "accessToken" text, "refreshToken" text, "idToken" text, "accessTokenExpiresAt" date, "refreshTokenExpiresAt" date, "scope" text, "password" text,
        "createdAt" date NOT NULL, "updatedAt" date NOT NULL)`,
      `CREATE TABLE "verification" (
        "id" text NOT NULL PRIMARY KEY, "identifier" text NOT NULL, "value" text NOT NULL, "expiresAt" date NOT NULL, "createdAt" date NOT NULL, "updatedAt" date NOT NULL)`,
      'CREATE INDEX "session_userId_idx" ON "session" ("userId")',
      'CREATE INDEX "account_userId_idx" ON "account" ("userId")',
      'CREATE INDEX "verification_identifier_idx" ON "verification" ("identifier")',
      'CREATE UNIQUE INDEX "account_provider_idx" ON "account" ("providerId", "accountId")',
    ],
  },
  {
    name: '0002-players',
    // What each column means is in docs/server.md, under "Database".
    statements: [
      'ALTER TABLE "user" ADD COLUMN "deletedAt" date',
      `CREATE TABLE "player" (
        "id" text NOT NULL PRIMARY KEY, "userId" text UNIQUE, "name" text, "keyHash" text UNIQUE, "site" text NOT NULL, "noticeVersion" text NOT NULL,
        "createdAt" text NOT NULL, "lastPlayedAt" text NOT NULL, "registeredAt" text, "deletedAt" text, "mergedInto" text)`,
      `CREATE TABLE "play_session" (
        "id" text NOT NULL PRIMARY KEY, "playerId" text NOT NULL REFERENCES "player" ("id"), "isGuest" integer NOT NULL,
        "startedAt" text NOT NULL, "lastSeenAt" text NOT NULL, "seconds" integer NOT NULL DEFAULT 0, "metres" integer NOT NULL DEFAULT 0)`,
      `CREATE TABLE "visit" (
        "sessionId" text NOT NULL REFERENCES "play_session" ("id"), "number" integer NOT NULL, "place" text NOT NULL, "isTrip" integer NOT NULL,
        "at" text NOT NULL, PRIMARY KEY ("sessionId", "number"))`,
      'CREATE INDEX "play_session_playerId_idx" ON "play_session" ("playerId")',
      'CREATE INDEX "play_session_startedAt_idx" ON "play_session" ("startedAt")',
      'CREATE INDEX "player_forgotten_idx" ON "player" ("lastPlayedAt") WHERE "keyHash" IS NOT NULL',
    ],
  },
  {
    name: '0003-leaderboard',
    statements: [
      'ALTER TABLE "user" ADD COLUMN "leaderboardName" text',
      'ALTER TABLE "user" ADD COLUMN "leaderboardKey" text',
      'CREATE TABLE "hidden_name" ("key" text NOT NULL PRIMARY KEY, "hiddenAt" text NOT NULL)',
    ],
  },
  {
    name: '0004-achievements',
    // Not on "visit": older deploys fill that table without naming its columns.
    statements: [
      'ALTER TABLE "play_session" ADD COLUMN "drifted" integer',
      'ALTER TABLE "play_session" ADD COLUMN "cleanRun" integer',
    ],
  },
  {
    name: '0005-boats',
    statements: ['ALTER TABLE "player" ADD COLUMN "boat" text'],
  },
  {
    name: '0006-blue-discovery',
    statements: ['ALTER TABLE "play_session" ADD COLUMN "blueFoundAt" text'],
  },
  {
    name: '0007-arrivals',
    statements: [`CREATE TABLE "arrival" (
      "sessionId" text NOT NULL REFERENCES "play_session" ("id"), "place" text NOT NULL, "at" text NOT NULL, PRIMARY KEY ("sessionId", "place"))`],
  },
];

const readDone = async client => new Set((await client.execute('SELECT "name" FROM "migration"')).rows.map(({ name }) => name));

/** Brings the database up to date. Also tells whether it can be reached: it always asks at least one question. */
export async function migrate(client, migrations = MIGRATIONS) {
  await client.execute('CREATE TABLE IF NOT EXISTS "migration" ("name" text NOT NULL PRIMARY KEY, "appliedAt" text NOT NULL)');
  const done = await readDone(client);
  for (const { name, statements } of migrations) {
    if (done.has(name)) continue;
    try {
      // All or nothing. The name goes first, so of two servers that start together the second stops there.
      await client.batch([{ sql: 'INSERT INTO "migration" VALUES (?, ?)', args: [name, new Date().toISOString()] }, ...statements], 'write');
    } catch (err) {
      if (!(await readDone(client)).has(name)) throw err;
    }
  }
}
