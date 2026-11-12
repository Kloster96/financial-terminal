import { D, type Decimal } from '../money/decimal';
import { add, isPositive, sum, toDecimalMinor, type Money } from '../money/money';
import type { PatrimonySummary } from '../patrimony/patrimony';
import { computeGoalProgress, type GoalProgress } from './progress';

/**
 * `capital` is everything already owned and not pending (available + investments).
 * The spec names three segments only; investments are not pending, so they belong here.
 */
export type SegmentKind = 'capital' | 'pendingInterest' | 'pendingLoans';

export interface BarSegment {
  readonly kind: SegmentKind;
  readonly amount: Money;
  readonly widthPercent: Decimal;
}

export interface SegmentedBar {
  readonly progress: GoalProgress;
  readonly segments: readonly BarSegment[];
}

/**
 * Segment widths always add up to the real bar percentage (clamped to [0, 100]).
 * Each positive part takes its share of that width, so a negative part can never make the
 * bar look bigger than the real total, and exceeding the target fills exactly 100 %.
 */
export function buildPatrimonialBar(target: Money, patrimony: PatrimonySummary): SegmentedBar {
  const progress = computeGoalProgress(target, patrimony.total);
  const parts: ReadonlyArray<readonly [SegmentKind, Money]> = [
    ['capital', add(patrimony.available, patrimony.investments)],
    ['pendingInterest', patrimony.pendingInterest],
    ['pendingLoans', patrimony.pendingLoans],
  ];
  const positiveTotal = sum(
    parts.map(([, amount]) => amount).filter(isPositive),
    target.currency,
  );
  return {
    progress,
    segments: parts.map(([kind, amount]) => ({
      kind,
      amount,
      widthPercent: isPositive(amount)
        ? toDecimalMinor(amount).div(toDecimalMinor(positiveTotal)).mul(progress.barPercent)
        : new D(0),
    })),
  };
}
