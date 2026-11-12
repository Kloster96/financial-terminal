import type { Database } from './connection';

export interface Migration {
  readonly version: number;
  readonly name: string;
  readonly sql: string;
}

export class MigrationError extends Error {
  override readonly name = 'MigrationError';
}

const currentVersion = (db: Database): number =>
  Number((db.prepare('PRAGMA user_version').get() as { user_version: bigint }).user_version);

/**
 * Applies pending migrations, each one atomically together with its `user_version` bump.
 * Returns the versions applied in this run.
 */
export function migrate(db: Database, migrations: readonly Migration[]): number[] {
  migrations.forEach((migration, index) => {
    if (migration.version !== index + 1) {
      throw new MigrationError(`Migrations must be numbered 1..n in order; found ${migration.version} at position ${index + 1}`);
    }
  });

  const current = currentVersion(db);
  if (current > migrations.length) {
    throw new MigrationError(`The database schema (v${current}) is newer than this app (v${migrations.length})`);
  }

  const applied: number[] = [];
  for (const migration of migrations.slice(current)) {
    db.exec('BEGIN IMMEDIATE');
    try {
      db.exec(migration.sql);
      db.exec(`PRAGMA user_version = ${migration.version}`);
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      throw new MigrationError(`Migration ${migration.version} (${migration.name}) failed: ${(error as Error).message}`, {
        cause: error,
      });
    }
    applied.push(migration.version);
  }
  return applied;
}
