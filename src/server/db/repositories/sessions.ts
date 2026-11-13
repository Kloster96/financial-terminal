import type { Database } from '../connection';

export interface StoredSession {
  readonly lastSeenAt: Date;
  readonly expiresAt: Date;
}

export function insertSession(
  db: Database,
  input: { tokenHash: string; now: Date; expiresAt: Date; userAgent: string | null },
): void {
  db.prepare('INSERT INTO sessions (token_hash, created_at, last_seen_at, expires_at, user_agent) VALUES (?, ?, ?, ?, ?)').run(
    input.tokenHash,
    input.now.toISOString(),
    input.now.toISOString(),
    input.expiresAt.toISOString(),
    input.userAgent,
  );
}

export function findSession(db: Database, tokenHash: string): StoredSession | undefined {
  const row = db.prepare('SELECT last_seen_at, expires_at FROM sessions WHERE token_hash = ?').get(tokenHash) as
    | { last_seen_at: string; expires_at: string }
    | undefined;
  return row ? { lastSeenAt: new Date(row.last_seen_at), expiresAt: new Date(row.expires_at) } : undefined;
}

export function touchSession(db: Database, tokenHash: string, now: Date): void {
  db.prepare('UPDATE sessions SET last_seen_at = ? WHERE token_hash = ?').run(now.toISOString(), tokenHash);
}

export function deleteSessionByHash(db: Database, tokenHash: string): void {
  db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash);
}

/** Deletes sessions past their absolute lifetime or idle since `idleCutoff`. Returns how many. */
export function deleteExpiredSessions(db: Database, now: Date, idleCutoff: Date): number {
  return Number(
    db.prepare('DELETE FROM sessions WHERE expires_at <= ? OR last_seen_at < ?').run(now.toISOString(), idleCutoff.toISOString())
      .changes,
  );
}

export function deleteAllSessions(db: Database): void {
  db.prepare('DELETE FROM sessions').run();
}
