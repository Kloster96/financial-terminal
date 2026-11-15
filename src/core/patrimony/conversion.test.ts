import { describe, expect, it } from 'vitest';
import { accounts, allAccounts, ars, d } from '../__fixtures__/accounts';
import { expectDomainError } from '../__fixtures__/assertions';
import { createTransaction } from '../ledger/ledger';
import { postCurrencyExchange, postOpeningBalance } from '../ledger/postings';
import type { Account } from '../ledger/types';
import { fromMajor } from '../money/money';
import { patrimonyFromLedger } from './patrimony';

const usd = (major: string) => fromMajor(major, 'USD');
const day = d('2026-11-15');
const openingUsd: Account = { id: 'acc-opening-usd', kind: 'equity', currency: 'USD', systemRole: 'opening_balance' };
const fxArs: Account = { id: 'acc-fx-ars', kind: 'equity', currency: 'ARS', systemRole: 'fx_conversion' };
const fxUsd: Account = { id: 'acc-fx-usd', kind: 'equity', currency: 'USD', systemRole: 'fx_conversion' };
const all = [...allAccounts, openingUsd, fxArs, fxUsd];

const ledger = [
  postOpeningBalance({ id: 't1', bookedOn: day, account: accounts.galicia, openingAccount: accounts.opening, amount: ars('500000') }),
  createTransaction({
    id: 't2',
    type: 'opening_balance',
    bookedOn: day,
    lines: [
      { accountId: accounts.usdCash.id, amount: usd('1000') },
      { accountId: openingUsd.id, amount: usd('-1000') },
    ],
  }),
];

describe('patrimony in pesos and dollars', () => {
  it('converts dollar balances with the chosen rate', () => {
    const summary = patrimonyFromLedger(all, ledger, 'ARS', [{ from: 'USD', to: 'ARS', rate: '1575.50' }]);
    expect(summary.available).toEqual(ars('2075500'));
    expect(summary.total).toEqual(ars('2075500'));
    expect(summary.excludedCurrencies).toEqual([]);
  });

  it('leaves dollars out of the peso total, and says so, when there is no rate', () => {
    const summary = patrimonyFromLedger(all, ledger, 'ARS');
    expect(summary.total).toEqual(ars('500000'));
    expect(summary.excludedCurrencies).toEqual(['USD']);
  });

  it('rounds each converted total once, half up, to the cent', () => {
    const cent = createTransaction({
      id: 't3',
      type: 'opening_balance',
      bookedOn: day,
      lines: [
        { accountId: accounts.usdCash.id, amount: usd('0.01') },
        { accountId: openingUsd.id, amount: usd('-0.01') },
      ],
    });
    // 0.01 USD × 1575.5 = 15.755 ARS → 15.76
    expect(patrimonyFromLedger(all, [cent], 'ARS', [{ from: 'USD', to: 'ARS', rate: '1575.5' }]).total).toEqual(ars('15.76'));
  });

  it('rejects invalid rates', () => {
    expectDomainError(() => patrimonyFromLedger(all, ledger, 'ARS', [{ from: 'USD', to: 'ARS', rate: '-1' }]), 'INVALID_RATE');
  });
});

describe('postCurrencyExchange', () => {
  it('buys dollars: pesos out, dollars in, balanced per currency through the conversion accounts', () => {
    const tx = postCurrencyExchange({
      id: 'tx-fx',
      bookedOn: day,
      from: accounts.galicia,
      to: accounts.usdCash,
      fromAmount: ars('1580900'),
      toAmount: usd('1000'),
      fromConversion: fxArs,
      toConversion: fxUsd,
    });
    expect(tx.type).toBe('fx_exchange');
    expect(tx.lines).toEqual([
      { accountId: accounts.galicia.id, amount: ars('-1580900') },
      { accountId: fxArs.id, amount: ars('1580900') },
      { accountId: fxUsd.id, amount: usd('-1000') },
      { accountId: accounts.usdCash.id, amount: usd('1000') },
    ]);
  });

  it('requires two cash accounts in different currencies and matching conversion accounts', () => {
    const base = { id: 'x', bookedOn: day, fromAmount: ars('1'), toAmount: usd('1'), fromConversion: fxArs, toConversion: fxUsd };
    expectDomainError(() => postCurrencyExchange({ ...base, from: accounts.galicia, to: accounts.mercadoPago, toAmount: ars('1') }), 'CURRENCY_MISMATCH');
    expectDomainError(() => postCurrencyExchange({ ...base, from: accounts.pendingInterest, to: accounts.usdCash }), 'INVALID_ACCOUNT_KIND');
    expectDomainError(() => postCurrencyExchange({ ...base, from: accounts.galicia, to: accounts.usdCash, fromConversion: fxUsd }), 'CURRENCY_MISMATCH');
    expectDomainError(() => postCurrencyExchange({ ...base, from: accounts.galicia, to: accounts.usdCash, fromAmount: ars('0') }), 'INVALID_AMOUNT');
  });
});
