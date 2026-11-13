import { describe, expect, it } from 'vitest';
import { accounts, allAccounts, ars, d } from '../__fixtures__/accounts';
import { expectDomainError } from '../__fixtures__/assertions';
import { fromMajor } from '../money/money';
import { computeBalances, createTransaction, isReversibleType, reverseTransaction } from './ledger';

const opening = createTransaction({
  id: 'tx-1',
  type: 'opening_balance',
  bookedOn: d('2026-01-01'),
  lines: [
    { accountId: accounts.galicia.id, amount: ars('1000') },
    { accountId: accounts.opening.id, amount: ars('-1000') },
  ],
});

describe('createTransaction', () => {
  it('accepts balanced transactions and defaults the description', () => {
    expect(opening.lines).toHaveLength(2);
    expect(opening.description).toBe('');
  });

  it('rejects lines that do not sum to zero', () => {
    expectDomainError(
      () =>
        createTransaction({
          id: 'tx-x',
          type: 'income',
          bookedOn: d('2026-01-01'),
          lines: [
            { accountId: accounts.galicia.id, amount: ars('1000') },
            { accountId: accounts.income.id, amount: ars('-999') },
          ],
        }),
      'UNBALANCED_TRANSACTION',
    );
  });

  it('rejects a single line', () => {
    expectDomainError(
      () =>
        createTransaction({
          id: 'tx-x',
          type: 'income',
          bookedOn: d('2026-01-01'),
          lines: [{ accountId: accounts.galicia.id, amount: ars('1000') }],
        }),
      'UNBALANCED_TRANSACTION',
    );
  });

  it('rejects zero-amount lines', () => {
    expectDomainError(
      () =>
        createTransaction({
          id: 'tx-x',
          type: 'income',
          bookedOn: d('2026-01-01'),
          lines: [
            { accountId: accounts.galicia.id, amount: ars('0') },
            { accountId: accounts.income.id, amount: ars('0') },
          ],
        }),
      'INVALID_AMOUNT',
    );
  });

  it('requires balance per currency, not across currencies', () => {
    expectDomainError(
      () =>
        createTransaction({
          id: 'tx-x',
          type: 'fx_exchange',
          bookedOn: d('2026-01-01'),
          lines: [
            { accountId: accounts.galicia.id, amount: ars('1000') },
            { accountId: accounts.usdCash.id, amount: fromMajor('-1000', 'USD') },
          ],
        }),
      'UNBALANCED_TRANSACTION',
    );
  });

  it('freezes lines deeply so a validated transaction cannot be unbalanced later', () => {
    const lines = [
      { accountId: accounts.galicia.id, amount: ars('1') },
      { accountId: accounts.income.id, amount: ars('-1') },
    ];
    const tx = createTransaction({ id: 'tx-x', type: 'income', bookedOn: d('2026-01-01'), lines });
    lines[0] = { accountId: accounts.galicia.id, amount: ars('999') };
    (lines[1] as { amount: unknown }).amount = ars('-999');
    expect(tx.lines[0]?.amount).toEqual(ars('1'));
    expect(tx.lines[1]?.amount).toEqual(ars('-1'));
    expect(Object.isFrozen(tx.lines[0])).toBe(true);
  });

  it('rejects the same account on two lines', () => {
    expectDomainError(
      () =>
        createTransaction({
          id: 'tx-x',
          type: 'transfer',
          bookedOn: d('2026-01-01'),
          lines: [
            { accountId: accounts.galicia.id, amount: ars('5') },
            { accountId: accounts.galicia.id, amount: ars('-5') },
          ],
        }),
      'DUPLICATE_ACCOUNT',
    );
  });

  it('only allows reversesId on reversal transactions', () => {
    expectDomainError(
      () =>
        createTransaction({
          id: 'tx-x',
          type: 'income',
          bookedOn: d('2026-01-01'),
          reversesId: 'tx-1',
          lines: opening.lines,
        }),
      'INVALID_TRANSACTION',
    );
  });
});

describe('computeBalances', () => {
  it('derives balances from lines, with zero for untouched accounts', () => {
    const balances = computeBalances(allAccounts, [opening]);
    expect(balances.get(accounts.galicia.id)).toEqual(ars('1000'));
    expect(balances.get(accounts.opening.id)).toEqual(ars('-1000'));
    expect(balances.get(accounts.mercadoPago.id)).toEqual(ars('0'));
  });

  it('rejects lines on unknown accounts', () => {
    const orphan = createTransaction({
      id: 'tx-x',
      type: 'transfer',
      bookedOn: d('2026-01-01'),
      lines: [
        { accountId: 'acc-ghost', amount: ars('-1') },
        { accountId: accounts.galicia.id, amount: ars('1') },
      ],
    });
    expectDomainError(() => computeBalances(allAccounts, [orphan]), 'UNKNOWN_ACCOUNT');
  });

  it('rejects lines whose currency differs from the account currency', () => {
    const wrongCurrency = createTransaction({
      id: 'tx-x',
      type: 'transfer',
      bookedOn: d('2026-01-01'),
      lines: [
        { accountId: accounts.galicia.id, amount: fromMajor('-1', 'USD') },
        { accountId: accounts.mercadoPago.id, amount: fromMajor('1', 'USD') },
      ],
    });
    expectDomainError(() => computeBalances(allAccounts, [wrongCurrency]), 'CURRENCY_MISMATCH');
  });
});

describe('reverseTransaction', () => {
  const reversal = reverseTransaction(opening, { id: 'tx-2', bookedOn: d('2026-01-02') }, [opening]);

  it('negates every line so the net effect is zero', () => {
    const balances = computeBalances(allAccounts, [opening, reversal]);
    expect(balances.get(accounts.galicia.id)).toEqual(ars('0'));
    expect(balances.get(accounts.opening.id)).toEqual(ars('0'));
  });

  it('links the reversal to the original', () => {
    expect(reversal.type).toBe('reversal');
    expect(reversal.reversesId).toBe('tx-1');
  });

  it('refuses to reverse the same transaction twice', () => {
    expectDomainError(
      () => reverseTransaction(opening, { id: 'tx-3', bookedOn: d('2026-01-03') }, [opening, reversal]),
      'ALREADY_REVERSED',
    );
  });

  it.each(['fd_constitution', 'fd_maturity', 'fd_renewal', 'loan_out', 'pending_recognition', 'pending_credit'] as const)(
    'refuses a raw reversal of %s, whose entity state would drift from the ledger',
    (type) => {
      const tx = createTransaction({ id: 'tx-e', type, bookedOn: d('2026-01-01'), lines: opening.lines });
      expectDomainError(() => reverseTransaction(tx, { id: 'tx-r', bookedOn: d('2026-01-02') }, [tx]), 'NOT_REVERSIBLE');
    },
  );

  it('tells which types can be reversed directly', () => {
    expect(isReversibleType('transfer')).toBe(true);
    expect(isReversibleType('fd_maturity')).toBe(false);
    expect(isReversibleType('reversal')).toBe(false);
  });

  it('refuses to reverse a reversal', () => {
    expectDomainError(
      () => reverseTransaction(reversal, { id: 'tx-3', bookedOn: d('2026-01-03') }, [opening, reversal]),
      'CANNOT_REVERSE_REVERSAL',
    );
  });
});
