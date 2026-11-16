import {
  applyRolloverPlan,
  assertPositive,
  computeGoalProgress,
  createContribution,
  DomainError,
  fromMajor,
  localDate,
  money,
  planMonthlyRollover,
  toLocalDate,
  toMajorString,
  type GoalPeriod,
  type GoalProgress,
  type LocalDate,
  type Money,
} from '../../core';
import type {
  ContributionDto,
  ContributionRequest,
  CreateGoalRequest,
  GoalDto,
  GoalHistoryDto,
  GoalKind,
  GoalPeriodDto,
  GoalProgressDto,
  UpdateGoalRequest,
} from '../../shared/schemas/goals';
import type { Database } from '../db/connection';
import { toCurrency } from '../db/repositories/accounts';
import {
  contributedMinor,
  contributionDateRange,
  getContribution,
  getGoal,
  getPeriod,
  insertContribution,
  insertGoal,
  insertPeriod,
  listContributions,
  listGoals,
  listPeriods,
  OPEN_ENDED,
  updateGoal as updateGoalRow,
  updatePeriod,
  type GoalRecord,
} from '../db/repositories/goals';
import { getSettings } from '../db/repositories/settings';
import { inTransaction } from '../db/transaction';
import { HttpError } from '../http/errors';
import { runOperation } from './operations';
import { patrimonySummary } from './pending';
import { newServerId } from './ids';

const KIND_TO_ROW: Record<GoalKind, Pick<GoalRecord, 'module' | 'recurrence'>> = {
  total: { module: 'patrimonial', recurrence: 'none' },
  monthly: { module: 'secondary', recurrence: 'monthly' },
  purchase: { module: 'secondary', recurrence: 'none' },
};

const kindOf = (goal: GoalRecord): GoalKind => (goal.module === 'patrimonial' ? 'total' : goal.recurrence === 'monthly' ? 'monthly' : 'purchase');
const today = (db: Database, now: Date): LocalDate => toLocalDate(now, getSettings(db).timezone);

export function progressDto(progress: GoalProgress): GoalProgressDto {
  return {
    current: toMajorString(progress.current),
    percent: progress.percent.toFixed(2),
    barPercent: progress.barPercent.toFixed(2),
    band: progress.band,
    missing: toMajorString(progress.missing),
    surplus: toMajorString(progress.surplus),
  };
}

const periodDto = (period: GoalPeriod): GoalPeriodDto => ({
  id: period.id,
  start: period.periodStart,
  end: period.periodEnd === OPEN_ENDED ? null : period.periodEnd,
  status: period.status,
});

const periodProgress = (db: Database, period: GoalPeriod) =>
  computeGoalProgress(period.target, money(contributedMinor(db, period.id), period.target.currency));

/**
 * Month change (spec §5, CASO 5): closes finished periods and opens the current month for
 * monthly goals. Idempotent — the core planner returns nothing once applied, and the
 * UNIQUE (goal_id, period_start) constraint backs it in the database.
 */
export function rolloverGoals(db: Database, now: Date): void {
  inTransaction(db, () => {
    const plan = planMonthlyRollover({ goals: listGoals(db, false), periods: listPeriods(db), today: today(db, now) });
    for (const id of plan.close) updatePeriod(db, id, { status: 'closed' }, now);
    const created = applyRolloverPlan([], { close: [], open: plan.open }, newServerId);
    for (const period of created) insertPeriod(db, period, now);
  });
}

/** The period shown on the goal: the open one, or the most recent if none is open. */
function currentPeriod(periods: readonly GoalPeriod[]): GoalPeriod | undefined {
  return periods.find((p) => p.status === 'open') ?? periods[0];
}

export function listGoalDtos(db: Database, now: Date, includeArchived: boolean): GoalDto[] {
  rolloverGoals(db, now);
  let patrimonyTotal: Money | undefined;
  return listGoals(db, includeArchived).map((goal) => {
    const period = goal.module === 'secondary' ? currentPeriod(listPeriods(db, goal.id)) : undefined;
    let progress: GoalProgress;
    if (goal.module === 'patrimonial') {
      patrimonyTotal ??= patrimonySummary(db, now).summary.total;
      progress = computeGoalProgress(goal.target, patrimonyTotal);
    } else {
      progress = period ? periodProgress(db, period) : computeGoalProgress(goal.target, money(0n, goal.target.currency));
    }
    return {
      id: goal.id,
      kind: kindOf(goal),
      name: goal.name,
      target: toMajorString(goal.target),
      currency: goal.target.currency,
      startsOn: goal.startsOn ?? null,
      endsOn: goal.endsOn ?? null,
      colorKey: goal.colorKey,
      icon: goal.icon,
      archived: goal.isArchived,
      sortOrder: goal.sortOrder,
      period: period ? periodDto(period) : null,
      progress: progressDto(progress),
    };
  });
}

function requireGoal(db: Database, id: string): GoalRecord {
  const goal = getGoal(db, id);
  if (!goal) throw new HttpError(404, 'NOT_FOUND', `Unknown goal ${id}`);
  return goal;
}

export function createGoal(db: Database, opId: string, input: CreateGoalRequest, now: Date) {
  const result = runOperation(db, { opId, kind: 'create_goal', payload: input }, () => {
    const target = fromMajor(input.target, toCurrency(getSettings(db).baseCurrency));
    assertPositive(target);
    const startsOn = input.startsOn !== undefined ? localDate(input.startsOn) : undefined;
    const endsOn = input.endsOn !== undefined ? localDate(input.endsOn) : undefined;
    insertGoal(db, {
      id: opId,
      ...KIND_TO_ROW[input.kind],
      name: input.name,
      target,
      colorKey: input.colorKey ?? null,
      icon: input.icon ?? null,
      ...(startsOn ? { startsOn } : {}),
      ...(endsOn ? { endsOn } : {}),
    });
    if (input.kind === 'purchase') {
      const start = startsOn ?? today(db, now);
      const end = endsOn ?? localDate(OPEN_ENDED);
      insertPeriod(db, { id: newServerId(), goalId: opId, periodStart: start, periodEnd: end, target, status: end < today(db, now) ? 'closed' : 'open' }, now);
    }
    return { id: opId };
  });
  if (input.kind === 'monthly') rolloverGoals(db, now);
  return result;
}

/**
 * Editing never rewrites history (§8.12): a new amount applies to the goal and its open period;
 * new dates must keep every contribution inside the period.
 */
export function updateGoal(db: Database, id: string, input: UpdateGoalRequest, now: Date): GoalDto {
  inTransaction(db, () => {
    const goal = requireGoal(db, id);
    const target = input.target !== undefined ? fromMajor(input.target, goal.target.currency) : undefined;
    if (target) assertPositive(target);
    const period = goal.module === 'secondary' ? currentPeriod(listPeriods(db, id)) : undefined;

    if (goal.recurrence === 'none' && period && (input.startsOn !== undefined || input.endsOn !== undefined)) {
      const start = input.startsOn ? localDate(input.startsOn) : period.periodStart;
      const end = input.endsOn === undefined ? period.periodEnd : input.endsOn === null ? localDate(OPEN_ENDED) : localDate(input.endsOn);
      if (end < start) throw new HttpError(400, 'VALIDATION_ERROR', 'endsOn must not be before startsOn');
      const { first, last } = contributionDateRange(db, period.id);
      if ((first && first < start) || (last && last > end)) {
        throw new DomainError('DATE_OUT_OF_PERIOD', 'Some contributions would fall outside the new dates');
      }
      updatePeriod(db, period.id, { start, end, status: end < today(db, now) ? 'closed' : 'open' }, now);
    }
    if (target && period && period.status === 'open') updatePeriod(db, period.id, { targetMinor: target.amountMinor }, now);

    updateGoalRow(
      db,
      id,
      {
        name: input.name,
        targetMinor: target?.amountMinor,
        startsOn: input.startsOn,
        endsOn: input.endsOn,
        colorKey: input.colorKey,
        icon: input.icon,
      },
      now,
    );
  });
  return listGoalDtos(db, now, true).find((goal) => goal.id === id) as GoalDto;
}

export function reorderGoals(db: Database, ids: readonly string[], now: Date): void {
  inTransaction(db, () => ids.forEach((id, index) => updateGoalRow(db, requireGoal(db, id).id, { sortOrder: index }, now)));
}

export function setGoalArchived(db: Database, id: string, archived: boolean, now: Date): void {
  inTransaction(db, () => {
    requireGoal(db, id);
    updateGoalRow(db, id, { archivedAt: archived ? now.toISOString() : null }, now);
  });
}

function requirePeriod(db: Database, id: string): GoalPeriod {
  const period = getPeriod(db, id);
  if (!period) throw new HttpError(404, 'NOT_FOUND', `Unknown period ${id}`);
  return period;
}

/** Contributions are allocations toward a goal: they never move money between accounts. */
export function addContribution(db: Database, opId: string, periodId: string, input: ContributionRequest) {
  return runOperation(db, { opId, kind: 'goal_contribution', payload: { periodId, ...input } }, () => {
    const period = requirePeriod(db, periodId);
    const contribution = createContribution(period, {
      id: opId,
      amount: fromMajor(input.amount, period.target.currency),
      contributedOn: localDate(input.contributedOn),
    });
    assertPositive(contribution.amount);
    insertContribution(db, {
      id: opId,
      periodId,
      amountMinor: contribution.amount.amountMinor,
      contributedOn: contribution.contributedOn,
      ...(input.note ? { note: input.note } : {}),
    });
    return { id: opId };
  });
}

export function reverseContribution(db: Database, opId: string, contributionId: string) {
  return runOperation(db, { opId, kind: 'reverse_contribution', payload: { contributionId } }, () => {
    const original = getContribution(db, contributionId);
    if (!original) throw new HttpError(404, 'NOT_FOUND', `Unknown contribution ${contributionId}`);
    if (original.source === 'reversal') throw new DomainError('CANNOT_REVERSE_REVERSAL', 'A reversal cannot be reversed');
    if (original.reversedBy) throw new DomainError('ALREADY_REVERSED', `${contributionId} was already reversed`);
    const period = requirePeriod(db, original.periodId);
    const reversal = createContribution(period, {
      id: opId,
      amount: money(-original.amountMinor, period.target.currency),
      contributedOn: localDate(original.contributedOn),
    });
    insertContribution(db, { id: opId, periodId: period.id, amountMinor: reversal.amount.amountMinor, contributedOn: reversal.contributedOn, reversesId: original.id });
    return { id: opId };
  });
}

export function listPeriodContributions(db: Database, periodId: string): ContributionDto[] {
  const period = requirePeriod(db, periodId);
  return listContributions(db, periodId).map((c) => ({
    id: c.id,
    amount: toMajorString(money(c.amountMinor, period.target.currency)),
    contributedOn: c.contributedOn,
    note: c.note,
    source: c.source,
    reversible: c.source !== 'reversal' && c.reversedBy === null && period.status === 'open',
  }));
}

export function goalHistory(db: Database, goalId: string, now: Date): GoalHistoryDto {
  rolloverGoals(db, now);
  requireGoal(db, goalId);
  return {
    periods: listPeriods(db, goalId).map((period) => ({
      ...periodDto(period),
      target: toMajorString(period.target),
      progress: progressDto(periodProgress(db, period)),
    })),
  };
}
