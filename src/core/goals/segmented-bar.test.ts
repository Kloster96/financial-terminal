import { describe, expect, it } from 'vitest';
import { ars } from '../__fixtures__/accounts';
import type { PatrimonySummary } from '../patrimony/patrimony';
import { buildPatrimonialBar, type SegmentedBar } from './segmented-bar';

const summary = (
  available: string,
  investments: string,
  pendingInterest: string,
  pendingLoans: string,
  total: string,
): PatrimonySummary => ({
  currency: 'ARS',
  available: ars(available),
  investments: ars(investments),
  pendingInterest: ars(pendingInterest),
  pendingLoans: ars(pendingLoans),
  total: ars(total),
  excludedCurrencies: [],
});

const widths = (bar: SegmentedBar) => bar.segments.map((s) => [s.kind, s.widthPercent.toFixed(2)]);

describe('buildPatrimonialBar', () => {
  it('sizes segments against the target when below it; capital includes investments', () => {
    const bar = buildPatrimonialBar(ars('100'), summary('30', '10', '15', '5', '60'));
    expect(bar.progress.band).toBe('yellow');
    expect(widths(bar)).toEqual([
      ['capital', '40.00'],
      ['pendingInterest', '15.00'],
      ['pendingLoans', '5.00'],
    ]);
  });

  it('scales the composition to fill exactly 100 % when the target is exceeded', () => {
    const bar = buildPatrimonialBar(ars('100'), summary('150', '0', '30', '20', '200'));
    expect(bar.progress.percent.toString()).toBe('200');
    expect(bar.progress.band).toBe('cyan');
    expect(widths(bar)).toEqual([
      ['capital', '75.00'],
      ['pendingInterest', '15.00'],
      ['pendingLoans', '10.00'],
    ]);
  });

  it('never draws more than the real total when capital is negative', () => {
    // capital −50 + pending 80 = real total 30 → the bar must show 30 %, not 80 %
    const bar = buildPatrimonialBar(ars('100'), summary('-50', '0', '80', '0', '30'));
    expect(widths(bar)).toEqual([
      ['capital', '0.00'],
      ['pendingInterest', '30.00'],
      ['pendingLoans', '0.00'],
    ]);
  });

  it('draws nothing when the total is negative', () => {
    const bar = buildPatrimonialBar(ars('100'), summary('-90', '0', '50', '0', '-40'));
    expect(widths(bar).every(([, width]) => width === '0.00')).toBe(true);
  });

  it('gives empty segments zero width', () => {
    const bar = buildPatrimonialBar(ars('100'), summary('0', '0', '0', '0', '0'));
    expect(widths(bar)).toEqual([
      ['capital', '0.00'],
      ['pendingInterest', '0.00'],
      ['pendingLoans', '0.00'],
    ]);
  });
});
