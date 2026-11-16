import type { Database } from '../connection';

export interface BackupRun {
  id: number;
  startedAt: string;
  finishedAt: string | null;
  path: string | null;
  sizeBytes: number | null;
  status: 'running' | 'succeeded' | 'failed';
  error: string | null;
}

const toRun = (row: Record<string, unknown>): BackupRun => ({
  id: Number(row.id),
  startedAt: row.started_at as string,
  finishedAt: row.finished_at as string | null,
  path: row.path as string | null,
  sizeBytes: row.size_bytes === null ? null : Number(row.size_bytes),
  status: row.status as BackupRun['status'],
  error: row.error as string | null,
});

export function startBackupRun(db: Database, now: Date): number {
  return Number(db.prepare("INSERT INTO backup_runs (started_at, status) VALUES (?, 'running') RETURNING id").get(now.toISOString())?.id);
}

export function finishBackupRun(db: Database, id: number, outcome: { path?: string; sizeBytes?: number; error?: string }, now: Date): void {
  db.prepare('UPDATE backup_runs SET finished_at = ?, status = ?, path = ?, size_bytes = ?, error = ? WHERE id = ?').run(
    now.toISOString(),
    outcome.error === undefined ? 'succeeded' : 'failed',
    outcome.path ?? null,
    outcome.sizeBytes ?? null,
    outcome.error ?? null,
    id,
  );
}

export function lastBackupRun(db: Database, status?: BackupRun['status']): BackupRun | undefined {
  const row = (
    status
      ? db.prepare('SELECT * FROM backup_runs WHERE status = ? ORDER BY started_at DESC, id DESC LIMIT 1').get(status)
      : db.prepare('SELECT * FROM backup_runs ORDER BY started_at DESC, id DESC LIMIT 1').get()
  ) as Record<string, unknown> | undefined;
  return row ? toRun(row) : undefined;
}

export function backupSettings(db: Database): { dir: string | null; keep: number } {
  const row = db.prepare('SELECT backup_dir, backup_keep FROM app_settings WHERE id = 1').get() as { backup_dir: string | null; backup_keep: bigint };
  return { dir: row.backup_dir, keep: Number(row.backup_keep) };
}

export function setBackupSettings(db: Database, settings: { dir: string | null; keep: number }, now: Date): void {
  db.prepare('UPDATE app_settings SET backup_dir = ?, backup_keep = ?, updated_at = ? WHERE id = 1').run(settings.dir, settings.keep, now.toISOString());
}
