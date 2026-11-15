import type { Migration } from '../migrate';

// Pesos and dollars with daily oficial and MEP rates (ADR 0017).
const USD_ACCOUNTS: ReadonlyArray<readonly [role: string, kind: string, name: string]> = [
  ['opening_balance', 'equity', 'Opening balance'],
  ['general_income', 'income', 'Income'],
  ['general_expense', 'expense', 'Expenses'],
  ['interest_income', 'income', 'Interest income'],
  ['pending_interest', 'receivable', 'Pending interest'],
  ['pending_loan_return', 'receivable', 'Pending loan returns'],
  ['fx_conversion', 'equity', 'Currency conversion'],
];

const decimal = (column: string) => `${column} <> '' AND ${column} NOT GLOB '*[^0-9.]*'`;

const sql = `
CREATE TABLE exchange_rates (
  id             INTEGER PRIMARY KEY,
  rate_type      TEXT NOT NULL CHECK (rate_type IN ('oficial', 'mep')),
  base_currency  TEXT NOT NULL DEFAULT 'USD' REFERENCES currencies (code),
  quote_currency TEXT NOT NULL DEFAULT 'ARS' REFERENCES currencies (code),
  buy            TEXT NOT NULL CHECK (${decimal('buy')}),
  sell           TEXT CHECK (sell IS NULL OR (${decimal('sell')})),
  rate_date      TEXT NOT NULL CHECK (date(rate_date) IS rate_date),
  source         TEXT NOT NULL CHECK (source IN ('api', 'manual')),
  fetched_at     TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  UNIQUE (rate_type, base_currency, quote_currency, rate_date, source)
) STRICT;
CREATE INDEX exchange_rates_latest_idx ON exchange_rates (rate_type, base_currency, quote_currency, rate_date DESC);

ALTER TABLE app_settings ADD COLUMN display_rate_type TEXT NOT NULL DEFAULT 'mep' CHECK (display_rate_type IN ('oficial', 'mep'));

INSERT INTO accounts (id, kind, system_role, name, currency) VALUES
${USD_ACCOUNTS.map(([role, kind, name]) => `  ('sys-USD-${role}', '${kind}', '${role}', '${name}', 'USD')`).join(',\n')},
  ('sys-ARS-fx_conversion', 'equity', 'fx_conversion', 'Currency conversion', 'ARS');
`;

export const exchangeRates: Migration = { version: 3, name: 'exchange-rates', sql };
