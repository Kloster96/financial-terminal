import type { Database } from '../connection';

/** Where a login attempt comes from: the PC itself (loopback) or the local network. */
export type AttemptScope = 'local' | 'remote';

export interface ThrottleState {
  readonly failedAttempts: number;
  readonly lockedUntil: Date | null;
}

export interface StoredUser {
  readonly passwordHash: string;
  readonly credentialKind: 'password' | 'pin';
  readonly throttle: Readonly<Record<AttemptScope, ThrottleState>>;
}

interface UserRow {
  password_hash: string;
  credential_kind: 'password' | 'pin';
  local_failed_attempts: bigint;
  local_locked_until: string | null;
  remote_failed_attempts: bigint;
  remote_locked_until: string | null;
}

const toDate = (value: string | null): Date | null => (value ? new Date(value) : null);

export function getUser(db: Database): StoredUser | undefined {
  const row = db
    .prepare(
      `SELECT password_hash, credential_kind, local_failed_attempts, local_locked_until,
              remote_failed_attempts, remote_locked_until
       FROM app_user WHERE id = 1`,
    )
    .get() as UserRow | undefined;
  if (!row) return undefined;
  return {
    passwordHash: row.password_hash,
    credentialKind: row.credential_kind,
    throttle: {
      local: { failedAttempts: Number(row.local_failed_attempts), lockedUntil: toDate(row.local_locked_until) },
      remote: { failedAttempts: Number(row.remote_failed_attempts), lockedUntil: toDate(row.remote_locked_until) },
    },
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

const THROTTLE_COLUMNS: Record<AttemptScope, string> = {
  local: 'local_failed_attempts = ?, local_locked_until = ?',
  remote: 'remote_failed_attempts = ?, remote_locked_until = ?',
};

export function setThrottle(db: Database, scope: AttemptScope, state: ThrottleState): void {
  db.prepare(`UPDATE app_user SET ${THROTTLE_COLUMNS[scope]} WHERE id = 1`).run(
    state.failedAttempts,
    state.lockedUntil ? state.lockedUntil.toISOString() : null,
  );
}
