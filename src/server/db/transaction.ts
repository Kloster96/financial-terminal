import type { Database } from './connection';

/**
 * Runs `fn` inside one write transaction. BEGIN IMMEDIATE takes the write lock up front,
 * so two requests can never interleave the read-validate-write of an operation.
 */
export function inTransaction<T>(db: Database, fn: () => T): T {
  if (db.isTransaction) {
    throw new Error('inTransaction cannot be nested; compose inside a single transaction instead');
  }
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

export function assertInTransaction(db: Database): void {
  if (!db.isTransaction) {
    throw new Error('Ledger writes must run inside a database transaction');
  }
}
