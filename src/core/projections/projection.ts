import { DomainError } from '../errors';
import { calculateSimpleInterest, parseRate, assertTerm, type DayCountBasis } from '../fixed-deposits/interest';
import { add, assertSameCurrency, compare, isNegative, isPositive, zero, type CurrencyCode, type Money } from '../money/money';
import type { RoundingMode } from '../money/rounding';

/** A month is 30 days, like a 30-day fixed deposit: renewals and contributions share one calendar. */
export const DAYS_PER_MONTH = 30;
export const MAX_HORIZON_MONTHS = 600;

export interface ProjectionInput {
  readonly initialCapital: Money;
  /** Nominal annual rate as a decimal fraction: "0.35" = 35 %. */
  readonly tna: string;
  /** Length of each term: interest is paid and the deposit renewed at the end of every term. */
  readonly termDays: number;
  /** Reinvested interest earns interest in the next terms; otherwise it builds up apart. */
  readonly reinvest: boolean;
  readonly monthlyContribution: Money;
  readonly extraContributions: readonly { readonly month: number; readonly amount: Money }[];
  readonly horizonMonths: number;
  readonly targets: readonly Money[];
  readonly dayCountBasis?: DayCountBasis;
  readonly rounding?: RoundingMode;
}

export interface ProjectionPoint {
  readonly month: number;
  /** Initial capital plus every contribution so far. */
  readonly principal: Money;
  /** Contributions only (monthly and extraordinary). */
  readonly contributions: Money;
  /** Interest earned so far. */
  readonly interest: Money;
  /** Projected patrimony: principal + interest. */
  readonly total: Money;
}

export interface ProjectionResult {
  readonly initialCapital: Money;
  /** Month 0 (today) to the horizon, one point per month. */
  readonly points: readonly ProjectionPoint[];
  /** First month the projected patrimony reaches each target; null if not within the horizon. */
  readonly goals: readonly { readonly target: Money; readonly month: number | null }[];
}

function assertNotNegative(value: Money, what: string): void {
  if (isNegative(value)) throw new DomainError('INVALID_AMOUNT', `${what} cannot be negative`);
}

function assertMonths(months: number, max: number, what: string): void {
  if (!Number.isInteger(months) || months < 1 || months > max) throw new DomainError('INVALID_TERM', `${what} must be between 1 and ${max} months`);
}

function validate(input: ProjectionInput): CurrencyCode {
  const currency = input.initialCapital.currency;
  assertMonths(input.horizonMonths, MAX_HORIZON_MONTHS, 'The horizon');
  assertTerm(input.termDays);
  parseRate(input.tna);
  assertNotNegative(input.initialCapital, 'The initial capital');
  assertSameCurrency(input.initialCapital, input.monthlyContribution);
  assertNotNegative(input.monthlyContribution, 'The monthly contribution');
  for (const extra of input.extraContributions) {
    assertMonths(extra.month, input.horizonMonths, 'An extraordinary contribution');
    assertSameCurrency(input.initialCapital, extra.amount);
    assertNotNegative(extra.amount, 'An extraordinary contribution');
  }
  for (const target of input.targets) assertSameCurrency(input.initialCapital, target);
  const somethingToProject =
    isPositive(input.initialCapital) || isPositive(input.monthlyContribution) || input.extraContributions.some((e) => isPositive(e.amount));
  if (!somethingToProject) throw new DomainError('INVALID_AMOUNT', 'There is no capital or contribution to project');
  return currency;
}

/**
 * Nominal projection, never a promise of future results (spec §10). Each term pays simple interest
 * on what was invested when it started (the fixed-deposit rule of the core, rounded once per term);
 * money contributed during a term waits for the next renewal, as with a real deposit. On a day with
 * both, the term ends first and the contribution joins the new one.
 */
export function simulateProjection(input: ProjectionInput): ProjectionResult {
  const currency = validate(input);
  const basis = input.dayCountBasis ?? 365;
  const rounding = input.rounding ?? 'half_up';
  const extrasByMonth = new Map<number, Money>();
  for (const extra of input.extraContributions) extrasByMonth.set(extra.month, add(extrasByMonth.get(extra.month) ?? zero(currency), extra.amount));

  let invested = input.initialCapital; // earning interest in the current term
  let waiting = zero(currency); // contributed, waiting for the next renewal
  let contributions = zero(currency);
  let interest = zero(currency);
  const point = (month: number): ProjectionPoint => {
    const principal = add(input.initialCapital, contributions);
    return { month, principal, contributions, interest, total: add(principal, interest) };
  };
  const points: ProjectionPoint[] = [point(0)];

  for (let day = 1; day <= input.horizonMonths * DAYS_PER_MONTH; day++) {
    const renewal = day % input.termDays === 0;
    if (renewal) {
      // The term ends: interest on what was invested during it.
      const earned = isPositive(invested)
        ? calculateSimpleInterest({ principal: invested, tna: input.tna, termDays: input.termDays, dayCountBasis: basis, rounding })
        : zero(currency);
      interest = add(interest, earned);
      if (input.reinvest) invested = add(invested, earned);
    }
    if (day % DAYS_PER_MONTH === 0) {
      const contributed = add(input.monthlyContribution, extrasByMonth.get(day / DAYS_PER_MONTH) ?? zero(currency));
      waiting = add(waiting, contributed);
      contributions = add(contributions, contributed);
    }
    if (renewal) {
      // The new term takes everything waiting, including what was contributed today.
      invested = add(invested, waiting);
      waiting = zero(currency);
    }
    if (day % DAYS_PER_MONTH === 0) points.push(point(day / DAYS_PER_MONTH));
  }

  return {
    initialCapital: input.initialCapital,
    points,
    goals: input.targets.map((target) => ({ target, month: points.find((p) => compare(p.total, target) >= 0)?.month ?? null })),
  };
}
