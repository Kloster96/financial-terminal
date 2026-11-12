import { describe, expect, it } from 'vitest';
import { expectDomainError } from '../__fixtures__/assertions';
import {
  addDays,
  compareDates,
  endOfMonth,
  localDate,
  nextMonthStart,
  startOfMonth,
  toLocalDate,
} from './local-date';

const BUENOS_AIRES = 'America/Argentina/Buenos_Aires';

describe('localDate', () => {
  it('accepts real calendar dates', () => {
    expect(localDate('2028-02-29')).toBe('2028-02-29');
  });

  it.each(['2026-02-30', '2027-02-29', '2026-2-01', '2026/02/01', ''])('rejects %j', (value) => {
    expectDomainError(() => localDate(value), 'INVALID_DATE');
  });
});

describe('toLocalDate', () => {
  it('uses the user time zone, not UTC, to decide the date', () => {
    expect(toLocalDate(new Date('2026-11-01T02:59:59Z'), BUENOS_AIRES)).toBe('2026-10-31');
    expect(toLocalDate(new Date('2026-11-01T03:00:00Z'), BUENOS_AIRES)).toBe('2026-11-01');
  });

  it('rejects unknown time zones', () => {
    expectDomainError(() => toLocalDate(new Date(), 'Mars/Olympus_Mons'), 'INVALID_TIMEZONE');
  });
});

describe('calendar helpers', () => {
  it('adds days across months, years and leap days', () => {
    expect(addDays(localDate('2026-12-20'), 30)).toBe('2027-01-19');
    expect(addDays(localDate('2028-02-28'), 1)).toBe('2028-02-29');
  });

  it('finds month boundaries', () => {
    expect(startOfMonth(localDate('2026-02-10'))).toBe('2026-02-01');
    expect(endOfMonth(localDate('2026-02-10'))).toBe('2026-02-28');
    expect(endOfMonth(localDate('2028-02-10'))).toBe('2028-02-29');
    expect(nextMonthStart(localDate('2026-12-15'))).toBe('2027-01-01');
  });

  it('compares dates chronologically', () => {
    expect(compareDates(localDate('2026-01-31'), localDate('2026-02-01'))).toBe(-1);
    expect(compareDates(localDate('2026-02-01'), localDate('2026-02-01'))).toBe(0);
    expect(compareDates(localDate('2026-02-02'), localDate('2026-02-01'))).toBe(1);
  });
});
