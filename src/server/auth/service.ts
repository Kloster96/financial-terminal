import type { Database } from '../db/connection';
import { getUser, insertUser, setLoginFailures, updateCredential, type StoredUser } from '../db/repositories/user';
import { hashPassword, needsRehash, validateCredential, verifyPassword, type CredentialKind } from './password';
import { createSession, deleteAllSessions, deleteSession } from './sessions';

export type AuthErrorCode = 'SETUP_REQUIRED' | 'ALREADY_SET_UP' | 'INVALID_CREDENTIALS' | 'LOCKED';

export class AuthError extends Error {
  override readonly name = 'AuthError';
  readonly code: AuthErrorCode;
  readonly retryAfterSeconds: number | undefined;

  constructor(code: AuthErrorCode, message: string, retryAfterSeconds?: number) {
    super(message);
    this.code = code;
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

const FREE_ATTEMPTS = 5;
const BASE_LOCK_MS = 60_000;
const MAX_LOCK_MS = 60 * 60_000;

/** No delay for the first 4 failures; then 1 min, doubling up to 1 h (ADR 0013). */
export function lockoutMs(consecutiveFailures: number): number {
  if (consecutiveFailures < FREE_ATTEMPTS) return 0;
  return Math.min(MAX_LOCK_MS, BASE_LOCK_MS * 2 ** (consecutiveFailures - FREE_ATTEMPTS));
}

interface Clock {
  readonly now: Date;
  readonly userAgent?: string;
}

/**
 * Checks the secret against the stored hash, applying the lockout. Failures are persisted,
 * so restarting the server does not reset them.
 */
async function authenticate(db: Database, secret: string, now: Date): Promise<StoredUser> {
  const user = getUser(db);
  if (!user) throw new AuthError('SETUP_REQUIRED', 'No credential has been set up yet');
  if (user.lockedUntil && now < user.lockedUntil) {
    const retryAfterSeconds = Math.ceil((user.lockedUntil.getTime() - now.getTime()) / 1000);
    throw new AuthError('LOCKED', 'Too many failed attempts', retryAfterSeconds);
  }
  if (!(await verifyPassword(secret, user.passwordHash))) {
    const failures = user.failedAttempts + 1;
    const lock = lockoutMs(failures);
    setLoginFailures(db, failures, lock > 0 ? new Date(now.getTime() + lock) : null);
    throw new AuthError('INVALID_CREDENTIALS', 'Wrong password or PIN');
  }
  setLoginFailures(db, 0, null);
  return user;
}

const sessionInput = (clock: Clock) => ({
  now: clock.now,
  ...(clock.userAgent !== undefined ? { userAgent: clock.userAgent } : {}),
});

export async function setupCredential(
  db: Database,
  input: { kind: CredentialKind; secret: string },
  clock: Clock,
): Promise<string> {
  validateCredential(input.kind, input.secret);
  if (getUser(db)) throw new AuthError('ALREADY_SET_UP', 'A credential already exists');
  const passwordHash = await hashPassword(input.secret);
  try {
    insertUser(db, { passwordHash, credentialKind: input.kind, now: clock.now });
  } catch {
    // A concurrent setup won the race for the single user row.
    throw new AuthError('ALREADY_SET_UP', 'A credential already exists');
  }
  return createSession(db, sessionInput(clock));
}

export async function login(db: Database, input: { secret: string }, clock: Clock): Promise<string> {
  const user = await authenticate(db, input.secret, clock.now);
  if (needsRehash(user.passwordHash)) {
    updateCredential(db, { passwordHash: await hashPassword(input.secret), credentialKind: user.credentialKind, now: clock.now });
  }
  return createSession(db, sessionInput(clock));
}

/** Replaces the credential and signs out every session, returning a fresh one for the caller. */
export async function changeCredential(
  db: Database,
  input: { current: string; kind: CredentialKind; next: string },
  clock: Clock,
): Promise<string> {
  await authenticate(db, input.current, clock.now);
  validateCredential(input.kind, input.next);
  updateCredential(db, { passwordHash: await hashPassword(input.next), credentialKind: input.kind, now: clock.now });
  deleteAllSessions(db);
  return createSession(db, sessionInput(clock));
}

export function logout(db: Database, token: string): void {
  deleteSession(db, token);
}
