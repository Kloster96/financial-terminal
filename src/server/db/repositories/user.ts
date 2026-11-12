import type { Database } from '../connection';

export interface StoredUser {
  readonly passwordHash: string;
  readonly credentialKind: 'password' | 'pin';
  readonly failedAttempts: number;
  readonly lockedUntil: Date | null;
}

interface UserRow {
  password_hash: string;
  credential_kind: 'password' | 'pin';
  failed_attempts: bigint;
  locked_until: string | null;
}

export function getUser(db: Database): StoredUser | undefined {
  const row = db
    .prepare('SELECT password_hash, credential_kind, failed_attempts, locked_until FROM app_user WHERE id = 1')
    .get() as UserRow | undefined;
  if (!row) return undefined;
  return {
    passwordHash: row.password_hash,
    credentialKind: row.credential_kind,
    failedAttempts: Number(row.failed_attempts),
    lockedUntil: row.locked_until ? new Date(row.locked_until) : null,
  };
}

/** Throws a constraint error if the user already exists (single-row table). */
export function insertUser(db: Database, input: { passwordHash: string; credentialKind: StoredUser['credentialKind']; now: Date }): void {
  db.prepare('INSERT INTO app_user (id, password_hash, credential_kind, created_at, updated_at) VALUES (1, ?, ?, ?, ?)').run(
    input.passwordHash,
    input.credentialKind,
    input.now.toISOString(),
    input.now.toISOString(),
  );
}

export function updateCredential(
  db: Database,
  input: { passwordHash: string; credentialKind: StoredUser['credentialKind']; now: Date },
): void {
  db.prepare('UPDATE app_user SET password_hash = ?, credential_kind = ?, updated_at = ? WHERE id = 1').run(
    input.passwordHash,
    input.credentialKind,
    input.now.toISOString(),
  );
}

/** Returns whether a user existed. */
export function deleteUser(db: Database): boolean {
  return db.prepare('DELETE FROM app_user WHERE id = 1').run().changes > 0;
}

export function setLoginFailures(db: Database, failedAttempts: number, lockedUntil: Date | null): void {
  db.prepare('UPDATE app_user SET failed_attempts = ?, locked_until = ? WHERE id = 1').run(
    failedAttempts,
    lockedUntil ? lockedUntil.toISOString() : null,
  );
}
