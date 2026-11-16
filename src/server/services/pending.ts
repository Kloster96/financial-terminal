import {
  computePatrimony,
  creditPending as creditInCore,
  fromMajor,
  lendMoney as lendInCore,
  localDate,
  recognizePendingInterest,
  toMajorString,
  voidPending as voidInCore,
  type PendingReceivable,
} from '../../core';
import type {
  CreditPendingRequest,
  LoanRequest,
  PatrimonyDto,
  PendingDto,
  PendingInterestRequest,
  PendingStatusFilter,
  VoidPendingRequest,
} from '../../shared/schemas/pending';
import type { Database } from '../db/connection';
import { getSystemAccount, listAccounts, toCurrency } from '../db/repositories/accounts';
import { accountBalances, getTransaction, insertTransaction } from '../db/repositories/ledger';
import { getPending, insertPending, listPending as listRows, settlePending } from '../db/repositories/pending';
import { getSettings } from '../db/repositories/settings';
import { HttpError } from '../http/errors';
import { activeCashAccount } from './movements';
import { runOperation } from './operations';
import { displayConversion } from './rates';

const optional = <K extends string, V>(key: K, value: V | undefined) => (value !== undefined ? ({ [key]: value } as Record<K, V>) : {});

function toDto(p: PendingReceivable): PendingDto {
  return {
    id: p.id,
    kind: p.kind,
    concept: p.concept,
    amount: toMajorString(p.amount),
    currency: p.amount.currency,
    status: p.status,
    expectedOn: p.expectedOn ?? null,
    origin: p.origin ?? null,
    creditedOn: p.creditedOn ?? null,
  };
}

const RECEIVABLE_ROLE = { interest: 'pending_interest', loan_return: 'pending_loan_return' } as const;

function requirePending(db: Database, id: string): PendingReceivable {
  const pending = getPending(db, id);
  if (!pending) throw new HttpError(404, 'NOT_FOUND', `Unknown pending ${id}`);
  return pending;
}

/** Lending moves cash into a receivable: the patrimony does not change (spec §8). */
export function lendMoney(db: Database, opId: string, input: LoanRequest) {
  return runOperation(db, { opId, kind: 'loan', payload: input }, () => {
    const from = activeCashAccount(db, input.fromAccountId);
    const { pending, transaction } = lendInCore({
      pendingId: opId,
      txId: opId,
      bookedOn: localDate(input.bookedOn),
      concept: input.concept,
      amount: fromMajor(input.amount, from.currency),
      from,
      receivable: getSystemAccount(db, 'pending_loan_return', from.currency),
      ...optional('expectedOn', input.expectedOn !== undefined ? localDate(input.expectedOn) : undefined),
      ...optional('origin', input.origin || undefined),
    });
    insertTransaction(db, transaction);
    insertPending(db, pending);
    return { id: opId };
  });
}

/** Interest already earned but not paid yet: the patrimony grows now (spec §8). */
export function recognizeInterest(db: Database, opId: string, input: PendingInterestRequest) {
  return runOperation(db, { opId, kind: 'pending_interest', payload: input }, () => {
    const currency = toCurrency(getSettings(db).baseCurrency);
    const { pending, transaction } = recognizePendingInterest({
      pendingId: opId,
      txId: opId,
      bookedOn: localDate(input.bookedOn),
      concept: input.concept,
      amount: fromMajor(input.amount, currency),
      receivable: getSystemAccount(db, 'pending_interest', currency),
      incomeAccount: getSystemAccount(db, 'interest_income', currency),
      ...optional('expectedOn', input.expectedOn !== undefined ? localDate(input.expectedOn) : undefined),
      ...optional('origin', input.origin || undefined),
    });
    insertTransaction(db, transaction);
    insertPending(db, pending);
    return { id: opId };
  });
}

/** Moves the amount from the receivable to cash; the patrimony stays the same (CASO 3). */
export function creditPending(db: Database, opId: string, id: string, input: CreditPendingRequest) {
  return runOperation(db, { opId, kind: 'credit_pending', payload: { id, ...input } }, () => {
    const pending = requirePending(db, id);
    const result = creditInCore(pending, {
      txId: opId,
      creditedOn: localDate(input.creditedOn),
      receivable: getSystemAccount(db, RECEIVABLE_ROLE[pending.kind], pending.amount.currency),
      to: activeCashAccount(db, input.toAccountId),
    });
    insertTransaction(db, result.transaction);
    settlePending(db, result.pending);
    return { transactionId: opId };
  });
}

export function voidPending(db: Database, opId: string, id: string, input: VoidPendingRequest) {
  return runOperation(db, { opId, kind: 'void_pending', payload: { id, ...input } }, () => {
    const pending = requirePending(db, id);
    const recognition = getTransaction(db, pending.recognizedTxId);
    if (!recognition) throw new Error(`Pending ${id} lost its recognition transaction`);
    const result = voidInCore(pending, recognition, { txId: opId, bookedOn: localDate(input.bookedOn) });
    insertTransaction(db, result.transaction);
    settlePending(db, result.pending);
    return { transactionId: opId };
  });
}

export const listPending = (db: Database, status: PendingStatusFilter): PendingDto[] => listRows(db, status).map(toDto);

/** The patrimony converted with the display rate (ADR 0017), plus that rate; `asOf` gives it at the end of that day. */
export function patrimonySummary(db: Database, now: Date, asOf?: string) {
  const display = displayConversion(db, now, asOf);
  const summary = computePatrimony(listAccounts(db), accountBalances(db, asOf), toCurrency(getSettings(db).baseCurrency), display ? [display.conversion] : []);
  return { summary, display };
}

export function patrimony(db: Database, now: Date): PatrimonyDto {
  const { summary, display } = patrimonySummary(db, now);
  return {
    excludedCurrencies: [...summary.excludedCurrencies],
    rate: display ? { type: display.type, ...display.rate } : null,
    currency: summary.currency,
    available: toMajorString(summary.available),
    investments: toMajorString(summary.investments),
    pendingInterest: toMajorString(summary.pendingInterest),
    pendingLoans: toMajorString(summary.pendingLoans),
    total: toMajorString(summary.total),
  };
}
