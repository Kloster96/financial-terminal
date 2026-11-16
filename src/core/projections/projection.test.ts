import { describe, expect, it } from 'vitest';
import { expectDomainError } from '../__fixtures__/assertions';
import { fromMajor, toMajorString, type Money } from '../money/money';
import { simulateProjection, type ProjectionInput } from './projection';

const ars = (major: string) => fromMajor(major, 'ARS');
const major = (value: Money) => toMajorString(value);
const base: ProjectionInput = {
  initialCapital: ars('1000000'),
  tna: '0.365', // 36.5 %: exactly 3 % every 30 days on a 365-day basis
  termDays: 30,
  reinvest: true,
  monthlyContribution: ars('0'),
  extraContributions: [],
  horizonMonths: 12,
  targets: [],
};

describe('simulateProjection: compound interest with successive renewals (spec §10)', () => {
  it('reinvests the interest of each 30-day term', () => {
    const result = simulateProjection(base);
    expect(major(result.points[1]!.total)).toBe('1030000.00');
    expect(major(result.points[2]!.total)).toBe('1060900.00');
    expect(major(result.points[2]!.interest)).toBe('60900.00');
    expect(result.points).toHaveLength(13); // month 0 to 12
  });

  it('without reinvesting, interest builds up apart and never earns interest itself', () => {
    const result = simulateProjection({ ...base, reinvest: false });
    expect(major(result.points[2]!.total)).toBe('1060000.00');
    expect(major(result.points[2]!.principal)).toBe('1000000.00');
    expect(major(result.points[2]!.interest)).toBe('60000.00');
  });

  it('adds monthly contributions and keeps them apart from the initial capital', () => {
    const result = simulateProjection({ ...base, tna: '0', monthlyContribution: ars('100000') });
    const last = result.points[12]!;
    expect(major(last.total)).toBe('2200000.00');
    expect(major(last.contributions)).toBe('1200000.00');
    expect(major(last.interest)).toBe('0.00');
    expect(major(result.initialCapital)).toBe('1000000.00');
  });

  it('money added during a longer term waits for the next renewal to earn interest', () => {
    const result = simulateProjection({ ...base, termDays: 90, monthlyContribution: ars('100000'), horizonMonths: 6 });
    // Days 30 and 60: contributions sit idle. Day 90: the first term pays 9 % on the initial capital only.
    expect(major(result.points[3]!.interest)).toBe('90000.00');
    expect(major(result.points[3]!.total)).toBe('1390000.00');
    // Day 180: the second term paid 9 % on 1.390.000 (capital, interest and the three contributions so far).
    expect(major(result.points[6]!.interest)).toBe('215100.00');
  });

  it('adds extraordinary contributions in the month given', () => {
    const result = simulateProjection({ ...base, tna: '0', extraContributions: [{ month: 6, amount: ars('500000') }] });
    expect(major(result.points[5]!.total)).toBe('1000000.00');
    expect(major(result.points[6]!.total)).toBe('1500000.00');
    expect(major(result.points[12]!.contributions)).toBe('500000.00');
  });

  it('starting from zero, contributions alone still build up and earn interest', () => {
    const result = simulateProjection({ ...base, initialCapital: ars('0'), monthlyContribution: ars('100000'), horizonMonths: 2 });
    expect(major(result.points[1]!.total)).toBe('100000.00'); // day 30: nothing invested yet, the contribution arrives
    expect(major(result.points[2]!.total)).toBe('203000.00'); // day 60: 3 % on 100.000, plus the second contribution
  });
});

describe('time to reach each goal', () => {
  it('gives the first month the projected patrimony reaches each target, or null within the horizon', () => {
    const result = simulateProjection({
      ...base,
      tna: '0',
      monthlyContribution: ars('100000'),
      targets: [ars('900000'), ars('2000000'), ars('5000000')],
    });
    expect(result.goals.map((g) => [major(g.target), g.month])).toEqual([
      ['900000.00', 0],
      ['2000000.00', 10],
      ['5000000.00', null],
    ]);
  });
});

describe('validation', () => {
  it('refuses horizons, amounts and rates that make no sense', () => {
    expectDomainError(() => simulateProjection({ ...base, horizonMonths: 0 }), 'INVALID_TERM');
    expectDomainError(() => simulateProjection({ ...base, horizonMonths: 601 }), 'INVALID_TERM');
    expectDomainError(() => simulateProjection({ ...base, termDays: 0 }), 'INVALID_TERM');
    expectDomainError(() => simulateProjection({ ...base, tna: '-0.1' }), 'INVALID_RATE');
    expectDomainError(() => simulateProjection({ ...base, monthlyContribution: ars('-1') }), 'INVALID_AMOUNT');
    expectDomainError(() => simulateProjection({ ...base, initialCapital: ars('-1') }), 'INVALID_AMOUNT');
    expectDomainError(() => simulateProjection({ ...base, extraContributions: [{ month: 13, amount: ars('1') }] }), 'INVALID_TERM');
    expectDomainError(() => simulateProjection({ ...base, initialCapital: ars('0'), monthlyContribution: ars('0') }), 'INVALID_AMOUNT');
  });
});
