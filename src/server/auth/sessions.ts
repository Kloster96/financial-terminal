import { createHash, randomBytes } from 'node:crypto';
import type { Database } from '../db/connection';
import {
  deleteAllSessions as deleteAllRows,
  deleteExpiredSessions,
  deleteSessionByHash,
  findSession,
  insertSession,
  touchSession,
} from '../db/repositories/sessions';

export const ABSOLUTE_SESSION_DAYS = 30;
const DAY_MS = 24 * 60 * 60 * 1000;
const CLOCK_SKEW_MS = 60_000;

/** Only the hash is stored: a leaked database does not leak usable sessions. */
const hashToken = (token: string): string => createHash('sha256').update(token).digest('hex');

export function createSession(db: Database, input: { now: Date; userAgent?: string }): string {
  const token = randomBytes(32).toString('base64url');
  insertSession(db, {
    tokenHash: hashToken(token),
    now: input.now,
    expiresAt: new Date(input.now.getTime() + ABSOLUTE_SESSION_DAYS * DAY_MS),
    userAgent: input.userAgent?.slice(0, 512) ?? null,
  });
  return token;
}

/** Valid if it exists, is within its absolute lifetime and was used within the idle window. */
export function validateSession(db: Database, token: string, input: { now: Date; idleMinutes: number }): boolean {
  if (!token) return false;
  const tokenHash = hashToken(token);
  const session = findSession(db, tokenHash);
  if (!session) return false;
  const idleMs = input.now.getTime() - session.lastSeenAt.getTime();
  // A last-seen far in the future means the clock moved backwards: expire rather than extend.
  const idleExpired = idleMs > input.idleMinutes * 60_000 || idleMs < -CLOCK_SKEW_MS;
  if (input.now >= session.expiresAt || idleExpired) {
    deleteSessionByHash(db, tokenHash);
    return false;
  }
  touchSession(db, tokenHash, input.now);
  return true;
}

export function purgeExpiredSessions(db: Database, input: { now: Date; idleMinutes: number }): number {
  return deleteExpiredSessions(db, input.now, new Date(input.now.getTime() - input.idleMinutes * 60_000));
}

export function deleteSession(db: Database, token: string): void {
  deleteSessionByHash(db, hashToken(token));
}

export function deleteAllSessions(db: Database): void {
  deleteAllRows(db);
}
