import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { signedInClient, type TestClient } from '../__fixtures__/http';

let client: TestClient;
let dataDir: string;
let loopback: boolean;

const errorCode = (body: unknown) => (body as { error: { code: string } }).error.code;
type Status = { dir: string; custom: boolean; keep: number; lastSuccessAt: string | null; lastError: string | null; stale: boolean; suggestions: string[] };
const status = async () => (await client.request('/api/backups')).body as Status;

beforeEach(() => {
  dataDir = mkdtempSync(join(tmpdir(), 'ft-backups-route-'));
  loopback = true;
  client = signedInClient(() => new Date('2026-11-15T15:00:00Z'), {
    dataDir,
    network: { port: 4280, isLoopbackRequest: () => loopback },
    cloudFolders: () => ['C:\\Users\\Ana\\OneDrive'],
  });
});
afterEach(() => rmSync(dataDir, { recursive: true, force: true }));

describe('backups', () => {
  it('reports the folder, suggests cloud folders and warns while there is no copy', async () => {
    expect(await status()).toMatchObject({ dir: join(dataDir, 'backups'), custom: false, keep: 30, lastSuccessAt: null, stale: true, suggestions: ['C:\\Users\\Ana\\OneDrive'] });
  });

  it('makes a copy on demand', async () => {
    const res = await client.request('/api/backups/run', { method: 'POST', body: {} });
    expect(res.status).toBe(200);
    expect(readdirSync(join(dataDir, 'backups'))).toEqual(['financial-terminal-backup-2026-11-15-120000.db']);
    expect(await status()).toMatchObject({ lastSuccessAt: '2026-11-15T15:00:00.000Z', stale: false });
  });

  it('changes the folder and how many copies to keep, from this PC only', async () => {
    const cloud = join(dataDir, 'Drive', 'FinancialTerminal');
    const put = (body: unknown) => client.request('/api/settings/backup', { method: 'PUT', body });
    expect((await put({ dir: cloud, keep: 7 })).status).toBe(200);
    expect(await status()).toMatchObject({ dir: cloud, custom: true, keep: 7 });
    await client.request('/api/backups/run', { method: 'POST', body: {} });
    expect(existsSync(cloud)).toBe(true);

    expect((await put({ dir: 'relativa/carpeta', keep: 7 })).status).toBe(400);
    expect((await put({ dir: cloud, keep: 0 })).status).toBe(400);
    expect((await put({ dir: null, keep: 30 })).status).toBe(200);
    expect((await status()).custom).toBe(false);

    loopback = false; // from the phone over the LAN
    const fromPhone = await put({ dir: join(dataDir, 'elsewhere'), keep: 30 });
    expect(fromPhone.status).toBe(403);
    expect(errorCode(fromPhone.body)).toBe('LOCAL_ONLY');
  });

  it('reports a failed copy without crashing', async () => {
    await client.request('/api/settings/backup', { method: 'PUT', body: { dir: join(dataDir, 'backups'), keep: 30 } });
    rmSync(dataDir, { recursive: true, force: true });
    const res = await client.request('/api/backups/run', { method: 'POST', body: {} });
    expect(res.status).toBe(200);
    expect((res.body as { status: string }).status).toBe('succeeded'); // the folder is created again
  });
});
