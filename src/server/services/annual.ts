import {
  assertPositive,
  computeAnnualGrowth,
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
  type Money,
} from '../../core';
import type { AnnualListingDto, AnnualPeriodDto, CreateAnnualPeriodRequest, UpdateAnnualPeriodRequest } from '../../shared/schemas/annual';
import type { Database } from '../db/connection';
import { toCurrency } from '../db/repositories/accounts';
import {
  closeAnnualPeriod,
  getAnnualPeriod,
  hasSnapshot,
  insertAnnualPeriod,
  insertSnapshot,
  listAnnualPeriods,
  listSnapshots,
  updateAnnualPeriod,
  type AnnualPeriodRow,
} from '../db/repositories/annual';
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
  return { periods: rows.map((period) => toDto(db, period, livePatrimony)), suggestion };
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

export function updateAnnual(db: Database, year: number, input: UpdateAnnualPeriodRequest): void {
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

/** Closing by hand takes the patrimony of today (or of December 31st for a past year). */
export function closeAnnual(db: Database, year: number, now: Date): void {
  inTransaction(db, () => {
    requireOpen(db, year);
    const current = today(db, now);
    const asOf = yearEnd(year) < current ? yearEnd(year) : current;
    closeAnnualPeriod(db, year, patrimonyAt(db, now, asOf).summary.total.amountMinor, now);
  });
}
