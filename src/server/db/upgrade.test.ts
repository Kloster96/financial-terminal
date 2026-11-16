import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { recordIncomeOrExpense, createAccount } from '../services/movements';
import { patrimony } from '../services/pending';
import { openDatabase } from './connection';
import { migrate, type Migration } from './migrate';
import { migrations } from './migrations';

// Data entered with this version must survive every future release: the app migrates the
// existing file in %APPDATA% at startup. Two made-up future migrations stand in for them.
const future: Migration[] = [
  {
    version: migrations.length + 1,
    name: 'future-add-column',
    sql: "ALTER TABLE accounts ADD COLUMN color TEXT NOT NULL DEFAULT 'none';",
  },
  {
    version: migrations.length + 2,
    name: 'future-new-table-with-backfill',
    sql: `CREATE TABLE account_notes (account_id TEXT PRIMARY KEY REFERENCES accounts (id), note TEXT NOT NULL) STRICT;
          INSERT INTO account_notes (account_id, note) SELECT id, 'migrated' FROM accounts WHERE kind = 'cash';`,
  },
];

let dir: string;
const now = new Date('2026-11-15T15:00:00Z');
const key = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'ft-upgrade-test-'));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe('upgrading an existing database', () => {
  it('keeps every movement and balance when newer migrations run on a file created by this version', () => {
    const file = join(dir, 'financial-terminal.db');
    const before = openDatabase(file);
    migrate(before, migrations);
    createAccount(before, key(1), { name: 'Galicia', currency: 'ARS', openingBalance: '1000000', openingDate: '2026-01-01' });
    recordIncomeOrExpense(before, key(2), 'expense', { accountId: key(1), amount: '1234.56', bookedOn: '2026-11-10' });
    const patrimonyBefore = patrimony(before, now);
    const movements = Number((before.prepare('SELECT COUNT(*) AS n FROM transactions').get() as { n: bigint }).n);
    before.close();

    const after = openDatabase(file);
    expect(migrate(after, [...migrations, ...future])).toEqual([migrations.length + 1, migrations.length + 2]);
    expect(patrimony(after, now)).toEqual(patrimonyBefore);
    expect(Number((after.prepare('SELECT COUNT(*) AS n FROM transactions').get() as { n: bigint }).n)).toBe(movements);
    expect(after.prepare('SELECT note FROM account_notes').get()).toEqual({ note: 'migrated' });
    expect(migrate(after, [...migrations, ...future])).toEqual([]); // the next start applies nothing
    after.close();
  });
});
