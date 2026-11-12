import type { Context, MiddlewareHandler } from 'hono';
import { secureHeaders } from 'hono/secure-headers';
import { HttpError } from './errors';

/** Strict CSP: the app only loads its own scripts, styles and API (ADR 0013). */
export const securityHeaders = (): MiddlewareHandler =>
  secureHeaders({
    contentSecurityPolicy: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'"],
      styleSrc: ["'self'"],
      imgSrc: ["'self'", 'data:'],
      connectSrc: ["'self'"],
      objectSrc: ["'none'"],
      baseUri: ["'none'"],
      formAction: ["'self'"],
      frameAncestors: ["'none'"],
    },
    xFrameOptions: 'DENY',
    referrerPolicy: 'no-referrer',
    // HSTS is meaningless over plain HTTP on localhost or the LAN.
    strictTransportSecurity: false,
  });

/** The Host the client asked for. The Node adapter builds the URL from it, so the URL is the fallback. */
const requestHost = (c: Context): string => c.req.header('Host') ?? new URL(c.req.url).host;

function hostnameOf(host: string): string | undefined {
  try {
    return new URL(`http://${host}`).hostname;
  } catch {
    return undefined;
  }
}

function isSameOrigin(origin: string | undefined, host: string): boolean {
  if (!origin) return false;
  try {
    const url = new URL(origin);
    return (url.protocol === 'http:' || url.protocol === 'https:') && url.host === host;
  } catch {
    return false;
  }
}

/**
 * DNS rebinding guard: a malicious site can point its own domain at 127.0.0.1, but the browser
 * still sends that domain in Host. Only our own names and addresses are served.
 */
export const hostGuard =
  (allowedHosts: () => ReadonlySet<string>): MiddlewareHandler =>
  async (c, next) => {
    const hostname = hostnameOf(requestHost(c));
    if (!hostname || !allowedHosts().has(hostname)) {
      throw new HttpError(403, 'HOST_NOT_ALLOWED', 'Host not allowed');
    }
    await next();
  };

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * CSRF guard on top of SameSite=Strict: every state-changing request must come from our own
 * origin. Browsers always send Origin on POST/PUT/PATCH/DELETE.
 */
export const originGuard = (): MiddlewareHandler => async (c, next) => {
  if (!SAFE_METHODS.has(c.req.method)) {
    const fetchSite = c.req.header('Sec-Fetch-Site');
    if (!isSameOrigin(c.req.header('Origin'), requestHost(c)) || (fetchSite !== undefined && fetchSite !== 'same-origin')) {
      throw new HttpError(403, 'ORIGIN_NOT_ALLOWED', 'Cross-origin request rejected');
    }
  }
  await next();
};
