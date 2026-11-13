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

export interface AccountRecord {
  readonly account: Account;
  readonly name: string;
  readonly institution: string | null;
  readonly archivedAt: string | null;
}

interface AccountRecordRow extends AccountRow {
  name: string;
  institution: string | null;
  archived_at: string | null;
}

const toRecord = (row: AccountRecordRow): AccountRecord => ({
  account: toAccount(row),
  name: row.name,
  institution: row.institution,
  archivedAt: row.archived_at,
});

const SELECT_RECORD = 'SELECT id, kind, currency, system_role, name, institution, archived_at FROM accounts';

export function getAccountRecord(db: Database, id: string): AccountRecord | undefined {
  const row = db.prepare(`${SELECT_RECORD} WHERE id = ?`).get(id) as AccountRecordRow | undefined;
  return row ? toRecord(row) : undefined;
}

/** The accounts the user manages (bank accounts, wallets, cash): kind 'cash'. */
export function listCashAccountRecords(db: Database): AccountRecord[] {
  return (db.prepare(`${SELECT_RECORD} WHERE kind = 'cash' ORDER BY archived_at IS NOT NULL, created_at, id`).all() as unknown as AccountRecordRow[]).map(
    toRecord,
  );
}

export function updateAccount(
  db: Database,
  id: string,
  changes: { name?: string; institution?: string | null; archivedAt?: string | null },
): void {
  const sets: string[] = [];
  const values: (string | null)[] = [];
  if (changes.name !== undefined) {
    sets.push('name = ?');
    values.push(changes.name);
  }
  if (changes.institution !== undefined) {
    sets.push('institution = ?');
    values.push(changes.institution);
  }
  if (changes.archivedAt !== undefined) {
    sets.push('archived_at = ?');
    values.push(changes.archivedAt);
  }
  if (sets.length > 0) db.prepare(`UPDATE accounts SET ${sets.join(', ')} WHERE id = ?`).run(...values, id);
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
