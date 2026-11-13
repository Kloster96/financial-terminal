import { argon2, randomBytes, timingSafeEqual, type Argon2Parameters } from 'node:crypto';

export type CredentialKind = 'password' | 'pin';

export class CredentialPolicyError extends Error {
  override readonly name = 'CredentialPolicyError';
}

/** A 4-digit PIN falls to brute force in minutes, so PINs start at 6 digits (ADR 0013). */
export function validateCredential(kind: CredentialKind, secret: string): void {
  if (kind === 'pin') {
    if (!/^\d+$/.test(secret)) throw new CredentialPolicyError('A PIN may contain only digits');
    if (secret.length < 6) throw new CredentialPolicyError('A PIN needs at least 6 digits');
    if (secret.length > 12) throw new CredentialPolicyError('A PIN may have at most 12 digits');
    return;
  }
  if (secret.length < 10) throw new CredentialPolicyError('A password needs at least 10 characters');
  if (secret.length > 256) throw new CredentialPolicyError('A password may have at most 256 characters');
}

interface Argon2Cost {
  /** KiB */
  readonly memory: number;
  readonly passes: number;
  readonly parallelism: number;
}

// OWASP Password Storage Cheat Sheet, argon2id: 19 MiB, 2 iterations, parallelism 1.
const CURRENT_COST: Argon2Cost = { memory: 19456, passes: 2, parallelism: 1 };
const SALT_BYTES = 16;
const TAG_BYTES = 32;

function derive(secret: string, salt: Buffer, cost: Argon2Cost): Promise<Buffer> {
  const parameters: Argon2Parameters = { message: secret, nonce: salt, tagLength: TAG_BYTES, ...cost };
  return new Promise((resolve, reject) => {
    argon2('argon2id', parameters, (error, key) => (error ? reject(error) : resolve(key)));
  });
}

const b64 = (buffer: Buffer): string => buffer.toString('base64').replace(/=+$/, '');

export async function hashPassword(secret: string, cost: Partial<Argon2Cost> = {}): Promise<string> {
  const effective = { ...CURRENT_COST, ...cost };
  const salt = randomBytes(SALT_BYTES);
  const tag = await derive(secret, salt, effective);
  return `$argon2id$v=19$m=${effective.memory},t=${effective.passes},p=${effective.parallelism}$${b64(salt)}$${b64(tag)}`;
}

const PHC = /^\$argon2id\$v=19\$m=(\d+),t=(\d+),p=(\d+)\$([A-Za-z0-9+/]+)\$([A-Za-z0-9+/]+)$/;

// Costs are read from the stored hash; bound them so a tampered row cannot exhaust memory or CPU.
const COST_LIMITS = { memory: [8 * 1024, 256 * 1024], passes: [1, 10], parallelism: [1, 8] } as const;

const withinLimits = (cost: Argon2Cost): boolean =>
  (Object.keys(COST_LIMITS) as (keyof Argon2Cost)[]).every(
    (key) => cost[key] >= COST_LIMITS[key][0] && cost[key] <= COST_LIMITS[key][1],
  );

function parse(hash: string): { cost: Argon2Cost; salt: Buffer; tag: Buffer } {
  const corrupted = new Error('The stored password hash is corrupted or uses an unsupported format');
  const match = PHC.exec(hash);
  if (!match) throw corrupted;
  const [, memory, passes, parallelism, salt, tag] = match as unknown as [string, string, string, string, string, string];
  const cost = { memory: Number(memory), passes: Number(passes), parallelism: Number(parallelism) };
  if (!withinLimits(cost)) throw corrupted;
  return { cost, salt: Buffer.from(salt, 'base64'), tag: Buffer.from(tag, 'base64') };
}

export async function verifyPassword(secret: string, hash: string): Promise<boolean> {
  const { cost, salt, tag } = parse(hash);
  const candidate = await derive(secret, salt, cost);
  return candidate.length === tag.length && timingSafeEqual(candidate, tag);
}

/** True when the stored hash uses older cost parameters and should be re-hashed after login. */
export function needsRehash(hash: string): boolean {
  const { cost } = parse(hash);
  return (
    cost.memory !== CURRENT_COST.memory ||
    cost.passes !== CURRENT_COST.passes ||
    cost.parallelism !== CURRENT_COST.parallelism
  );
}
