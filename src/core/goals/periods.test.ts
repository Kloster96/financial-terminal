import { describe, expect, it } from 'vitest';
import { ars, d } from '../__fixtures__/accounts';
import { expectDomainError } from '../__fixtures__/assertions';
import { fromMajor } from '../money/money';
import {
  applyRolloverPlan,
  createContribution,
  isEmptyPlan,
  periodProgress,
  planMonthlyRollover,
  type GoalDefinition,
  type GoalPeriod,
} from './periods';

const monthlySaving: GoalDefinition = {
  id: 'goal-saving',
  module: 'secondary',
  recurrence: 'monthly',
  target: ars('500000'),
  isArchived: false,
};

const october: GoalPeriod = {
  id: 'period-oct',
  goalId: monthlySaving.id,
  periodStart: d('2026-10-01'),
  periodEnd: d('2026-10-31'),
  target: ars('500000'),
  status: 'open',
};

let sequence = 0;
const nextId = () => `period-${++sequence}`;

describe('planMonthlyRollover', () => {
  it('does nothing while the month has not changed', () => {
    const plan = planMonthlyRollover({ goals: [monthlySaving], periods: [october], today: d('2026-10-31') });
    expect(isEmptyPlan(plan)).toBe(true);
  });

  it('closes the finished month and opens the new one with the goal target', () => {
    const plan = planMonthlyRollover({ goals: [monthlySaving], periods: [october], today: d('2026-11-01') });
    expect(plan.close).toEqual(['period-oct']);
    expect(plan.open).toEqual([
      {
        goalId: monthlySaving.id,
        periodStart: d('2026-11-01'),
        periodEnd: d('2026-11-30'),
        target: ars('500000'),
        status: 'open',
      },
    ]);
  });

  it('is idempotent: applying the plan and planning again yields nothing', () => {
    const today = d('2026-11-01');
    const plan = planMonthlyRollover({ goals: [monthlySaving], periods: [october], today });
    const periods = applyRolloverPlan([october], plan, nextId);
    expect(isEmptyPlan(planMonthlyRollover({ goals: [monthlySaving], periods, today }))).toBe(true);
  });

  it('backfills skipped months as closed so history has no gaps', () => {
    const plan = planMonthlyRollover({ goals: [monthlySaving], periods: [october], today: d('2027-01-15') });
    expect(plan.open.map((p) => [p.periodStart, p.status])).toEqual([
      ['2026-11-01', 'closed'],
      ['2026-12-01', 'closed'],
      ['2027-01-01', 'open'],
    ]);
  });

  it('starts a new monthly goal in the current month, or waits for its start date', () => {
    expect(planMonthlyRollover({ goals: [monthlySaving], periods: [], today: d('2026-11-11') }).open).toHaveLength(1);
    const startsLater = { ...monthlySaving, startsOn: d('2026-12-01') };
    expect(isEmptyPlan(planMonthlyRollover({ goals: [startsLater], periods: [], today: d('2026-11-11') }))).toBe(true);
  });

  it('stops opening months after the goal end date', () => {
    const ended = { ...monthlySaving, endsOn: d('2026-10-31') };
    const plan = planMonthlyRollover({ goals: [ended], periods: [october], today: d('2026-11-01') });
    expect(plan.close).toEqual(['period-oct']);
    expect(plan.open).toEqual([]);
  });

  it('ignores archived and non-recurring goals', () => {
    const archived = { ...monthlySaving, isArchived: true };
    const temporary = { ...monthlySaving, id: 'goal-mp', recurrence: 'none' as const };
    expect(isEmptyPlan(planMonthlyRollover({ goals: [archived, temporary], periods: [], today: d('2026-11-11') }))).toBe(true);
  });

  it('closes temporary goal periods once their end date has passed', () => {
    const temporaryPeriod: GoalPeriod = { ...october, id: 'period-mp', goalId: 'goal-mp', periodEnd: d('2026-12-31') };
    const plan = planMonthlyRollover({ goals: [], periods: [temporaryPeriod], today: d('2027-01-01') });
    expect(plan.close).toEqual(['period-mp']);
  });
});

describe('contributions', () => {
  it('accumulates only the contributions of the period', () => {
    const contributions = [
      createContribution(october, { id: 'c1', amount: ars('350000'), contributedOn: d('2026-10-05') }),
      createContribution(october, { id: 'c2', amount: ars('250000'), contributedOn: d('2026-10-20') }),
      createContribution({ ...october, id: 'other' }, { id: 'c3', amount: ars('999'), contributedOn: d('2026-10-20') }),
    ];
    expect(periodProgress(october, contributions).percent.toString()).toBe('120');
  });

  it('allows negative corrections', () => {
    expect(createContribution(october, { id: 'c1', amount: ars('-1'), contributedOn: d('2026-10-05') }).amount).toEqual(ars('-1'));
  });

  it('rejects contributions on closed periods', () => {
    expectDomainError(
      () => createContribution({ ...october, status: 'closed' }, { id: 'c1', amount: ars('1'), contributedOn: d('2026-10-05') }),
      'PERIOD_CLOSED',
    );
  });

  it('rejects contributions dated outside the period', () => {
    expectDomainError(
      () => createContribution(october, { id: 'c1', amount: ars('1'), contributedOn: d('2026-11-01') }),
      'DATE_OUT_OF_PERIOD',
    );
  });

  it('rejects zero and foreign-currency contributions', () => {
    expectDomainError(
      () => createContribution(october, { id: 'c1', amount: ars('0'), contributedOn: d('2026-10-05') }),
      'INVALID_AMOUNT',
    );
    expectDomainError(
      () => createContribution(october, { id: 'c1', amount: fromMajor('1', 'USD'), contributedOn: d('2026-10-05') }),
      'CURRENCY_MISMATCH',
    );
  });
});
