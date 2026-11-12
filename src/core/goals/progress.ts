import { D, type Decimal } from '../money/decimal';
import {
  assertPositive,
  assertSameCurrency,
  isNegative,
  isPositive,
  negate,
  subtract,
  toDecimalMinor,
  zero,
  type Money,
} from '../money/money';

/** Spec §4: <50 red · 50–79.99 yellow · 80–100 green · >100 cyan (bar capped at 100). */
export type ProgressBand = 'red' | 'yellow' | 'green' | 'cyan';

export interface GoalProgress {
  readonly target: Money;
  readonly current: Money;
  /** Real percentage, may exceed 100. */
  readonly percent: Decimal;
  /** Visual width, clamped to [0, 100]. */
  readonly barPercent: Decimal;
  readonly band: ProgressBand;
  readonly missing: Money;
  readonly surplus: Money;
}

export function percentOf(part: Money, whole: Money): Decimal {
  assertSameCurrency(part, whole);
  return toDecimalMinor(part).div(toDecimalMinor(whole)).mul(100);
}

export function bandFor(percent: Decimal): ProgressBand {
  if (percent.lt(50)) return 'red';
  if (percent.lt(80)) return 'yellow';
  if (percent.lte(100)) return 'green';
  return 'cyan';
}

export const clampPercent = (percent: Decimal): Decimal => D.min(D.max(percent, 0), 100);

export function computeGoalProgress(target: Money, current: Money): GoalProgress {
  assertPositive(target);
  const percent = percentOf(current, target);
  const difference = subtract(current, target);
  return {
    target,
    current,
    percent,
    barPercent: clampPercent(percent),
    band: bandFor(percent),
    missing: isNegative(difference) ? negate(difference) : zero(target.currency),
    surplus: isPositive(difference) ? difference : zero(target.currency),
  };
}
