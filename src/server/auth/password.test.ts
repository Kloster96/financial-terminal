import { describe, expect, it } from 'vitest';
import { CredentialPolicyError, hashPassword, needsRehash, validateCredential, verifyPassword } from './password';

describe('validateCredential', () => {
  it.each([
    ['pin', '123456'],
    ['pin', '123456789012'],
    ['password', 'correct horse'],
  ] as const)('accepts a %s like %j', (kind, secret) => {
    expect(() => validateCredential(kind, secret)).not.toThrow();
  });

  it.each([
    ['pin', '12345', 'at least 6 digits'],
    ['pin', '12345a', 'only digits'],
    ['pin', '1234567890123', 'at most 12 digits'],
    ['password', 'nine char', 'at least 10 characters'],
    ['password', 'x'.repeat(257), 'at most 256 characters'],
  ] as const)('rejects the %s %j (%s)', (kind, secret, _reason) => {
    expect(() => validateCredential(kind, secret)).toThrow(CredentialPolicyError);
  });
});

describe('hashPassword / verifyPassword', () => {
  it('produces an argon2id PHC string with OWASP parameters', async () => {
    const hash = await hashPassword('correct horse');
    expect(hash).toMatch(/^\$argon2id\$v=19\$m=19456,t=2,p=1\$[A-Za-z0-9+/]{22}\$[A-Za-z0-9+/]{43}$/);
  });

  it('salts every hash', async () => {
    expect(await hashPassword('correct horse')).not.toBe(await hashPassword('correct horse'));
  });

  it('verifies the right secret and rejects a wrong one', async () => {
    const hash = await hashPassword('correct horse');
    expect(await verifyPassword('correct horse', hash)).toBe(true);
    expect(await verifyPassword('correct horsf', hash)).toBe(false);
  });

  it('verifies with the parameters stored in the hash, so they can be raised later', async () => {
    const weaker = await hashPassword('123456', { memory: 8192, passes: 1 });
    expect(weaker).toContain('m=8192,t=1,p=1');
    expect(await verifyPassword('123456', weaker)).toBe(true);
    expect(needsRehash(weaker)).toBe(true);
    expect(needsRehash(await hashPassword('123456'))).toBe(false);
  });

  it('fails loudly on a corrupted stored hash instead of letting anyone in', async () => {
    await expect(verifyPassword('x', '$argon2id$v=19$garbage')).rejects.toThrow(/stored password hash/);
    await expect(verifyPassword('x', '$bcrypt$whatever')).rejects.toThrow(/stored password hash/);
  });

  it.each(['m=99999999,t=2,p=1', 'm=19456,t=500,p=1', 'm=19456,t=2,p=64', 'm=4,t=2,p=1', 'm=19456,t=0,p=1'])(
    'refuses out-of-range cost parameters (%s) instead of stalling the server',
    async (params) => {
      const valid = await hashPassword('x');
      const tampered = valid.replace('m=19456,t=2,p=1', params);
      await expect(verifyPassword('x', tampered)).rejects.toThrow(/stored password hash/);
    },
  );
});
