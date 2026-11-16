import {
  assertPositive,
  computeAnnualGrowth,
  computePatrimony,
  type ConversionRate,
  DomainError,
  endOfMonth,
  fromMajor,
  growthToPercent,
  localDate,
  money,
  nextMonthStart,
  percentToGrowth,
  startOfMonth,
  toLocalDate,
  toMajorString,
  type CurrencyCode,
  type LocalDate,
  type PatrimonySummary,
  type Money,
} from '../../core';
import type {
  AnnualListingDto,
  AnnualPeriodDto,
  CreateAnnualPeriodRequest,
  RecalculateSnapshotsRequest,
  UpdateAnnualPeriodRequest,
} from '../../shared/schemas/annual';
import type { Database } from '../db/connection';
import { listAccounts, toCurrency } from '../db/repositories/accounts';
import {
  closeAnnualPeriod,
  getAnnualPeriod,
  hasSnapshot,
  insertAnnualPeriod,
  insertSnapshot,
  listAnnualPeriods,
  listSnapshots,
  listSnapshotsWithRates,
  setClosingPatrimony,
  updateAnnualPeriod,
  updateSnapshot,
  type AnnualPeriodRow,
  type SnapshotWithRates,
  type StoredRateUsed,
} from '../db/repositories/annual';
import { insertAudit } from '../db/repositories/audit';
import { accountBalances } from '../db/repositories/ledger';
import { getSettings } from '../db/repositories/settings';
import { inTransaction } from '../db/transaction';
import { HttpError } from '../http/errors';
import { progressDto } from './goals';
import { runOperation } from './operations';
import { patrimonySummary } from './pending';

const today = (db: Database, now: Date): LocalDate => toLocalDate(now, getSettings(db).timezone);
const yearOf = (date: LocalDate) => Number(date.slice(0, 4));
const yearEnd = (year: number) => localDate(`${year}-12-31`);

/** The converted patrimony at the end of `asOf`, with the rate used to value dollars. */
function patrimonyAt(db: Database, now: Date, asOf?: LocalDate) {
  const { summary, display } = patrimonySummary(db, now, asOf);
  const ratesUsed = display ? [{ type: display.type, date: display.rate.date, ...display.conversion }] : [];
  return { summary, ratesUsed };
}

/**
 * Keeps the history up to date whenever it is read: closes past years with their December 31st
 * patrimony and records the closing of every finished month. Idempotent — a month or a year is
 * written once, and the primary keys back it in the database.
 */
export function rolloverAnnual(db: Database, now: Date): void {
  inTransaction(db, () => {
    const periods = listAnnualPeriods(db);
    if (periods.length === 0) return;
    const current = today(db, now);
    for (const period of periods) {
      if (period.status === 'open' && period.year < yearOf(current)) {
        closeAnnualPeriod(db, period.year, patrimonyAt(db, now, yearEnd(period.year)).summary.total.amountMinor, now);
      }
    }
    const firstYear = Math.min(...periods.map((p) => p.year));
    for (let month = localDate(`${firstYear}-01-01`); month < startOfMonth(current); month = nextMonthStart(month)) {
      if (hasSnapshot(db, month)) continue;
      const { summary, ratesUsed } = patrimonyAt(db, now, endOfMonth(month));
      insertSnapshot(db, month, summary, ratesUsed, now);
    }
  });
}

function toDto(db: Database, period: AnnualPeriodRow, livePatrimony: () => Money): AnnualPeriodDto {
  const currency = toCurrency(period.currency) as CurrencyCode;
  const current = period.closingPatrimonyMinor !== null ? money(period.closingPatrimonyMinor, currency) : livePatrimony();
  const growth = computeAnnualGrowth({ initialCapital: money(period.initialCapitalMinor, currency), targetGrowth: period.targetGrowth, current });
  return {
    year: period.year,
    status: period.status,
    currency,
    initialCapital: toMajorString(growth.initialCapital),
    targetGrowthPercent: growthToPercent(period.targetGrowth),
    targetPatrimony: toMajorString(growth.targetPatrimony),
    current: toMajorString(current),
    growthAmount: toMajorString(growth.growthAmount),
    growthPercent: growth.growthPercent.toFixed(2),
    differenceVsTarget: toMajorString(growth.differenceVsTarget),
    progress: progressDto(growth.targetProgress),
    closedAt: period.closedAt,
    snapshots: listSnapshots(db, `${period.year}-01-01`, `${period.year}-12-01`).map((s) => ({
      month: s.month,
      patrimony: toMajorString(money(s.patrimonyMinor, currency)),
    })),
  };
}

export function listAnnual(db: Database, now: Date): AnnualListingDto {
  rolloverAnnual(db, now);
  let live: Money | undefined;
  const livePatrimony = () => (live ??= patrimonyAt(db, now).summary.total);
  const rows = listAnnualPeriods(db);
  const year = yearOf(today(db, now));
  let suggestion: AnnualListingDto['suggestion'] = null;
  if (!rows.some((p) => p.year === year)) {
    const previous = rows.find((p) => p.year === year - 1 && p.closingPatrimonyMinor !== null);
    const capital = previous ? money(previous.closingPatrimonyMinor as bigint, toCurrency(previous.currency)) : livePatrimony();
    suggestion = { year, initialCapital: toMajorString(capital) };
  }
  return { periods: rows.map((period) => toDto(db, period, livePatrimony)), suggestion, staleFrom: staleSnapshotFrom(db, now) };
}

function requireOpen(db: Database, year: number): AnnualPeriodRow {
  const period = getAnnualPeriod(db, year);
  if (!period) throw new HttpError(404, 'NOT_FOUND', `No annual period for ${year}`);
  if (period.status === 'closed') throw new DomainError('PERIOD_CLOSED', `The ${year} period is closed`);
  return period;
}

export function createAnnualPeriod(db: Database, opId: string, input: CreateAnnualPeriodRequest, now: Date) {
  return runOperation(db, { opId, kind: 'create_annual_period', payload: input }, () => {
    if (input.year > yearOf(today(db, now))) throw new HttpError(400, 'VALIDATION_ERROR', 'A year cannot start before it begins');
    if (getAnnualPeriod(db, input.year)) throw new HttpError(409, 'ANNUAL_PERIOD_EXISTS', `There is already a period for ${input.year}`);
    const currency = toCurrency(getSettings(db).baseCurrency);
    const initialCapital = fromMajor(input.initialCapital, currency);
    assertPositive(initialCapital);
    insertAnnualPeriod(db, { year: input.year, currency, initialCapitalMinor: initialCapital.amountMinor, targetGrowth: percentToGrowth(input.targetGrowthPercent) });
    return { year: input.year };
  });
}

export function updateAnnual(db: Database, year: number, input: UpdateAnnualPeriodRequest, now: Date): void {
  rolloverAnnual(db, now); // a year that already ended is closed before anything is written to it
  inTransaction(db, () => {
    const period = requireOpen(db, year);
    const initialCapital = input.initialCapital !== undefined ? fromMajor(input.initialCapital, toCurrency(period.currency)) : undefined;
    if (initialCapital) assertPositive(initialCapital);
    updateAnnualPeriod(db, year, {
      initialCapitalMinor: initialCapital?.amountMinor ?? period.initialCapitalMinor,
      targetGrowth: input.targetGrowthPercent !== undefined ? percentToGrowth(input.targetGrowthPercent) : period.targetGrowth,
    });
  });
}

/** Closing by hand takes today's patrimony; past years are closed by the rollover with their December 31st one. */
export function closeAnnual(db: Database, opId: string, year: number, now: Date) {
  rolloverAnnual(db, now);
  return runOperation(db, { opId, kind: 'close_annual_period', payload: { year } }, () => {
    requireOpen(db, year);
    closeAnnualPeriod(db, year, patrimonyAt(db, now, today(db, now)).summary.total.amountMinor, now);
    return { ok: true };
  });
}

/** Snapshots and the ledger agree only if every part of the patrimony matches, not just the total. */
const sameComposition = (summary: PatrimonySummary, snapshot: SnapshotWithRates) =>
  summary.total.amountMinor === snapshot.patrimonyMinor &&
  summary.available.amountMinor === snapshot.availableMinor &&
  summary.investments.amountMinor === snapshot.investmentsMinor &&
  summary.pendingInterest.amountMinor === snapshot.pendingInterestMinor &&
  summary.pendingLoans.amountMinor === snapshot.pendingLoansMinor;

// ---------- Recalculating closed months ----------

/**
 * A closed month valued again from the ledger. It keeps the rate the month was valued with
 * (a rate loaded later for that day does not rewrite history); only a month that had no rate
 * looks one up as of its last day.
 */
function revalue(db: Database, now: Date, month: string, stored: readonly StoredRateUsed[]) {
  const asOf = endOfMonth(localDate(month));
  if (stored.length === 0) return patrimonyAt(db, now, asOf);
  const conversions: ConversionRate[] = stored.map((r) => ({ from: toCurrency(r.from), to: toCurrency(r.to), rate: r.rate }));
  const summary = computePatrimony(listAccounts(db), accountBalances(db, asOf), toCurrency(getSettings(db).baseCurrency), conversions);
  return { summary, ratesUsed: stored };
}

/** The first closed month whose snapshot no longer matches the ledger (e.g. after a backdated movement). */
export function staleSnapshotFrom(db: Database, now: Date): string | null {
  for (const snapshot of listSnapshotsWithRates(db, '0000-01-01', startOfMonth(today(db, now)))) {
    if (!sameComposition(revalue(db, now, snapshot.month, snapshot.ratesUsed).summary, snapshot)) return snapshot.month;
  }
  return null;
}

/** Closings taken after the year ended were its December 31st patrimony, so they follow December's snapshot. */
const closedAtYearEnd = (db: Database, period: AnnualPeriodRow) =>
  period.closedAt !== null && toLocalDate(new Date(period.closedAt), getSettings(db).timezone) > yearEnd(period.year);

export function recalculateSnapshots(db: Database, opId: string, input: RecalculateSnapshotsRequest, now: Date) {
  rolloverAnnual(db, now); // takes any missing snapshot first, so every closed month is covered
  return runOperation(db, { opId, kind: 'recalculate_snapshots', payload: input }, () => {
    const currentMonth = startOfMonth(today(db, now));
    if (!input.fromMonth.endsWith('-01') || input.fromMonth >= currentMonth) {
      throw new HttpError(400, 'VALIDATION_ERROR', 'fromMonth must be the first day of a closed month');
    }
    const snapshots = listSnapshotsWithRates(db, input.fromMonth, currentMonth);
    const before: { month: string; patrimonyMinor: bigint }[] = [];
    const after: { month: string; patrimonyMinor: bigint }[] = [];
    for (const snapshot of snapshots) {
      const { summary, ratesUsed } = revalue(db, now, snapshot.month, snapshot.ratesUsed);
      if (sameComposition(summary, snapshot)) continue;
      updateSnapshot(db, snapshot.month, summary, ratesUsed, now);
      before.push({ month: snapshot.month, patrimonyMinor: snapshot.patrimonyMinor });
      after.push({ month: snapshot.month, patrimonyMinor: summary.total.amountMinor });
      const year = Number(snapshot.month.slice(0, 4));
      const period = getAnnualPeriod(db, year);
      if (snapshot.month.endsWith('-12-01') && period && closedAtYearEnd(db, period)) setClosingPatrimony(db, year, summary.total.amountMinor);
    }
    if (after.length > 0) insertAudit(db, { entity: 'monthly_snapshots', entityId: input.fromMonth, action: 'update', opId, before, after });
    return { months: snapshots.length, changed: after.length };
  });
}
