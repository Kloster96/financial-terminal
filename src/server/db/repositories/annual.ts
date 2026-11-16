import type { PatrimonySummary } from '../../../core';
import type { Database } from '../connection';

export interface AnnualPeriodRow {
  year: number;
  currency: string;
  initialCapitalMinor: bigint;
  targetGrowth: string;
  status: 'open' | 'closed';
  closingPatrimonyMinor: bigint | null;
  closedAt: string | null;
}

const toRow = (row: Record<string, unknown>): AnnualPeriodRow => ({
  year: Number(row.year),
  currency: row.currency as string,
  initialCapitalMinor: row.initial_capital_minor as bigint,
  targetGrowth: row.target_growth as string,
  status: row.status as AnnualPeriodRow['status'],
  closingPatrimonyMinor: row.closing_patrimony_minor as bigint | null,
  closedAt: row.closed_at as string | null,
});

const SELECT = 'SELECT year, currency, initial_capital_minor, target_growth, status, closing_patrimony_minor, closed_at FROM annual_periods';

export function listAnnualPeriods(db: Database): AnnualPeriodRow[] {
  return (db.prepare(`${SELECT} ORDER BY year DESC`).all() as Record<string, unknown>[]).map(toRow);
}

export function getAnnualPeriod(db: Database, year: number): AnnualPeriodRow | undefined {
  const row = db.prepare(`${SELECT} WHERE year = ?`).get(year) as Record<string, unknown> | undefined;
  return row ? toRow(row) : undefined;
}

export function insertAnnualPeriod(db: Database, input: { year: number; currency: string; initialCapitalMinor: bigint; targetGrowth: string }): void {
  db.prepare('INSERT INTO annual_periods (year, currency, initial_capital_minor, target_growth) VALUES (?, ?, ?, ?)').run(
    input.year,
    input.currency,
    input.initialCapitalMinor,
    input.targetGrowth,
  );
}

export function updateAnnualPeriod(db: Database, year: number, values: { initialCapitalMinor: bigint; targetGrowth: string }): void {
  db.prepare('UPDATE annual_periods SET initial_capital_minor = ?, target_growth = ? WHERE year = ?').run(values.initialCapitalMinor, values.targetGrowth, year);
}

export function closeAnnualPeriod(db: Database, year: number, closingPatrimonyMinor: bigint, now: Date): void {
  db.prepare("UPDATE annual_periods SET status = 'closed', closing_patrimony_minor = ?, closed_at = ? WHERE year = ?").run(
    closingPatrimonyMinor,
    now.toISOString(),
    year,
  );
}

// ---------- Monthly snapshots ----------

export interface SnapshotRow {
  month: string;
  patrimonyMinor: bigint;
}

export function listSnapshots(db: Database, from: string, to: string): SnapshotRow[] {
  return (db.prepare('SELECT month, patrimony_minor FROM monthly_snapshots WHERE month BETWEEN ? AND ? ORDER BY month').all(from, to) as Record<string, unknown>[]).map(
    (row) => ({ month: row.month as string, patrimonyMinor: row.patrimony_minor as bigint }),
  );
}

export interface StoredRateUsed {
  type: string;
  date: string;
  from: string;
  to: string;
  rate: string;
}

export interface SnapshotWithRates extends SnapshotRow {
  availableMinor: bigint;
  investmentsMinor: bigint;
  pendingInterestMinor: bigint;
  pendingLoansMinor: bigint;
  ratesUsed: StoredRateUsed[];
}

/** Every snapshot from `from` (inclusive) to `before` (exclusive), oldest first, with its composition and rates. */
export function listSnapshotsWithRates(db: Database, from: string, before: string): SnapshotWithRates[] {
  return (
    db
      .prepare(
        `SELECT month, patrimony_minor, available_minor, investments_minor, pending_interest_minor, pending_loans_minor, fx_rates_used
         FROM monthly_snapshots WHERE month >= ? AND month < ? ORDER BY month`,
      )
      .all(from, before) as Record<string, unknown>[]
  ).map((row) => ({
    month: row.month as string,
    patrimonyMinor: row.patrimony_minor as bigint,
    availableMinor: row.available_minor as bigint,
    investmentsMinor: row.investments_minor as bigint,
    pendingInterestMinor: row.pending_interest_minor as bigint,
    pendingLoansMinor: row.pending_loans_minor as bigint,
    ratesUsed: JSON.parse(row.fx_rates_used as string) as StoredRateUsed[],
  }));
}

/** Snapshots are derived data: a recalculation from the ledger replaces them (and is audited). */
export function updateSnapshot(db: Database, month: string, summary: PatrimonySummary, ratesUsed: readonly unknown[], now: Date): void {
  db.prepare(
    `UPDATE monthly_snapshots SET patrimony_minor = ?, available_minor = ?, investments_minor = ?, pending_interest_minor = ?, pending_loans_minor = ?,
       fx_rates_used = ?, closed_at = ? WHERE month = ?`,
  ).run(
    summary.total.amountMinor,
    summary.available.amountMinor,
    summary.investments.amountMinor,
    summary.pendingInterest.amountMinor,
    summary.pendingLoans.amountMinor,
    JSON.stringify(ratesUsed),
    now.toISOString(),
    month,
  );
}

/** Corrects a closing without changing when the year was closed. */
export function setClosingPatrimony(db: Database, year: number, closingPatrimonyMinor: bigint): void {
  db.prepare('UPDATE annual_periods SET closing_patrimony_minor = ? WHERE year = ?').run(closingPatrimonyMinor, year);
}

export function hasSnapshot(db: Database, month: string): boolean {
  return db.prepare('SELECT 1 FROM monthly_snapshots WHERE month = ?').get(month) !== undefined;
}

/** A month's closing picture, with the rate used to value dollars (empty if none was needed or available). */
export function insertSnapshot(db: Database, month: string, summary: PatrimonySummary, ratesUsed: readonly unknown[], now: Date): void {
  db.prepare(
    `INSERT INTO monthly_snapshots (month, currency, patrimony_minor, available_minor, investments_minor, pending_interest_minor, pending_loans_minor, fx_rates_used, closed_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    month,
    summary.currency,
    summary.total.amountMinor,
    summary.available.amountMinor,
    summary.investments.amountMinor,
    summary.pendingInterest.amountMinor,
    summary.pendingLoans.amountMinor,
    JSON.stringify(ratesUsed),
    now.toISOString(),
  );
}
