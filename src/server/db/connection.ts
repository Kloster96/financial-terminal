import { DatabaseSync } from 'node:sqlite';

export type Database = DatabaseSync;

/**
 * Every connection is opened the same way: foreign keys on (SQLite ships them off),
 * integers read as bigint (money never passes through number) and a busy timeout.
 */
export function openDatabase(path: string): Database {
  const db = new DatabaseSync(path, {
    enableForeignKeyConstraints: true,
    readBigInts: true,
    timeout: 5000,
  });
  if (path !== ':memory:') {
    db.exec('PRAGMA journal_mode = WAL');
    db.exec('PRAGMA synchronous = NORMAL');
  }
  return db;
}
