import { addDays, compareDates, localDate, toLocalDate, type ConversionRate } from '../../core';
import type { ManualRateRequest, RateDto, RatesDto, RateTypeName } from '../../shared/schemas/rates';
import type { Database } from '../db/connection';
import { latestRate, upsertRate, type StoredRate } from '../db/repositories/rates';
import { getSettings } from '../db/repositories/settings';
import { HttpError } from '../http/errors';
import type { FetchedRate } from '../rates/dolarapi';

export type RatesFetcher = () => Promise<FetchedRate[]>;

const STALE_AFTER_DAYS = 3;

const today = (db: Database, now: Date) => toLocalDate(now, getSettings(db).timezone);

function toDto(rate: StoredRate | undefined, db: Database, now: Date): RateDto | null {
  if (!rate) return null;
  const staleBefore = addDays(today(db, now), -STALE_AFTER_DAYS);
  return { buy: rate.buy, sell: rate.sell, date: rate.date, source: rate.source, stale: compareDates(localDate(rate.date), staleBefore) < 0 };
}

export function currentRates(db: Database, now: Date): RatesDto {
  return {
    displayRateType: getSettings(db).displayRateType,
    oficial: toDto(latestRate(db, 'oficial'), db, now),
    mep: toDto(latestRate(db, 'mep'), db, now),
  };
}

/**
 * Fetches today's rates and stores them, dated in the user's time zone. Without internet the
 * previous rates stay in place and the caller gets RATES_UNAVAILABLE (ADR 0017).
 */
export async function refreshRates(db: Database, fetchRates: RatesFetcher, now: Date): Promise<RatesDto> {
  let fetched: FetchedRate[];
  try {
    fetched = await fetchRates();
  } catch (error) {
    throw new HttpError(503, 'RATES_UNAVAILABLE', `Could not fetch exchange rates: ${(error as Error).message}`);
  }
  const { timezone } = getSettings(db);
  for (const rate of fetched) {
    upsertRate(db, { type: rate.type, buy: rate.buy, sell: rate.sell, date: toLocalDate(new Date(rate.updatedAt), timezone), source: 'api' });
  }
  return currentRates(db, now);
}

export function setManualRate(db: Database, input: ManualRateRequest, now: Date): RatesDto {
  upsertRate(db, { type: input.rateType, buy: input.buy, sell: input.sell ?? null, date: localDate(input.rateDate), source: 'manual' });
  return currentRates(db, now);
}

/** The rate used to convert dollars into pesos for the totals (the one in force on `asOf`, if given). */
export function displayConversion(db: Database, now: Date, asOf?: string): { type: RateTypeName; rate: RateDto; conversion: ConversionRate } | null {
  const type = getSettings(db).displayRateType;
  const rate = toDto(latestRate(db, type, asOf), db, now);
  return rate ? { type, rate, conversion: { from: 'USD', to: 'ARS', rate: rate.buy } } : null;
}
