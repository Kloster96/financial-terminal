/**
 * Mandatory acceptance cases from spec §16 that belong to the Finance Core.
 * CASO 6 (offline sync) and CASO 7 (PC vs mobile) are covered by integration and E2E tests.
 */
import { describe, expect, it } from 'vitest';
import { accounts, allAccounts, ars, d } from './__fixtures__/accounts';
import { D } from './money/decimal';
import {
  add,
  applyRolloverPlan,
  buildPatrimonialBar,
  computeBalances,
  computeGoalProgress,
  constituteFixedDeposit,
  createContribution,
  creditPending,
  isEmptyPlan,
  patrimonyFromLedger,
  periodProgress,
  planMonthlyRollover,
  postOpeningBalance,
  postTransfer,
  recognizePendingInterest,
  sum,
  toLocalDate,
  type GoalDefinition,
  type GoalPeriod,
} from './index';

const day = d('2026-11-11');

describe('acceptance cases (spec §16)', () => {
  it('CASO 1: target 500.000 with 600.000 accumulated → 120 % real, bar 100 % cyan, surplus 100.000', () => {
    const progress = computeGoalProgress(ars('500000'), ars('600000'));
    expect(progress.percent.toString()).toBe('120');
    expect(progress.barPercent.toString()).toBe('100');
    expect(progress.band).toBe('cyan');
    expect(progress.surplus).toEqual(ars('100000'));
    expect(progress.missing).toEqual(ars('0'));
  });

  it('CASO 2: 47.000.000 with 1.400.000 pending interest → pending is its own segment, counted once', () => {
    // An active fixed deposit is included on purpose: its estimated interest must NOT be counted (ADR 0005).
    const { deposit, transaction: constitution } = constituteFixedDeposit({
      depositId: 'fd1',
      txId: 't1b',
      constitutedOn: day,
      institution: 'Bank',
      principal: ars('10000000'),
      tna: '0.35',
      termDays: 30,
      from: accounts.galicia,
      investmentAccount: accounts.fdNacion,
    });
    const ledger = [
      postOpeningBalance({ id: 't1', bookedOn: day, account: accounts.galicia, openingAccount: accounts.opening, amount: ars('45600000') }),
      constitution,
      recognizePendingInterest({
        pendingId: 'p1',
        txId: 't2',
        bookedOn: day,
        concept: 'Interest',
        amount: ars('1400000'),
        receivable: accounts.pendingInterest,
        incomeAccount: accounts.interestIncome,
      }).transaction,
    ];
    const patrimony = patrimonyFromLedger(allAccounts, ledger, 'ARS');
    expect(patrimony.total).toEqual(ars('47000000'));
    expect(patrimony.pendingInterest).toEqual(ars('1400000'));
    expect(patrimony.investments).toEqual(ars('10000000'));
    expect(deposit.estimatedInterest).toEqual(ars('287671.23'));
    expect(patrimony.available).toEqual(ars('35600000'));
    expect(
      sum([patrimony.available, patrimony.investments, patrimony.pendingInterest, patrimony.pendingLoans], 'ARS'),
    ).toEqual(patrimony.total);

    const bar = buildPatrimonialBar(ars('47000000'), patrimony);
    expect(bar.progress.percent.toString()).toBe('100');
    expect(bar.segments.map((s) => [s.kind, s.amount])).toEqual([
      ['capital', ars('45600000')], // available 35.6M + fixed deposit 10M
      ['pendingInterest', ars('1400000')],
      ['pendingLoans', ars('0')],
    ]);
    const totalWidth = bar.segments.reduce((acc, s) => acc.plus(s.widthPercent), new D(0));
    expect(totalWidth.toFixed(10)).toBe('100.0000000000');
  });

  it('CASO 3: crediting 200.000 of pending interest → available +200.000, pending −200.000, total unchanged', () => {
    const opening = postOpeningBalance({ id: 't1', bookedOn: day, account: accounts.galicia, openingAccount: accounts.opening, amount: ars('1000000') });
    const recognized = recognizePendingInterest({
      pendingId: 'p1',
      txId: 't2',
      bookedOn: day,
      concept: 'Interest',
      amount: ars('200000'),
      receivable: accounts.pendingInterest,
      incomeAccount: accounts.interestIncome,
    });
    const before = patrimonyFromLedger(allAccounts, [opening, recognized.transaction], 'ARS');

    const credited = creditPending(recognized.pending, {
      txId: 't3',
      creditedOn: d('2026-11-12'),
      receivable: accounts.pendingInterest,
      to: accounts.galicia,
    });
    const after = patrimonyFromLedger(allAccounts, [opening, recognized.transaction, credited.transaction], 'ARS');

    expect(after.available).toEqual(add(before.available, ars('200000')));
    expect(after.pendingInterest).toEqual(ars('0'));
    expect(before.pendingInterest).toEqual(ars('200000'));
    expect(after.total).toEqual(before.total);
  });

  it('CASO 4: transferring 500.000 between own accounts leaves the total unchanged', () => {
    const opening = postOpeningBalance({ id: 't1', bookedOn: day, account: accounts.galicia, openingAccount: accounts.opening, amount: ars('2000000') });
    const before = patrimonyFromLedger(allAccounts, [opening], 'ARS');
    const transfer = postTransfer({ id: 't2', bookedOn: day, from: accounts.galicia, to: accounts.mercadoPago, amount: ars('500000') });
    const after = patrimonyFromLedger(allAccounts, [opening, transfer], 'ARS');
    expect(after.total).toEqual(before.total);
    expect(after.available).toEqual(before.available);
    // The money moved in the right direction, between the right accounts.
    const balances = computeBalances(allAccounts, [opening, transfer]);
    expect(balances.get(accounts.galicia.id)).toEqual(ars('1500000'));
    expect(balances.get(accounts.mercadoPago.id)).toEqual(ars('500000'));
  });

  it('CASO 5: a new month resets monthly goals and keeps the previous month intact', () => {
    const goal: GoalDefinition = { id: 'g1', module: 'secondary', recurrence: 'monthly', target: ars('500000'), isArchived: false };
    const october: GoalPeriod = {
      id: 'oct',
      goalId: 'g1',
      periodStart: d('2026-10-01'),
      periodEnd: d('2026-10-31'),
      target: ars('500000'),
      status: 'open',
    };
    const contributions = [createContribution(october, { id: 'c1', amount: ars('600000'), contributedOn: d('2026-10-15') })];

    // 2026-11-01 03:00 UTC is midnight in Buenos Aires: the month changes in the user's time zone.
    const today = toLocalDate(new Date('2026-11-01T03:00:00Z'), 'America/Argentina/Buenos_Aires');
    const plan = planMonthlyRollover({ goals: [goal], periods: [october], today });
    const periods = applyRolloverPlan([october], plan, () => 'nov');

    const closedOctober = periods.find((p) => p.id === 'oct');
    const november = periods.find((p) => p.id === 'nov');
    expect(closedOctober?.status).toBe('closed');
    expect(november).toMatchObject({ periodStart: '2026-11-01', status: 'open', target: ars('500000') });
    expect(closedOctober && periodProgress(closedOctober, contributions).percent.toString()).toBe('120');
    expect(november && periodProgress(november, contributions).missing).toEqual(ars('500000'));

    // Running the close again (second device, pg_cron + client) creates nothing new.
    expect(isEmptyPlan(planMonthlyRollover({ goals: [goal], periods, today }))).toBe(true);
  });
});
