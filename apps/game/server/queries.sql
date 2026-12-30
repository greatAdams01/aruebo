-- Questions for the Aruebo database. Paste one at a time into the SQL console of your database. They only read, except
-- "Hide a name" and "Show a hidden name again" at the end.
--
-- Days and weeks are those of Port Harcourt. Play at another address than BETTER_AUTH_URL never counts. A guest is somebody without an account. Whoever
-- signs up later counts as a guest for what they did before and as registered for what they did after.
-- Deleted players stay in the counts of the past, without a name. test/players.test.js runs every question here.

-- ## Players so far
-- `players` can still come back, `deleted` asked to be forgotten.
SELECT CASE WHEN "userId" IS NULL THEN 'guest' ELSE 'registered' END AS type,
  sum("deletedAt" IS NULL) AS players, sum("deletedAt" IS NOT NULL) AS deleted
FROM "player" WHERE "site" = 'live' AND "mergedInto" IS NULL
GROUP BY type ORDER BY type;

-- ## Days
-- Who played on each day, and how much. Somebody who signs up during the day is in both lines.
SELECT date(s."startedAt", '+1 hour') AS day, CASE WHEN s."isGuest" THEN 'guest' ELSE 'registered' END AS type,
  count(DISTINCT s."playerId") AS players, count(*) AS sessions, round(sum(s."seconds") / 3600.0, 1) AS hours, round(sum(s."metres") / 1000.0, 1) AS km,
  sum((SELECT count(*) FROM "visit" v WHERE v."sessionId" = s."id" AND v."isTrip")) AS trips
FROM "play_session" s JOIN "player" p ON p."id" = s."playerId"
WHERE p."site" = 'live'
GROUP BY day, type ORDER BY day DESC, type;

-- ## Engagement
-- How much a guest and a registered player do.
WITH session AS (
  SELECT s.*, CASE WHEN s."isGuest" THEN 'guest' ELSE 'registered' END AS type,
    (SELECT count(*) FROM "visit" v WHERE v."sessionId" = s."id" AND v."isTrip") AS trips
  FROM "play_session" s JOIN "player" p ON p."id" = s."playerId" WHERE p."site" = 'live'
), reached AS (
  SELECT s.type, count(DISTINCT s."playerId" || ' ' || v."place") AS places FROM session s JOIN "visit" v ON v."sessionId" = s."id" GROUP BY s.type
)
SELECT s.type, count(DISTINCT s."playerId") AS players, count(*) AS sessions,
  round(1.0 * count(*) / count(DISTINCT s."playerId"), 1) AS sessions_per_player,
  round(avg(s."seconds") / 60, 1) AS minutes_per_session, round(avg(s."metres") / 1000, 1) AS km_per_session,
  round(avg(s.trips), 2) AS trips_per_session,
  round(1.0 * coalesce((SELECT places FROM reached r WHERE r.type = s.type), 0) / count(DISTINCT s."playerId"), 1) AS places_per_player
FROM session s GROUP BY s.type ORDER BY s.type;

-- ## Retention
-- Of the players who first played in a week, the percentage who played again on the next day, or on any later day within 7 or 30 days.
-- Players for whom that time is not over yet are left out, so new weeks start empty.
WITH play AS (
  SELECT p."id", CASE WHEN p."registeredAt" < p."createdAt" THEN 'registered' ELSE 'guest' END AS started_as,
    julianday(date(s."startedAt", '+1 hour')) AS day, min(julianday(date(s."startedAt", '+1 hour'))) OVER (PARTITION BY p."id") AS first_day
  FROM "player" p JOIN "play_session" s ON s."playerId" = p."id" WHERE p."site" = 'live'
), cohort AS (
  SELECT "id", started_as, first_day, julianday(date('now', '+1 hour')) - first_day AS age,
    max(day = first_day + 1) AS next_day, max(day > first_day AND day <= first_day + 7) AS week, max(day > first_day AND day <= first_day + 30) AS month
  FROM play GROUP BY "id"
)
SELECT date(first_day, '-6 days', 'weekday 1') AS first_week, started_as, count(*) AS players,
  round(100 * avg(CASE WHEN age > 1 THEN next_day END)) AS next_day,
  round(100 * avg(CASE WHEN age > 7 THEN week END)) AS within_7_days,
  round(100 * avg(CASE WHEN age > 30 THEN month END)) AS within_30_days
FROM cohort GROUP BY first_week, started_as ORDER BY first_week DESC, started_as;

-- ## From guest to registered
-- Of the guests who first played in a week, how many have signed up since, and after how many days on average.
-- Signing in to an account that already had a player is not a new registration and is not counted.
SELECT date("createdAt", '+1 hour', '-6 days', 'weekday 1') AS first_week, count(*) AS guests, count("registeredAt") AS registered,
  round(100.0 * count("registeredAt") / count(*), 1) AS percent, round(avg(julianday("registeredAt") - julianday("createdAt")), 1) AS days_until
FROM "player" WHERE "site" = 'live' AND "mergedInto" IS NULL AND ("registeredAt" IS NULL OR "registeredAt" >= "createdAt")
GROUP BY first_week ORDER BY first_week DESC;

-- ## Places
-- How many players have been to each place, and how many trips ended there.
SELECT v."place", count(DISTINCT s."playerId") AS players, sum(v."isTrip") AS trips
FROM "visit" v JOIN "play_session" s ON s."id" = v."sessionId" JOIN "player" p ON p."id" = s."playerId"
WHERE p."site" = 'live'
GROUP BY v."place" ORDER BY players DESC, trips DESC;

-- ## Leaderboard names
-- Every name that somebody chose, the newest first, and whether it is hidden.
SELECT "leaderboardName" AS name, CASE WHEN "leaderboardKey" IN (SELECT "key" FROM "hidden_name") THEN 'hidden' ELSE 'shown' END AS state, "updatedAt" AS changed
FROM "user" WHERE "leaderboardName" IS NOT NULL AND "deletedAt" IS NULL
ORDER BY "updatedAt" DESC;

-- ## Hide a name
-- This one changes something. Put the name from the leaderboard between the quotes of NAME HERE. It goes from the leaderboard at once,
-- also when it is written with other capitals, spaces or accents, nobody can choose it again, and the player is asked for another one.
-- A quote inside a name is written twice: O''Neil.
INSERT OR IGNORE INTO "hidden_name" SELECT DISTINCT "leaderboardKey", strftime('%Y-%m-%dT%H:%M:%fZ', 'now') FROM "user" WHERE "leaderboardName" = 'NAME HERE';

-- ## Show a hidden name again
-- This one changes something too, and takes back "Hide a name".
DELETE FROM "hidden_name" WHERE "key" IN (SELECT "leaderboardKey" FROM "user" WHERE "leaderboardName" = 'NAME HERE');
