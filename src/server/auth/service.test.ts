import { beforeEach, describe, expect, it } from 'vitest';
import { createTestDb } from '../__fixtures__/db';
import type { Database } from '../db/connection';
import { getUser } from '../db/repositories/user';
import { CredentialPolicyError, hashPassword } from './password';
import { AuthError, changeCredential, lockoutMs, login, logout, setupCredential } from './service';
import { validateSession } from './sessions';

const t0 = new Date('2026-11-12T12:00:00Z');
const seconds = (n: number) => new Date(t0.getTime() + n * 1000);
let db: Database;

beforeEach(() => {
  db = createTestDb();
});

async function expectAuthError(promise: Promise<unknown>, code: AuthError['code']) {
  const error = await promise.then(
    () => undefined,
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(AuthError);
  expect((error as AuthError).code).toBe(code);
  return error as AuthError;
}

describe('lockoutMs', () => {
  it.each([
    [4, 0],
    [5, 60_000],
    [6, 120_000],
    [7, 240_000],
    [11, 3_600_000],
    [50, 3_600_000],
  ])('after %s consecutive failures locks for %s ms', (failures, ms) => {
    expect(lockoutMs(failures)).toBe(ms);
  });
});

describe('setupCredential', () => {
  it('creates the single user and opens a session', async () => {
    const token = await setupCredential(db, { kind: 'pin', secret: '482915' }, { now: t0 });
    expect(getUser(db)?.credentialKind).toBe('pin');
    expect(validateSession(db, token, { now: t0, idleMinutes: 30 })).toBe(true);
  });

  it('only works once', async () => {
    await setupCredential(db, { kind: 'pin', secret: '482915' }, { now: t0 });
    await expectAuthError(setupCredential(db, { kind: 'pin', secret: '111111' }, { now: t0 }), 'ALREADY_SET_UP');
  });

  it('resolves two simultaneous setups to exactly one winner', async () => {
    const results = await Promise.allSettled([
      setupCredential(db, { kind: 'pin', secret: '482915' }, { now: t0 }),
      setupCredential(db, { kind: 'pin', secret: '111111' }, { now: t0 }),
    ]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    const rejected = results.find((r) => r.status === 'rejected') as PromiseRejectedResult;
    expect((rejected.reason as AuthError).code).toBe('ALREADY_SET_UP');
  });

  it('does not disguise a real database failure as "already set up"', async () => {
    db.exec('PRAGMA query_only = ON');
    await expect(setupCredential(db, { kind: 'pin', secret: '482915' }, { now: t0 })).rejects.not.toBeInstanceOf(AuthError);
  });

  it('enforces the credential policy', async () => {
    await expect(setupCredential(db, { kind: 'pin', secret: '1234' }, { now: t0 })).rejects.toThrow(CredentialPolicyError);
    expect(getUser(db)).toBeUndefined();
  });
});

describe('login', () => {
  beforeEach(async () => {
    await setupCredential(db, { kind: 'password', secret: 'correct horse' }, { now: t0 });
  });

  it('requires setup first', async () => {
    const fresh = createTestDb();
    await expectAuthError(login(fresh, { secret: 'x' }, { now: t0, scope: 'local' }), 'SETUP_REQUIRED');
  });

  it('opens a session with the right secret and resets the failure count', async () => {
    await expectAuthError(login(db, { secret: 'wrong' }, { now: t0, scope: 'local' }), 'INVALID_CREDENTIALS');
    const token = await login(db, { secret: 'correct horse' }, { now: t0, scope: 'local' });
    expect(validateSession(db, token, { now: t0, idleMinutes: 30 })).toBe(true);
    expect(getUser(db)?.throttle.local.failedAttempts).toBe(0);
  });

  it('locks after 5 failures, even for the right secret, until the lockout ends', async () => {
    for (let i = 0; i < 5; i++) {
      await expectAuthError(login(db, { secret: 'wrong' }, { now: t0, scope: 'local' }), 'INVALID_CREDENTIALS');
    }
    const locked = await expectAuthError(login(db, { secret: 'correct horse' }, { now: seconds(30), scope: 'local' }), 'LOCKED');
    expect(locked.retryAfterSeconds).toBe(30);
    await expect(login(db, { secret: 'correct horse' }, { now: seconds(61), scope: 'local' })).resolves.toMatch(/^[A-Za-z0-9_-]{43}$/);
  });

  it('counts concurrent attempts: at most 5 reach the hash check, the rest are locked out', async () => {
    const outcomes = await Promise.all(
      Array.from({ length: 20 }, () =>
        login(db, { secret: 'wrong' }, { now: t0, scope: 'remote' }).then(
          () => 'OK',
          (e: AuthError) => e.code,
        ),
      ),
    );
    expect(outcomes.filter((o) => o === 'INVALID_CREDENTIALS')).toHaveLength(5);
    expect(outcomes.filter((o) => o === 'LOCKED')).toHaveLength(15);
    expect(getUser(db)?.throttle.remote.failedAttempts).toBe(5);
  });

  it('keeps the PC usable when the network is locked out (owner cannot be locked out from the LAN)', async () => {
    for (let i = 0; i < 11; i++) {
      await login(db, { secret: 'wrong' }, { now: t0, scope: 'remote' }).catch(() => undefined);
    }
    await expectAuthError(login(db, { secret: 'correct horse' }, { now: t0, scope: 'remote' }), 'LOCKED');
    await expect(login(db, { secret: 'correct horse' }, { now: t0, scope: 'local' })).resolves.toBeTypeOf('string');
    expect(getUser(db)?.throttle.remote.lockedUntil).not.toBeNull();
  });

  it('invalidates the session the browser already had when logging in again', async () => {
    const previous = await login(db, { secret: 'correct horse' }, { now: t0, scope: 'local' });
    const next = await login(db, { secret: 'correct horse' }, { now: t0, scope: 'local', previousToken: previous });
    expect(validateSession(db, previous, { now: t0, idleMinutes: 30 })).toBe(false);
    expect(validateSession(db, next, { now: t0, idleMinutes: 30 })).toBe(true);
  });

  it('purges expired sessions on login so the table does not grow forever', async () => {
    await login(db, { secret: 'correct horse' }, { now: t0, scope: 'local' });
    await login(db, { secret: 'correct horse' }, { now: t0, scope: 'local' });
    const later = new Date(t0.getTime() + 31 * 60_000);
    await login(db, { secret: 'correct horse' }, { now: later, scope: 'local' });
    expect(db.prepare('SELECT COUNT(*) AS n FROM sessions').get()).toEqual({ n: 1n });
  });

  it('upgrades an outdated hash after a successful login', async () => {
    db.prepare('UPDATE app_user SET password_hash = ?').run(await hashPassword('correct horse', { memory: 8192, passes: 1 }));
    await login(db, { secret: 'correct horse' }, { now: t0, scope: 'local' });
    expect(getUser(db)?.passwordHash).toContain('m=19456,t=2,p=1');
  });
});

describe('changeCredential and logout', () => {
  it('requires the current secret, replaces it and signs out every other session', async () => {
    const first = await setupCredential(db, { kind: 'pin', secret: '482915' }, { now: t0 });
    await expectAuthError(changeCredential(db, { current: '000000', kind: 'password', next: 'new long password' }, { now: t0, scope: 'local' }), 'INVALID_CREDENTIALS');

    const second = await changeCredential(db, { current: '482915', kind: 'password', next: 'new long password' }, { now: t0, scope: 'local' });
    expect(validateSession(db, first, { now: t0, idleMinutes: 30 })).toBe(false);
    expect(validateSession(db, second, { now: t0, idleMinutes: 30 })).toBe(true);
    await expect(login(db, { secret: 'new long password' }, { now: t0, scope: 'local' })).resolves.toBeTypeOf('string');

    logout(db, second);
    expect(validateSession(db, second, { now: t0, idleMinutes: 30 })).toBe(false);
  });
});
