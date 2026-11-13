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

/** Exact per-account balances, summed as 64-bit integers by SQLite. */
export function accountBalances(db: Database): Map<string, Money> {
  const rows = db
    .prepare('SELECT account_id, currency, SUM(amount_minor) AS balance FROM transaction_lines GROUP BY account_id, currency')
    .all() as unknown as { account_id: string; currency: string; balance: bigint }[];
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

export interface MovementFilters {
  readonly accountId?: string;
  readonly type?: string;
  readonly from?: string;
  readonly to?: string;
  readonly text?: string;
  readonly limit: number;
  readonly offset: number;
}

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
      `SELECT t.id, t.type, t.booked_on, t.description, c.name AS category, t.reverses_id,
              (SELECT r.id FROM transactions r WHERE r.reverses_id = t.id) AS reversed_by
       FROM transactions t LEFT JOIN categories c ON c.id = t.category_id
       WHERE ($accountId IS NULL OR EXISTS (SELECT 1 FROM transaction_lines l WHERE l.transaction_id = t.id AND l.account_id = $accountId))
         AND ($type IS NULL OR t.type = $type)
         AND ($from IS NULL OR t.booked_on >= $from)
         AND ($to IS NULL OR t.booked_on <= $to)
         AND ($text IS NULL OR t.description LIKE '%' || $text || '%')
       ORDER BY t.booked_on DESC, t.created_at DESC, t.id DESC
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
