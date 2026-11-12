import { DomainError } from '../errors';

/** Calendar date in the user's time zone, ISO formatted (YYYY-MM-DD). */
export type LocalDate = string & { readonly __brand: 'LocalDate' };

const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

export function localDate(value: string): LocalDate {
  const match = DATE_PATTERN.exec(value);
  if (match) {
    const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
    const date = new Date(Date.UTC(year, month - 1, day));
    if (date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day) {
      return value as LocalDate;
    }
  }
  throw new DomainError('INVALID_DATE', `Invalid date "${value}"`);
}

/** Which calendar day an instant falls on for a given IANA time zone. */
export function toLocalDate(instant: Date, timeZone: string): LocalDate {
  let parts: Intl.DateTimeFormatPart[];
  try {
    parts = new Intl.DateTimeFormat('en-US', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(instant);
  } catch {
    throw new DomainError('INVALID_TIMEZONE', `Unknown time zone "${timeZone}"`);
  }
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find((p) => p.type === type)?.value ?? '';
  return localDate(`${part('year')}-${part('month')}-${part('day')}`);
}

const toUtc = (date: LocalDate): Date => new Date(`${date}T00:00:00Z`);
const fromUtc = (date: Date): LocalDate => date.toISOString().slice(0, 10) as LocalDate;

export function addDays(date: LocalDate, days: number): LocalDate {
  const result = toUtc(date);
  result.setUTCDate(result.getUTCDate() + days);
  return fromUtc(result);
}

export const startOfMonth = (date: LocalDate): LocalDate => `${date.slice(0, 7)}-01` as LocalDate;

export function endOfMonth(date: LocalDate): LocalDate {
  const result = toUtc(startOfMonth(date));
  result.setUTCMonth(result.getUTCMonth() + 1, 0);
  return fromUtc(result);
}

export const nextMonthStart = (date: LocalDate): LocalDate => addDays(endOfMonth(date), 1);

export function compareDates(a: LocalDate, b: LocalDate): -1 | 0 | 1 {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}
