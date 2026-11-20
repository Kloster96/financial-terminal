import type { Hono } from 'hono';
import { readFile } from 'node:fs/promises';
import { extname, posix, resolve, sep } from 'node:path';

/**
 * Source of the compiled frontend: dist/web on disk, or the files embedded in the Windows single
 * executable (Stage 12).
 */
export interface WebAssets {
  read(path: string): Promise<Uint8Array | null>;
}

/** Reads the frontend embedded as SEA assets under `web/`; `lookup` answers undefined for a missing key. */
export function embeddedWebAssets(lookup: (key: string) => ArrayBuffer | undefined): WebAssets {
  return {
    async read(path) {
      const key = posix.normalize(`web/${path.replace(/^\/+/, '')}`);
      if (!key.startsWith('web/')) return null;
      const file = lookup(key);
      return file ? new Uint8Array(file) : null;
    },
  };
}

/** Reads files under `dir`, refusing any path that resolves outside it. */
export function fsWebAssets(dir: string): WebAssets {
  const root = resolve(dir);
  return {
    async read(path) {
      const target = resolve(root, `.${path}`);
      if (target !== root && !target.startsWith(root + sep)) return null;
      try {
        return await readFile(target);
      } catch {
        return null;
      }
    },
  };
}

const CONTENT_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.webmanifest': 'application/manifest+json',
};

const IMMUTABLE = 'public, max-age=31536000, immutable';

/**
 * Serves the SPA: real files as-is (hashed /assets/* cached forever), unknown extension-less
 * paths fall back to index.html so client-side routes survive a reload, missing files are 404.
 */
export function mountWebAssets(app: Hono, assets: WebAssets): void {
  app.get('*', async (c, next) => {
    const path = c.req.path;
    if (path === '/api' || path.startsWith('/api/')) return next();

    const file = path === '/' ? null : await assets.read(path);
    if (file) {
      const ext = extname(path);
      return c.body(file as Uint8Array<ArrayBuffer>, 200, {
        'Content-Type': CONTENT_TYPES[ext] ?? 'application/octet-stream',
        'Cache-Control': path.startsWith('/assets/') ? IMMUTABLE : 'no-cache',
      });
    }
    if (extname(path) !== '') return c.text('Not found', 404);

    const index = await assets.read('/index.html');
    if (!index) return c.text('Not found', 404);
    return c.body(index as Uint8Array<ArrayBuffer>, 200, { 'Content-Type': CONTENT_TYPES['.html'] as string, 'Cache-Control': 'no-cache' });
  });
}
