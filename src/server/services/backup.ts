import { mkdirSync, readdirSync, renameSync, rmSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { openDatabase, type Database } from '../db/connection';
import { backupSettings, finishBackupRun, lastBackupRun, startBackupRun } from '../db/repositories/backups';
import { getSettings } from '../db/repositories/settings';

const DAY_MS = 24 * 60 * 60 * 1000;
const STALE_AFTER_MS = 3 * DAY_MS;
const BACKUP_FILE = /^financial-terminal-backup-\d{4}-\d{2}-\d{2}-\d{6}\.db$/;

/** Only files with this exact pattern are ever deleted when pruning (ADR 0015). */
export const isBackupFile = (name: string): boolean => BACKUP_FILE.test(name);

/** Local date and time in the user's time zone, so the file names match the user's clock. */
function stamp(now: Date, timeZone: string): string {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' })
      .formatToParts(now)
      .map((p) => [p.type, p.value]),
  );
  return `${parts.year}-${parts.month}-${parts.day}-${parts.hour}${parts.minute}${parts.second}`;
}

export type BackupResult = { status: 'succeeded'; file: string; path: string } | { status: 'failed'; error: string };

/**
 * A consistent snapshot (VACUUM INTO, never a file copy) written to a temporary name, verified with
 * integrity_check and only then renamed: a synced cloud folder never uploads a partial copy.
 */
export function runBackup(db: Database, options: { dir: string; keep: number; now: Date }): BackupResult {
  const run = startBackupRun(db, options.now);
  const file = `financial-terminal-backup-${stamp(options.now, getSettings(db).timezone)}.db`;
  const temporary = join(options.dir, `.${file}.tmp`);
  try {
    mkdirSync(options.dir, { recursive: true });
    rmSync(temporary, { force: true });
    db.prepare('VACUUM INTO ?').run(temporary);
    const copy = openDatabase(temporary);
    try {
      const check = copy.prepare('PRAGMA integrity_check').get() as { integrity_check: string };
      if (check.integrity_check !== 'ok') throw new Error(`The copy failed the integrity check: ${check.integrity_check}`);
      copy.exec('PRAGMA journal_mode = DELETE'); // a single self-contained file, no -wal/-shm beside it
    } finally {
      copy.close();
    }
    const path = join(options.dir, file);
    renameSync(temporary, path);
    prune(options.dir, options.keep);
    finishBackupRun(db, run, { path, sizeBytes: statSync(path).size }, options.now);
    return { status: 'succeeded', file, path };
  } catch (error) {
    try {
      rmSync(temporary, { force: true });
    } catch {
      // the folder itself may be the problem (e.g. a file with that name): report the original error
    }
    const message = (error as Error).message;
    finishBackupRun(db, run, { error: message }, options.now);
    return { status: 'failed', error: message };
  }
}

function prune(dir: string, keep: number): void {
  const files = readdirSync(dir).filter(isBackupFile).sort().reverse(); // names sort by date
  for (const old of files.slice(keep)) rmSync(join(dir, old), { force: true });
}

/** At startup and every 24 h while the app runs: due when the last successful copy is a day old. */
export function isBackupDue(db: Database, now: Date): boolean {
  const last = lastBackupRun(db, 'succeeded');
  return !last || now.getTime() - Date.parse(last.startedAt) >= DAY_MS;
}

export interface BackupStatus {
  /** The folder copies go to: the chosen one, or a backups folder next to the data. */
  dir: string;
  custom: boolean;
  keep: number;
  lastSuccessAt: string | null;
  lastSuccessFile: string | null;
  lastError: string | null;
  /** More than 3 days without a successful copy: the UI warns. */
  stale: boolean;
}

export function backupStatus(db: Database, now: Date, dataDir: string): BackupStatus {
  const settings = backupSettings(db);
  const success = lastBackupRun(db, 'succeeded');
  const last = lastBackupRun(db);
  return {
    dir: settings.dir ?? join(dataDir, 'backups'),
    custom: settings.dir !== null,
    keep: settings.keep,
    lastSuccessAt: success?.startedAt ?? null,
    lastSuccessFile: success?.path ?? null,
    lastError: last?.status === 'failed' ? last.error : null,
    stale: !success || now.getTime() - Date.parse(success.startedAt) > STALE_AFTER_MS,
  };
}

/** The scheduled job: back up if due, to the configured folder. */
export function backupIfDue(db: Database, now: Date, dataDir: string): BackupResult | null {
  if (!isBackupDue(db, now)) return null;
  const { dir, keep } = backupStatus(db, now, dataDir);
  return runBackup(db, { dir, keep, now });
}
