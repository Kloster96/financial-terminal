import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DomainError, fromMajor, localDate, postTransfer, type Account } from '../../core';
import { addCashAccount, createTestDb, uuid } from '../__fixtures__/db';
import type { Database } from '../db/connection';
import { listTransactions, insertTransaction } from '../db/repositories/ledger';
import { IdempotencyConflictError, InvalidOperationIdError, runOperation } from './operations';

const day = localDate('2026-11-12');
let db: Database;
let a: Account;
let b: Account;

beforeEach(() => {
  db = createTestDb();
  a = addCashAccount(db, 'a');
  b = addCashAccount(db, 'b');
});

function transfer(opId: string, amount: string) {
  return () => {
    insertTransaction(db, postTransfer({ id: opId, bookedOn: day, from: a, to: b, amount: fromMajor(amount, 'ARS') }));
    return { transactionId: opId, amount };
  };
}

describe('runOperation', () => {
  it('applies an operation once and replays the stored response on retry', () => {
    const op = { opId: uuid(1), kind: 'transfer', payload: { amount: '500000' } };
    const first = runOperation(db, op, transfer(op.opId, '500000'));
    const apply = vi.fn(transfer(op.opId, '500000'));
    const retry = runOperation(db, op, apply);

    expect(first).toEqual({ replayed: false, result: { transactionId: op.opId, amount: '500000' } });
    expect(retry).toEqual({ replayed: true, result: { transactionId: op.opId, amount: '500000' } });
    expect(apply).not.toHaveBeenCalled();
    expect(listTransactions(db)).toHaveLength(1);
  });

  it('treats payloads with the same content in a different key order as the same request', () => {
    runOperation(db, { opId: uuid(1), kind: 'transfer', payload: { amount: '1', note: 'x' } }, transfer(uuid(1), '1'));
    const retry = runOperation(db, { opId: uuid(1), kind: 'transfer', payload: { note: 'x', amount: '1' } }, transfer(uuid(1), '1'));
    expect(retry.replayed).toBe(true);
  });

  it('rejects reusing an operation id with a different payload, writing nothing', () => {
    runOperation(db, { opId: uuid(1), kind: 'transfer', payload: { amount: '1' } }, transfer(uuid(1), '1'));
    expect(() => runOperation(db, { opId: uuid(1), kind: 'transfer', payload: { amount: '2' } }, transfer(uuid(1), '2'))).toThrow(
      IdempotencyConflictError,
    );
    expect(listTransactions(db)).toHaveLength(1);
  });

  it('rolls back a domain rejection, records it, and replays the same rejection on retry', () => {
    const op = { opId: uuid(2), kind: 'transfer', payload: { amount: '0' } };
    const apply = vi.fn(transfer(op.opId, '0'));

    expect(() => runOperation(db, op, apply)).toThrow(DomainError);
    let replayed: unknown;
    try {
      runOperation(db, op, apply);
    } catch (error) {
      replayed = error;
    }
    expect(replayed).toBeInstanceOf(DomainError);
    expect((replayed as DomainError).code).toBe('INVALID_AMOUNT');
    expect(apply).toHaveBeenCalledTimes(1);
    expect(listTransactions(db)).toEqual([]);
  });

  it('does not record unexpected failures, so a later retry can succeed', () => {
    const op = { opId: uuid(3), kind: 'transfer', payload: { amount: '1' } };
    expect(() =>
      runOperation(db, op, () => {
        insertTransaction(db, postTransfer({ id: op.opId, bookedOn: day, from: a, to: b, amount: fromMajor('1', 'ARS') }));
        throw new Error('disk hiccup');
      }),
    ).toThrow('disk hiccup');
    expect(listTransactions(db)).toEqual([]);
    expect(runOperation(db, op, transfer(op.opId, '1')).replayed).toBe(false);
  });

  it('requires a UUID operation id', () => {
    expect(() => runOperation(db, { opId: 'not-a-uuid', kind: 'transfer', payload: {} }, () => ({}))).toThrow(InvalidOperationIdError);
  });
});
