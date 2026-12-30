import { createAsk } from './ask-server.js';
import { NOTICE_VERSION } from './privacy-notice.js';

/** The parts of the address that a sign-in leaves behind when it leads back to the game. */
const LEFT_BEHIND = ['sign-in', 'error', 'error_description'];

/** Talks to the server about the player's account. See docs/server.md. */
export function createAccount({ fetch, location }) {
  const ask = createAsk(fetch);

  return {
    /** What the game may offer, `{ providers, signInAt, user }`, or null when accounts are off, for whatever reason. */
    async load() {
      try {
        const offer = await ask('/api/account');
        return offer.providers.length ? offer : null;
      } catch {
        return null;
      }
    },
    /** Leaves the game for Google's or X's own page. Only for a player who has ticked the box. */
    async signIn(provider) {
      const back = new URLSearchParams(location.search).toString();
      const failed = new URLSearchParams([...new URLSearchParams(back), ['sign-in', 'failed']]);
      const { url } = await ask('/api/auth/sign-in/social', {
        provider,
        callbackURL: back ? `${location.pathname}?${back}` : location.pathname,
        errorCallbackURL: `${location.pathname}?${failed}`,
        additionalData: { agreesTo: NOTICE_VERSION },
      });
      location.assign(url);
    },
    signOut: () => ask('/api/auth/sign-out', {}),
    deleteAccount: () => ask('/api/auth/delete-user', {}),
  };
}

/** Whether the player comes back from a sign-in that went wrong, and the address without the traces of it. Cancelling is not wrong. */
export function readReturn({ pathname, search }) {
  const params = new URLSearchParams(search);
  if (params.get('sign-in') !== 'failed') return { hasFailed: false, address: pathname + search };
  const wasCancelled = params.get('error') === 'access_denied';
  LEFT_BEHIND.forEach(name => params.delete(name));
  return { hasFailed: !wasCancelled, address: `${pathname}?${params}`.replace(/\?$/, '') };
}
