import { afterEach, describe, expect, it, vi } from 'vitest';
import { newOperationId, parseAmountInput, todayLocal } from './input';

describe('newOperationId', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('creates RFC 4122 v4 UUIDs', () => {
    const id = newOperationId();
    expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(newOperationId()).not.toBe(id);
  });

  it('works without crypto.randomUUID (plain HTTP on the LAN is not a secure context)', () => {
    vi.stubGlobal('crypto', { getRandomValues: crypto.getRandomValues.bind(crypto) });
    expect(newOperationId()).toMatch(/^[0-9a-f-]{36}$/);
  });
});

describe('parseAmountInput', () => {
  it.each([
    ['1500', '1500'],
    ['1.500,50', '1500.50'],
    ['1500,5', '1500.5'],
    ['1500.5', '1500.5'],
    ['1.000.000', '1000000'],
    ['1.500', '1500'],
    ['  250000  ', '250000'],
    ['0,01', '0.01'],
  ])('reads %j as %j', (input, expected) => {
    expect(parseAmountInput(input)).toBe(expected);
  });

  it.each(['', 'abc', '-100', '1,500,50', '10,005', '1.50.0', '1e3'])('rejects %j', (input) => {
    expect(parseAmountInput(input)).toBeNull();
  });
});

describe('todayLocal', () => {
  it('returns the local calendar date as YYYY-MM-DD', () => {
    expect(todayLocal(new Date(2026, 10, 12, 23, 30))).toBe('2026-11-12');
  });
});
