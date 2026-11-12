import { describe, expect, it } from 'vitest';
import { ars, d } from '../__fixtures__/accounts';
import { expectDomainError } from '../__fixtures__/assertions';
import { calculateSimpleInterest, maturityDate, type InterestTerms } from './interest';

const base: InterestTerms = {
  principal: ars('10000000'),
  tna: '0.35',
  termDays: 30,
  dayCountBasis: 365,
  rounding: 'half_up',
};

describe('calculateSimpleInterest', () => {
  it('applies Capital × TNA × Days / 365, rounded once to the cent', () => {
    // 10.000.000 × 0,35 × 30 / 365 = 287.671,2328…
    expect(calculateSimpleInterest(base)).toEqual(ars('287671.23'));
  });

  it('supports the 360-day convention', () => {
    // 10.000.000 × 0,35 × 30 / 360 = 291.666,666…
    expect(calculateSimpleInterest({ ...base, dayCountBasis: 360 })).toEqual(ars('291666.67'));
    expect(calculateSimpleInterest({ ...base, dayCountBasis: 360, rounding: 'truncate' })).toEqual(ars('291666.66'));
  });

  it.each([
    [5, 'half_up', '0.01'],
    [5, 'half_even', '0.00'],
    [5, 'truncate', '0.00'],
    [25, 'half_up', '0.03'],
    [25, 'half_even', '0.02'],
    [25, 'truncate', '0.02'],
  ] as const)('rounds exact half cents (%s days, %s) to %s', (termDays, rounding, expected) => {
    // 3,65 × 0,10 × days / 365 = days × 0,001 → 0,5 cents at 5 days, 2,5 cents at 25 days
    expect(calculateSimpleInterest({ ...base, principal: ars('3.65'), tna: '0.1', termDays, rounding })).toEqual(ars(expected));
  });

  it('allows a zero rate', () => {
    expect(calculateSimpleInterest({ ...base, tna: '0' })).toEqual(ars('0'));
  });

  it.each(['-0.1', '10', 'abc', '35%'])('rejects rate %j', (tna) => {
    expectDomainError(() => calculateSimpleInterest({ ...base, tna }), 'INVALID_RATE');
  });

  it.each([0, 3651, 1.5])('rejects term of %s days', (termDays) => {
    expectDomainError(() => calculateSimpleInterest({ ...base, termDays }), 'INVALID_TERM');
  });

  it('rejects non-positive principal', () => {
    expectDomainError(() => calculateSimpleInterest({ ...base, principal: ars('0') }), 'INVALID_AMOUNT');
  });
});

describe('maturityDate', () => {
  it('adds the term in calendar days', () => {
    expect(maturityDate(d('2026-11-11'), 30)).toBe('2026-12-11');
  });
});
