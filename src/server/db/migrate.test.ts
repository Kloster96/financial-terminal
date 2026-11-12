import { describe, expect, it } from 'vitest';
import { openDatabase } from './connection';
import { MigrationError, migrate, type Migration } from './migrate';

const tables = (db: ReturnType<typeof openDatabase>) =>
  (db.prepare("SELECT name FROM sqlite_schema WHERE type = 'table' ORDER BY name").all() as { name: string }[]).map(
    (row) => row.name,
  );

const userVersion = (db: ReturnType<typeof openDatabase>) =>
  (db.prepare('PRAGMA user_version').get() as { user_version: bigint }).user_version;

const first: Migration = { version: 1, name: 'first', sql: 'CREATE TABLE a (id INTEGER PRIMARY KEY) STRICT;' };
const second: Migration = { version: 2, name: 'second', sql: 'CREATE TABLE b (id INTEGER PRIMARY KEY) STRICT;' };

describe('migrate', () => {
  it('applies pending migrations in order and records the schema version', () => {
    const db = openDatabase(':memory:');
    expect(migrate(db, [first, second])).toEqual([1, 2]);
    expect(tables(db)).toEqual(['a', 'b']);
    expect(userVersion(db)).toBe(2n);
  });

  it('is idempotent: a second run applies nothing', () => {
    const db = openDatabase(':memory:');
    migrate(db, [first, second]);
    expect(migrate(db, [first, second])).toEqual([]);
  });

  it('only applies migrations newer than the current version', () => {
    const db = openDatabase(':memory:');
    migrate(db, [first]);
    expect(migrate(db, [first, second])).toEqual([2]);
  });

  it('rolls back a failing migration entirely', () => {
    const db = openDatabase(':memory:');
    migrate(db, [first]);
    const broken: Migration = { version: 2, name: 'broken', sql: 'CREATE TABLE c (id INTEGER) STRICT; SELECT nope FROM missing;' };
    expect(() => migrate(db, [first, broken])).toThrow(MigrationError);
    expect(tables(db)).toEqual(['a']);
    expect(userVersion(db)).toBe(1n);
  });

  it('refuses a database created by a newer version of the app', () => {
    const db = openDatabase(':memory:');
    migrate(db, [first, second]);
    expect(() => migrate(db, [first])).toThrow(/newer/);
  });

  it('rejects migration lists with gaps or wrong order', () => {
    const db = openDatabase(':memory:');
    expect(() => migrate(db, [second])).toThrow(MigrationError);
    expect(() => migrate(db, [second, first])).toThrow(MigrationError);
  });
});
