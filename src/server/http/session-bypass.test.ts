import { describe, expect, it } from 'vitest';
import { createApp } from '../app';
import { createTestDb } from '../__fixtures__/db';

// GHSA-h7mg-cq63-vhpq (hono <= 4.13.15): RegExpRouter could skip wildcard middleware for some routes and
// for paths with an encoded line terminator. requireSession is a wildcard middleware, so every
// protected route must still answer 401 without a session, whatever the hono version.
describe('the session middleware cannot be skipped', () => {
  const app = createApp({ db: createTestDb(), now: () => new Date('2026-11-15T15:00:00Z'), fetchRates: async () => [] });
  const paths = [
    '/api/accounts',
    '/api/dashboard',
    '/api/goals',
    '/api/annual-periods',
    '/api/settings',
    '/api/transactions',
    '/api/pending',
    '/api/exchange-rates',
  ];
  const variants = (path: string) => [path, `${path}%0A`, `${path}%0D`, `${path}%0D%0A`, `${path}%E2%80%A8`, `${path}%E2%80%A9`, `${path}/%0A`];

  it.each(paths.flatMap(variants))('%s answers 401 without a session', async (path) => {
    const res = await app.request(path, { headers: { Host: 'localhost:4280' } });
    expect(res.status).toBe(401);
  });
});
