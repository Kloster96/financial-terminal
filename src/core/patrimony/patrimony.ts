import { DomainError } from '../errors';
import { computeBalances } from '../ledger/ledger';
import { D, type Decimal } from '../money/decimal';
import { isAssetKind, type Account, type Transaction } from '../ledger/types';
import { add, money, minorUnitsOf, sum, toDecimalMinor, zero, type CurrencyCode, type Money } from '../money/money';
import { roundToBigInt } from '../money/rounding';

export interface PatrimonySummary {
  readonly currency: CurrencyCode;
  readonly available: Money;
  readonly investments: Money;
  readonly pendingInterest: Money;
  readonly pendingLoans: Money;
  readonly total: Money;
  /** Currencies held but left out of the totals because there is no rate for them (ADR 0017). */
  readonly excludedCurrencies: readonly CurrencyCode[];
}

/** 1 `from` = `rate` `to`, as a decimal string (e.g. 1 USD = "1575.50" ARS). */
export interface ConversionRate {
  readonly from: CurrencyCode;
  readonly to: CurrencyCode;
  readonly rate: string;
}

type Bucket = 'available' | 'investments' | 'pendingInterest' | 'pendingLoans';

function bucketOf(account: Account): Bucket {
  if (account.kind === 'cash') return 'available';
  if (account.kind === 'investment') return 'investments';
  if (account.systemRole === 'pending_interest') return 'pendingInterest';
  if (account.systemRole === 'pending_loan_return') return 'pendingLoans';
  throw new DomainError('INVALID_ACCOUNT_KIND', `Receivable ${account.id} has no pending role`);
}

/** Exchange rates are positive decimals with no upper bound (unlike a TNA). */
function parseExchangeRate(rate: string): Decimal {
  if (!/^\d+(\.\d+)?$/.test(rate) || new D(rate).lte(0)) {
    throw new DomainError('INVALID_RATE', `Invalid exchange rate "${rate}"`);
  }
  return new D(rate);
}

/** Converts once per bucket and currency, rounding half up to the base currency's minor unit. */
function convert(amount: Money, rate: string, base: CurrencyCode): Money {
  const scale = 10 ** (minorUnitsOf(base) - minorUnitsOf(amount.currency));
  return money(roundToBigInt(toDecimalMinor(amount).mul(parseExchangeRate(rate)).mul(scale), 'half_up'), base);
}

/**
 * Each asset lives in exactly one account, so each is counted exactly once. Amounts keep their
 * own currency; other currencies are converted to `baseCurrency` with the given rates, or left
 * out (and reported) when no rate exists. Nominal accounts are never part of the patrimony.
 */
export function computePatrimony(
  accounts: readonly Account[],
  balances: ReadonlyMap<string, Money>,
  baseCurrency: CurrencyCode,
  rates: readonly ConversionRate[] = [],
): PatrimonySummary {
  const ids = new Set(accounts.map((account) => account.id));
  if (ids.size !== accounts.length) {
    throw new DomainError('DUPLICATE_ACCOUNT', 'The account list contains repeated ids');
  }

  const raw = new Map<string, Money>(); // `${bucket}:${currency}` → sum in that currency
  for (const account of accounts) {
    const balance = balances.get(account.id) ?? zero(account.currency);
    if (!isAssetKind(account.kind) || balance.amountMinor === 0n) continue;
    const key = `${bucketOf(account)}:${account.currency}`;
    const current = raw.get(key);
    raw.set(key, current ? add(current, balance) : balance);
  }

  const totals: Record<Bucket, Money> = {
    available: zero(baseCurrency),
    investments: zero(baseCurrency),
    pendingInterest: zero(baseCurrency),
    pendingLoans: zero(baseCurrency),
  };
  const excluded = new Set<CurrencyCode>();
  for (const [key, amount] of raw) {
    const bucket = key.split(':')[0] as Bucket;
    if (amount.currency === baseCurrency) {
      totals[bucket] = add(totals[bucket], amount);
      continue;
    }
    const rate = rates.find((r) => r.from === amount.currency && r.to === baseCurrency);
    if (rate) totals[bucket] = add(totals[bucket], convert(amount, rate.rate, baseCurrency));
    else excluded.add(amount.currency);
  }

  return {
    currency: baseCurrency,
    ...totals,
    total: sum(Object.values(totals), baseCurrency),
    excludedCurrencies: [...excluded].sort(),
  };
}

export function patrimonyFromLedger(
  accounts: readonly Account[],
  transactions: readonly Transaction[],
  baseCurrency: CurrencyCode,
  rates: readonly ConversionRate[] = [],
): PatrimonySummary {
  return computePatrimony(accounts, computeBalances(accounts, transactions), baseCurrency, rates);
}

/** Converts an amount with a rate for its own currency pair (e.g. to show the patrimony in dollars). */
export function convertMoney(amount: Money, conversion: ConversionRate): Money {
  if (conversion.from !== amount.currency) {
    throw new DomainError('CURRENCY_MISMATCH', `A ${conversion.from}→${conversion.to} rate cannot convert ${amount.currency}`);
  }
  return convert(amount, conversion.rate, conversion.to);
}

/** 1 / rate with 30 decimals: precise to the cent for any realistic amount once rounded. */
export const invertRate = (rate: string): string => new D(1).div(parseExchangeRate(rate)).toFixed(30);
