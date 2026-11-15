import { describe, expect, it } from 'vitest';
import { accounts, allAccounts, ars, d } from '../__fixtures__/accounts';
import { expectDomainError } from '../__fixtures__/assertions';
import { createTransaction } from '../ledger/ledger';
import { postLoanOut, postOpeningBalance } from '../ledger/postings';
import type { Account } from '../ledger/types';
import { fromMajor } from '../money/money';
import { computePatrimony, patrimonyFromLedger } from './patrimony';

const day = d('2026-01-01');

const ledger = [
  postOpeningBalance({ id: 't1', bookedOn: day, account: accounts.galicia, openingAccount: accounts.opening, amount: ars('10000000') }),
  postOpeningBalance({ id: 't2', bookedOn: day, account: accounts.mercadoPago, openingAccount: accounts.opening, amount: ars('2000000') }),
  createTransaction({
    id: 't3',
    type: 'fd_constitution',
    bookedOn: day,
    lines: [
      { accountId: accounts.galicia.id, amount: ars('-5000000') },
      { accountId: accounts.fdNacion.id, amount: ars('5000000') },
    ],
  }),
  createTransaction({
    id: 't4',
    type: 'pending_recognition',
    bookedOn: day,
    lines: [
      { accountId: accounts.pendingInterest.id, amount: ars('1400000') },
      { accountId: accounts.interestIncome.id, amount: ars('-1400000') },
    ],
  }),
  postLoanOut({ id: 't5', bookedOn: day, from: accounts.mercadoPago, receivable: accounts.pendingLoans, amount: ars('1000000') }),
];

describe('patrimonyFromLedger', () => {
  it('classifies every asset account exactly once', () => {
    const summary = patrimonyFromLedger(allAccounts, ledger, 'ARS');
    expect(summary.available).toEqual(ars('6000000'));
    expect(summary.investments).toEqual(ars('5000000'));
    expect(summary.pendingInterest).toEqual(ars('1400000'));
    expect(summary.pendingLoans).toEqual(ars('1000000'));
    expect(summary.total).toEqual(ars('13400000'));
  });

  it('is zero for an empty ledger', () => {
    expect(patrimonyFromLedger(allAccounts, [], 'ARS').total).toEqual(ars('0'));
  });

  it('never adds foreign-currency balances without a rate (ADR 0017): it reports them instead', () => {
    const openingUsd: Account = { id: 'acc-opening-usd', kind: 'equity', currency: 'USD', systemRole: 'opening_balance' };
    const usdOpening = createTransaction({
      id: 't6',
      type: 'opening_balance',
      bookedOn: day,
      lines: [
        { accountId: accounts.usdCash.id, amount: fromMajor('100', 'USD') },
        { accountId: openingUsd.id, amount: fromMajor('-100', 'USD') },
      ],
    });
    const summary = patrimonyFromLedger([...allAccounts, openingUsd], [...ledger, usdOpening], 'ARS');
    expect(summary.total).toEqual(ars('13400000'));
    expect(summary.excludedCurrencies).toEqual(['USD']);
  });

  it('refuses an account list with repeated ids instead of counting an asset twice', () => {
    const balances = new Map([[accounts.galicia.id, ars('100')]]);
    expectDomainError(() => computePatrimony([accounts.galicia, accounts.galicia], balances, 'ARS'), 'DUPLICATE_ACCOUNT');
  });

  it('rejects receivable accounts without a pending role', () => {
    const rogue: Account = { id: 'acc-rogue', kind: 'receivable', currency: 'ARS' };
    const tx = createTransaction({
      id: 't7',
      type: 'transfer',
      bookedOn: day,
      lines: [
        { accountId: accounts.galicia.id, amount: ars('-1') },
        { accountId: rogue.id, amount: ars('1') },
      ],
    });
    expectDomainError(() => patrimonyFromLedger([...allAccounts, rogue], [...ledger, tx], 'ARS'), 'INVALID_ACCOUNT_KIND');
  });
});
