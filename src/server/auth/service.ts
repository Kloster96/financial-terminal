import type { Database } from '../db/connection';
import { getSettings } from '../db/repositories/settings';
import { getUser, insertUser, setThrottle, updateCredential, type AttemptScope, type StoredUser } from '../db/repositories/user';
import { hashPassword, needsRehash, validateCredential, verifyPassword, type CredentialKind } from './password';
import { createSession, deleteAllSessions, deleteSession, purgeExpiredSessions } from './sessions';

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

interface AttemptContext extends Clock {
  readonly scope: AttemptScope;
}

/**
 * Charges the attempt BEFORE the (async) hash check, in one synchronous step: check the lock,
 * count the attempt and set the lock it would earn if it fails. Node runs this without
 * interleaving, so concurrent requests cannot all slip past a stale counter (security review).
 */
function reserveAttempt(db: Database, scope: AttemptScope, now: Date): StoredUser {
  const user = getUser(db);
  if (!user) throw new AuthError('SETUP_REQUIRED', 'No credential has been set up yet');
  const { failedAttempts, lockedUntil } = user.throttle[scope];
  if (lockedUntil && now < lockedUntil) {
    const retryAfterSeconds = Math.ceil((lockedUntil.getTime() - now.getTime()) / 1000);
    throw new AuthError('LOCKED', 'Too many failed attempts', retryAfterSeconds);
  }
  const failures = failedAttempts + 1;
  const lock = lockoutMs(failures);
  setThrottle(db, scope, { failedAttempts: failures, lockedUntil: lock > 0 ? new Date(now.getTime() + lock) : null });
  return user;
}

async function authenticate(db: Database, secret: string, context: AttemptContext): Promise<StoredUser> {
  const user = reserveAttempt(db, context.scope, context.now);
  if (!(await verifyPassword(secret, user.passwordHash))) {
    throw new AuthError('INVALID_CREDENTIALS', 'Wrong password or PIN');
  }
  setThrottle(db, context.scope, { failedAttempts: 0, lockedUntil: null });
  return user;
}

const sessionInput = (clock: Clock) => ({
  now: clock.now,
  ...(clock.userAgent !== undefined ? { userAgent: clock.userAgent } : {}),
});

/** SQLITE_CONSTRAINT is result code 19; extended codes keep it in the low byte. */
const isConstraintViolation = (error: unknown): boolean =>
  typeof (error as { errcode?: unknown }).errcode === 'number' && ((error as { errcode: number }).errcode & 0xff) === 19;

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
  } catch (error) {
    // A concurrent setup won the race for the single user row; anything else is a real failure.
    if (isConstraintViolation(error)) throw new AuthError('ALREADY_SET_UP', 'A credential already exists');
    throw error;
  }
  return createSession(db, sessionInput(clock));
}

export async function login(
  db: Database,
  input: { secret: string },
  context: AttemptContext & { readonly previousToken?: string },
): Promise<string> {
  const user = await authenticate(db, input.secret, context);
  if (needsRehash(user.passwordHash)) {
    updateCredential(db, { passwordHash: await hashPassword(input.secret), credentialKind: user.credentialKind, now: context.now });
  }
  if (context.previousToken) deleteSession(db, context.previousToken);
  purgeExpiredSessions(db, { now: context.now, idleMinutes: getSettings(db).sessionIdleMinutes });
  return createSession(db, sessionInput(context));
}

/** Replaces the credential and signs out every session, returning a fresh one for the caller. */
export async function changeCredential(
  db: Database,
  input: { current: string; kind: CredentialKind; next: string },
  context: AttemptContext,
): Promise<string> {
  await authenticate(db, input.current, context);
  validateCredential(input.kind, input.next);
  updateCredential(db, { passwordHash: await hashPassword(input.next), credentialKind: input.kind, now: context.now });
  deleteAllSessions(db);
  return createSession(db, sessionInput(context));
}

export function logout(db: Database, token: string): void {
  deleteSession(db, token);
}
