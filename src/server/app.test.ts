import { describe, expect, it } from 'vitest';
import { DomainError } from '../core';
import { createTestDb } from './__fixtures__/db';
import { createApp } from './app';
import { createSession } from './auth/sessions';
import type { Database } from './db/connection';
import { migrations } from './db/migrations';
import { LedgerIntegrityError } from './db/repositories/ledger';
import { toErrorResponse } from './errors';
import { IdempotencyConflictError, InvalidOperationIdError } from './services/operations';

describe('createApp', () => {
  it('reports health and the schema version', async () => {
    const app = createApp({ db: createTestDb() });
    const res = await app.request('/api/health');
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ status: 'ok', app: 'financial-terminal', schemaVersion: migrations.length });
  });

  it('hides which API routes exist until signed in, then answers unknown ones with a JSON 404', async () => {
    const db = createTestDb();
    const app = createApp({ db });
    expect((await app.request('/api/nope')).status).toBe(401);

    const token = createSession(db, { now: new Date() });
    const res = await app.request('/api/nope', { headers: { Cookie: `ft_session=${token}` } });
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: { code: 'NOT_FOUND', message: 'Not found' } });
  });

  it('leaves non-API 404s as plain text for the frontend to own later', async () => {
    const res = await createApp({ db: createTestDb() }).request('/nope');
    expect(res.status).toBe(404);
    expect(await res.text()).toBe('Not found');
  });

  it('turns unexpected failures into a generic JSON 500', async () => {
    const brokenDb = {
      prepare() {
        throw new Error('disk path /secret/financial.db unreadable');
      },
    } as unknown as Database;
    const logged: unknown[] = [];
    const res = await createApp({ db: brokenDb, logError: (e) => logged.push(e) }).request('/api/health');
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: { code: 'INTERNAL_ERROR', message: 'Unexpected error' } });
    expect(logged).toHaveLength(1);
    expect((logged[0] as Error).message).toContain('unreadable');
  });

  it('does not log expected client errors as failures', async () => {
    const logged: unknown[] = [];
    await createApp({ db: createTestDb(), logError: (e) => logged.push(e) }).request('/api/nope');
    expect(logged).toEqual([]);
  });
});

describe('toErrorResponse', () => {
  it.each([
    [new DomainError('INVALID_AMOUNT', 'bad'), 422, 'INVALID_AMOUNT'],
    [new IdempotencyConflictError('x'), 409, 'IDEMPOTENCY_CONFLICT'],
    [new InvalidOperationIdError('x'), 400, 'INVALID_OPERATION_ID'],
    [new LedgerIntegrityError('x'), 500, 'INTERNAL_ERROR'],
    [new Error('secret detail'), 500, 'INTERNAL_ERROR'],
  ] as const)('maps %o to %s %s', (error, status, code) => {
    const response = toErrorResponse(error);
    expect(response.status).toBe(status);
    expect(response.body.error.code).toBe(code);
  });

  it('never leaks internal error messages to the client', () => {
    expect(toErrorResponse(new Error('secret detail')).body.error.message).toBe('Unexpected error');
  });
});
