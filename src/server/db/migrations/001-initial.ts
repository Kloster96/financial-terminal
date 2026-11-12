import type { Migration } from '../migrate';

const NOW = "(strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))";
const isDate = (column: string) => `date(${column}) IS ${column}`;
const isOptionalDate = (column: string) => `${column} IS NULL OR date(${column}) IS ${column}`;
const isDecimal = (column: string) => `${column} <> '' AND ${column} NOT GLOB '*[^0-9.]*'`;

const appendOnly = (table: string) => `
CREATE TRIGGER ${table}_no_update BEFORE UPDATE ON ${table}
BEGIN SELECT RAISE(ABORT, '${table} is append-only'); END;
CREATE TRIGGER ${table}_no_delete BEFORE DELETE ON ${table}
BEGIN SELECT RAISE(ABORT, '${table} is append-only'); END;`;

const SYSTEM_ACCOUNTS: ReadonlyArray<readonly [role: string, kind: string, name: string]> = [
  ['opening_balance', 'equity', 'Opening balance'],
  ['general_income', 'income', 'Income'],
  ['general_expense', 'expense', 'Expenses'],
  ['interest_income', 'income', 'Interest income'],
  ['pending_interest', 'receivable', 'Pending interest'],
  ['pending_loan_return', 'receivable', 'Pending loan returns'],
];

const sql = `
-- ---------- Catalogs ----------
CREATE TABLE currencies (
  code        TEXT PRIMARY KEY CHECK (code GLOB '[A-Z][A-Z][A-Z]'),
  minor_units INTEGER NOT NULL CHECK (minor_units BETWEEN 0 AND 4)
) STRICT;
INSERT INTO currencies (code, minor_units) VALUES ('ARS', 2), ('USD', 2), ('EUR', 2);

CREATE TABLE asset_categories (
  code TEXT PRIMARY KEY CHECK (code <> '' AND code NOT GLOB '*[^a-z_]*')
) STRICT;
INSERT INTO asset_categories (code) VALUES ('fixed_deposit');

-- ---------- System ----------
CREATE TABLE app_settings (
  id                   INTEGER PRIMARY KEY CHECK (id = 1),
  timezone             TEXT NOT NULL DEFAULT 'America/Argentina/Buenos_Aires',
  base_currency        TEXT NOT NULL DEFAULT 'ARS' REFERENCES currencies (code),
  display_currency     TEXT NOT NULL DEFAULT 'ARS' REFERENCES currencies (code),
  backup_dir           TEXT,
  backup_keep          INTEGER NOT NULL DEFAULT 30 CHECK (backup_keep BETWEEN 1 AND 365),
  lan_enabled          INTEGER NOT NULL DEFAULT 0 CHECK (lan_enabled IN (0, 1)),
  session_idle_minutes INTEGER NOT NULL DEFAULT 30 CHECK (session_idle_minutes BETWEEN 5 AND 1440),
  goal_bar_color_mode  TEXT NOT NULL DEFAULT 'status' CHECK (goal_bar_color_mode IN ('status', 'goal')),
  updated_at           TEXT NOT NULL DEFAULT ${NOW}
) STRICT;
INSERT INTO app_settings (id) VALUES (1);

CREATE TABLE app_user (
  id              INTEGER PRIMARY KEY CHECK (id = 1),
  password_hash   TEXT NOT NULL,
  credential_kind TEXT NOT NULL CHECK (credential_kind IN ('password', 'pin')),
  failed_attempts INTEGER NOT NULL DEFAULT 0 CHECK (failed_attempts >= 0),
  locked_until    TEXT,
  created_at      TEXT NOT NULL DEFAULT ${NOW},
  updated_at      TEXT NOT NULL DEFAULT ${NOW}
) STRICT;

CREATE TABLE sessions (
  token_hash   TEXT PRIMARY KEY CHECK (length(token_hash) = 64),
  created_at   TEXT NOT NULL DEFAULT ${NOW},
  last_seen_at TEXT NOT NULL DEFAULT ${NOW},
  expires_at   TEXT NOT NULL,
  user_agent   TEXT CHECK (length(user_agent) <= 512)
) STRICT;

-- Idempotency log: one row per client operation id.
CREATE TABLE operations (
  op_id        TEXT PRIMARY KEY CHECK (length(op_id) = 36),
  kind         TEXT NOT NULL,
  request_hash TEXT NOT NULL CHECK (length(request_hash) = 64),
  status       TEXT NOT NULL CHECK (status IN ('applied', 'rejected')),
  response     TEXT NOT NULL CHECK (json_valid(response)),
  created_at   TEXT NOT NULL DEFAULT ${NOW}
) STRICT;

CREATE TABLE audit_log (
  id        INTEGER PRIMARY KEY,
  entity    TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  action    TEXT NOT NULL CHECK (action IN ('create', 'update', 'archive', 'unarchive', 'void', 'operation')),
  op_id     TEXT,
  before    TEXT CHECK (before IS NULL OR json_valid(before)),
  after     TEXT CHECK (after IS NULL OR json_valid(after)),
  at        TEXT NOT NULL DEFAULT ${NOW}
) STRICT;
${appendOnly('audit_log')}

CREATE TABLE backup_runs (
  id          INTEGER PRIMARY KEY,
  started_at  TEXT NOT NULL DEFAULT ${NOW},
  finished_at TEXT,
  path        TEXT,
  size_bytes  INTEGER CHECK (size_bytes >= 0),
  status      TEXT NOT NULL CHECK (status IN ('running', 'succeeded', 'failed')),
  error       TEXT,
  CHECK ((status = 'running') = (finished_at IS NULL))
) STRICT;

-- ---------- Ledger ----------
CREATE TABLE accounts (
  id          TEXT PRIMARY KEY,
  kind        TEXT NOT NULL CHECK (kind IN ('cash', 'investment', 'receivable', 'income', 'expense', 'equity')),
  system_role TEXT CHECK (system_role IN (
                'pending_interest', 'pending_loan_return', 'interest_income', 'general_income',
                'general_expense', 'opening_balance', 'fx_conversion', 'revaluation')),
  name        TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 80),
  currency    TEXT NOT NULL REFERENCES currencies (code),
  institution TEXT CHECK (length(institution) <= 80),
  archived_at TEXT,
  created_at  TEXT NOT NULL DEFAULT ${NOW},
  UNIQUE (system_role, currency),
  CHECK (kind <> 'receivable' OR system_role IN ('pending_interest', 'pending_loan_return'))
) STRICT;
INSERT INTO accounts (id, kind, system_role, name, currency) VALUES
${SYSTEM_ACCOUNTS.map(([role, kind, name]) => `  ('sys-ARS-${role}', '${kind}', '${role}', '${name}', 'ARS')`).join(',\n')};

CREATE TABLE categories (
  id          TEXT PRIMARY KEY,
  name        TEXT NOT NULL UNIQUE CHECK (length(name) BETWEEN 1 AND 60),
  direction   TEXT NOT NULL CHECK (direction IN ('income', 'expense', 'neutral')),
  archived_at TEXT
) STRICT;

CREATE TABLE transactions (
  id          TEXT PRIMARY KEY,
  type        TEXT NOT NULL CHECK (type IN (
                'income', 'expense', 'contribution', 'transfer', 'interest',
                'fd_constitution', 'fd_maturity', 'fd_renewal', 'asset_buy', 'asset_sell',
                'loan_out', 'loan_return', 'pending_recognition', 'pending_credit',
                'revaluation', 'fx_exchange', 'opening_balance', 'reversal')),
  booked_on   TEXT NOT NULL CHECK (${isDate('booked_on')}),
  description TEXT NOT NULL DEFAULT '' CHECK (length(description) <= 280),
  category_id TEXT REFERENCES categories (id),
  reverses_id TEXT UNIQUE REFERENCES transactions (id),
  created_at  TEXT NOT NULL DEFAULT ${NOW},
  CHECK ((type = 'reversal') = (reverses_id IS NOT NULL))
) STRICT;
CREATE INDEX transactions_booked_on_idx ON transactions (booked_on DESC, created_at DESC);
${appendOnly('transactions')}

-- Balance per currency is verified by the ledger repository before COMMIT:
-- SQLite has no deferred triggers.
CREATE TABLE transaction_lines (
  id             INTEGER PRIMARY KEY,
  transaction_id TEXT NOT NULL REFERENCES transactions (id),
  account_id     TEXT NOT NULL REFERENCES accounts (id),
  currency       TEXT NOT NULL REFERENCES currencies (code),
  amount_minor   INTEGER NOT NULL CHECK (amount_minor <> 0),
  quantity_delta TEXT,
  UNIQUE (transaction_id, account_id)
) STRICT;
CREATE INDEX transaction_lines_account_idx ON transaction_lines (account_id);
${appendOnly('transaction_lines')}

CREATE TRIGGER transaction_lines_currency_matches_account BEFORE INSERT ON transaction_lines
WHEN EXISTS (SELECT 1 FROM accounts WHERE id = NEW.account_id AND currency <> NEW.currency)
BEGIN SELECT RAISE(ABORT, 'line currency does not match account currency'); END;

-- ---------- Investments ----------
CREATE TABLE investments (
  id             TEXT PRIMARY KEY,
  account_id     TEXT NOT NULL UNIQUE REFERENCES accounts (id),
  asset_category TEXT NOT NULL REFERENCES asset_categories (code),
  name           TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 80),
  status         TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'closed')),
  opened_on      TEXT NOT NULL CHECK (${isDate('opened_on')}),
  closed_on      TEXT CHECK (${isOptionalDate('closed_on')}),
  CHECK ((status = 'closed') = (closed_on IS NOT NULL)),
  CHECK (closed_on IS NULL OR closed_on >= opened_on)
) STRICT;

CREATE TABLE fixed_deposits (
  investment_id            TEXT PRIMARY KEY REFERENCES investments (id),
  institution              TEXT NOT NULL CHECK (length(institution) BETWEEN 1 AND 80),
  principal_minor          INTEGER NOT NULL CHECK (principal_minor > 0),
  currency                 TEXT NOT NULL REFERENCES currencies (code),
  tna                      TEXT NOT NULL CHECK (${isDecimal('tna')}),
  term_days                INTEGER NOT NULL CHECK (term_days BETWEEN 1 AND 3650),
  day_count_basis          INTEGER NOT NULL DEFAULT 365 CHECK (day_count_basis IN (360, 365)),
  rounding_mode            TEXT NOT NULL DEFAULT 'half_up' CHECK (rounding_mode IN ('half_up', 'half_even', 'truncate')),
  constituted_on           TEXT NOT NULL CHECK (${isDate('constituted_on')}),
  matures_on               TEXT NOT NULL GENERATED ALWAYS AS (date(constituted_on, '+' || term_days || ' days')) STORED,
  estimated_interest_minor INTEGER NOT NULL CHECK (estimated_interest_minor >= 0),
  status                   TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'matured', 'renewed', 'cancelled')),
  renewal_mode             TEXT NOT NULL DEFAULT 'manual' CHECK (renewal_mode IN ('manual', 'auto_principal', 'auto_principal_interest')),
  renewed_from_id          TEXT UNIQUE REFERENCES fixed_deposits (investment_id),
  constitution_tx_id       TEXT NOT NULL REFERENCES transactions (id),
  closing_tx_id            TEXT UNIQUE REFERENCES transactions (id),
  CHECK ((status = 'active') = (closing_tx_id IS NULL))
) STRICT;
CREATE INDEX fixed_deposits_maturity_idx ON fixed_deposits (matures_on) WHERE status = 'active';

-- ---------- Pending money ----------
CREATE TABLE pending_receivables (
  id                     TEXT PRIMARY KEY,
  kind                   TEXT NOT NULL CHECK (kind IN ('interest', 'loan_return')),
  concept                TEXT NOT NULL CHECK (length(concept) BETWEEN 1 AND 120),
  amount_minor           INTEGER NOT NULL CHECK (amount_minor > 0),
  currency               TEXT NOT NULL REFERENCES currencies (code),
  expected_on            TEXT CHECK (${isOptionalDate('expected_on')}),
  origin                 TEXT CHECK (length(origin) <= 120),
  source_investment_id   TEXT REFERENCES investments (id),
  status                 TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'credited', 'cancelled')),
  recognized_tx_id       TEXT NOT NULL REFERENCES transactions (id),
  credited_tx_id         TEXT UNIQUE REFERENCES transactions (id),
  credited_on            TEXT CHECK (${isOptionalDate('credited_on')}),
  credited_to_account_id TEXT REFERENCES accounts (id),
  voided_tx_id           TEXT UNIQUE REFERENCES transactions (id),
  created_at             TEXT NOT NULL DEFAULT ${NOW},
  CHECK ((status = 'credited') = (credited_tx_id IS NOT NULL AND credited_on IS NOT NULL AND credited_to_account_id IS NOT NULL)),
  CHECK ((status = 'cancelled') = (voided_tx_id IS NOT NULL))
) STRICT;
CREATE INDEX pending_receivables_open_idx ON pending_receivables (expected_on) WHERE status = 'pending';

CREATE TRIGGER pending_receivables_final_states BEFORE UPDATE ON pending_receivables
WHEN OLD.status <> 'pending'
BEGIN SELECT RAISE(ABORT, 'pending receivable is final once credited or cancelled'); END;

-- ---------- Goals ----------
-- color_key and icon store palette/icon keys validated by the app (ADR 0016), not hex or SVG.
CREATE TABLE financial_goals (
  id           TEXT PRIMARY KEY,
  module       TEXT NOT NULL CHECK (module IN ('patrimonial', 'secondary')),
  recurrence   TEXT NOT NULL DEFAULT 'none' CHECK (recurrence IN ('none', 'monthly')),
  name         TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 80),
  target_minor INTEGER NOT NULL CHECK (target_minor > 0),
  currency     TEXT NOT NULL REFERENCES currencies (code),
  starts_on    TEXT CHECK (${isOptionalDate('starts_on')}),
  ends_on      TEXT CHECK (${isOptionalDate('ends_on')}),
  sort_order   INTEGER NOT NULL DEFAULT 0,
  color_key    TEXT CHECK (color_key IS NULL OR length(color_key) BETWEEN 1 AND 32),
  icon         TEXT CHECK (icon IS NULL OR length(icon) BETWEEN 1 AND 48),
  archived_at  TEXT,
  created_at   TEXT NOT NULL DEFAULT ${NOW},
  updated_at   TEXT NOT NULL DEFAULT ${NOW},
  CHECK (ends_on IS NULL OR starts_on IS NULL OR ends_on >= starts_on),
  CHECK (module = 'secondary' OR recurrence = 'none')
) STRICT;
CREATE INDEX financial_goals_order_idx ON financial_goals (module, sort_order) WHERE archived_at IS NULL;

CREATE TABLE goal_periods (
  id           TEXT PRIMARY KEY,
  goal_id      TEXT NOT NULL REFERENCES financial_goals (id),
  period_start TEXT NOT NULL CHECK (${isDate('period_start')}),
  period_end   TEXT NOT NULL CHECK (${isDate('period_end')}),
  target_minor INTEGER NOT NULL CHECK (target_minor > 0),
  status       TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'closed')),
  closed_at    TEXT,
  UNIQUE (goal_id, period_start),
  CHECK (period_end >= period_start),
  CHECK ((status = 'closed') = (closed_at IS NOT NULL))
) STRICT;

CREATE TABLE goal_contributions (
  id             TEXT PRIMARY KEY,
  period_id      TEXT NOT NULL REFERENCES goal_periods (id),
  amount_minor   INTEGER NOT NULL CHECK (amount_minor <> 0),
  contributed_on TEXT NOT NULL CHECK (${isDate('contributed_on')}),
  source         TEXT NOT NULL CHECK (source IN ('manual', 'transaction', 'reversal')),
  transaction_id TEXT REFERENCES transactions (id),
  reverses_id    TEXT UNIQUE REFERENCES goal_contributions (id),
  note           TEXT CHECK (length(note) <= 200),
  created_at     TEXT NOT NULL DEFAULT ${NOW},
  CHECK ((source = 'reversal') = (reverses_id IS NOT NULL))
) STRICT;
CREATE INDEX goal_contributions_period_idx ON goal_contributions (period_id);
${appendOnly('goal_contributions')}

-- ---------- History ----------
CREATE TABLE monthly_snapshots (
  month                  TEXT PRIMARY KEY CHECK (${isDate('month')} AND substr(month, 9, 2) = '01'),
  currency               TEXT NOT NULL REFERENCES currencies (code),
  patrimony_minor        INTEGER NOT NULL,
  available_minor        INTEGER NOT NULL,
  investments_minor      INTEGER NOT NULL,
  pending_interest_minor INTEGER NOT NULL CHECK (pending_interest_minor >= 0),
  pending_loans_minor    INTEGER NOT NULL CHECK (pending_loans_minor >= 0),
  fx_rates_used          TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(fx_rates_used)),
  closed_at              TEXT NOT NULL DEFAULT ${NOW},
  CHECK (patrimony_minor = available_minor + investments_minor + pending_interest_minor + pending_loans_minor)
) STRICT;

CREATE TABLE annual_periods (
  year                    INTEGER PRIMARY KEY CHECK (year BETWEEN 2000 AND 2200),
  currency                TEXT NOT NULL REFERENCES currencies (code),
  initial_capital_minor   INTEGER NOT NULL CHECK (initial_capital_minor > 0),
  target_growth           TEXT NOT NULL DEFAULT '0.5' CHECK (target_growth <> '' AND target_growth NOT GLOB '*[^0-9.-]*'),
  status                  TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'closed')),
  closing_patrimony_minor INTEGER,
  closed_at               TEXT,
  CHECK ((status = 'closed') = (closed_at IS NOT NULL AND closing_patrimony_minor IS NOT NULL))
) STRICT;
`;

export const initial: Migration = { version: 1, name: 'initial', sql };
