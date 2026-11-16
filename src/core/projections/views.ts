import { DomainError } from '../errors';
import { D, type Decimal } from '../money/decimal';
import { add, compare, money, toDecimalMinor, type CurrencyCode, type Money } from '../money/money';
import { roundToBigInt } from '../money/rounding';
import type { ProjectionPoint, ProjectionResult } from './projection';

/** An estimated rate (inflation, devaluation) as a decimal fraction: "0.03" = 3 %. */
export interface EstimatedRate {
  readonly rate: string;
  readonly per: 'month' | 'year';
}

export type ProjectionView =
  | { readonly kind: 'nominal' }
  /** "Pesos de hoy": each month deflated by the estimated inflation accumulated until then. */
  | { readonly kind: 'real'; readonly inflation: EstimatedRate }
  /** Dollars: each month at today's rate raised by the estimated devaluation accumulated until then. */
  | { readonly kind: 'usd'; readonly rate: string; readonly devaluation?: EstimatedRate };

const RATE = /^\d+(?:\.\d+)?$/;

/** An estimated rate is capped at 10 000 % per period; an exchange rate has no upper bound. */
function parsePositive(value: string, what: string, max?: number): Decimal {
  if (!RATE.test(value) || (max !== undefined && new D(value).gte(max))) throw new DomainError('INVALID_RATE', `Invalid ${what} "${value}"`);
  return new D(value);
}

/** The monthly equivalent of an estimated rate; an annual one is compounded: (1 + a)^(1/12) − 1. */
export function monthlyRate(estimated: EstimatedRate): Decimal {
  const rate = parsePositive(estimated.rate, 'estimated rate', 100);
  return estimated.per === 'month' ? rate : rate.plus(1).pow(new D(1).div(12)).minus(1);
}

export interface ViewedProjection {
  readonly currency: CurrencyCode;
  readonly points: readonly ProjectionPoint[];
  /** Goals read in this view: in today's pesos for "real", converted at today's rate for dollars. */
  readonly goals: readonly { readonly target: Money; readonly month: number | null }[];
}

/**
 * The same projection seen nominally, in today's pesos or in dollars. Principal, contributions and
 * interest are converted separately (rounded half up to the cent) and the total is their sum, so the
 * figures shown always add up.
 */
export function viewProjection(result: ProjectionResult, view: ProjectionView): ViewedProjection {
  if (view.kind === 'nominal') return { currency: result.initialCapital.currency, points: result.points, goals: result.goals };

  const currency: CurrencyCode = view.kind === 'usd' ? 'USD' : result.initialCapital.currency;
  const growth = view.kind === 'real' ? monthlyRate(view.inflation) : view.devaluation ? monthlyRate(view.devaluation) : new D(0);
  const today = view.kind === 'usd' ? parsePositive(view.rate, 'exchange rate') : new D(1);
  if (today.isZero()) throw new DomainError('INVALID_RATE', 'An exchange rate cannot be zero');
  const divisor = (month: number) => today.mul(growth.plus(1).pow(month));
  const convert = (amount: Money, month: number) => money(roundToBigInt(toDecimalMinor(amount).div(divisor(month)), 'half_up'), currency);

  const points = result.points.map((p) => {
    const principal = convert(p.principal, p.month);
    const interest = convert(p.interest, p.month);
    return { month: p.month, principal, contributions: convert(p.contributions, p.month), interest, total: add(principal, interest) };
  });
  const goals = result.goals.map(({ target }) => {
    const seen = convert(target, 0); // a goal is an amount of today's money
    return { target: seen, month: points.find((p) => compare(p.total, seen) >= 0)?.month ?? null };
  });
  return { currency, points, goals };
}
