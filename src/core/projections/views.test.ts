import { describe, expect, it } from 'vitest';
import { expectDomainError } from '../__fixtures__/assertions';
import { fromMajor, toMajorString } from '../money/money';
import { simulateProjection, type ProjectionInput } from './projection';
import { monthlyRate, viewProjection } from './views';

const ars = (major: string) => fromMajor(major, 'ARS');
const base: ProjectionInput = {
  initialCapital: ars('1000000'),
  tna: '0.365', // 3 % every 30 days
  termDays: 30,
  reinvest: true,
  monthlyContribution: ars('0'),
  extraContributions: [],
  horizonMonths: 12,
  targets: [ars('1000001')],
};
const totals = (view: ReturnType<typeof viewProjection>, months: number[]) => months.map((m) => toMajorString(view.points[m]!.total));

describe('monthlyRate', () => {
  it('keeps a monthly rate and turns an annual one into its compound monthly equivalent', () => {
    expect(monthlyRate({ rate: '0.03', per: 'month' }).toFixed(4)).toBe('0.0300');
    expect(monthlyRate({ rate: '0.12', per: 'year' }).plus(1).pow(12).toFixed(10)).toBe('1.1200000000');
  });

  it('refuses negative or absurd rates', () => {
    expectDomainError(() => monthlyRate({ rate: '-0.01', per: 'month' }), 'INVALID_RATE');
    expectDomainError(() => monthlyRate({ rate: 'mucho', per: 'year' }), 'INVALID_RATE');
  });
});

describe('viewProjection', () => {
  const nominal = simulateProjection(base);

  it('nominal is the projection as computed', () => {
    const view = viewProjection(nominal, { kind: 'nominal' });
    expect(totals(view, [0, 1, 2])).toEqual(['1000000.00', '1030000.00', '1060900.00']);
    expect(view.currency).toBe('ARS');
    expect(view.goals[0]?.month).toBe(1);
  });

  it('"pesos de hoy" removes the estimated inflation month by month, and goals are read in today\'s pesos', () => {
    const view = viewProjection(nominal, { kind: 'real', inflation: { rate: '0.03', per: 'month' } });
    expect(totals(view, [0, 1, 2, 12])).toEqual(['1000000.00', '1000000.00', '1000000.00', '1000000.00']);
    expect(toMajorString(view.points[2]!.interest)).toBe('57404.09'); // 60.900 of interest in month-2 pesos
    expect(view.goals[0]?.month).toBeNull(); // growing exactly as fast as prices: never richer in today's pesos
  });

  it('an annual inflation is applied as its monthly equivalent', () => {
    const flat = simulateProjection({ ...base, tna: '0', extraContributions: [{ month: 12, amount: ars('120000') }] });
    const view = viewProjection(flat, { kind: 'real', inflation: { rate: '0.12', per: 'year' } });
    expect(toMajorString(view.points[12]!.total)).toBe('1000000.00');
  });

  it('in dollars, each month uses today\'s rate raised by the estimated devaluation', () => {
    const projected = simulateProjection({ ...base, targets: [ars('1005000')] });
    const view = viewProjection(projected, { kind: 'usd', rate: '1000', devaluation: { rate: '0.02', per: 'month' } });
    expect(view.currency).toBe('USD');
    expect(totals(view, [0, 1])).toEqual(['1000.00', '1009.80']);
    expect(toMajorString(view.goals[0]!.target)).toBe('1005.00'); // the goal at today's rate
    expect(view.goals[0]?.month).toBe(1);
  });

  it('without devaluation, dollars are pesos at today\'s rate', () => {
    const view = viewProjection(nominal, { kind: 'usd', rate: '1000' });
    expect(totals(view, [2])).toEqual(['1060.90']);
  });

  it('refuses a dollar view without a valid rate', () => {
    expectDomainError(() => viewProjection(nominal, { kind: 'usd', rate: '0' }), 'INVALID_RATE');
  });
});
