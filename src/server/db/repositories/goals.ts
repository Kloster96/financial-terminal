import { localDate, money, type GoalDefinition, type GoalPeriod } from '../../../core';
import type { Database } from '../connection';
import { toCurrency } from './accounts';

/** Open-ended one-off goals store this end date; it never passes, so the period never closes. */
export const OPEN_ENDED = '9999-12-31';

export interface GoalRecord extends GoalDefinition {
  readonly name: string;
  readonly sortOrder: number;
  readonly colorKey: string | null;
  readonly icon: string | null;
}

interface GoalRow {
  id: string;
  module: GoalDefinition['module'];
  recurrence: GoalDefinition['recurrence'];
  name: string;
  target_minor: bigint;
  currency: string;
  starts_on: string | null;
  ends_on: string | null;
  sort_order: bigint;
  color_key: string | null;
  icon: string | null;
  archived_at: string | null;
}

const toGoal = (row: GoalRow): GoalRecord => ({
  id: row.id,
  module: row.module,
  recurrence: row.recurrence,
  name: row.name,
  target: money(row.target_minor, toCurrency(row.currency)),
  isArchived: row.archived_at !== null,
  sortOrder: Number(row.sort_order),
  colorKey: row.color_key,
  icon: row.icon,
  ...(row.starts_on !== null ? { startsOn: localDate(row.starts_on) } : {}),
  ...(row.ends_on !== null ? { endsOn: localDate(row.ends_on) } : {}),
});

const SELECT_GOAL =
  'SELECT id, module, recurrence, name, target_minor, currency, starts_on, ends_on, sort_order, color_key, icon, archived_at FROM financial_goals';

export function listGoals(db: Database, includeArchived: boolean): GoalRecord[] {
  const where = includeArchived ? '' : 'WHERE archived_at IS NULL';
  return (db.prepare(`${SELECT_GOAL} ${where} ORDER BY module = 'secondary', sort_order, created_at, id`).all() as unknown as GoalRow[]).map(toGoal);
}

export function getGoal(db: Database, id: string): GoalRecord | undefined {
  const row = db.prepare(`${SELECT_GOAL} WHERE id = ?`).get(id) as GoalRow | undefined;
  return row ? toGoal(row) : undefined;
}

export function insertGoal(
  db: Database,
  goal: Omit<GoalRecord, 'isArchived' | 'sortOrder'>,
): void {
  const next = db.prepare('SELECT COALESCE(MAX(sort_order), -1) + 1 AS n FROM financial_goals WHERE module = ?').get(goal.module) as { n: bigint };
  db.prepare(
    `INSERT INTO financial_goals (id, module, recurrence, name, target_minor, currency, starts_on, ends_on, sort_order, color_key, icon)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    goal.id,
    goal.module,
    goal.recurrence,
    goal.name,
    goal.target.amountMinor,
    goal.target.currency,
    goal.startsOn ?? null,
    goal.endsOn ?? null,
    next.n,
    goal.colorKey,
    goal.icon,
  );
}

/** undefined = leave unchanged; null = clear. */
export interface GoalChanges {
  name?: string | undefined;
  targetMinor?: bigint | undefined;
  startsOn?: string | null | undefined;
  endsOn?: string | null | undefined;
  colorKey?: string | null | undefined;
  icon?: string | null | undefined;
  archivedAt?: string | null | undefined;
  sortOrder?: number | undefined;
}

const COLUMNS: Record<keyof GoalChanges, string> = {
  name: 'name',
  targetMinor: 'target_minor',
  startsOn: 'starts_on',
  endsOn: 'ends_on',
  colorKey: 'color_key',
  icon: 'icon',
  archivedAt: 'archived_at',
  sortOrder: 'sort_order',
};

export function updateGoal(db: Database, id: string, changes: GoalChanges, now: Date): void {
  const entries = Object.entries(changes).filter(([, value]) => value !== undefined) as [keyof GoalChanges, string | number | bigint | null][];
  if (entries.length === 0) return;
  db.prepare(`UPDATE financial_goals SET ${entries.map(([key]) => `${COLUMNS[key]} = ?`).join(', ')}, updated_at = ? WHERE id = ?`).run(
    ...entries.map(([, value]) => value),
    now.toISOString(),
    id,
  );
}

// ---------- Periods ----------

interface PeriodRow {
  id: string;
  goal_id: string;
  period_start: string;
  period_end: string;
  target_minor: bigint;
  currency: string;
  status: GoalPeriod['status'];
}

const toPeriod = (row: PeriodRow): GoalPeriod => ({
  id: row.id,
  goalId: row.goal_id,
  periodStart: localDate(row.period_start),
  periodEnd: localDate(row.period_end),
  target: money(row.target_minor, toCurrency(row.currency)),
  status: row.status,
});

const SELECT_PERIOD = `SELECT p.id, p.goal_id, p.period_start, p.period_end, p.target_minor, g.currency, p.status
  FROM goal_periods p JOIN financial_goals g ON g.id = p.goal_id`;

export function listPeriods(db: Database, goalId?: string): GoalPeriod[] {
  const rows = goalId
    ? db.prepare(`${SELECT_PERIOD} WHERE p.goal_id = ? ORDER BY p.period_start DESC`).all(goalId)
    : db.prepare(`${SELECT_PERIOD} ORDER BY p.period_start DESC`).all();
  return (rows as unknown as PeriodRow[]).map(toPeriod);
}

export function getPeriod(db: Database, id: string): GoalPeriod | undefined {
  const row = db.prepare(`${SELECT_PERIOD} WHERE p.id = ?`).get(id) as PeriodRow | undefined;
  return row ? toPeriod(row) : undefined;
}

export function insertPeriod(db: Database, period: GoalPeriod, now: Date): void {
  db.prepare('INSERT INTO goal_periods (id, goal_id, period_start, period_end, target_minor, status, closed_at) VALUES (?, ?, ?, ?, ?, ?, ?)').run(
    period.id,
    period.goalId,
    period.periodStart,
    period.periodEnd,
    period.target.amountMinor,
    period.status,
    period.status === 'closed' ? now.toISOString() : null,
  );
}

export function updatePeriod(
  db: Database,
  id: string,
  changes: { start?: string; end?: string; targetMinor?: bigint; status?: GoalPeriod['status'] },
  now: Date,
): void {
  const current = getPeriod(db, id);
  if (!current) return;
  const status = changes.status ?? current.status;
  db.prepare('UPDATE goal_periods SET period_start = ?, period_end = ?, target_minor = ?, status = ?, closed_at = ? WHERE id = ?').run(
    changes.start ?? current.periodStart,
    changes.end ?? current.periodEnd,
    changes.targetMinor ?? current.target.amountMinor,
    status,
    status === 'closed' ? now.toISOString() : null,
    id,
  );
}

// ---------- Contributions ----------

export interface ContributionRecord {
  readonly id: string;
  readonly periodId: string;
  readonly amountMinor: bigint;
  readonly contributedOn: string;
  readonly note: string | null;
  readonly source: 'manual' | 'transaction' | 'reversal';
  readonly reversedBy: string | null;
}

const SELECT_CONTRIBUTION = `SELECT c.id, c.period_id, c.amount_minor, c.contributed_on, c.note, c.source,
  (SELECT r.id FROM goal_contributions r WHERE r.reverses_id = c.id) AS reversed_by FROM goal_contributions c`;

const toContribution = (row: Record<string, unknown>): ContributionRecord => ({
  id: row.id as string,
  periodId: row.period_id as string,
  amountMinor: row.amount_minor as bigint,
  contributedOn: row.contributed_on as string,
  note: row.note as string | null,
  source: row.source as ContributionRecord['source'],
  reversedBy: row.reversed_by as string | null,
});

export function listContributions(db: Database, periodId: string): ContributionRecord[] {
  return (db.prepare(`${SELECT_CONTRIBUTION} WHERE c.period_id = ? ORDER BY c.contributed_on DESC, c.created_at DESC`).all(periodId) as Record<string, unknown>[]).map(
    toContribution,
  );
}

export function getContribution(db: Database, id: string): ContributionRecord | undefined {
  const row = db.prepare(`${SELECT_CONTRIBUTION} WHERE c.id = ?`).get(id) as Record<string, unknown> | undefined;
  return row ? toContribution(row) : undefined;
}

export function insertContribution(
  db: Database,
  input: { id: string; periodId: string; amountMinor: bigint; contributedOn: string; note?: string; reversesId?: string },
): void {
  db.prepare('INSERT INTO goal_contributions (id, period_id, amount_minor, contributed_on, source, reverses_id, note) VALUES (?, ?, ?, ?, ?, ?, ?)').run(
    input.id,
    input.periodId,
    input.amountMinor,
    input.contributedOn,
    input.reversesId ? 'reversal' : 'manual',
    input.reversesId ?? null,
    input.note ?? null,
  );
}

/** Sum of a period's contributions as exact 64-bit integers. */
export function contributedMinor(db: Database, periodId: string): bigint {
  return (db.prepare('SELECT COALESCE(SUM(amount_minor), 0) AS total FROM goal_contributions WHERE period_id = ?').get(periodId) as { total: bigint }).total;
}

export function contributionDateRange(db: Database, periodId: string): { first: string | null; last: string | null } {
  return db.prepare('SELECT MIN(contributed_on) AS first, MAX(contributed_on) AS last FROM goal_contributions WHERE period_id = ?').get(periodId) as {
    first: string | null;
    last: string | null;
  };
}
