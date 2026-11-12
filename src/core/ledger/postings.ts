import { DomainError } from '../errors';
import { assertPositive, negate, type Money } from '../money/money';
import type { LocalDate } from '../time/local-date';
import { createTransaction } from './ledger';
import type { Account, AccountKind, SystemRole, Transaction, TransactionType } from './types';

export interface PostingContext {
  readonly id: string;
  readonly bookedOn: LocalDate;
  readonly description?: string;
}

export function requireKind(account: Account, kind: AccountKind, role?: SystemRole): void {
  if (account.kind !== kind || (role !== undefined && account.systemRole !== role)) {
    throw new DomainError(
      'INVALID_ACCOUNT_KIND',
      `Account ${account.id} must be ${kind}${role ? `/${role}` : ''}, got ${account.kind}${account.systemRole ? `/${account.systemRole}` : ''}`,
    );
  }
}

export function requireCurrency(account: Account, amount: Money): void {
  if (account.currency !== amount.currency) {
    throw new DomainError('CURRENCY_MISMATCH', `Account ${account.id} is ${account.currency}, amount is ${amount.currency}`);
  }
}

export const contextOf = (ctx: PostingContext): PostingContext => ({
  id: ctx.id,
  bookedOn: ctx.bookedOn,
  ...(ctx.description !== undefined ? { description: ctx.description } : {}),
});

/** Two-line posting: `amount` leaves `credit` and enters `debit`. Lines are ordered source first. */
export function postBetween(
  ctx: PostingContext,
  type: TransactionType,
  legs: { readonly debit: Account; readonly credit: Account; readonly amount: Money },
): Transaction {
  const { debit, credit, amount } = legs;
  assertPositive(amount);
  requireCurrency(debit, amount);
  requireCurrency(credit, amount);
  if (debit.id === credit.id) {
    throw new DomainError('SAME_ACCOUNT', `Source and destination are both ${debit.id}`);
  }
  return createTransaction({
    ...contextOf(ctx),
    type,
    lines: [
      { accountId: credit.id, amount: negate(amount) },
      { accountId: debit.id, amount },
    ],
  });
}

export function postTransfer(input: PostingContext & { from: Account; to: Account; amount: Money }): Transaction {
  requireKind(input.from, 'cash');
  requireKind(input.to, 'cash');
  return postBetween(input, 'transfer', { debit: input.to, credit: input.from, amount: input.amount });
}

export function postIncome(input: PostingContext & { account: Account; incomeAccount: Account; amount: Money }): Transaction {
  requireKind(input.account, 'cash');
  requireKind(input.incomeAccount, 'income');
  return postBetween(input, 'income', { debit: input.account, credit: input.incomeAccount, amount: input.amount });
}

export function postExpense(input: PostingContext & { account: Account; expenseAccount: Account; amount: Money }): Transaction {
  requireKind(input.account, 'cash');
  requireKind(input.expenseAccount, 'expense');
  return postBetween(input, 'expense', { debit: input.expenseAccount, credit: input.account, amount: input.amount });
}

export function postOpeningBalance(
  input: PostingContext & { account: Account; openingAccount: Account; amount: Money },
): Transaction {
  requireKind(input.account, 'cash');
  requireKind(input.openingAccount, 'equity', 'opening_balance');
  return postBetween(input, 'opening_balance', { debit: input.account, credit: input.openingAccount, amount: input.amount });
}

export function postLoanOut(input: PostingContext & { from: Account; receivable: Account; amount: Money }): Transaction {
  requireKind(input.from, 'cash');
  requireKind(input.receivable, 'receivable', 'pending_loan_return');
  return postBetween(input, 'loan_out', { debit: input.receivable, credit: input.from, amount: input.amount });
}
