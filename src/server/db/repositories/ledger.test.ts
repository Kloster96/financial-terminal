import { beforeEach, describe, expect, it } from 'vitest';
import {
  computePatrimony,
  fromMajor,
  localDate,
  postOpeningBalance,
  postTransfer,
  reverseTransaction,
  type Account,
  type Transaction,
} from '../../../core';
import { addCashAccount, createTestDb } from '../../__fixtures__/db';
import type { Database } from '../connection';
import { inTransaction } from '../transaction';
import { getSystemAccount, listAccounts, toCurrency } from './accounts';
import { accountBalances, insertTransaction, LedgerIntegrityError, listTransactions } from './ledger';

const ars = (major: string) => fromMajor(major, 'ARS');
const day = localDate('2026-11-12');

let db: Database;
let galicia: Account;
let mercadoPago: Account;
let opening: Account;

beforeEach(() => {
  db = createTestDb();
  galicia = addCashAccount(db, 'galicia');
  mercadoPago = addCashAccount(db, 'mp');
  opening = getSystemAccount(db, 'opening_balance', 'ARS');
});

const save = (tx: Transaction) => inTransaction(db, () => insertTransaction(db, tx));

describe('accounts repository', () => {
  it('maps rows to core accounts, including system roles', () => {
    expect(opening).toEqual({ id: 'sys-ARS-opening_balance', kind: 'equity', currency: 'ARS', systemRole: 'opening_balance' });
    expect(galicia).toEqual({ id: 'galicia', kind: 'cash', currency: 'ARS' });
    // 2 cash accounts + 7 ARS and 7 USD system accounts (migration 003).
    expect(listAccounts(db)).toHaveLength(16);
  });

  it('refuses currencies the core does not support instead of casting them', () => {
    expect(() => toCurrency('BTC')).toThrow(/Unsupported currency/);
  });

  it('fails loudly when a system account is missing', () => {
    expect(() => getSystemAccount(db, 'opening_balance', 'EUR')).toThrow(/opening_balance/);
  });
});

describe('ledger repository', () => {
  it('stores transactions and derives exact balances with SQL', () => {
    save(postOpeningBalance({ id: 't1', bookedOn: day, account: galicia, openingAccount: opening, amount: ars('1000000') }));
    save(postTransfer({ id: 't2', bookedOn: day, from: galicia, to: mercadoPago, amount: ars('250000.55') }));

    const balances = accountBalances(db);
    expect(balances.get('galicia')).toEqual(ars('749999.45'));
    expect(balances.get('mp')).toEqual(ars('250000.55'));
    expect(computePatrimony(listAccounts(db), balances, 'ARS').total).toEqual(ars('1000000'));
  });

  it('round-trips transactions back into core objects', () => {
    const original = postTransfer({ id: 't1', bookedOn: day, description: 'Savings', from: galicia, to: mercadoPago, amount: ars('10') });
    save(original);
    const reversal = reverseTransaction(original, { id: 't2', bookedOn: day }, [original]);
    save(reversal);
    expect(listTransactions(db)).toEqual([original, reversal]);
  });

  it('refuses an unbalanced transaction even if it bypassed the core, and rolls everything back', () => {
    const forged: Transaction = {
      id: 't1',
      type: 'transfer',
      bookedOn: day,
      description: '',
      lines: [
        { accountId: 'galicia', amount: ars('-100') },
        { accountId: 'mp', amount: ars('99') },
      ],
    };
    expect(() => save(forged)).toThrow(LedgerIntegrityError);
    expect(listTransactions(db)).toEqual([]);
  });

  it('refuses to write outside a database transaction', () => {
    const tx = postTransfer({ id: 't1', bookedOn: day, from: galicia, to: mercadoPago, amount: ars('1') });
    expect(() => insertTransaction(db, tx)).toThrow(/inside a database transaction/);
  });
});

describe('inTransaction', () => {
  it('commits on success and returns the result', () => {
    expect(inTransaction(db, () => 42)).toBe(42);
  });

  it('rolls back on error', () => {
    expect(() =>
      inTransaction(db, () => {
        addCashAccount(db, 'temp');
        throw new Error('boom');
      }),
    ).toThrow('boom');
    expect(listAccounts(db).some((a) => a.id === 'temp')).toBe(false);
  });

  it('refuses nesting', () => {
    expect(() => inTransaction(db, () => inTransaction(db, () => 1))).toThrow(/nested/);
  });
});
