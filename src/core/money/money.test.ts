import { describe, expect, it } from 'vitest';
import { expectDomainError } from '../__fixtures__/assertions';
import {
  CURRENCY_CODES,
  add,
  assertPositive,
  isCurrencyCode,
  compare,
  fromMajor,
  isZero,
  money,
  negate,
  subtract,
  sum,
  toMajorString,
  zero,
} from './money';

describe('fromMajor', () => {
  it('parses decimal strings into exact minor units', () => {
    expect(fromMajor('47000000', 'ARS').amountMinor).toBe(4_700_000_000n);
    expect(fromMajor('1234.5', 'ARS').amountMinor).toBe(123_450n);
    expect(fromMajor('-0.05', 'ARS').amountMinor).toBe(-5n);
  });

  it('avoids floating point drift', () => {
    expect(add(fromMajor('0.1', 'ARS'), fromMajor('0.2', 'ARS'))).toEqual(fromMajor('0.3', 'ARS'));
  });

  it('rejects more decimals than the currency allows instead of rounding silently', () => {
    expectDomainError(() => fromMajor('1.005', 'ARS'), 'INVALID_AMOUNT');
  });

  it.each(['', 'abc', '1,50', '1.', '.5', '1e3'])('rejects malformed input %j', (value) => {
    expectDomainError(() => fromMajor(value, 'ARS'), 'INVALID_AMOUNT');
  });
});

describe('arithmetic', () => {
  it('adds, subtracts and negates within one currency', () => {
    const a = fromMajor('100', 'ARS');
    const b = fromMajor('30.25', 'ARS');
    expect(add(a, b).amountMinor).toBe(13_025n);
    expect(subtract(a, b).amountMinor).toBe(6_975n);
    expect(negate(b).amountMinor).toBe(-3_025n);
  });

  it('refuses to mix currencies', () => {
    expectDomainError(() => add(fromMajor('1', 'ARS'), fromMajor('1', 'USD')), 'CURRENCY_MISMATCH');
  });

  it('sums a list, returning zero for an empty list', () => {
    expect(isZero(sum([], 'ARS'))).toBe(true);
    expect(sum([fromMajor('1', 'ARS'), fromMajor('2', 'ARS')], 'ARS').amountMinor).toBe(300n);
  });

  it('compares amounts', () => {
    expect(compare(money(1n, 'ARS'), money(2n, 'ARS'))).toBe(-1);
    expect(compare(money(2n, 'ARS'), money(2n, 'ARS'))).toBe(0);
    expect(compare(money(3n, 'ARS'), money(2n, 'ARS'))).toBe(1);
  });

  it('asserts strictly positive amounts', () => {
    expect(() => assertPositive(money(1n, 'ARS'))).not.toThrow();
    expectDomainError(() => assertPositive(zero('ARS')), 'INVALID_AMOUNT');
    expectDomainError(() => assertPositive(money(-1n, 'ARS')), 'INVALID_AMOUNT');
  });
});

describe('currencies', () => {
  it('knows every currency seeded in the database', () => {
    expect(CURRENCY_CODES).toEqual(['ARS', 'USD', 'EUR']);
    expect(isCurrencyCode('EUR')).toBe(true);
    expect(isCurrencyCode('BTC')).toBe(false);
    expect(toMajorString(fromMajor('10.5', 'EUR'))).toBe('10.50');
  });
});

describe('toMajorString', () => {
  it('formats with the currency minor units', () => {
    expect(toMajorString(fromMajor('1234.5', 'ARS'))).toBe('1234.50');
    expect(toMajorString(fromMajor('-0.05', 'ARS'))).toBe('-0.05');
    expect(toMajorString(zero('ARS'))).toBe('0.00');
  });
});
