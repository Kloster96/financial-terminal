import type { Context, MiddlewareHandler } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import { ABSOLUTE_SESSION_DAYS, validateSession } from '../auth/sessions';
import type { Database } from '../db/connection';
import { getSettings } from '../db/repositories/settings';
import { HttpError } from './errors';

export const SESSION_COOKIE = 'ft_session';

export type AppEnv = { Variables: { sessionToken: string } };

export function setSessionCookie(c: Context, token: string): void {
  setCookie(c, SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: 'Strict',
    path: '/',
    maxAge: ABSOLUTE_SESSION_DAYS * 24 * 60 * 60,
    // Over plain HTTP (localhost, LAN) a Secure cookie would be dropped by the browser.
    secure: new URL(c.req.url).protocol === 'https:',
  });
}

export function clearSessionCookie(c: Context): void {
  deleteCookie(c, SESSION_COOKIE, { path: '/' });
}

export const readSessionToken = (c: Context): string => getCookie(c, SESSION_COOKIE) ?? '';

export function hasValidSession(c: Context, db: Database, now: Date): boolean {
  return validateSession(db, readSessionToken(c), { now, idleMinutes: getSettings(db).sessionIdleMinutes });
}

export const requireSession =
  (db: Database, now: () => Date): MiddlewareHandler<AppEnv> =>
  async (c, next) => {
    if (!hasValidSession(c, db, now())) {
      throw new HttpError(401, 'UNAUTHENTICATED', 'Sign in required');
    }
    c.set('sessionToken', readSessionToken(c));
    await next();
  };
