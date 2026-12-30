# The server

The game runs without a server. With one, players can sign in with Google or X, earn achievements, keep their places on every device and be on a weekly leaderboard, and you can count how much is played.

## Try it on your computer

```sh
cp apps/game/.env.example apps/game/.env
```

Fill in `apps/game/.env`, which Git ignores, and start `npm run dev`. The dev server then answers `/api` beside the game. If something is missing, <http://127.0.0.1:4177/api/account> names the settings that are `missing`, never a value, and says whether the `database` was reached.

| Name | What |
| --- | --- |
| `TURSO_DATABASE_URL` | the database. `file:aruebo.db` is a file in `apps/game`; `libsql://…` is a [Turso](https://turso.tech) database. Without this setting there is no server |
| `TURSO_AUTH_TOKEN` | the token of the Turso database. Not needed for a file |
| `BETTER_AUTH_URL` | where you open the game, without a path. Signing in works only at this address |
| `BETTER_AUTH_SECRET` | signs the cookies; at least 32 random characters. Changing it signs everybody out |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | an OAuth client for web applications from the [Google Cloud console](https://console.cloud.google.com/apis/credentials). Its redirect address is `http://127.0.0.1:4177/api/auth/callback/google` |
| `TWITTER_CLIENT_ID`, `TWITTER_CLIENT_SECRET` | an OAuth 2.0 app from the [X developer portal](https://developer.x.com). Its redirect address is `http://127.0.0.1:4177/api/auth/callback/twitter` |

At least one of the two sign-ins has to be set up, or the server stays off for guests too. The tables are made with the first request.

`npm run preview` serves the built game with the same server at port 4178. Set `BETTER_AUTH_URL` and the redirect addresses to that port to sign in there.

## Before other people play on your copy

- **The privacy notice** in `apps/game/privacy.html` is a template. Put in who you are and how to reach you, and make it true for your copy: the companies you use, where the data is, and the law where you are. Then change its date and `NOTICE_VERSION` in `apps/game/src/privacy-notice.js` together, and everybody is asked to agree again. The template is not legal advice.
- **Hosting.** `createAccounts({ env })` in `apps/game/server/accounts.js` returns a function from a `Request` to a `Response`. Send `/api/*` to it on any host that speaks the web's own request format, or through `toNodeHandler` from `better-auth/node` as `apps/game/vite.config.js` does. The rest of the site is static, from `apps/game/dist`. Serve it over `https://`. Vite's own dev and preview servers are not made for the public.
- **Limit requests** in front of the server. It has no rate limit of its own.
- **Keep secrets out of Git.** `.env` is ignored. Never put its values into another file here.

## What it does

`apps/game/server` has all of it, and the game asks it at `/api/account`, `/api/auth/*` and `/api/play/*`. Nothing in the game waits for the answers. If there is none within eight seconds, everybody plays on as a guest.

- `accounts.js` answers the requests. Of [Better Auth](https://better-auth.com) only the four addresses that the game uses are open.
- `auth.js` sets Better Auth up to keep little: no picture, IP address, browser name, or keys that Google and X hand out. X is not asked for an email address, so the `email` column gets a made-up one that ends in `.invalid`.
- `players.js` has the guests, sessions, achievements and the leaderboard.
- `name-rules.js` has the words that leaderboard names may not contain.
- `queries.sql` has questions to ask the database: players, days, retention, places, and hiding a name from the leaderboard. A test runs each of them.

A guest gets a cookie with a random key, which scripts cannot read, and the database keeps only its hash. Whoever signs in on that browser keeps what they did as a guest. "Delete my data" and "Delete account" erase the name, email address, ID and sign-ins, and leave the times and distances without saying whose they were.

### Statistics

`src/play-log.js` counts and `src/play-reports.js` sends the totals of a session each minute and when the page is left. A session lasts until the page closes, or half an hour without play. `isPossible()` in `players.js` measures every report against the server's clock and the map: not more seconds than have passed, not more metres than the fastest boat allows, only places that exist and at least the distance between them. It refuses the rest. A program that pretends to sail at a possible speed is not caught.

The achievements and their rules are in `src/achievements.js`. The server works them out from the database each time, so new ones count what was played before.

The leaderboard shows this week's players by distance, from Monday at midnight in Port Harcourt. Only players with an account who chose a name for it are on it.

### Database

`server/migrations.js` holds the tables as numbered steps, and the table `migration` the steps a database has had. The first request runs the missing ones. Read the rules at the top of that file before adding a step.

| Table | Holds |
| --- | --- |
| `user` | an account: name, email address and whether Google checked it, when it started, `noticeVersion`, the privacy notice the player agreed to, `deletedAt`, `leaderboardName`, and `leaderboardKey`, that name without capitals, accents, spaces and signs |
| `account` | the player's ID at Google or X |
| `session` | who is signed in, until when |
| `verification` | nothing; Better Auth wants it |
| `player` | somebody who plays, guest or not: `name`, the username; `userId`, the account, empty for guests; `keyHash`, what the guest's cookie must match; `site`, `live` at the address in `BETTER_AUTH_URL` and `preview` anywhere else; when they first and last started a game; `boat`, the colour that an account sailed last; `registeredAt`; `deletedAt`; `mergedInto`, the player that took over the guest's sessions |
| `play_session` | one sitting: the player, `isGuest` at that time, start, last report, `seconds` and `metres`; `drifted`, `cleanRun` and `blueFoundAt` for the achievements that were earned in it |
| `visit` | the places reached in a session, in order. `isTrip` when it was the chosen destination |
| `arrival` | the places discovered in a session, once each |
| `hidden_name` | the `leaderboardKey` of names that may not be shown |

The tests use the same database client on a temporary file, with stand-ins for Google and X, so they need no network and no settings.
