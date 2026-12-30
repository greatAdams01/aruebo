const EVERY = 60_000;                       // ms between reports
const RETRY = { first: 15_000, longest: 240_000 }; // ms between tries to start a session, doubled each time
const LONGEST_BREAK = 30 * 60_000;          // ms without play after which it is a new session

/**
 * Tells the server about the play. It has the session, `/api/play/start` answers with its number and `/api/play/report` takes the
 * totals since then, so a report that is lost or comes twice does no harm. Nothing in the game waits for any of this.
 *
 * @param ask sends `(path, body)` and answers with the body, or throws an error with the `status` if there was an answer
 * @param log see play-log.js
 * @param onUnlock hears of achievements, by their `id`, when the server has just granted them
 */
export function createPlayReports({ ask, log, onUnlock = () => {}, now = Date.now, setTimeout = globalThis.setTimeout, clearTimeout = globalThis.clearTimeout }) {
  let who = null, session = null, wait = RETRY.first, timer = null, isAsking = false, isUrgent = false;
  let sent = '', seen = '', playedAt = 0; // the totals the server has, the last ones here, and when those changed
  let achieved = null; // what the player has, by the server's last word

  const next = ms => {
    clearTimeout(timer);
    timer = who ? setTimeout(tick, ms) : null;
  };

  const totalsNow = () => {
    const arrivals = log.arrivals(), feats = log.feats(), boat = log.boat(), blueAt = log.blueAt();
    return { ...log.totals(), ...(arrivals.length && { arrivals }), ...(feats.length && { feats }), ...(boat && { boat }), ...(blueAt && { blueAt }) };
  };

  /** @param unlocked what the server granted just now, which is news also in its first answer */
  function learn(achievements, unlocked = []) {
    if (!achievements) return; // an older server
    const fresh = achieved ? achievements.filter(id => !achieved.has(id)) : unlocked;
    achieved = new Set(achievements);
    if (fresh.length) onUnlock(fresh);
  }

  /** Only an answer that a later try cannot change. */
  const isFinal = ({ status }) => status >= 400 && status < 500 && status !== 429;

  async function start() {
    const asked = who;
    try {
      const answer = await ask('/api/play/start', asked);
      if (who !== asked) return;
      if (!answer.session) throw new Error('This is not our server');
      session = answer.session;
      wait = RETRY.first;
      log.clear(answer.farthest); // the server counts from here as well
      sent = seen = JSON.stringify(totalsNow());
      learn(answer.achievements, answer.unlocked);
      playedAt = now();
      next(EVERY);
    } catch (err) {
      if (who !== asked) return;
      if (isFinal(err)) return stop();
      next(wait);
      wait = Math.min(RETRY.longest, wait * 2);
    }
  }

  async function report() {
    const totals = totalsNow(), body = JSON.stringify(totals), reported = session;
    if (body !== seen) {
      if (now() - playedAt > LONGEST_BREAK) return start();
      seen = body;
      playedAt = now();
    }
    if (body === sent) return next(EVERY);
    try {
      const { isOver, achievements } = await ask('/api/play/report', { session, ...totals });
      if (session === reported) [session, sent] = [isOver ? null : session, body];
      if (who) learn(achievements);
    } catch (err) {
      if (session === reported && isFinal(err)) session = null; // over, for example because the player went on elsewhere
    }
    if (who) next(session ? EVERY : 0);
  }

  async function tick() {
    timer = null;
    if (isAsking || !who) return;
    isAsking = true;
    await (session ? report() : start());
    isAsking = false;
    if (who && (!timer || (isUrgent && session))) next(0); // somebody else started to play meanwhile, or there is news
    isUrgent = false;
  }

  function stop() {
    who = session = achieved = null;
    next();
  }

  return {
    /** The game starts. `player` is `{ name, agreesTo }`, the name null for somebody who is signed in. */
    start(player) {
      stop();
      who = player;
      wait = RETRY.first;
      return tick();
    },
    /** Sends now what there is, for news or a page that may be about to close. */
    flush() {
      if (isAsking) isUrgent = true;
      else if (session) return tick();
    },
    /** From here on nobody is told anything. */
    stop,
  };
}
