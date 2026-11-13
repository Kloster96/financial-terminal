import { DomainError } from '../errors';
import { createTransaction } from '../ledger/ledger';
import { postBetween, postLoanOut, requireKind } from '../ledger/postings';
import type { Account, SystemRole, Transaction } from '../ledger/types';
import { negate, type Money } from '../money/money';
import type { LocalDate } from '../time/local-date';

export type PendingKind = 'interest' | 'loan_return';
export type PendingStatus = 'pending' | 'credited' | 'cancelled';

/** Money that already belongs to the patrimony but is not available yet (spec §8). */
export interface PendingReceivable {
  readonly id: string;
  readonly kind: PendingKind;
  readonly concept: string;
  readonly amount: Money;
  readonly status: PendingStatus;
  readonly recognizedTxId: string;
  readonly expectedOn?: LocalDate;
  readonly origin?: string;
  readonly creditedTxId?: string;
  readonly creditedOn?: LocalDate;
  readonly creditedToAccountId?: string;
  readonly voidedTxId?: string;
}

export interface PendingDetails {
  readonly pendingId: string;
  readonly txId: string;
  readonly bookedOn: LocalDate;
  readonly concept: string;
  readonly amount: Money;
  readonly expectedOn?: LocalDate;
  readonly origin?: string;
}

export interface PendingResult {
  readonly pending: PendingReceivable;
  readonly transaction: Transaction;
}

const RECEIVABLE_ROLE: Record<PendingKind, SystemRole> = {
  interest: 'pending_interest',
  loan_return: 'pending_loan_return',
};

export function newPending(kind: PendingKind, details: PendingDetails): PendingReceivable {
  return Object.freeze({
    id: details.pendingId,
    kind,
    concept: details.concept,
    amount: details.amount,
    status: 'pending' as const,
    recognizedTxId: details.txId,
    ...(details.expectedOn !== undefined ? { expectedOn: details.expectedOn } : {}),
    ...(details.origin !== undefined ? { origin: details.origin } : {}),
  });
}

/** Interest earned but not paid yet: the patrimony grows now, availability comes later. */
export function recognizePendingInterest(
  input: PendingDetails & { readonly receivable: Account; readonly incomeAccount: Account },
): PendingResult {
  requireKind(input.receivable, 'receivable', RECEIVABLE_ROLE.interest);
  requireKind(input.incomeAccount, 'income', 'interest_income');
  const transaction = postBetween(
    { id: input.txId, bookedOn: input.bookedOn, description: input.concept },
    'pending_recognition',
    { debit: input.receivable, credit: input.incomeAccount, amount: input.amount },
  );
  return { pending: newPending('interest', input), transaction };
}

/** Lending moves money from cash to a receivable: the patrimony does not change. */
export function lendMoney(input: PendingDetails & { readonly from: Account; readonly receivable: Account }): PendingResult {
  const transaction = postLoanOut({
    id: input.txId,
    bookedOn: input.bookedOn,
    description: input.concept,
    from: input.from,
    receivable: input.receivable,
    amount: input.amount,
  });
  return { pending: newPending('loan_return', input), transaction };
}

/** Crediting moves the amount from the receivable to cash; the patrimony stays intact (CASO 3). */
export function creditPending(
  pending: PendingReceivable,
  input: { readonly txId: string; readonly creditedOn: LocalDate; readonly receivable: Account; readonly to: Account },
): PendingResult {
  if (pending.status !== 'pending') {
    throw new DomainError('PENDING_NOT_OPEN', `Pending ${pending.id} is already ${pending.status}`);
  }
  requireKind(input.receivable, 'receivable', RECEIVABLE_ROLE[pending.kind]);
  requireKind(input.to, 'cash');
  const transaction = postBetween(
    { id: input.txId, bookedOn: input.creditedOn, description: pending.concept },
    'pending_credit',
    { debit: input.to, credit: input.receivable, amount: pending.amount },
  );
  return {
    pending: Object.freeze({
      ...pending,
      status: 'credited' as const,
      creditedTxId: input.txId,
      creditedOn: input.creditedOn,
      creditedToAccountId: input.to.id,
    }),
    transaction,
  };
}

/**
 * Undoes a receivable registered by mistake: reverses the transaction that created it and marks
 * it cancelled. Raw reversal is blocked for these types because the entity must change too.
 * Receivables born from a fixed deposit maturity are refused: reversing that transaction would
 * also undo the principal.
 */
export function voidPending(
  pending: PendingReceivable,
  recognition: Transaction,
  input: { readonly txId: string; readonly bookedOn: LocalDate },
): PendingResult {
  if (pending.status !== 'pending') {
    throw new DomainError('PENDING_NOT_OPEN', `Pending ${pending.id} is already ${pending.status}`);
  }
  if (recognition.id !== pending.recognizedTxId) {
    throw new DomainError('INVALID_TRANSACTION', `${recognition.id} did not create pending ${pending.id}`);
  }
  if (recognition.type !== 'loan_out' && recognition.type !== 'pending_recognition') {
    throw new DomainError('NOT_REVERSIBLE', `Pending ${pending.id} comes from ${recognition.type}; undo it there`);
  }
  const transaction = createTransaction({
    id: input.txId,
    type: 'reversal',
    bookedOn: input.bookedOn,
    description: pending.concept,
    reversesId: recognition.id,
    lines: recognition.lines.map((line) => ({ accountId: line.accountId, amount: negate(line.amount) })),
  });
  return { pending: Object.freeze({ ...pending, status: 'cancelled' as const, voidedTxId: input.txId }), transaction };
}
