import { beforeEach, describe, expect, it } from 'vitest';
import { openDatabase, type Database } from './connection';
import { migrate } from './migrate';
import { migrations } from './migrations';

let db: Database;
beforeEach(() => {
  db = openDatabase(':memory:');
  migrate(db, migrations);
});

const run = (sql: string, ...params: (string | number | bigint | null)[]) => db.prepare(sql).run(...params);

function insertCash(id: string, currency = 'ARS') {
  run("INSERT INTO accounts (id, kind, name, currency) VALUES (?, 'cash', ?, ?)", id, id, currency);
}

function insertTransaction(id: string, type = 'transfer', reversesId: string | null = null) {
  run('INSERT INTO transactions (id, type, booked_on, reverses_id) VALUES (?, ?, ?, ?)', id, type, '2026-11-12', reversesId);
}

function insertLine(transactionId: string, accountId: string, amount: bigint, currency = 'ARS') {
  run(
    'INSERT INTO transaction_lines (transaction_id, account_id, currency, amount_minor) VALUES (?, ?, ?, ?)',
    transactionId,
    accountId,
    currency,
    amount,
  );
}

describe('initial schema', () => {
  it('creates the 21 tables of the model, all STRICT', () => {
    const rows = db.prepare("SELECT name, strict FROM pragma_table_list WHERE schema = 'main' AND name NOT LIKE 'sqlite_%' ORDER BY name").all() as {
      name: string;
      strict: bigint;
    }[];
    expect(rows.map((r) => r.name)).toEqual([
      'accounts',
      'annual_periods',
      'app_settings',
      'app_user',
      'asset_categories',
      'audit_log',
      'backup_runs',
      'categories',
      'currencies',
      'exchange_rates',
      'financial_goals',
      'fixed_deposits',
      'goal_contributions',
      'goal_periods',
      'investments',
      'monthly_snapshots',
      'operations',
      'pending_receivables',
      'sessions',
      'transaction_lines',
      'transactions',
    ]);
    expect(rows.every((r) => r.strict === 1n)).toBe(true);
  });

  it('seeds catalogs, settings and the ARS system accounts', () => {
    expect(db.prepare('SELECT code FROM currencies ORDER BY code').all()).toEqual([{ code: 'ARS' }, { code: 'EUR' }, { code: 'USD' }]);
    expect(db.prepare('SELECT code FROM asset_categories').all()).toEqual([{ code: 'fixed_deposit' }]);
    expect(db.prepare('SELECT timezone, base_currency, goal_bar_color_mode, lan_enabled FROM app_settings').get()).toEqual({
      timezone: 'America/Argentina/Buenos_Aires',
      base_currency: 'ARS',
      goal_bar_color_mode: 'status',
      lan_enabled: 0n,
    });
    const roles = (db.prepare("SELECT system_role FROM accounts WHERE currency = 'ARS' ORDER BY system_role").all() as { system_role: string }[]).map(
      (r) => r.system_role,
    );
    expect(roles).toEqual(['fx_conversion', 'general_expense', 'general_income', 'interest_income', 'opening_balance', 'pending_interest', 'pending_loan_return']);
    expect(db.prepare("SELECT COUNT(*) AS n FROM accounts WHERE currency = 'USD'").get()).toEqual({ n: 7n });
  });

  it('keeps settings and user as single-row tables', () => {
    expect(() => run('INSERT INTO app_settings (id) VALUES (2)')).toThrow(/CHECK/);
    run("INSERT INTO app_user (id, password_hash, credential_kind) VALUES (1, 'h', 'pin')");
    expect(() => run("INSERT INTO app_user (id, password_hash, credential_kind) VALUES (2, 'h', 'pin')")).toThrow(/CHECK/);
  });

  it('prepares goals for colors, icons, ordering and archiving', () => {
    const columns = (db.prepare("SELECT name FROM pragma_table_info('financial_goals')").all() as { name: string }[]).map((c) => c.name);
    expect(columns).toEqual(expect.arrayContaining(['color_key', 'icon', 'sort_order', 'archived_at']));
  });
});

describe('ledger invariants', () => {
  beforeEach(() => {
    insertCash('a');
    insertCash('b');
    insertCash('usd', 'USD');
    insertTransaction('t1');
  });

  it('rejects a line whose currency differs from its account', () => {
    expect(() => insertLine('t1', 'usd', 100n, 'ARS')).toThrow(/currency/);
  });

  it('rejects the same account twice in one transaction', () => {
    insertLine('t1', 'a', -100n);
    expect(() => insertLine('t1', 'a', 100n)).toThrow(/UNIQUE/);
  });

  it('rejects zero-amount lines', () => {
    expect(() => insertLine('t1', 'a', 0n)).toThrow(/CHECK/);
  });

  it('enforces foreign keys', () => {
    expect(() => insertLine('t1', 'ghost', 100n)).toThrow(/FOREIGN KEY/);
  });

  it('makes transactions and lines append-only', () => {
    insertLine('t1', 'a', -100n);
    insertLine('t1', 'b', 100n);
    expect(() => run("UPDATE transactions SET description = 'x'")).toThrow(/append-only/);
    expect(() => run('DELETE FROM transactions')).toThrow(/append-only/);
    expect(() => run('UPDATE transaction_lines SET amount_minor = 1')).toThrow(/append-only/);
    expect(() => run('DELETE FROM transaction_lines')).toThrow(/append-only/);
  });

  it('requires reverses_id exactly on reversals', () => {
    expect(() => insertTransaction('t2', 'reversal')).toThrow(/CHECK/);
    expect(() => insertTransaction('t3', 'income', 't1')).toThrow(/CHECK/);
    insertTransaction('t4', 'reversal', 't1');
    expect(() => insertTransaction('t5', 'reversal', 't1')).toThrow(/UNIQUE/);
  });

  it('rejects impossible dates', () => {
    expect(() => run("INSERT INTO transactions (id, type, booked_on) VALUES ('t6', 'transfer', '2026-02-30')")).toThrow(/CHECK/);
    expect(() => run("INSERT INTO transactions (id, type, booked_on) VALUES ('t7', 'transfer', '12/11/2026')")).toThrow(/CHECK/);
  });

  it('keeps amounts exact beyond 2^53', () => {
    insertLine('t1', 'a', -9007199254740993n);
    insertLine('t1', 'b', 9007199254740993n);
    expect(db.prepare("SELECT amount_minor FROM transaction_lines WHERE account_id = 'b'").get()).toEqual({ amount_minor: 9007199254740993n });
  });
});

describe('domain constraints', () => {
  beforeEach(() => {
    insertCash('a');
    insertTransaction('t1', 'fd_constitution');
    run("INSERT INTO accounts (id, kind, name, currency) VALUES ('inv', 'investment', 'FD', 'ARS')");
    run("INSERT INTO investments (id, account_id, asset_category, name, opened_on) VALUES ('fd1', 'inv', 'fixed_deposit', 'FD', '2026-11-11')");
  });

  it('stores rates as exact text and derives the maturity date', () => {
    run(
      `INSERT INTO fixed_deposits (investment_id, institution, principal_minor, currency, tna, term_days, constituted_on, estimated_interest_minor, constitution_tx_id)
       VALUES ('fd1', 'Bank', 1000000000, 'ARS', '0.35', 30, '2026-11-11', 28767123, 't1')`,
    );
    expect(db.prepare('SELECT tna, matures_on FROM fixed_deposits').get()).toEqual({ tna: '0.35', matures_on: '2026-12-11' });
  });

  it('rejects a non-numeric rate', () => {
    expect(() =>
      run(
        `INSERT INTO fixed_deposits (investment_id, institution, principal_minor, currency, tna, term_days, constituted_on, estimated_interest_minor, constitution_tx_id)
         VALUES ('fd1', 'Bank', 1, 'ARS', '35%', 30, '2026-11-11', 0, 't1')`,
      ),
    ).toThrow(/CHECK/);
  });

  it('keeps pending receivables consistent with their status and final once settled', () => {
    run(
      "INSERT INTO pending_receivables (id, kind, concept, amount_minor, currency, recognized_tx_id) VALUES ('p1', 'loan_return', 'Loan', 100, 'ARS', 't1')",
    );
    expect(() => run("UPDATE pending_receivables SET status = 'credited' WHERE id = 'p1'")).toThrow(/CHECK/);
    insertTransaction('t2', 'pending_credit');
    run("UPDATE pending_receivables SET status = 'credited', credited_tx_id = 't2', credited_on = '2026-11-12', credited_to_account_id = 'a' WHERE id = 'p1'");
    expect(() => run("UPDATE pending_receivables SET status = 'pending', credited_tx_id = NULL, credited_on = NULL, credited_to_account_id = NULL WHERE id = 'p1'")).toThrow(
      /final/,
    );
  });

  it('opens one period per goal and month at most', () => {
    run("INSERT INTO financial_goals (id, module, recurrence, name, target_minor, currency) VALUES ('g1', 'secondary', 'monthly', 'Saving', 50000000, 'ARS')");
    const insertPeriod = (id: string) =>
      run("INSERT INTO goal_periods (id, goal_id, period_start, period_end, target_minor) VALUES (?, 'g1', '2026-11-01', '2026-11-30', 50000000)", id);
    insertPeriod('gp1');
    expect(() => insertPeriod('gp2')).toThrow(/UNIQUE/);
  });

  it('only allows monthly recurrence on secondary goals', () => {
    expect(() =>
      run("INSERT INTO financial_goals (id, module, recurrence, name, target_minor, currency) VALUES ('g2', 'patrimonial', 'monthly', 'X', 1, 'ARS')"),
    ).toThrow(/CHECK/);
  });

  it('requires monthly snapshot totals to add up', () => {
    expect(() =>
      run(
        `INSERT INTO monthly_snapshots (month, currency, patrimony_minor, available_minor, investments_minor, pending_interest_minor, pending_loans_minor)
         VALUES ('2026-10-01', 'ARS', 999, 100, 200, 300, 400)`,
      ),
    ).toThrow(/CHECK/);
  });

  it('makes goal contributions and the audit log append-only', () => {
    run("INSERT INTO financial_goals (id, module, name, target_minor, currency) VALUES ('g3', 'secondary', 'MP', 100, 'ARS')");
    run("INSERT INTO goal_periods (id, goal_id, period_start, period_end, target_minor) VALUES ('gp3', 'g3', '2026-11-01', '2026-12-31', 100)");
    run("INSERT INTO goal_contributions (id, period_id, amount_minor, contributed_on, source) VALUES ('c1', 'gp3', 10, '2026-11-12', 'manual')");
    expect(() => run('UPDATE goal_contributions SET amount_minor = 20')).toThrow(/append-only/);
    run("INSERT INTO audit_log (entity, entity_id, action) VALUES ('goal', 'g3', 'create')");
    expect(() => run('DELETE FROM audit_log')).toThrow(/append-only/);
  });
});
