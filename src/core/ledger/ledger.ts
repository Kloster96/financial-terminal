import { DomainError } from '../errors';
import { add, money, negate, zero, type CurrencyCode, type Money } from '../money/money';
import type { LocalDate } from '../time/local-date';
import type { Account, Transaction, TransactionLine, TransactionType } from './types';

export interface TransactionDraft {
  readonly id: string;
  readonly type: TransactionType;
  readonly bookedOn: LocalDate;
  readonly description?: string;
  readonly lines: readonly TransactionLine[];
  readonly reversesId?: string;
}

/** Same invariants the database enforces: >= 2 lines, no zero lines, zero sum per currency. */
export function createTransaction(draft: TransactionDraft): Transaction {
  if ((draft.type === 'reversal') !== (draft.reversesId !== undefined)) {
    throw new DomainError('INVALID_TRANSACTION', 'reversesId is required for reversals and only for them');
  }
  if (draft.lines.length < 2) {
    throw new DomainError('UNBALANCED_TRANSACTION', `Transaction ${draft.id} needs at least two lines`);
  }
  const totals = new Map<CurrencyCode, bigint>();
  const seenAccounts = new Set<string>();
  for (const line of draft.lines) {
    if (line.amount.amountMinor === 0n) {
      throw new DomainError('INVALID_AMOUNT', `Transaction ${draft.id} has a zero-amount line`);
    }
    if (seenAccounts.has(line.accountId)) {
      throw new DomainError('DUPLICATE_ACCOUNT', `Transaction ${draft.id} uses ${line.accountId} twice; net the lines first`);
    }
    seenAccounts.add(line.accountId);
    totals.set(line.amount.currency, (totals.get(line.amount.currency) ?? 0n) + line.amount.amountMinor);
  }
  for (const [currency, total] of totals) {
    if (total !== 0n) {
      throw new DomainError('UNBALANCED_TRANSACTION', `Transaction ${draft.id} is off by ${total} ${currency} minor units`);
    }
  }
  return Object.freeze({
    id: draft.id,
    type: draft.type,
    bookedOn: draft.bookedOn,
    description: draft.description ?? '',
    // Copy and freeze each line: the caller's objects must not be able to unbalance it later.
    lines: Object.freeze(draft.lines.map((line) => Object.freeze({ accountId: line.accountId, amount: line.amount }))),
    ...(draft.reversesId !== undefined ? { reversesId: draft.reversesId } : {}),
  });
}

/** Merges lines on the same account and drops the ones that net to zero. */
export function netLines(lines: readonly TransactionLine[]): TransactionLine[] {
  const byAccount = new Map<string, Money>();
  for (const line of lines) {
    const current = byAccount.get(line.accountId);
    byAccount.set(line.accountId, current ? add(current, line.amount) : line.amount);
  }
  return [...byAccount]
    .filter(([, amount]) => amount.amountMinor !== 0n)
    .map(([accountId, amount]) => ({ accountId, amount }));
}

/** Balances are always derived from the lines, never stored as the source of truth. */
export function computeBalances(
  accounts: readonly Account[],
  transactions: readonly Transaction[],
): ReadonlyMap<string, Money> {
  const byId = new Map(accounts.map((account) => [account.id, account]));
  const balances = new Map(accounts.map((account) => [account.id, zero(account.currency)]));
  for (const transaction of transactions) {
    for (const line of transaction.lines) {
      const account = byId.get(line.accountId);
      if (!account) {
        throw new DomainError('UNKNOWN_ACCOUNT', `Unknown account ${line.accountId} in ${transaction.id}`);
      }
      if (account.currency !== line.amount.currency) {
        throw new DomainError(
          'CURRENCY_MISMATCH',
          `Account ${account.id} is ${account.currency}, line is ${line.amount.currency}`,
        );
      }
      const current = balances.get(account.id) ?? money(0n, account.currency);
      balances.set(account.id, add(current, line.amount));
    }
  }
  return balances;
}

/**
 * Types whose effect lives only in the ledger. The rest also change an entity (fixed deposit,
 * pending receivable), so undoing them needs a domain flow that restores that entity too.
 */
const REVERSIBLE_TYPES: ReadonlySet<TransactionType> = new Set([
  'income',
  'expense',
  'contribution',
  'transfer',
  'interest',
  'opening_balance',
  'revaluation',
  'fx_exchange',
]);

export const isReversibleType = (type: TransactionType): boolean => REVERSIBLE_TYPES.has(type);

/** Corrections never edit history: they add the exact opposite transaction. */
export function reverseTransaction(
  original: Transaction,
  reversal: { readonly id: string; readonly bookedOn: LocalDate; readonly description?: string },
  history: readonly Transaction[],
): Transaction {
  if (original.type === 'reversal') {
    throw new DomainError('CANNOT_REVERSE_REVERSAL', `${original.id} is already a reversal`);
  }
  if (!REVERSIBLE_TYPES.has(original.type)) {
    throw new DomainError('NOT_REVERSIBLE', `${original.type} must be undone through its own domain operation`);
  }
  if (history.some((transaction) => transaction.reversesId === original.id)) {
    throw new DomainError('ALREADY_REVERSED', `${original.id} was already reversed`);
  }
  return createTransaction({
    id: reversal.id,
    type: 'reversal',
    bookedOn: reversal.bookedOn,
    ...(reversal.description !== undefined ? { description: reversal.description } : {}),
    reversesId: original.id,
    lines: original.lines.map((line) => ({ accountId: line.accountId, amount: negate(line.amount) })),
  });
}
