import { describe, expect, it } from 'vitest';
import { accounts, allAccounts, ars, d } from '../__fixtures__/accounts';
import { expectDomainError } from '../__fixtures__/assertions';
import { postOpeningBalance } from '../ledger/postings';
import type { Account, Transaction } from '../ledger/types';
import { fromMajor } from '../money/money';
import { patrimonyFromLedger } from '../patrimony/patrimony';
import { constituteFixedDeposit, matureFixedDeposit, renewFixedDeposit } from './fixed-deposit';

const opening = postOpeningBalance({
  id: 'tx-0',
  bookedOn: d('2026-11-01'),
  account: accounts.galicia,
  openingAccount: accounts.opening,
  amount: ars('12000000'),
});

const { deposit, transaction: constitution } = constituteFixedDeposit({
  depositId: 'fd-1',
  txId: 'tx-c',
  constitutedOn: d('2026-11-11'),
  institution: 'Banco Nación',
  principal: ars('10000000'),
  tna: '0.35',
  termDays: 30,
  from: accounts.galicia,
  investmentAccount: accounts.fdNacion,
});

const maturityInput = {
  txId: 'tx-m',
  bookedOn: d('2026-12-11'),
  to: accounts.galicia,
  investmentAccount: accounts.fdNacion,
  interestIncome: accounts.interestIncome,
};

const renewalInput = {
  txId: 'tx-r',
  newDepositId: 'fd-2',
  bookedOn: d('2026-12-11'),
  oldInvestmentAccount: accounts.fdNacion,
  newInvestmentAccount: accounts.fdNacionRenewed,
  interestIncome: accounts.interestIncome,
};

const patrimony = (...transactions: Transaction[]) => patrimonyFromLedger(allAccounts, transactions, 'ARS');

describe('constituteFixedDeposit', () => {
  it('derives maturity and estimated interest with default conventions', () => {
    expect(deposit).toMatchObject({
      id: 'fd-1',
      accountId: accounts.fdNacion.id,
      status: 'active',
      maturesOn: '2026-12-11',
      estimatedInterest: ars('287671.23'),
      dayCountBasis: 365,
      rounding: 'half_up',
      constitutionTxId: 'tx-c',
    });
  });

  it('moves the principal from cash to the deposit without changing the patrimony', () => {
    expect(constitution.type).toBe('fd_constitution');
    expect(constitution.lines).toEqual([
      { accountId: accounts.galicia.id, amount: ars('-10000000') },
      { accountId: accounts.fdNacion.id, amount: ars('10000000') },
    ]);
    expect(patrimony(opening, constitution).total).toEqual(ars('12000000'));
  });

  it('does not count the estimated interest while the deposit is active', () => {
    const summary = patrimony(opening, constitution);
    expect(summary.investments).toEqual(ars('10000000'));
    expect(summary.pendingInterest).toEqual(ars('0'));
  });

  it('requires a cash source and an investment account', () => {
    expectDomainError(
      () =>
        constituteFixedDeposit({
          depositId: 'fd-x',
          txId: 'tx-x',
          constitutedOn: d('2026-11-11'),
          institution: 'Banco Nación',
          principal: ars('1'),
          tna: '0.35',
          termDays: 30,
          from: accounts.galicia,
          investmentAccount: accounts.mercadoPago,
        }),
      'INVALID_ACCOUNT_KIND',
    );
  });
});

describe('matureFixedDeposit', () => {
  it('returns principal plus interest to cash and recognizes the interest income', () => {
    const result = matureFixedDeposit(deposit, { ...maturityInput, settlement: { kind: 'credited' } });
    expect(result.deposit).toMatchObject({ status: 'matured', closingTxId: 'tx-m' });
    expect(result.pending).toBeUndefined();
    expect(result.transaction.lines).toEqual([
      { accountId: accounts.fdNacion.id, amount: ars('-10000000') },
      { accountId: accounts.galicia.id, amount: ars('10287671.23') },
      { accountId: accounts.interestIncome.id, amount: ars('-287671.23') },
    ]);
    const summary = patrimony(opening, constitution, result.transaction);
    expect(summary.total).toEqual(ars('12287671.23'));
    expect(summary.investments).toEqual(ars('0'));
  });

  it('uses the interest actually paid by the bank when it differs from the estimate', () => {
    const result = matureFixedDeposit(deposit, {
      ...maturityInput,
      settlement: { kind: 'credited', actualInterest: ars('287000') },
    });
    expect(patrimony(opening, constitution, result.transaction).total).toEqual(ars('12287000'));
  });

  it('handles a zero-interest maturity without an income line', () => {
    const result = matureFixedDeposit(deposit, {
      ...maturityInput,
      settlement: { kind: 'credited', actualInterest: ars('0') },
    });
    expect(result.transaction.lines).toHaveLength(2);
  });

  it('leaves the interest as pending when the bank has not credited it yet', () => {
    const result = matureFixedDeposit(deposit, {
      ...maturityInput,
      settlement: {
        kind: 'pending',
        pendingId: 'p-int',
        concept: 'Interest FD Banco Nación',
        receivable: accounts.pendingInterest,
        expectedOn: d('2026-12-12'),
      },
    });
    expect(result.pending).toMatchObject({
      id: 'p-int',
      kind: 'interest',
      amount: ars('287671.23'),
      recognizedTxId: 'tx-m',
      expectedOn: '2026-12-12',
    });
    const summary = patrimony(opening, constitution, result.transaction);
    expect(summary.total).toEqual(ars('12287671.23'));
    expect(summary.pendingInterest).toEqual(ars('287671.23'));
    expect(summary.available).toEqual(ars('12000000'));
  });

  it('cannot leave a zero interest as pending', () => {
    expectDomainError(
      () =>
        matureFixedDeposit(deposit, {
          ...maturityInput,
          settlement: {
            kind: 'pending',
            pendingId: 'p-int',
            concept: 'Interest',
            receivable: accounts.pendingInterest,
            actualInterest: ars('0'),
          },
        }),
      'INVALID_AMOUNT',
    );
  });

  it('cannot mature before the maturity date', () => {
    expectDomainError(
      () => matureFixedDeposit(deposit, { ...maturityInput, bookedOn: d('2026-12-10'), settlement: { kind: 'credited' } }),
      'FD_NOT_MATURED',
    );
  });

  it('cannot mature twice', () => {
    const { deposit: matured } = matureFixedDeposit(deposit, { ...maturityInput, settlement: { kind: 'credited' } });
    expectDomainError(
      () => matureFixedDeposit(matured, { ...maturityInput, txId: 'tx-m2', settlement: { kind: 'credited' } }),
      'FD_NOT_ACTIVE',
    );
  });

  it('requires the investment account that belongs to the deposit', () => {
    expectDomainError(
      () =>
        matureFixedDeposit(deposit, {
          ...maturityInput,
          investmentAccount: accounts.fdNacionRenewed,
          settlement: { kind: 'credited' },
        }),
      'INVALID_ACCOUNT_KIND',
    );
  });

  it('rejects an actual interest in another currency', () => {
    expectDomainError(
      () =>
        matureFixedDeposit(deposit, {
          ...maturityInput,
          settlement: {
            kind: 'pending',
            pendingId: 'p-int',
            concept: 'Interest',
            receivable: accounts.pendingInterest,
            actualInterest: fromMajor('10', 'USD'),
          },
        }),
      'CURRENCY_MISMATCH',
    );
  });

  it('rejects crediting an ARS deposit into a USD account', () => {
    expectDomainError(
      () => matureFixedDeposit(deposit, { ...maturityInput, to: accounts.usdCash, settlement: { kind: 'credited' } }),
      'CURRENCY_MISMATCH',
    );
  });

  it('books interest only against the interest income account', () => {
    expectDomainError(
      () => matureFixedDeposit(deposit, { ...maturityInput, interestIncome: accounts.income, settlement: { kind: 'credited' } }),
      'INVALID_ACCOUNT_KIND',
    );
  });

  it('rejects negative actual interest', () => {
    expectDomainError(
      () => matureFixedDeposit(deposit, { ...maturityInput, settlement: { kind: 'credited', actualInterest: ars('-1') } }),
      'INVALID_AMOUNT',
    );
  });
});

describe('renewFixedDeposit', () => {
  it('renews principal plus interest into a new linked deposit', () => {
    const { closed, renewed, transaction } = renewFixedDeposit(deposit, { ...renewalInput, mode: 'principal_plus_interest' });
    expect(closed).toMatchObject({ status: 'renewed', closingTxId: 'tx-r' });
    expect(renewed).toMatchObject({
      id: 'fd-2',
      accountId: accounts.fdNacionRenewed.id,
      renewedFromId: 'fd-1',
      constitutionTxId: 'tx-r',
      constitutedOn: '2026-12-11',
      principal: ars('10287671.23'),
      tna: '0.35',
      termDays: 30,
      status: 'active',
    });
    expect(transaction.type).toBe('fd_renewal');
    expect(transaction.lines).toEqual([
      { accountId: accounts.fdNacion.id, amount: ars('-10000000') },
      { accountId: accounts.fdNacionRenewed.id, amount: ars('10287671.23') },
      { accountId: accounts.interestIncome.id, amount: ars('-287671.23') },
    ]);
  });

  it('renews only the principal and withdraws the interest to cash', () => {
    const { transaction } = renewFixedDeposit(deposit, { ...renewalInput, mode: 'principal', cash: accounts.galicia });
    expect(transaction.lines).toEqual([
      { accountId: accounts.fdNacion.id, amount: ars('-10000000') },
      { accountId: accounts.fdNacionRenewed.id, amount: ars('10000000') },
      { accountId: accounts.interestIncome.id, amount: ars('-287671.23') },
      { accountId: accounts.galicia.id, amount: ars('287671.23') },
    ]);
  });

  it('adds an extra contribution from cash, netting cash lines into one', () => {
    const { renewed, transaction } = renewFixedDeposit(deposit, {
      ...renewalInput,
      mode: 'principal',
      cash: accounts.galicia,
      extraContribution: ars('1000000'),
    });
    expect(renewed.principal).toEqual(ars('11000000'));
    expect(transaction.lines.filter((l) => l.accountId === accounts.galicia.id)).toEqual([
      { accountId: accounts.galicia.id, amount: ars('-712328.77') },
    ]);
  });

  it('recalculates the estimate when the new rate or term changes', () => {
    const { renewed } = renewFixedDeposit(deposit, {
      ...renewalInput,
      mode: 'principal_plus_interest',
      tna: '0.3',
      termDays: 60,
    });
    // 10.287.671,23 × 0,30 × 60 / 365 = 507.337,2113…
    expect(renewed.estimatedInterest).toEqual(ars('507337.21'));
    expect(renewed.maturesOn).toBe('2027-02-09');
  });

  it('requires a cash account when money moves in or out of cash', () => {
    expectDomainError(() => renewFixedDeposit(deposit, { ...renewalInput, mode: 'principal' }), 'MISSING_ACCOUNT');
  });

  it('requires a different account for the new deposit', () => {
    expectDomainError(
      () =>
        renewFixedDeposit(deposit, {
          ...renewalInput,
          newInvestmentAccount: accounts.fdNacion,
          mode: 'principal_plus_interest',
        }),
      'SAME_ACCOUNT',
    );
  });

  it('rejects negative extra contributions', () => {
    expectDomainError(
      () =>
        renewFixedDeposit(deposit, {
          ...renewalInput,
          mode: 'principal_plus_interest',
          cash: accounts.galicia,
          extraContribution: ars('-1'),
        }),
      'INVALID_AMOUNT',
    );
  });

  it('rejects a cash account in another currency', () => {
    expectDomainError(
      () => renewFixedDeposit(deposit, { ...renewalInput, mode: 'principal', cash: accounts.usdCash }),
      'CURRENCY_MISMATCH',
    );
  });

  it('rejects a new investment account in another currency', () => {
    const usdDeposit: Account = { id: 'acc-fd-usd', kind: 'investment', currency: 'USD' };
    expectDomainError(
      () => renewFixedDeposit(deposit, { ...renewalInput, newInvestmentAccount: usdDeposit, mode: 'principal_plus_interest' }),
      'CURRENCY_MISMATCH',
    );
  });

  it('cannot renew before maturity', () => {
    expectDomainError(
      () => renewFixedDeposit(deposit, { ...renewalInput, bookedOn: d('2026-12-01'), mode: 'principal_plus_interest' }),
      'FD_NOT_MATURED',
    );
  });
});
