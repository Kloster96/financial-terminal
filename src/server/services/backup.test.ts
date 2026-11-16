import { existsSync, mkdtempSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openDatabase, type Database } from '../db/connection';
import { migrate } from '../db/migrate';
import { migrations } from '../db/migrations';
import { backupIfDue, backupStatus, isBackupFile, isBackupDue, runBackup } from './backup';

let dir: string;
let db: Database;
const at = (iso: string) => new Date(iso);

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'ft-backup-test-'));
  db = openDatabase(join(dir, 'financial-terminal.db'));
  migrate(db, migrations);
  db.prepare("INSERT INTO accounts (id, kind, name, currency) VALUES ('00000000-0000-4000-8000-000000000001', 'cash', 'Galicia', 'ARS')").run();
});
afterEach(() => {
  db.close();
  rmSync(dir, { recursive: true, force: true });
});

const backups = (folder: string) => readdirSync(folder).filter(isBackupFile).sort();

describe('runBackup (ADR 0015)', () => {
  it('writes a consistent, verified copy with the app name pattern and records the run', () => {
    const target = join(dir, 'Drive', 'FinancialTerminal');
    const result = runBackup(db, { dir: target, keep: 30, now: at('2026-11-15T15:04:05Z') });
    expect(result).toMatchObject({ status: 'succeeded', file: 'financial-terminal-backup-2026-11-15-120405.db' });
    expect(backups(target)).toEqual(['financial-terminal-backup-2026-11-15-120405.db']);
    expect(readdirSync(target).some((f) => f.endsWith('.tmp'))).toBe(false); // the cloud never sees a partial file

    const copy = openDatabase(join(target, (result as { file: string }).file));
    expect((copy.prepare("SELECT name FROM accounts WHERE id = '00000000-0000-4000-8000-000000000001'").get() as { name: string }).name).toBe('Galicia');
    copy.close();
    expect(backupStatus(db, at('2026-11-15T16:00:00Z'), dir)).toMatchObject({ lastSuccessAt: '2026-11-15T15:04:05.000Z', stale: false, lastError: null });
  });

  it('keeps the last N copies and never deletes files it did not create', () => {
    const target = join(dir, 'copias');
    for (let day = 10; day <= 13; day++) runBackup(db, { dir: target, keep: 2, now: at(`2026-11-${day}T15:00:00Z`) });
    writeFileSync(join(target, 'mis-notas.db'), 'not ours');
    runBackup(db, { dir: target, keep: 2, now: at('2026-11-14T15:00:00Z') });
    expect(backups(target)).toEqual(['financial-terminal-backup-2026-11-13-120000.db', 'financial-terminal-backup-2026-11-14-120000.db']);
    expect(existsSync(join(target, 'mis-notas.db'))).toBe(true);
  });

  it('records a failure, leaves no temporary file and keeps the previous copies', () => {
    const blocked = join(dir, 'not-a-folder');
    writeFileSync(blocked, 'a file where the folder should be');
    const result = runBackup(db, { dir: blocked, keep: 30, now: at('2026-11-15T15:00:00Z') });
    expect(result.status).toBe('failed');
    expect(statSync(blocked).isFile()).toBe(true);
    expect(backupStatus(db, at('2026-11-15T16:00:00Z'), dir)).toMatchObject({ lastSuccessAt: null, lastError: expect.any(String) });
  });
});

describe('when a backup is due and when to warn', () => {
  it('runs at startup and every 24 h; warns after 3 days without a successful copy', () => {
    expect(isBackupDue(db, at('2026-11-15T15:00:00Z'))).toBe(true); // never backed up
    runBackup(db, { dir: join(dir, 'b'), keep: 30, now: at('2026-11-15T15:00:00Z') });
    expect(isBackupDue(db, at('2026-11-16T14:59:00Z'))).toBe(false);
    expect(isBackupDue(db, at('2026-11-16T15:00:00Z'))).toBe(true);
    expect(backupStatus(db, at('2026-11-18T14:00:00Z'), dir).stale).toBe(false);
    expect(backupStatus(db, at('2026-11-18T16:00:00Z'), dir).stale).toBe(true);
  });

  it('defaults to a backups folder inside the data folder until the user picks one', () => {
    expect(backupStatus(db, at('2026-11-15T15:00:00Z'), dir).dir).toBe(join(dir, 'backups'));
    db.prepare('UPDATE app_settings SET backup_dir = ? WHERE id = 1').run(join(dir, 'OneDrive'));
    expect(backupStatus(db, at('2026-11-15T15:00:00Z'), dir).dir).toBe(join(dir, 'OneDrive'));
  });
});

describe('backupIfDue (the daily job)', () => {
  it('copies to the configured folder when due and does nothing otherwise', () => {
    expect(backupIfDue(db, at('2026-11-15T15:00:00Z'), dir)).toMatchObject({ status: 'succeeded' });
    expect(backups(join(dir, 'backups'))).toHaveLength(1);
    expect(backupIfDue(db, at('2026-11-15T20:00:00Z'), dir)).toBeNull();
    expect(backupIfDue(db, at('2026-11-16T15:00:00Z'), dir)).toMatchObject({ status: 'succeeded' });
    expect(backups(join(dir, 'backups'))).toHaveLength(2);
  });
});
