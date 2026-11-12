import { DomainError } from '../errors';
import { assertSameCurrency, sum, type Money } from '../money/money';
import { compareDates, endOfMonth, nextMonthStart, startOfMonth, type LocalDate } from '../time/local-date';
import { computeGoalProgress, type GoalProgress } from './progress';

export type GoalModule = 'patrimonial' | 'secondary';
export type GoalRecurrence = 'none' | 'monthly';
export type PeriodStatus = 'open' | 'closed';

export interface GoalDefinition {
  readonly id: string;
  readonly module: GoalModule;
  readonly recurrence: GoalRecurrence;
  readonly target: Money;
  readonly isArchived: boolean;
  readonly startsOn?: LocalDate;
  readonly endsOn?: LocalDate;
}

export interface GoalPeriod {
  readonly id: string;
  readonly goalId: string;
  readonly periodStart: LocalDate;
  readonly periodEnd: LocalDate;
  /** Frozen copy: editing the goal later never rewrites past months. */
  readonly target: Money;
  readonly status: PeriodStatus;
}

export type PeriodDraft = Omit<GoalPeriod, 'id'>;

export interface RolloverPlan {
  readonly close: readonly string[];
  readonly open: readonly PeriodDraft[];
}

export interface GoalContribution {
  readonly id: string;
  readonly periodId: string;
  readonly amount: Money;
  readonly contributedOn: LocalDate;
}

/**
 * Pure planner for the month close. Idempotent: planning again after applying the result yields
 * an empty plan, which mirrors the unique (goal_id, period_start) constraint in the database.
 * `today` must already be the local date in the user's time zone.
 */
export function planMonthlyRollover(input: {
  readonly goals: readonly GoalDefinition[];
  readonly periods: readonly GoalPeriod[];
  readonly today: LocalDate;
}): RolloverPlan {
  const { goals, periods, today } = input;
  const close = periods
    .filter((period) => period.status === 'open' && compareDates(period.periodEnd, today) < 0)
    .map((period) => period.id);

  const currentMonth = startOfMonth(today);
  const open: PeriodDraft[] = [];
  for (const goal of goals) {
    if (goal.recurrence !== 'monthly' || goal.isArchived) continue;
    const latestStart = periods
      .filter((period) => period.goalId === goal.id)
      .reduce<LocalDate | undefined>(
        (latest, period) => (latest === undefined || compareDates(period.periodStart, latest) > 0 ? period.periodStart : latest),
        undefined,
      );
    // Skipped months are backfilled (already closed) so the history has no gaps.
    let month = latestStart !== undefined ? nextMonthStart(latestStart) : startOfMonth(goal.startsOn ?? today);
    while (compareDates(month, currentMonth) <= 0) {
      if (goal.endsOn !== undefined && compareDates(month, goal.endsOn) > 0) break;
      const periodEnd = endOfMonth(month);
      open.push({
        goalId: goal.id,
        periodStart: month,
        periodEnd,
        target: goal.target,
        status: compareDates(periodEnd, today) < 0 ? 'closed' : 'open',
      });
      month = nextMonthStart(month);
    }
  }
  return { close, open };
}

export const isEmptyPlan = (plan: RolloverPlan): boolean => plan.close.length === 0 && plan.open.length === 0;

export function applyRolloverPlan(
  periods: readonly GoalPeriod[],
  plan: RolloverPlan,
  nextId: () => string,
): GoalPeriod[] {
  const closing = new Set(plan.close);
  return [
    ...periods.map((period) => (closing.has(period.id) ? { ...period, status: 'closed' as const } : period)),
    ...plan.open.map((draft) => ({ id: nextId(), ...draft })),
  ];
}

/** Contributions are allocations toward a goal, not money movements: they never touch the patrimony. */
export function createContribution(
  period: GoalPeriod,
  input: { readonly id: string; readonly amount: Money; readonly contributedOn: LocalDate },
): GoalContribution {
  if (period.status !== 'open') {
    throw new DomainError('PERIOD_CLOSED', `Period ${period.id} is closed`);
  }
  assertSameCurrency(period.target, input.amount);
  if (input.amount.amountMinor === 0n) {
    throw new DomainError('INVALID_AMOUNT', 'A contribution cannot be zero');
  }
  if (compareDates(input.contributedOn, period.periodStart) < 0 || compareDates(input.contributedOn, period.periodEnd) > 0) {
    throw new DomainError('DATE_OUT_OF_PERIOD', `${input.contributedOn} is outside period ${period.id}`);
  }
  return Object.freeze({ id: input.id, periodId: period.id, amount: input.amount, contributedOn: input.contributedOn });
}

export function periodProgress(period: GoalPeriod, contributions: readonly GoalContribution[]): GoalProgress {
  const accumulated = sum(
    contributions.filter((c) => c.periodId === period.id).map((c) => c.amount),
    period.target.currency,
  );
  return computeGoalProgress(period.target, accumulated);
}
