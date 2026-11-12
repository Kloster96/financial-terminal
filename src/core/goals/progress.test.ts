import { describe, expect, it } from 'vitest';
import { ars } from '../__fixtures__/accounts';
import { expectDomainError } from '../__fixtures__/assertions';
import { money } from '../money/money';
import { computeGoalProgress } from './progress';

describe('computeGoalProgress', () => {
  it.each([
    [4_999n, 'red'],
    [5_000n, 'yellow'],
    [7_999n, 'yellow'],
    [8_000n, 'green'],
    [10_000n, 'green'],
    [10_001n, 'cyan'],
  ] as const)('maps %s / 10000 to the %s band', (current, band) => {
    expect(computeGoalProgress(money(10_000n, 'ARS'), money(current, 'ARS')).band).toBe(band);
  });

  it('reports the missing amount below the target', () => {
    const progress = computeGoalProgress(ars('500000'), ars('200000'));
    expect(progress.percent.toString()).toBe('40');
    expect(progress.barPercent.toString()).toBe('40');
    expect(progress.missing).toEqual(ars('300000'));
    expect(progress.surplus).toEqual(ars('0'));
  });

  it('starts at zero', () => {
    const progress = computeGoalProgress(ars('500000'), ars('0'));
    expect(progress.percent.toString()).toBe('0');
    expect(progress.band).toBe('red');
  });

  it('keeps the bar at zero when current is negative', () => {
    expect(computeGoalProgress(ars('500000'), ars('-1')).barPercent.toString()).toBe('0');
  });

  it.each(['0', '-1'])('rejects non-positive target %s', (target) => {
    expectDomainError(() => computeGoalProgress(ars(target), ars('1')), 'INVALID_AMOUNT');
  });
});
