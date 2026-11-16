import type { RateType } from '../../rates/dolarapi';
import type { Database } from '../connection';

export interface StoredRate {
  readonly type: RateType;
  readonly buy: string;
  readonly sell: string | null;
  readonly date: string;
  readonly source: 'api' | 'manual';
}

/** One row per type, day and source: a later fetch the same day updates it. */
export function upsertRate(db: Database, rate: StoredRate): void {
  db.prepare(
    `INSERT INTO exchange_rates (rate_type, buy, sell, rate_date, source) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT (rate_type, base_currency, quote_currency, rate_date, source)
     DO UPDATE SET buy = excluded.buy, sell = excluded.sell, fetched_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')`,
  ).run(rate.type, rate.buy, rate.sell, rate.date, rate.source);
}

/** Newest date first (up to `asOf`, if given); on the same day a manual rate wins over the API's. */
export function latestRate(db: Database, type: RateType, asOf = '9999-12-31'): StoredRate | undefined {
  const row = db
    .prepare(
      `SELECT rate_type, buy, sell, rate_date, source FROM exchange_rates
       WHERE rate_type = ? AND base_currency = 'USD' AND quote_currency = 'ARS' AND rate_date <= ?
       ORDER BY rate_date DESC, source = 'manual' DESC, fetched_at DESC LIMIT 1`,
    )
    .get(type, asOf) as { rate_type: RateType; buy: string; sell: string | null; rate_date: string; source: 'api' | 'manual' } | undefined;
  return row ? { type: row.rate_type, buy: row.buy, sell: row.sell, date: row.rate_date, source: row.source } : undefined;
}
