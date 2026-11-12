import { describe, expect, it } from 'vitest';
import { createTestDb } from '../__fixtures__/db';
import { setupCredential } from '../auth/service';
import { validateSession } from '../auth/sessions';
import { getUser } from '../db/repositories/user';
import { resetCredential } from './reset-credential';

const now = new Date('2026-11-12T12:00:00Z');

describe('resetCredential', () => {
  it('removes the credential and every session, so setup runs again on the PC', async () => {
    const db = createTestDb();
    const token = await setupCredential(db, { kind: 'pin', secret: '482915' }, { now });
    expect(resetCredential(db)).toBe(true);
    expect(getUser(db)).toBeUndefined();
    expect(validateSession(db, token, { now, idleMinutes: 30 })).toBe(false);
  });

  it('reports when there was nothing to reset', () => {
    expect(resetCredential(createTestDb())).toBe(false);
  });

  it('never touches financial data', async () => {
    const db = createTestDb();
    await setupCredential(db, { kind: 'pin', secret: '482915' }, { now });
    const accountsBefore = db.prepare('SELECT COUNT(*) AS n FROM accounts').get();
    resetCredential(db);
    expect(db.prepare('SELECT COUNT(*) AS n FROM accounts').get()).toEqual(accountsBefore);
  });
});
