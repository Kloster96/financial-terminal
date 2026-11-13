import { localDate, money, type PendingReceivable } from '../../../core';
import type { PendingStatusFilter } from '../../../shared/schemas/pending';
import type { Database } from '../connection';
import { toCurrency } from './accounts';

interface PendingRow {
  id: string;
  kind: PendingReceivable['kind'];
  concept: string;
  amount_minor: bigint;
  currency: string;
  expected_on: string | null;
  origin: string | null;
  status: PendingReceivable['status'];
  recognized_tx_id: string;
  credited_tx_id: string | null;
  credited_on: string | null;
  credited_to_account_id: string | null;
  voided_tx_id: string | null;
}

function toPending(row: PendingRow): PendingReceivable {
  return Object.freeze({
    id: row.id,
    kind: row.kind,
    concept: row.concept,
    amount: money(row.amount_minor, toCurrency(row.currency)),
    status: row.status,
    recognizedTxId: row.recognized_tx_id,
    ...(row.expected_on !== null ? { expectedOn: localDate(row.expected_on) } : {}),
    ...(row.origin !== null ? { origin: row.origin } : {}),
    ...(row.credited_tx_id !== null ? { creditedTxId: row.credited_tx_id } : {}),
    ...(row.credited_on !== null ? { creditedOn: localDate(row.credited_on) } : {}),
    ...(row.credited_to_account_id !== null ? { creditedToAccountId: row.credited_to_account_id } : {}),
    ...(row.voided_tx_id !== null ? { voidedTxId: row.voided_tx_id } : {}),
  });
}

const SELECT = `SELECT id, kind, concept, amount_minor, currency, expected_on, origin, status, recognized_tx_id,
  credited_tx_id, credited_on, credited_to_account_id, voided_tx_id FROM pending_receivables`;

export function insertPending(db: Database, pending: PendingReceivable): void {
  db.prepare(
    `INSERT INTO pending_receivables (id, kind, concept, amount_minor, currency, expected_on, origin, recognized_tx_id)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    pending.id,
    pending.kind,
    pending.concept,
    pending.amount.amountMinor,
    pending.amount.currency,
    pending.expectedOn ?? null,
    pending.origin ?? null,
    pending.recognizedTxId,
  );
}

export function getPending(db: Database, id: string): PendingReceivable | undefined {
  const row = db.prepare(`${SELECT} WHERE id = ?`).get(id) as PendingRow | undefined;
  return row ? toPending(row) : undefined;
}

/** Open ones by expected date (soonest first); settled ones newest first. */
export function listPending(db: Database, status: PendingStatusFilter): PendingReceivable[] {
  const where = status === 'all' ? '' : 'WHERE status = ?';
  const order =
    status === 'pending'
      ? 'ORDER BY expected_on IS NULL, expected_on, created_at'
      : "ORDER BY status = 'pending' DESC, COALESCE(credited_on, created_at) DESC, created_at DESC";
  const rows = (status === 'all' ? db.prepare(`${SELECT} ${where} ${order}`).all() : db.prepare(`${SELECT} ${where} ${order}`).all(status)) as unknown as PendingRow[];
  return rows.map(toPending);
}

/** Writes a credited or cancelled state; the WHERE status = 'pending' guard makes it a one-way transition. */
export function settlePending(db: Database, pending: PendingReceivable): void {
  const result = db
    .prepare(
      `UPDATE pending_receivables
       SET status = ?, credited_tx_id = ?, credited_on = ?, credited_to_account_id = ?, voided_tx_id = ?
       WHERE id = ? AND status = 'pending'`,
    )
    .run(
      pending.status,
      pending.creditedTxId ?? null,
      pending.creditedOn ?? null,
      pending.creditedToAccountId ?? null,
      pending.voidedTxId ?? null,
      pending.id,
    );
  // With readBigInts the count comes back as bigint (1n), so normalize before comparing.
  if (Number(result.changes) !== 1) throw new Error(`Pending ${pending.id} was not open`);
}
