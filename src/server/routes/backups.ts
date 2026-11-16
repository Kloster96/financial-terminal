import type { Context } from 'hono';
import { Hono } from 'hono';
import { isAbsolute } from 'node:path';
import { backupSettingsSchema, type BackupStatusDto } from '../../shared/schemas/backup';
import type { Database } from '../db/connection';
import { setBackupSettings } from '../db/repositories/backups';
import { HttpError, parseBody } from '../http/errors';
import type { AppEnv } from '../http/session';
import { backupStatus, runBackup } from '../services/backup';

export interface BackupDeps {
  readonly dataDir: string;
  readonly isLoopbackRequest: (c: Context) => boolean;
  readonly cloudFolders: () => string[];
}

export function backupRoutes(db: Database, now: () => Date, deps: BackupDeps): Hono<AppEnv> {
  const routes = new Hono<AppEnv>();
  const status = (): BackupStatusDto => ({ ...backupStatus(db, now(), deps.dataDir), suggestions: deps.cloudFolders() });

  routes.get('/backups', (c) => c.json(status()));

  // A copy on demand. VACUUM INTO cannot run inside a transaction, so this write is not an
  // idempotent operation; repeating it only makes another dated copy.
  routes.post('/backups/run', (c) => {
    const { dir, keep } = status();
    return c.json(runBackup(db, { dir, keep, now: now() }));
  });

  // Where the server writes files is decided on the PC only: from the LAN it could point anywhere.
  routes.put('/settings/backup', async (c) => {
    if (!deps.isLoopbackRequest(c)) throw new HttpError(403, 'LOCAL_ONLY', 'The backup folder can only be changed on the PC running the app');
    const body = await parseBody(c, backupSettingsSchema);
    if (body.dir !== null && !isAbsolute(body.dir)) throw new HttpError(400, 'VALIDATION_ERROR', 'The backup folder must be an absolute path');
    setBackupSettings(db, body, now());
    return c.json(status());
  });

  return routes;
}
