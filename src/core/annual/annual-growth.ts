import { DomainError } from '../errors';
import { computeGoalProgress, percentOf, type GoalProgress } from '../goals/progress';
import { D, type Decimal } from '../money/decimal';
import { assertPositive, assertSameCurrency, money, subtract, toDecimalMinor, type Money } from '../money/money';
import { roundToBigInt } from '../money/rounding';

/**
 * Nominal growth (not inflation-adjusted). It includes contributions, savings and interest,
 * so it must never be presented as pure investment return (spec §6).
 */
export interface AnnualGrowth {
  readonly initialCapital: Money;
  readonly current: Money;
  readonly targetPatrimony: Money;
  readonly growthAmount: Money;
  readonly growthPercent: Decimal;
  readonly differenceVsTarget: Money;
  readonly targetProgress: GoalProgress;
}

const GROWTH_PATTERN = /^-?\d+(?:\.\d+)?$/;

function parseGrowth(targetGrowth: string): Decimal {
  if (!GROWTH_PATTERN.test(targetGrowth) || new D(targetGrowth).lte(-1)) {
    throw new DomainError('INVALID_RATE', `Invalid annual target growth "${targetGrowth}"`);
  }
  return new D(targetGrowth);
}

/** Always measured against the initial capital of the year, never against the previous month. */
export function computeAnnualGrowth(input: {
  readonly initialCapital: Money;
  readonly targetGrowth: string;
  readonly current: Money;
}): AnnualGrowth {
  const { initialCapital, current } = input;
  assertPositive(initialCapital);
  assertSameCurrency(initialCapital, current);
  const growth = parseGrowth(input.targetGrowth);
  // Matches the generated column: round(initial_capital_minor * (1 + target_growth)).
  const targetPatrimony = money(
    roundToBigInt(toDecimalMinor(initialCapital).mul(growth.plus(1)), 'half_up'),
    initialCapital.currency,
  );
  const growthAmount = subtract(current, initialCapital);
  return {
    initialCapital,
    current,
    targetPatrimony,
    growthAmount,
    growthPercent: percentOf(growthAmount, initialCapital),
    differenceVsTarget: subtract(current, targetPatrimony),
    targetProgress: computeGoalProgress(targetPatrimony, current),
  };
}

const PERCENT_PATTERN = /^-?\d{1,6}(?:\.\d{1,4})?$/;

/** "50" (what the user types) → "0.5" (what is stored and computed). */
export function percentToGrowth(percent: string): string {
  if (!PERCENT_PATTERN.test(percent)) throw new DomainError('INVALID_RATE', `Invalid annual target percentage "${percent}"`);
  const growth = new D(percent).div(100);
  parseGrowth(growth.toFixed());
  return growth.toFixed();
}

/** "0.5" → "50". */
export const growthToPercent = (growth: string): string => parseGrowth(growth).mul(100).toFixed();
