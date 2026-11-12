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
export function insertTransaction(db: Database, tx: Transaction): void {
  assertInTransaction(db);
  db.prepare('INSERT INTO transactions (id, type, booked_on, description, reverses_id) VALUES (?, ?, ?, ?, ?)').run(
    tx.id,
    tx.type,
    tx.bookedOn,
    tx.description,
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

export function listTransactions(db: Database): Transaction[] {
  const rows = db
    .prepare(
      `SELECT t.id, t.type, t.booked_on, t.description, t.reverses_id, l.account_id, l.currency, l.amount_minor
       FROM transactions t JOIN transaction_lines l ON l.transaction_id = t.id
       ORDER BY t.booked_on, t.created_at, t.id, l.id`,
    )
    .all() as unknown as LineRow[];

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
