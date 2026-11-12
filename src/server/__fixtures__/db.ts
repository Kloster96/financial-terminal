import type { Account } from '../../core';
import { openDatabase, type Database } from '../db/connection';
import { migrate } from '../db/migrate';
import { migrations } from '../db/migrations';
import { insertAccount } from '../db/repositories/accounts';

export function createTestDb(): Database {
  const db = openDatabase(':memory:');
  migrate(db, migrations);
  return db;
}

export function addCashAccount(db: Database, id: string, currency: Account['currency'] = 'ARS'): Account {
  return insertAccount(db, { id, kind: 'cash', name: id, currency });
}

export const uuid = (n: number): string => `00000000-0000-4000-8000-${n.toString().padStart(12, '0')}`;
