import { DomainError } from '../errors';
import { computeBalances } from '../ledger/ledger';
import { isAssetKind, type Account, type Transaction } from '../ledger/types';
import { add, isZero, sum, zero, type CurrencyCode, type Money } from '../money/money';

export interface PatrimonySummary {
  readonly currency: CurrencyCode;
  readonly available: Money;
  readonly investments: Money;
  readonly pendingInterest: Money;
  readonly pendingLoans: Money;
  readonly total: Money;
}

/**
 * Each asset lives in exactly one account, so each is counted exactly once.
 * Nominal accounts (income, expense, equity) are counterparts and never part of the patrimony.
 */
export function computePatrimony(
  accounts: readonly Account[],
  balances: ReadonlyMap<string, Money>,
  baseCurrency: CurrencyCode,
): PatrimonySummary {
  let available = zero(baseCurrency);
  let investments = zero(baseCurrency);
  let pendingInterest = zero(baseCurrency);
  let pendingLoans = zero(baseCurrency);

  const ids = new Set(accounts.map((account) => account.id));
  if (ids.size !== accounts.length) {
    throw new DomainError('DUPLICATE_ACCOUNT', 'The account list contains repeated ids');
  }

  for (const account of accounts) {
    const balance = balances.get(account.id) ?? zero(account.currency);
    if (!isAssetKind(account.kind) || isZero(balance)) continue;
    if (account.currency !== baseCurrency) {
      // v1 has no exchange rates: refusing is safer than adding apples to oranges.
      throw new DomainError(
        'MULTI_CURRENCY_NOT_SUPPORTED',
        `Account ${account.id} holds ${account.currency}; only ${baseCurrency} is supported`,
      );
    }
    if (account.kind === 'cash') {
      available = add(available, balance);
    } else if (account.kind === 'investment') {
      investments = add(investments, balance);
    } else if (account.systemRole === 'pending_interest') {
      pendingInterest = add(pendingInterest, balance);
    } else if (account.systemRole === 'pending_loan_return') {
      pendingLoans = add(pendingLoans, balance);
    } else {
      throw new DomainError('INVALID_ACCOUNT_KIND', `Receivable ${account.id} has no pending role`);
    }
  }

  return {
    currency: baseCurrency,
    available,
    investments,
    pendingInterest,
    pendingLoans,
    total: sum([available, investments, pendingInterest, pendingLoans], baseCurrency),
  };
}

export function patrimonyFromLedger(
  accounts: readonly Account[],
  transactions: readonly Transaction[],
  baseCurrency: CurrencyCode,
): PatrimonySummary {
  return computePatrimony(accounts, computeBalances(accounts, transactions), baseCurrency);
}
