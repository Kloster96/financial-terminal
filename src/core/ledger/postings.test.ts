import { describe, expect, it } from 'vitest';
import { accounts, ars, d } from '../__fixtures__/accounts';
import { expectDomainError } from '../__fixtures__/assertions';
import { fromMajor } from '../money/money';
import { postExpense, postIncome, postLoanOut, postOpeningBalance, postTransfer } from './postings';

const ctx = { id: 'tx-1', bookedOn: d('2026-11-11') };

describe('postTransfer', () => {
  it('moves money between two own cash accounts', () => {
    const tx = postTransfer({ ...ctx, from: accounts.galicia, to: accounts.mercadoPago, amount: ars('500000') });
    expect(tx.type).toBe('transfer');
    expect(tx.lines).toEqual([
      { accountId: accounts.galicia.id, amount: ars('-500000') },
      { accountId: accounts.mercadoPago.id, amount: ars('500000') },
    ]);
  });

  it('keeps the description when given', () => {
    const tx = postTransfer({
      ...ctx,
      description: 'Savings',
      from: accounts.galicia,
      to: accounts.mercadoPago,
      amount: ars('1'),
    });
    expect(tx.description).toBe('Savings');
  });

  it('rejects transfers to the same account', () => {
    expectDomainError(
      () => postTransfer({ ...ctx, from: accounts.galicia, to: accounts.galicia, amount: ars('1') }),
      'SAME_ACCOUNT',
    );
  });

  it('only accepts cash accounts', () => {
    expectDomainError(
      () => postTransfer({ ...ctx, from: accounts.pendingInterest, to: accounts.galicia, amount: ars('1') }),
      'INVALID_ACCOUNT_KIND',
    );
  });

  it.each(['0', '-1'])('rejects non-positive amount %s', (amount) => {
    expectDomainError(
      () => postTransfer({ ...ctx, from: accounts.galicia, to: accounts.mercadoPago, amount: ars(amount) }),
      'INVALID_AMOUNT',
    );
  });

  it('rejects amounts in a currency different from the accounts', () => {
    expectDomainError(
      () =>
        postTransfer({ ...ctx, from: accounts.galicia, to: accounts.mercadoPago, amount: fromMajor('1', 'USD') }),
      'CURRENCY_MISMATCH',
    );
  });
});

describe('postIncome', () => {
  it('credits the income account and debits cash', () => {
    const tx = postIncome({ ...ctx, account: accounts.galicia, incomeAccount: accounts.income, amount: ars('100') });
    expect(tx.type).toBe('income');
    expect(tx.lines).toEqual([
      { accountId: accounts.income.id, amount: ars('-100') },
      { accountId: accounts.galicia.id, amount: ars('100') },
    ]);
  });

  it('requires an income account as counterpart', () => {
    expectDomainError(
      () => postIncome({ ...ctx, account: accounts.galicia, incomeAccount: accounts.expense, amount: ars('1') }),
      'INVALID_ACCOUNT_KIND',
    );
  });
});

describe('postExpense', () => {
  it('debits the expense account and credits cash', () => {
    const tx = postExpense({ ...ctx, account: accounts.galicia, expenseAccount: accounts.expense, amount: ars('100') });
    expect(tx.type).toBe('expense');
    expect(tx.lines).toEqual([
      { accountId: accounts.galicia.id, amount: ars('-100') },
      { accountId: accounts.expense.id, amount: ars('100') },
    ]);
  });
});

describe('postOpeningBalance', () => {
  it('loads an initial balance against opening equity', () => {
    const tx = postOpeningBalance({
      ...ctx,
      account: accounts.galicia,
      openingAccount: accounts.opening,
      amount: ars('30000000'),
    });
    expect(tx.type).toBe('opening_balance');
    expect(tx.lines).toEqual([
      { accountId: accounts.opening.id, amount: ars('-30000000') },
      { accountId: accounts.galicia.id, amount: ars('30000000') },
    ]);
  });

  it('requires the opening_balance equity account', () => {
    expectDomainError(
      () => postOpeningBalance({ ...ctx, account: accounts.galicia, openingAccount: accounts.income, amount: ars('1') }),
      'INVALID_ACCOUNT_KIND',
    );
  });
});

describe('postLoanOut', () => {
  it('moves cash into the pending loan returns receivable', () => {
    const tx = postLoanOut({ ...ctx, from: accounts.galicia, receivable: accounts.pendingLoans, amount: ars('300000') });
    expect(tx.type).toBe('loan_out');
    expect(tx.lines).toEqual([
      { accountId: accounts.galicia.id, amount: ars('-300000') },
      { accountId: accounts.pendingLoans.id, amount: ars('300000') },
    ]);
  });

  it('refuses to book a loan into the pending interest receivable', () => {
    expectDomainError(
      () => postLoanOut({ ...ctx, from: accounts.galicia, receivable: accounts.pendingInterest, amount: ars('1') }),
      'INVALID_ACCOUNT_KIND',
    );
  });
});
