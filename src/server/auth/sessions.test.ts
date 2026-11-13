import { createHash } from 'node:crypto';
import { beforeEach, describe, expect, it } from 'vitest';
import { createTestDb } from '../__fixtures__/db';
import type { Database } from '../db/connection';
import {
  ABSOLUTE_SESSION_DAYS,
  createSession,
  deleteAllSessions,
  deleteSession,
  purgeExpiredSessions,
  validateSession,
} from './sessions';

const t0 = new Date('2026-11-12T12:00:00Z');
const minutes = (n: number) => new Date(t0.getTime() + n * 60_000);
const IDLE = 30;
let db: Database;

beforeEach(() => {
  db = createTestDb();
});

describe('sessions', () => {
  it('issues a 256-bit token and stores only its SHA-256', () => {
    const token = createSession(db, { now: t0, userAgent: 'test' });
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const rows = db.prepare('SELECT token_hash FROM sessions').all() as { token_hash: string }[];
    expect(rows).toEqual([{ token_hash: createHash('sha256').update(token).digest('hex') }]);
    expect(JSON.stringify(rows)).not.toContain(token);
  });

  it('accepts a live session and slides its idle window', () => {
    const token = createSession(db, { now: t0 });
    expect(validateSession(db, token, { now: minutes(25), idleMinutes: IDLE })).toBe(true);
    expect(validateSession(db, token, { now: minutes(50), idleMinutes: IDLE })).toBe(true);
  });

  it('expires and deletes a session after the idle timeout', () => {
    const token = createSession(db, { now: t0 });
    expect(validateSession(db, token, { now: minutes(31), idleMinutes: IDLE })).toBe(false);
    expect(db.prepare('SELECT COUNT(*) AS n FROM sessions').get()).toEqual({ n: 0n });
  });

  it('expires a session at its absolute lifetime even if it is used constantly', () => {
    const token = createSession(db, { now: t0 });
    const lifetime = ABSOLUTE_SESSION_DAYS * 24 * 60;
    for (let m = 20; m < lifetime; m += 20) {
      expect(validateSession(db, token, { now: minutes(m), idleMinutes: IDLE })).toBe(true);
    }
    expect(validateSession(db, token, { now: minutes(lifetime + 1), idleMinutes: IDLE })).toBe(false);
  });

  it('does not let a clock moved backwards postpone the idle timeout', () => {
    const token = createSession(db, { now: minutes(120) });
    expect(validateSession(db, token, { now: t0, idleMinutes: IDLE })).toBe(false);
  });

  it('purges sessions that are idle or past their lifetime', () => {
    const stale = createSession(db, { now: t0 });
    const fresh = createSession(db, { now: minutes(40) });
    expect(purgeExpiredSessions(db, { now: minutes(45), idleMinutes: IDLE })).toBe(1);
    expect(validateSession(db, fresh, { now: minutes(45), idleMinutes: IDLE })).toBe(true);
    expect(validateSession(db, stale, { now: minutes(45), idleMinutes: IDLE })).toBe(false);
  });

  it('rejects unknown and empty tokens', () => {
    expect(validateSession(db, 'nope', { now: t0, idleMinutes: IDLE })).toBe(false);
    expect(validateSession(db, '', { now: t0, idleMinutes: IDLE })).toBe(false);
  });

  it('logs out one session or all of them', () => {
    const a = createSession(db, { now: t0 });
    const b = createSession(db, { now: t0 });
    deleteSession(db, a);
    expect(validateSession(db, a, { now: t0, idleMinutes: IDLE })).toBe(false);
    expect(validateSession(db, b, { now: t0, idleMinutes: IDLE })).toBe(true);
    deleteAllSessions(db);
    expect(validateSession(db, b, { now: t0, idleMinutes: IDLE })).toBe(false);
  });
});
