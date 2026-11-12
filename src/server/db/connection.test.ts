import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { openDatabase } from './connection';

const tempDirs: string[] = [];
afterEach(() => {
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe('openDatabase', () => {
  it('enforces foreign keys on every connection', () => {
    const db = openDatabase(':memory:');
    expect(db.prepare('PRAGMA foreign_keys').get()).toEqual({ foreign_keys: 1n });
  });

  it('reads integers as bigint so money never passes through number', () => {
    const db = openDatabase(':memory:');
    expect(db.prepare('SELECT 9007199254740993 AS n').get()).toEqual({ n: 9007199254740993n });
  });

  it('waits for locks instead of failing immediately', () => {
    const db = openDatabase(':memory:');
    const row = db.prepare('PRAGMA busy_timeout').get() as { timeout: bigint };
    expect(row.timeout).toBeGreaterThanOrEqual(5000n);
  });

  it('uses WAL journaling for file databases', () => {
    const dir = mkdtempSync(join(tmpdir(), 'ft-db-'));
    tempDirs.push(dir);
    const db = openDatabase(join(dir, 'test.db'));
    expect(db.prepare('PRAGMA journal_mode').get()).toEqual({ journal_mode: 'wal' });
    db.close();
  });
});
