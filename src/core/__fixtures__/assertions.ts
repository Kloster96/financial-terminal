import { expect } from 'vitest';
import { DomainError, type DomainErrorCode } from '../errors';

export function expectDomainError(fn: () => unknown, code: DomainErrorCode): void {
  let caught: unknown;
  try {
    fn();
  } catch (error) {
    caught = error;
  }
  expect(caught).toBeInstanceOf(DomainError);
  expect((caught as DomainError).code).toBe(code);
}
