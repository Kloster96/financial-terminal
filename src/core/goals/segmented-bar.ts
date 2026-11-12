import { D, type Decimal } from '../money/decimal';
import { add, compare, isPositive, type Money } from '../money/money';
import type { PatrimonySummary } from '../patrimony/patrimony';
import { computeGoalProgress, percentOf, type GoalProgress } from './progress';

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

/** Segments never exceed 100 %: above the target the composition is scaled to the full bar. */
export function buildPatrimonialBar(target: Money, patrimony: PatrimonySummary): SegmentedBar {
  const progress = computeGoalProgress(target, patrimony.total);
  const scale = compare(patrimony.total, target) > 0 ? patrimony.total : target;
  const parts: ReadonlyArray<readonly [SegmentKind, Money]> = [
    ['capital', add(patrimony.available, patrimony.investments)],
    ['pendingInterest', patrimony.pendingInterest],
    ['pendingLoans', patrimony.pendingLoans],
  ];
  return {
    progress,
    segments: parts.map(([kind, amount]) => ({
      kind,
      amount,
      widthPercent: isPositive(amount) ? percentOf(amount, scale) : new D(0),
    })),
  };
}
