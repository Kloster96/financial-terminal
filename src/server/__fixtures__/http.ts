import { createApp, type AppDeps } from '../app';
import { createSession } from '../auth/sessions';
import { insertUser } from '../db/repositories/user';
import type { Database } from '../db/connection';
import { createTestDb, uuid } from './db';

const ORIGIN = 'http://localhost:4280';

export interface TestClient {
  readonly db: Database;
  request(
    path: string,
    init?: { method?: string; body?: unknown; idempotencyKey?: string },
  ): Promise<{ status: number; body: unknown }>;
  /** A fresh, deterministic idempotency key per call. */
  nextKey(): string;
  /** Signs in again at the current clock (after moving time past the idle timeout). */
  renewSession(): void;
}

/** An app with a signed-in session, driven through real HTTP semantics (app.request). */
export function signedInClient(now: () => Date = () => new Date('2026-11-12T12:00:00Z'), deps: Partial<AppDeps> = {}): TestClient {
  const db = createTestDb();
  insertUser(db, { passwordHash: 'unused-in-these-tests', credentialKind: 'pin', now: now() });
  let cookie = `ft_session=${createSession(db, { now: now() })}`;
  const app = createApp({ fetchRates: async () => [], ...deps, db, now });
  let counter = 1000;
  return {
    db,
    nextKey: () => uuid(++counter),
    renewSession: () => {
      cookie = `ft_session=${createSession(db, { now: now() })}`;
    },
    async request(path, init = {}) {
      const method = init.method ?? 'GET';
      const headers: Record<string, string> = { Host: 'localhost:4280', Cookie: cookie };
      if (method !== 'GET') headers.Origin = ORIGIN;
      if (init.body !== undefined) headers['Content-Type'] = 'application/json';
      if (init.idempotencyKey) headers['Idempotency-Key'] = init.idempotencyKey;
      const res = await app.request(path, {
        method,
        headers,
        ...(init.body !== undefined ? { body: JSON.stringify(init.body) } : {}),
      });
      const text = await res.text();
      return { status: res.status, body: text ? (JSON.parse(text) as unknown) : undefined };
    },
  };
}
