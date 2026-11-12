import type { CurrencyCode, Money } from '../money/money';
import type { LocalDate } from '../time/local-date';

/** cash, investment and receivable are assets: they make up the patrimony. The rest are counterparts. */
export type AccountKind = 'cash' | 'investment' | 'receivable' | 'income' | 'expense' | 'equity';

export type SystemRole =
  | 'pending_interest'
  | 'pending_loan_return'
  | 'interest_income'
  | 'general_income'
  | 'general_expense'
  | 'opening_balance'
  | 'fx_conversion'
  | 'revaluation';

export interface Account {
  readonly id: string;
  readonly kind: AccountKind;
  readonly currency: CurrencyCode;
  readonly systemRole?: SystemRole;
}

export type TransactionType =
  | 'income'
  | 'expense'
  | 'contribution'
  | 'transfer'
  | 'interest'
  | 'fd_constitution'
  | 'fd_maturity'
  | 'fd_renewal'
  | 'asset_buy'
  | 'asset_sell'
  | 'loan_out'
  | 'loan_return'
  | 'pending_recognition'
  | 'pending_credit'
  | 'revaluation'
  | 'fx_exchange'
  | 'opening_balance'
  | 'reversal';

/** Positive amounts increase the account (debit); negative amounts decrease it (credit). */
export interface TransactionLine {
  readonly accountId: string;
  readonly amount: Money;
}

export interface Transaction {
  /** Generated on the client: doubles as the idempotency key for the server RPC. */
  readonly id: string;
  readonly type: TransactionType;
  readonly bookedOn: LocalDate;
  readonly description: string;
  readonly lines: readonly TransactionLine[];
  readonly reversesId?: string;
}

export const isAssetKind = (kind: AccountKind): boolean =>
  kind === 'cash' || kind === 'investment' || kind === 'receivable';
