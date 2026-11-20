import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestDb } from './__fixtures__/db';
import { createApp } from './app';
import { embeddedWebAssets, fsWebAssets } from './web-assets';

let root: string;
let webDir: string;

beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), 'ft-web-'));
  webDir = join(root, 'web');
  mkdirSync(join(webDir, 'assets'), { recursive: true });
  writeFileSync(join(webDir, 'index.html'), '<!doctype html><title>Financial Terminal</title>');
  writeFileSync(join(webDir, 'assets', 'app-3f2a1b.js'), 'console.log(1)');
  writeFileSync(join(root, 'secret.txt'), 'outside the web root');
});
afterAll(() => rmSync(root, { recursive: true, force: true }));

const get = (path: string) => createApp({ db: createTestDb(), webAssets: fsWebAssets(webDir) }).request(path, { headers: { Host: 'localhost:4280' } });

describe('web assets', () => {
  it('serves index.html at the root without caching it', async () => {
    const res = await get('/');
    expect(res.status).toBe(200);
    expect(res.headers.get('Content-Type')).toContain('text/html');
    expect(res.headers.get('Cache-Control')).toBe('no-cache');
    expect(await res.text()).toContain('Financial Terminal');
  });

  it('serves hashed assets with a long-lived cache and the right type', async () => {
    const res = await get('/assets/app-3f2a1b.js');
    expect(res.headers.get('Content-Type')).toContain('text/javascript');
    expect(res.headers.get('Cache-Control')).toBe('public, max-age=31536000, immutable');
  });

  it('falls back to index.html for client-side routes', async () => {
    const res = await get('/movimientos');
    expect(res.status).toBe(200);
    expect(await res.text()).toContain('Financial Terminal');
  });

  it.each(['/../secret.txt', '/%2e%2e/secret.txt', '/assets/..%2f..%2fsecret.txt'])('never serves files outside the web root (%s)', async (path) => {
    const res = await get(path);
    expect(await res.text()).not.toContain('outside the web root');
  });

  it('answers a missing asset with 404 instead of the app shell', async () => {
    expect((await get('/assets/missing.js')).status).toBe(404);
  });

  it('keeps the security headers on static responses', async () => {
    expect((await get('/')).headers.get('Content-Security-Policy')).toContain("default-src 'self'");
  });

  it('does not let static files shadow the API', async () => {
    expect((await get('/api/health')).headers.get('Content-Type')).toContain('application/json');
  });
});

describe('embedded web assets (single executable)', () => {
  const files: Record<string, string> = {
    'web/index.html': '<!doctype html><title>Embedded</title>',
    'web/assets/app-3f2a1b.js': 'console.log(2)',
    'secret.txt': 'not part of the frontend',
  };
  const lookup = (key: string) => {
    const text = files[key];
    return text === undefined ? undefined : new TextEncoder().encode(text).buffer;
  };
  const read = async (path: string) => {
    const file = await embeddedWebAssets(lookup).read(path);
    return file && new TextDecoder().decode(file);
  };

  it('reads the frontend files embedded under web/', async () => {
    expect(await read('/index.html')).toContain('Embedded');
    expect(await read('/assets/app-3f2a1b.js')).toBe('console.log(2)');
  });

  it('answers null for a file that was not embedded', async () => {
    expect(await read('/assets/missing.js')).toBeNull();
  });

  it.each(['/../secret.txt', '/assets/../../secret.txt'])('never reads embedded files outside web/ (%s)', async (path) => {
    expect(await read(path)).toBeNull();
  });

  it('serves the SPA through the same routes as the files on disk', async () => {
    const res = await createApp({ db: createTestDb(), webAssets: embeddedWebAssets(lookup) }).request('/movimientos', { headers: { Host: 'localhost:4280' } });
    expect(res.status).toBe(200);
    expect(await res.text()).toContain('Embedded');
  });
});
