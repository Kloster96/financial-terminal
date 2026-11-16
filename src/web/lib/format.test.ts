import { describe, expect, it } from 'vitest';
import { formatDate, formatMoney, formatMonths, formatPercent, toAmountInput } from './format';

// Intl uses a narrow no-break space in some outputs; normalize for readable assertions.
const plain = (s: string) => s.replace(/\s/g, ' ');

describe('formatMoney', () => {
  it('formats in Argentine style', () => {
    expect(plain(formatMoney('287671.23', 'ARS'))).toBe('$ 287.671,23');
    expect(plain(formatMoney('-1500', 'ARS'))).toBe('-$ 1.500,00');
  });

  it('keeps every digit of amounts beyond float precision', () => {
    expect(plain(formatMoney('123456789012345678.91', 'ARS'))).toBe('$ 123.456.789.012.345.678,91');
  });

  it('shows other currencies with their code', () => {
    expect(plain(formatMoney('10.5', 'USD'))).toBe('US$ 10,50');
  });
});

describe('formatPercent', () => {
  it('shows real percentages with two decimals, including above 100', () => {
    expect(plain(formatPercent('120'))).toBe('120,00 %');
    expect(plain(formatPercent('79.994'))).toBe('79,99 %');
  });
});

describe('formatDate', () => {
  it('formats local dates without shifting them by time zone', () => {
    expect(formatDate('2026-11-01')).toBe('01/11/2026');
    expect(formatDate('2026-12-31')).toBe('31/12/2026');
  });
});

describe('toAmountInput', () => {
  it('prefills a field in the format parseAmountInput reads back, without floats', () => {
    expect(toAmountInput('30000000.00')).toBe('30.000.000,00');
    expect(toAmountInput('9007199254740993.10')).toBe('9.007.199.254.740.993,10');
  });
});

describe('formatMonths', () => {
  it('reads a number of months as years and months', () => {
    expect(formatMonths(0)).toBe('ya alcanzada');
    expect(formatMonths(1)).toBe('1 mes');
    expect(formatMonths(11)).toBe('11 meses');
    expect(formatMonths(12)).toBe('1 año');
    expect(formatMonths(27)).toBe('2 años y 3 meses');
    expect(formatMonths(13)).toBe('1 año y 1 mes');
  });
});
