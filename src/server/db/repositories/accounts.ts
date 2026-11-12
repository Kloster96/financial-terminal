import { isCurrencyCode, type Account, type AccountKind, type CurrencyCode, type SystemRole } from '../../../core';
import type { Database } from '../connection';

interface AccountRow {
  id: string;
  kind: AccountKind;
  currency: string;
  system_role: SystemRole | null;
}

export function toCurrency(code: string): CurrencyCode {
  if (!isCurrencyCode(code)) {
    throw new Error(`Unsupported currency in database: ${code}`);
  }
  return code;
}

function toAccount(row: AccountRow): Account {
  return Object.freeze({
    id: row.id,
    kind: row.kind,
    currency: toCurrency(row.currency),
    ...(row.system_role !== null ? { systemRole: row.system_role } : {}),
  });
}

const SELECT = 'SELECT id, kind, currency, system_role FROM accounts';

export function listAccounts(db: Database): Account[] {
  return (db.prepare(`${SELECT} ORDER BY created_at, id`).all() as unknown as AccountRow[]).map(toAccount);
}

export function getSystemAccount(db: Database, role: SystemRole, currency: CurrencyCode): Account {
  const row = db.prepare(`${SELECT} WHERE system_role = ? AND currency = ?`).get(role, currency) as AccountRow | undefined;
  if (!row) {
    throw new Error(`Missing system account ${role} for ${currency}`);
  }
  return toAccount(row);
}

export function insertAccount(
  db: Database,
  input: { id: string; kind: AccountKind; name: string; currency: CurrencyCode; institution?: string },
): Account {
  db.prepare('INSERT INTO accounts (id, kind, name, currency, institution) VALUES (?, ?, ?, ?, ?)').run(
    input.id,
    input.kind,
    input.name,
    input.currency,
    input.institution ?? null,
  );
  return toAccount({ id: input.id, kind: input.kind, currency: input.currency, system_role: null });
}
