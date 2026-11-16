import { describe, expect, it } from 'vitest';
import { ars } from '../__fixtures__/accounts';
import { expectDomainError } from '../__fixtures__/assertions';
import { fromMajor } from '../money/money';
import { computeAnnualGrowth, growthToPercent, percentToGrowth } from './annual-growth';

describe('computeAnnualGrowth', () => {
  it('compares against the initial capital of the year, never the previous month', () => {
    const growth = computeAnnualGrowth({ initialCapital: ars('30000000'), targetGrowth: '0.5', current: ars('48650000') });
    expect(growth.targetPatrimony).toEqual(ars('45000000'));
    expect(growth.growthAmount).toEqual(ars('18650000'));
    expect(growth.growthPercent.toFixed(2)).toBe('62.17');
    expect(growth.differenceVsTarget).toEqual(ars('3650000'));
    expect(growth.targetProgress.band).toBe('cyan');
  });

  it('reports a negative difference while below target', () => {
    const growth = computeAnnualGrowth({ initialCapital: ars('30000000'), targetGrowth: '0.5', current: ars('36000000') });
    expect(growth.differenceVsTarget).toEqual(ars('-9000000'));
    expect(growth.growthPercent.toFixed(2)).toBe('20.00');
  });

  it('rounds the target patrimony half up to the cent', () => {
    // 0.01 × 1.5 = 0.015 → 0.02
    expect(computeAnnualGrowth({ initialCapital: ars('0.01'), targetGrowth: '0.5', current: ars('0') }).targetPatrimony).toEqual(
      ars('0.02'),
    );
  });

  it.each(['-1', '-1.5', 'abc'])('rejects target growth %j', (targetGrowth) => {
    expectDomainError(
      () => computeAnnualGrowth({ initialCapital: ars('1'), targetGrowth, current: ars('1') }),
      'INVALID_RATE',
    );
  });

  it('rejects a non-positive initial capital', () => {
    expectDomainError(
      () => computeAnnualGrowth({ initialCapital: ars('0'), targetGrowth: '0.5', current: ars('1') }),
      'INVALID_AMOUNT',
    );
  });

  it('rejects mixed currencies', () => {
    expectDomainError(
      () => computeAnnualGrowth({ initialCapital: ars('1'), targetGrowth: '0.5', current: fromMajor('1', 'USD') }),
      'CURRENCY_MISMATCH',
    );
  });
});

describe('target growth as a percentage', () => {
  it('converts the percentage the user types into the stored fraction and back', () => {
    expect(percentToGrowth('50')).toBe('0.5');
    expect(percentToGrowth('12.5')).toBe('0.125');
    expect(percentToGrowth('-10')).toBe('-0.1');
    expect(growthToPercent('0.5')).toBe('50');
    expect(growthToPercent('0.125')).toBe('12.5');
  });

  it('rejects malformed percentages and losing everything or more', () => {
    for (const bad of ['', 'mucho', '1e3', '-100', '-150']) expectDomainError(() => percentToGrowth(bad), 'INVALID_RATE');
  });
});
