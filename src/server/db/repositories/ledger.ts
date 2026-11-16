import { localDate, money, type Money, type Transaction, type TransactionType } from '../../../core';
import type { Database } from '../connection';
import { assertInTransaction } from '../transaction';
import { toCurrency } from './accounts';

export class LedgerIntegrityError extends Error {
  override readonly name = 'LedgerIntegrityError';
}

/**
 * Persists a core transaction. Must run inside `inTransaction`: the per-currency balance is
 * re-checked in SQL before COMMIT, because SQLite has no deferred constraint triggers.
 */
export function insertTransaction(db: Database, tx: Transaction, options: { categoryId?: string } = {}): void {
  assertInTransaction(db);
  db.prepare('INSERT INTO transactions (id, type, booked_on, description, category_id, reverses_id) VALUES (?, ?, ?, ?, ?, ?)').run(
    tx.id,
    tx.type,
    tx.bookedOn,
    tx.description,
    options.categoryId ?? null,
    tx.reversesId ?? null,
  );
  const insertLine = db.prepare(
    'INSERT INTO transaction_lines (transaction_id, account_id, currency, amount_minor) VALUES (?, ?, ?, ?)',
  );
  for (const line of tx.lines) {
    insertLine.run(tx.id, line.accountId, line.amount.currency, line.amount.amountMinor);
  }
  const unbalanced = db
    .prepare('SELECT currency FROM transaction_lines WHERE transaction_id = ? GROUP BY currency HAVING SUM(amount_minor) <> 0')
    .all(tx.id);
  if (unbalanced.length > 0) {
    throw new LedgerIntegrityError(`Transaction ${tx.id} is not balanced`);
  }
}

/** Exact per-account balances, summed as 64-bit integers by SQLite; `asOf` keeps only movements booked up to that day. */
export function accountBalances(db: Database, asOf?: string): Map<string, Money> {
  const rows = (
    asOf === undefined
      ? db.prepare('SELECT account_id, currency, SUM(amount_minor) AS balance FROM transaction_lines GROUP BY account_id, currency').all()
      : db
          .prepare(
            `SELECT l.account_id, l.currency, SUM(l.amount_minor) AS balance
             FROM transaction_lines l JOIN transactions t ON t.id = l.transaction_id
             WHERE t.booked_on <= ? GROUP BY l.account_id, l.currency`,
          )
          .all(asOf)
  ) as unknown as { account_id: string; currency: string; balance: bigint }[];
  return new Map(rows.map((row) => [row.account_id, money(row.balance, toCurrency(row.currency))]));
}

interface LineRow {
  id: string;
  type: TransactionType;
  booked_on: string;
  description: string;
  reverses_id: string | null;
  account_id: string;
  currency: string;
  amount_minor: bigint;
}

const SELECT_WITH_LINES = `SELECT t.id, t.type, t.booked_on, t.description, t.reverses_id, l.account_id, l.currency, l.amount_minor
       FROM transactions t JOIN transaction_lines l ON l.transaction_id = t.id`;

export function listTransactions(db: Database): Transaction[] {
  return groupTransactions(db.prepare(`${SELECT_WITH_LINES} ORDER BY t.booked_on, t.created_at, t.id, l.id`).all() as unknown as LineRow[]);
}

export function getTransaction(db: Database, id: string): Transaction | undefined {
  return groupTransactions(db.prepare(`${SELECT_WITH_LINES} WHERE t.id = ? ORDER BY l.id`).all(id) as unknown as LineRow[])[0];
}

/** The reversal of `id`, if it was already reversed. */
export function findReversal(db: Database, id: string): Transaction | undefined {
  const row = db.prepare('SELECT id FROM transactions WHERE reverses_id = ?').get(id) as { id: string } | undefined;
  return row ? getTransaction(db, row.id) : undefined;
}

export const MOVEMENT_SORTS = ['date', 'description', 'category', 'account', 'amount'] as const;
export type MovementSort = (typeof MOVEMENT_SORTS)[number];

export interface MovementFilters {
  readonly accountId?: string;
  readonly type?: string;
  readonly from?: string;
  readonly to?: string;
  readonly text?: string;
  readonly sort?: MovementSort;
  readonly dir?: 'asc' | 'desc';
  readonly limit: number;
  readonly offset: number;
}

// Whitelisted ORDER BY clauses (never interpolate user input). Ties fall back to newest first.
const NEWEST = 't.booked_on DESC, t.created_at DESC, t.id DESC';
const ORDER_BY: Record<MovementSort, (dir: 'ASC' | 'DESC') => string> = {
  date: (dir) => `t.booked_on ${dir}, t.created_at ${dir}, t.id ${dir}`,
  description: (dir) => `t.description COLLATE NOCASE ${dir}, ${NEWEST}`,
  category: (dir) => `t.category IS NULL, t.category COLLATE NOCASE ${dir}, ${NEWEST}`,
  account: (dir) => `account_label COLLATE NOCASE ${dir}, ${NEWEST}`,
  amount: (dir) => `shown_amount ${dir}, ${NEWEST}`,
};

const ASSET_LINES = `FROM transaction_lines l JOIN accounts a ON a.id = l.account_id
  WHERE l.transaction_id = t.id AND a.kind IN ('cash', 'investment', 'receivable')`;

export interface MovementRow {
  id: string;
  type: TransactionType;
  booked_on: string;
  description: string;
  category: string | null;
  reverses_id: string | null;
  reversed_by: string | null;
}

export interface MovementLineRow {
  transaction_id: string;
  amount_minor: bigint;
  currency: string;
  account_name: string;
  account_kind: string;
}

/** Newest first; returns up to limit + 1 rows so the caller can tell whether there are more. */
export function listMovementRows(db: Database, filters: MovementFilters): { rows: MovementRow[]; lines: MovementLineRow[] } {
  const rows = db
    .prepare(
      `SELECT * FROM (
         SELECT t.id, t.type, t.booked_on, t.description, t.created_at, c.name AS category, t.reverses_id,
                (SELECT r.id FROM transactions r WHERE r.reverses_id = t.id) AS reversed_by,
                -- The account shown in the table: the source of the money, else its destination.
                (SELECT a.name ${ASSET_LINES} ORDER BY l.amount_minor ASC LIMIT 1) AS account_label,
                -- The signed amount shown: negative when the patrimony shrinks.
                -- A currency exchange mixes currencies, so its lines are never summed: shown positive.
                CASE WHEN (SELECT COUNT(DISTINCT l.currency) ${ASSET_LINES}) = 1
                      AND (SELECT COALESCE(SUM(l.amount_minor), 0) ${ASSET_LINES}) < 0
                     THEN -(SELECT MAX(ABS(amount_minor)) FROM transaction_lines WHERE transaction_id = t.id)
                     ELSE (SELECT MAX(ABS(amount_minor)) FROM transaction_lines WHERE transaction_id = t.id) END AS shown_amount
         FROM transactions t LEFT JOIN categories c ON c.id = t.category_id
       WHERE ($accountId IS NULL OR EXISTS (SELECT 1 FROM transaction_lines l WHERE l.transaction_id = t.id AND l.account_id = $accountId))
         AND ($type IS NULL OR t.type = $type)
         AND ($from IS NULL OR t.booked_on >= $from)
         AND ($to IS NULL OR t.booked_on <= $to)
         AND ($text IS NULL OR t.description LIKE '%' || $text || '%')
       ) t
       ORDER BY ${ORDER_BY[filters.sort ?? 'date'](filters.dir === 'asc' ? 'ASC' : 'DESC')}
       LIMIT $limit OFFSET $offset`,
    )
    .all({
      $accountId: filters.accountId ?? null,
      $type: filters.type ?? null,
      $from: filters.from ?? null,
      $to: filters.to ?? null,
      $text: filters.text ?? null,
      $limit: filters.limit + 1,
      $offset: filters.offset,
    }) as unknown as MovementRow[];
  if (rows.length === 0) return { rows, lines: [] };
  const ids = rows.map((row) => row.id);
  const lines = db
    .prepare(
      `SELECT l.transaction_id, l.amount_minor, l.currency, a.name AS account_name, a.kind AS account_kind
       FROM transaction_lines l JOIN accounts a ON a.id = l.account_id
       WHERE l.transaction_id IN (${ids.map(() => '?').join(', ')}) ORDER BY l.id`,
    )
    .all(...ids) as unknown as MovementLineRow[];
  return { rows, lines };
}

function groupTransactions(rows: LineRow[]): Transaction[] {
  const byId = new Map<string, Transaction & { lines: Transaction['lines'][number][] }>();
  for (const row of rows) {
    let tx = byId.get(row.id);
    if (!tx) {
      tx = {
        id: row.id,
        type: row.type,
        bookedOn: localDate(row.booked_on),
        description: row.description,
        lines: [],
        ...(row.reverses_id !== null ? { reversesId: row.reverses_id } : {}),
      };
      byId.set(row.id, tx);
    }
    tx.lines.push({ accountId: row.account_id, amount: money(row.amount_minor, toCurrency(row.currency)) });
  }
  return [...byId.values()];
}

export interface FlowRow {
  kind: 'income' | 'expense';
  currency: string;
  /** Sum of the nominal-account lines: income is negative (credits), expenses positive. */
  totalMinor: bigint;
}

/**
 * Income and expense lines booked in [from, to]. Opening balances and currency exchanges use
 * equity accounts, so they never count; reversals net out. With `accountId`, only transactions
 * that touch that account.
 */
export function periodFlows(db: Database, from: string, to: string, accountId?: string): FlowRow[] {
  const touches = accountId ? 'AND EXISTS (SELECT 1 FROM transaction_lines a WHERE a.transaction_id = t.id AND a.account_id = ?)' : '';
  const rows = db
    .prepare(
      `SELECT acc.kind AS kind, l.currency AS currency, SUM(l.amount_minor) AS total
       FROM transaction_lines l
       JOIN transactions t ON t.id = l.transaction_id
       JOIN accounts acc ON acc.id = l.account_id
       WHERE acc.kind IN ('income', 'expense') AND t.booked_on BETWEEN ? AND ? ${touches}
       GROUP BY acc.kind, l.currency`,
    )
    .all(...(accountId ? [from, to, accountId] : [from, to])) as { kind: FlowRow['kind']; currency: string; total: bigint }[];
  return rows.map((row) => ({ kind: row.kind, currency: row.currency, totalMinor: row.total }));
}
