import { betterAuth } from 'better-auth';
import { APIError, createAuthMiddleware, getOAuthState } from 'better-auth/api';
import { NOTICE_VERSION } from '../src/privacy-notice.js';
import { createLibsqlDialect } from './libsql-dialect.js';

const DAY = 24 * 60 * 60; // seconds

/** The box in the sign-in dialog was ticked, under the notice that is current. */
const hasAgreed = said => said?.agreesTo === NOTICE_VERSION;

function requireAgreement(said) {
  if (!hasAgreed(said)) throw new APIError('BAD_REQUEST', { code: 'AGREEMENT_NEEDED', message: 'Confirm your age and agree to the privacy notice first.' });
}

/**
 * Better Auth, set up to keep as little as it can: no picture, no IP address, no browser name, and none of the keys that
 * Google and X hand out, because the game never calls them again after the sign-in.
 */
export function authOptions({ client, origin, secret, google, twitter }) {
  return {
    baseURL: origin,
    basePath: '/api/auth',
    secret,
    database: { dialect: createLibsqlDialect(client), type: 'sqlite', transaction: true },
    socialProviders: {
      ...(google && { google: { ...google, prompt: 'select_account' } }),
      // Without the email address, which X only gives to apps that have asked for it in X's developer portal.
      ...(twitter && { twitter: { ...twitter, disableDefaultScope: true, scope: ['users.read', 'tweet.read'] } }),
    },
    account: {
      storeStateStrategy: 'cookie',
      updateAccountOnSignIn: false,
      accountLinking: { enabled: false },
    },
    session: { expiresIn: 30 * DAY, updateAge: DAY, freshAge: 0 }, // 0, so deleting the account never asks to sign in again
    user: {
      // Filled in below. The database refuses a player without it.
      additionalFields: { noticeVersion: { type: 'string', required: false, input: false } },
      deleteUser: { enabled: true },
    },
    advanced: { ipAddress: { disableIpTracking: true } },
    rateLimit: { enabled: false }, // it counts by IP address, which is not tracked: limit requests in front of the server
    onAPIError: { errorURL: `${origin}/?sign-in=failed` },
    logger: { level: 'error' },
    hooks: {
      before: createAuthMiddleware(async ({ path, body }) => {
        if (path === '/sign-in/social') requireAgreement(body?.additionalData);
      }),
    },
    databaseHooks: {
      user: {
        create: {
          async before(user) {
            const said = await getOAuthState();
            requireAgreement(said);
            return { data: { ...user, image: null, noticeVersion: said.agreesTo } };
          },
        },
      },
      account: {
        create: {
          before: async account => ({
            data: { ...account, accessToken: null, refreshToken: null, idToken: null, accessTokenExpiresAt: null, refreshTokenExpiresAt: null },
          }),
        },
      },
      session: {
        create: {
          before: async session => ({ data: { ...session, ipAddress: null, userAgent: null } }),
          // Somebody who agreed to an older notice when they signed up has just ticked the box again.
          async after({ userId }) {
            if (hasAgreed(await getOAuthState())) await client.execute({ sql: 'UPDATE "user" SET "noticeVersion" = ? WHERE "id" = ?', args: [NOTICE_VERSION, userId] });
          },
        },
      },
    },
  };
}

export const createAuth = settings => betterAuth(authOptions(settings));
