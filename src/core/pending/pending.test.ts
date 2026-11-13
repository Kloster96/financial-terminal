import { describe, expect, it } from 'vitest';
import { accounts, allAccounts, ars, d } from '../__fixtures__/accounts';
import { expectDomainError } from '../__fixtures__/assertions';
import { postOpeningBalance } from '../ledger/postings';
import { patrimonyFromLedger } from '../patrimony/patrimony';
import { creditPending, lendMoney, recognizePendingInterest, voidPending } from './pending';

const opening = postOpeningBalance({
  id: 'tx-0',
  bookedOn: d('2026-11-01'),
  account: accounts.galicia,
  openingAccount: accounts.opening,
  amount: ars('1000000'),
});

const loan = lendMoney({
  pendingId: 'p-loan',
  txId: 'tx-loan',
  bookedOn: d('2026-11-11'),
  concept: 'Loan to a friend',
  amount: ars('300000'),
  from: accounts.galicia,
  receivable: accounts.pendingLoans,
  expectedOn: d('2026-12-01'),
  origin: 'Personal',
});

describe('lendMoney', () => {
  it('creates an open loan-return receivable linked to its transaction', () => {
    expect(loan.pending).toMatchObject({
      id: 'p-loan',
      kind: 'loan_return',
      status: 'pending',
      amount: ars('300000'),
      recognizedTxId: 'tx-loan',
      expectedOn: '2026-12-01',
      origin: 'Personal',
    });
    expect(loan.transaction.type).toBe('loan_out');
    expect(loan.transaction.description).toBe('Loan to a friend');
  });

  it('does not change the patrimony', () => {
    expect(patrimonyFromLedger(allAccounts, [opening, loan.transaction], 'ARS').total).toEqual(ars('1000000'));
  });
});

describe('recognizePendingInterest', () => {
  it('books interest income into the pending interest receivable', () => {
    const { pending, transaction } = recognizePendingInterest({
      pendingId: 'p-int',
      txId: 'tx-int',
      bookedOn: d('2026-11-11'),
      concept: 'Interest',
      amount: ars('200000'),
      receivable: accounts.pendingInterest,
      incomeAccount: accounts.interestIncome,
    });
    expect(pending.kind).toBe('interest');
    expect(pending).not.toHaveProperty('expectedOn');
    expect(transaction.type).toBe('pending_recognition');
    expect(transaction.lines).toEqual([
      { accountId: accounts.interestIncome.id, amount: ars('-200000') },
      { accountId: accounts.pendingInterest.id, amount: ars('200000') },
    ]);
  });

  it('books interest only against the interest income account', () => {
    expectDomainError(
      () =>
        recognizePendingInterest({
          pendingId: 'p-int',
          txId: 'tx-int',
          bookedOn: d('2026-11-11'),
          concept: 'Interest',
          amount: ars('1'),
          receivable: accounts.pendingInterest,
          incomeAccount: accounts.income,
        }),
      'INVALID_ACCOUNT_KIND',
    );
  });

  it('refuses the loan receivable', () => {
    expectDomainError(
      () =>
        recognizePendingInterest({
          pendingId: 'p-int',
          txId: 'tx-int',
          bookedOn: d('2026-11-11'),
          concept: 'Interest',
          amount: ars('1'),
          receivable: accounts.pendingLoans,
          incomeAccount: accounts.interestIncome,
        }),
      'INVALID_ACCOUNT_KIND',
    );
  });
});

describe('voidPending', () => {
  it('reverses the original transaction and cancels the receivable', () => {
    const voided = voidPending(loan.pending, loan.transaction, { txId: 'tx-void', bookedOn: d('2026-11-12') });
    expect(voided.pending).toMatchObject({ status: 'cancelled', voidedTxId: 'tx-void' });
    expect(voided.transaction).toMatchObject({ type: 'reversal', reversesId: 'tx-loan' });
    const ledger = [opening, loan.transaction, voided.transaction];
    expect(patrimonyFromLedger(allAccounts, ledger, 'ARS')).toMatchObject({ total: ars('1000000'), pendingLoans: ars('0'), available: ars('1000000') });
  });

  it('only voids open receivables, with their own original transaction', () => {
    const credited = creditPending(loan.pending, { txId: 'tx-c', creditedOn: d('2026-12-01'), receivable: accounts.pendingLoans, to: accounts.galicia });
    expectDomainError(() => voidPending(credited.pending, loan.transaction, { txId: 'tx-v', bookedOn: d('2026-12-02') }), 'PENDING_NOT_OPEN');
    expectDomainError(() => voidPending(loan.pending, opening, { txId: 'tx-v', bookedOn: d('2026-12-02') }), 'INVALID_TRANSACTION');
  });

  it('refuses receivables born from a fixed deposit maturity: reversing it would also undo the principal', () => {
    const fromMaturity = { ...loan.pending, recognizedTxId: 'tx-fd' };
    const maturity = { ...loan.transaction, id: 'tx-fd', type: 'fd_maturity' as const };
    expectDomainError(() => voidPending(fromMaturity, maturity, { txId: 'tx-v', bookedOn: d('2026-12-02') }), 'NOT_REVERSIBLE');
  });
});

describe('creditPending', () => {
  const credited = creditPending(loan.pending, {
    txId: 'tx-credit',
    creditedOn: d('2026-12-01'),
    receivable: accounts.pendingLoans,
    to: accounts.mercadoPago,
  });

  it('marks the receivable as credited with full traceability', () => {
    expect(credited.pending).toMatchObject({
      status: 'credited',
      creditedTxId: 'tx-credit',
      creditedOn: '2026-12-01',
      creditedToAccountId: accounts.mercadoPago.id,
    });
    expect(credited.transaction.type).toBe('pending_credit');
    expect(credited.transaction.lines).toEqual([
      { accountId: accounts.pendingLoans.id, amount: ars('-300000') },
      { accountId: accounts.mercadoPago.id, amount: ars('300000') },
    ]);
  });

  it('cannot credit the same receivable twice', () => {
    expectDomainError(
      () =>
        creditPending(credited.pending, {
          txId: 'tx-credit-2',
          creditedOn: d('2026-12-02'),
          receivable: accounts.pendingLoans,
          to: accounts.mercadoPago,
        }),
      'PENDING_NOT_OPEN',
    );
  });

  it('requires the receivable that matches the pending kind', () => {
    expectDomainError(
      () =>
        creditPending(loan.pending, {
          txId: 'tx-credit',
          creditedOn: d('2026-12-01'),
          receivable: accounts.pendingInterest,
          to: accounts.mercadoPago,
        }),
      'INVALID_ACCOUNT_KIND',
    );
  });
});
