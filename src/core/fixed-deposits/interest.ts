import { DomainError } from '../errors';
import { D, type Decimal } from '../money/decimal';
import { assertPositive, money, toDecimalMinor, type Money } from '../money/money';
import { roundToBigInt, type RoundingMode } from '../money/rounding';
import { addDays, type LocalDate } from '../time/local-date';

export type DayCountBasis = 360 | 365;

export interface InterestTerms {
  readonly principal: Money;
  /** Nominal annual rate as a decimal fraction string: "0.35" = 35 %. Same bounds as the DB column. */
  readonly tna: string;
  readonly termDays: number;
  readonly dayCountBasis: DayCountBasis;
  readonly rounding: RoundingMode;
}

const RATE_PATTERN = /^\d+(?:\.\d+)?$/;

export function parseRate(tna: string): Decimal {
  if (!RATE_PATTERN.test(tna) || new D(tna).gte(10)) {
    throw new DomainError('INVALID_RATE', `Invalid TNA "${tna}"`);
  }
  return new D(tna);
}

export function assertTerm(termDays: number): void {
  if (!Number.isInteger(termDays) || termDays < 1 || termDays > 3650) {
    throw new DomainError('INVALID_TERM', `Invalid term of ${termDays} days`);
  }
}

/**
 * Interest = Capital × TNA × Days / Basis.
 * Rounded once, to the cent, on the total — never per day — using the deposit's rounding mode.
 */
export function calculateSimpleInterest(terms: InterestTerms): Money {
  assertPositive(terms.principal);
  const rate = parseRate(terms.tna);
  assertTerm(terms.termDays);
  const raw = toDecimalMinor(terms.principal).mul(rate).mul(terms.termDays).div(terms.dayCountBasis);
  return money(roundToBigInt(raw, terms.rounding), terms.principal.currency);
}

export function maturityDate(constitutedOn: LocalDate, termDays: number): LocalDate {
  assertTerm(termDays);
  return addDays(constitutedOn, termDays);
}
