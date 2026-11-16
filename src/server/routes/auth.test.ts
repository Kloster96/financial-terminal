import { beforeEach, describe, expect, it } from 'vitest';
import { createTestDb } from '../__fixtures__/db';
import { createApp, type AppDeps } from '../app';
import type { Database } from '../db/connection';

const ORIGIN = 'http://localhost:4280';
let db: Database;
let now: Date;
let loopback: boolean;

function app(overrides: Partial<AppDeps> = {}) {
  return createApp({
    db,
    now: () => now,
    network: { port: 4280, lanAddresses: () => ['192.168.1.20'], isLoopbackRequest: () => loopback },
    ...overrides,
  });
}

function request(path: string, init: { method?: string; body?: unknown; cookie?: string; headers?: Record<string, string> } = {}) {
  const headers: Record<string, string> = { Host: 'localhost:4280', ...init.headers };
  if (init.method && init.method !== 'GET') headers.Origin ??= ORIGIN;
  if (init.body !== undefined) headers['Content-Type'] = 'application/json';
  if (init.cookie) headers.Cookie = init.cookie;
  return app().request(path, {
    method: init.method ?? 'GET',
    headers,
    ...(init.body !== undefined ? { body: JSON.stringify(init.body) } : {}),
  });
}

const sessionCookie = (res: Response) => res.headers.get('Set-Cookie')?.split(';')[0] ?? '';

async function setUp(secret = '482915') {
  const res = await request('/api/auth/setup', { method: 'POST', body: { kind: 'pin', secret } });
  expect(res.status).toBe(201);
  return sessionCookie(res);
}

beforeEach(() => {
  db = createTestDb();
  now = new Date('2026-11-12T12:00:00Z');
  loopback = true;
});

describe('security headers and guards', () => {
  it('sends a strict CSP and hardening headers on every response', async () => {
    const res = await request('/api/health');
    const csp = res.headers.get('Content-Security-Policy') ?? '';
    expect(csp).toContain("default-src 'self'");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("object-src 'none'");
    expect(res.headers.get('X-Content-Type-Options')).toBe('nosniff');
    expect(res.headers.get('Referrer-Policy')).toBe('no-referrer');
    expect(res.headers.get('X-Frame-Options')).toBe('DENY');
  });

  it('rejects requests for an unknown Host (DNS rebinding)', async () => {
    const res = await request('/api/health', { headers: { Host: 'evil.example:4280' } });
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: { code: 'HOST_NOT_ALLOWED', message: 'Host not allowed' } });
  });

  it('rejects a malformed Host header', async () => {
    expect((await request('/api/health', { headers: { Host: 'bad host:x' } })).status).toBe(403);
  });

  it('only accepts the LAN address as Host while LAN access is enabled', async () => {
    const lanHost = { Host: '192.168.1.20:4280' };
    expect((await request('/api/health', { headers: lanHost })).status).toBe(403);
    db.prepare('UPDATE app_settings SET lan_enabled = 1').run();
    expect((await request('/api/health', { headers: lanHost })).status).toBe(200);
  });

  it.each([
    ['no Origin', { Origin: '' }],
    ['a foreign Origin', { Origin: 'http://evil.example' }],
    ['a cross-site fetch', { 'Sec-Fetch-Site': 'cross-site' }],
    ['a malformed Origin', { Origin: 'not a url' }],
    ['a non-HTTP Origin', { Origin: 'file://localhost:4280' }],
  ])('rejects mutations with %s (CSRF)', async (_label, headers) => {
    const res = await request('/api/auth/login', { method: 'POST', body: { secret: 'x' }, headers });
    expect(res.status).toBe(403);
    expect(((await res.json()) as { error: { code: string } }).error.code).toBe('ORIGIN_NOT_ALLOWED');
  });
});

describe('first run and login', () => {
  it('reports that setup is required', async () => {
    expect(await (await request('/api/auth/status')).json()).toEqual({ setupRequired: true, authenticated: false });
  });

  it('only allows setup from the PC itself, never from the LAN', async () => {
    loopback = false;
    const res = await request('/api/auth/setup', { method: 'POST', body: { kind: 'pin', secret: '482915' } });
    expect(res.status).toBe(403);
    expect(((await res.json()) as { error: { code: string } }).error.code).toBe('SETUP_LOCAL_ONLY');
  });

  it('sets an httpOnly, SameSite=Strict session cookie on setup', async () => {
    const res = await request('/api/auth/setup', { method: 'POST', body: { kind: 'pin', secret: '482915' } });
    const cookie = res.headers.get('Set-Cookie') ?? '';
    expect(cookie).toMatch(/^ft_session=[A-Za-z0-9_-]{43};/);
    expect(cookie).toContain('HttpOnly');
    expect(cookie).toContain('SameSite=Strict');
    expect(cookie).toContain('Path=/');
    expect(cookie).not.toContain('Secure');
    expect(await (await request('/api/auth/status', { cookie: sessionCookie(res) })).json()).toEqual({
      setupRequired: false,
      authenticated: true,
    });
  });

  it('rejects weak credentials and malformed bodies', async () => {
    const weak = await request('/api/auth/setup', { method: 'POST', body: { kind: 'pin', secret: '1234' } });
    expect(weak.status).toBe(422);
    expect(((await weak.json()) as { error: { code: string } }).error.code).toBe('WEAK_CREDENTIAL');
    const malformed = await request('/api/auth/setup', { method: 'POST', body: { kind: 'fingerprint' } });
    expect(malformed.status).toBe(400);
    expect(((await malformed.json()) as { error: { code: string } }).error.code).toBe('VALIDATION_ERROR');
  });

  it('rejects oversized bodies before buffering them (memory DoS)', async () => {
    const res = await app().request('/api/auth/login', {
      method: 'POST',
      headers: { Host: 'localhost:4280', Origin: ORIGIN, 'Content-Type': 'application/json' },
      body: JSON.stringify({ secret: 'x'.repeat(1024 * 1024) }),
    });
    expect(res.status).toBe(413);
    expect(((await res.json()) as { error: { code: string } }).error.code).toBe('PAYLOAD_TOO_LARGE');
  });

  it('rejects a body that is not JSON', async () => {
    const res = await app().request('/api/auth/login', {
      method: 'POST',
      headers: { Host: 'localhost:4280', Origin: ORIGIN, 'Content-Type': 'application/json' },
      body: '{not json',
    });
    expect(res.status).toBe(400);
    expect(((await res.json()) as { error: { code: string } }).error.code).toBe('VALIDATION_ERROR');
  });

  it('rejects JSON that is not an object', async () => {
    const res = await app().request('/api/auth/login', {
      method: 'POST',
      headers: { Host: 'localhost:4280', Origin: ORIGIN, 'Content-Type': 'application/json' },
      body: '"just a string"',
    });
    expect(res.status).toBe(400);
  });

  it('replaces the session the browser already had when logging in again', async () => {
    const first = await setUp();
    const second = sessionCookie(await request('/api/auth/login', { method: 'POST', cookie: first, body: { secret: '482915' } }));
    expect((await request('/api/system/network', { cookie: first })).status).toBe(401);
    expect((await request('/api/system/network', { cookie: second })).status).toBe(200);
  });

  it('refuses a second setup', async () => {
    await setUp();
    const res = await request('/api/auth/setup', { method: 'POST', body: { kind: 'pin', secret: '111111' } });
    expect(res.status).toBe(409);
  });

  it('logs in, and locks with Retry-After after repeated failures', async () => {
    await setUp();
    const wrong = await request('/api/auth/login', { method: 'POST', body: { secret: '000000' } });
    expect(wrong.status).toBe(401);
    for (let i = 0; i < 4; i++) await request('/api/auth/login', { method: 'POST', body: { secret: '000000' } });
    const locked = await request('/api/auth/login', { method: 'POST', body: { secret: '482915' } });
    expect(locked.status).toBe(429);
    expect(locked.headers.get('Retry-After')).toBe('60');

    now = new Date(now.getTime() + 61_000);
    const ok = await request('/api/auth/login', { method: 'POST', body: { secret: '482915' } });
    expect(ok.status).toBe(200);
    expect(sessionCookie(ok)).toMatch(/^ft_session=/);
  });

  it('locks a concurrent burst from the network after 5 attempts', async () => {
    await setUp();
    loopback = false;
    const statuses = await Promise.all(
      Array.from({ length: 30 }, () =>
        Promise.resolve(request('/api/auth/login', { method: 'POST', body: { secret: '000000' } })).then((r) => r.status),
      ),
    );
    expect(statuses.filter((s) => s === 401)).toHaveLength(5);
    expect(statuses.filter((s) => s === 429)).toHaveLength(25);
  });

  it('never lets a lockout from the network block the owner at the PC', async () => {
    await setUp();
    loopback = false;
    for (let i = 0; i < 6; i++) await request('/api/auth/login', { method: 'POST', body: { secret: '000000' } });
    expect((await request('/api/auth/login', { method: 'POST', body: { secret: '482915' } })).status).toBe(429);
    loopback = true;
    expect((await request('/api/auth/login', { method: 'POST', body: { secret: '482915' } })).status).toBe(200);
  });

  it('reports login before setup as a conflict', async () => {
    const res = await request('/api/auth/login', { method: 'POST', body: { secret: '482915' } });
    expect(res.status).toBe(409);
  });
});

describe('sessions on protected routes', () => {
  it('requires a session for everything except health and auth', async () => {
    const res = await request('/api/system/network');
    expect(res.status).toBe(401);
    expect(((await res.json()) as { error: { code: string } }).error.code).toBe('UNAUTHENTICATED');
    const cookie = await setUp();
    expect((await request('/api/system/network', { cookie })).status).toBe(200);
  });

  it('expires the session after the configured idle time', async () => {
    const cookie = await setUp();
    now = new Date(now.getTime() + 31 * 60_000);
    expect((await request('/api/system/network', { cookie })).status).toBe(401);
  });

  it('logs out and clears the cookie', async () => {
    const cookie = await setUp();
    const res = await request('/api/auth/logout', { method: 'POST', cookie });
    expect(res.status).toBe(204);
    expect(res.headers.get('Set-Cookie')).toMatch(/ft_session=;.*Max-Age=0/);
    expect((await request('/api/system/network', { cookie })).status).toBe(401);
  });

  it('changes the credential, invalidating the old session', async () => {
    const oldCookie = await setUp();
    const res = await request('/api/auth/change-credential', {
      method: 'POST',
      cookie: oldCookie,
      body: { current: '482915', kind: 'password', next: 'a much longer password' },
    });
    expect(res.status).toBe(200);
    expect((await request('/api/system/network', { cookie: oldCookie })).status).toBe(401);
    expect((await request('/api/system/network', { cookie: sessionCookie(res) })).status).toBe(200);
  });
});

describe('session idle setting', () => {
  it('reads and changes the idle timeout among the allowed options only', async () => {
    const cookie = await setUp();
    expect(await (await request('/api/settings', { cookie })).json()).toEqual({
      sessionIdleMinutes: 30,
      lanEnabled: false,
      goalBarColorMode: 'status',
      homeModules: [
        { key: 'patrimonial', visible: true },
        { key: 'secondary', visible: true },
        { key: 'annual', visible: true },
      ],
    });

    const changed = await request('/api/settings/session-idle', { method: 'PUT', cookie, body: { minutes: 120 } });
    expect(await changed.json()).toEqual({ sessionIdleMinutes: 120 });

    const invalid = await request('/api/settings/session-idle', { method: 'PUT', cookie, body: { minutes: 45 } });
    expect(invalid.status).toBe(400);
  });

  it('applies the new timeout to existing sessions', async () => {
    const cookie = await setUp();
    await request('/api/settings/session-idle', { method: 'PUT', cookie, body: { minutes: 15 } });
    now = new Date(now.getTime() + 16 * 60_000);
    expect((await request('/api/settings', { cookie })).status).toBe(401);
  });
});

describe('LAN access settings', () => {
  it('reports LAN state and URLs, and asks for a restart after toggling', async () => {
    const cookie = await setUp();
    expect(await (await request('/api/system/network', { cookie })).json()).toEqual({
      lanEnabled: false,
      listening: 'localhost',
      urls: ['http://localhost:4280'],
    });

    const toggled = await request('/api/settings/lan', { method: 'PUT', cookie, body: { enabled: true } });
    expect(await toggled.json()).toEqual({ lanEnabled: true, restartRequired: true });
    expect(await (await request('/api/system/network', { cookie })).json()).toEqual({
      lanEnabled: true,
      listening: 'localhost',
      urls: ['http://localhost:4280', 'http://192.168.1.20:4280'],
    });

    const off = await request('/api/settings/lan', { method: 'PUT', cookie, body: { enabled: false } });
    expect(await off.json()).toEqual({ lanEnabled: false, restartRequired: false });
  });

  it('stops listening on the LAN immediately when LAN access is turned off', async () => {
    let onLan = true;
    let closed = 0;
    const lanApp = app({
      network: {
        port: 4280,
        lanAddresses: () => ['192.168.1.20'],
        isLoopbackRequest: () => loopback,
        isListeningOnLan: () => onLan,
        closeLan: () => {
          closed++;
          onLan = false;
        },
      },
    });
    db.prepare('UPDATE app_settings SET lan_enabled = 1').run();
    const cookie = sessionCookie(
      await lanApp.request('/api/auth/setup', {
        method: 'POST',
        headers: { Host: 'localhost:4280', Origin: ORIGIN, 'Content-Type': 'application/json' },
        body: JSON.stringify({ kind: 'pin', secret: '482915' }),
      }),
    );
    const res = await lanApp.request('/api/settings/lan', {
      method: 'PUT',
      headers: { Host: 'localhost:4280', Origin: ORIGIN, 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({ enabled: false }),
    });
    expect(await res.json()).toEqual({ lanEnabled: false, restartRequired: false });
    expect(closed).toBe(1);
    const status = await lanApp.request('/api/system/network', { headers: { Host: 'localhost:4280', Cookie: cookie } });
    expect(((await status.json()) as { listening: string }).listening).toBe('localhost');
  });
});
