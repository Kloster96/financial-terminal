import { Hono, type Context } from 'hono';
import { changeCredentialSchema, loginSchema, setupSchema, type AuthStatus } from '../../shared/schemas/auth';
import { changeCredential, login, logout, setupCredential } from '../auth/service';
import type { Database } from '../db/connection';
import { getUser } from '../db/repositories/user';
import { HttpError, parseBody } from '../http/errors';
import { clearSessionCookie, hasValidSession, readSessionToken, requireSession, setSessionCookie, type AppEnv } from '../http/session';

export interface AuthRouteDeps {
  readonly db: Database;
  readonly now: () => Date;
  readonly isLoopbackRequest: (c: Context) => boolean;
}

export function authRoutes({ db, now, isLoopbackRequest }: AuthRouteDeps): Hono<AppEnv> {
  const routes = new Hono<AppEnv>();
  const clock = (userAgent: string | undefined) => ({ now: now(), ...(userAgent ? { userAgent } : {}) });
  // The lockout counter is split by origin, so the LAN can never lock out the PC (ADR 0013).
  const attempt = (c: Context) => ({
    ...clock(c.req.header('User-Agent')),
    scope: isLoopbackRequest(c) ? ('local' as const) : ('remote' as const),
  });

  routes.get('/status', (c) => {
    const status: AuthStatus = { setupRequired: !getUser(db), authenticated: hasValidSession(c, db, now()) };
    return c.json(status);
  });

  routes.post('/setup', async (c) => {
    // Whoever creates the credential owns the app: only the PC itself may do it, never the LAN.
    if (!isLoopbackRequest(c)) {
      throw new HttpError(403, 'SETUP_LOCAL_ONLY', 'The first setup must be done on the PC running the app');
    }
    const body = await parseBody(c, setupSchema);
    setSessionCookie(c, await setupCredential(db, body, clock(c.req.header('User-Agent'))));
    return c.json({ authenticated: true }, 201);
  });

  routes.post('/login', async (c) => {
    const body = await parseBody(c, loginSchema);
    const previousToken = readSessionToken(c);
    setSessionCookie(c, await login(db, body, { ...attempt(c), ...(previousToken ? { previousToken } : {}) }));
    return c.json({ authenticated: true });
  });

  routes.post('/logout', (c) => {
    const token = readSessionToken(c);
    if (token) logout(db, token);
    clearSessionCookie(c);
    return c.body(null, 204);
  });

  routes.post('/change-credential', requireSession(db, now), async (c) => {
    const body = await parseBody(c, changeCredentialSchema);
    setSessionCookie(c, await changeCredential(db, body, attempt(c)));
    return c.json({ authenticated: true });
  });

  return routes;
}
