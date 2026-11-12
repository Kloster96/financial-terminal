import { Hono } from 'hono';
import type { Database } from './db/connection';
import { toErrorResponse } from './errors';

export interface AppDeps {
  readonly db: Database;
}

/** Composes the HTTP app. Kept free of I/O setup so tests can drive it with `app.request()`. */
export function createApp({ db }: AppDeps): Hono {
  const app = new Hono();
  const api = new Hono();

  api.get('/health', (c) => {
    const { user_version } = db.prepare('PRAGMA user_version').get() as { user_version: bigint };
    return c.json({ status: 'ok', schemaVersion: Number(user_version) });
  });

  app.route('/api', api);
  // Hono ignores notFound on mounted sub-apps, so the API 404 lives on the root app.
  app.notFound((c) =>
    c.req.path.startsWith('/api/')
      ? c.json({ error: { code: 'NOT_FOUND', message: 'Not found' } }, 404)
      : c.text('Not found', 404),
  );
  app.onError((error, c) => {
    const { status, body } = toErrorResponse(error);
    return c.json(body, status);
  });
  return app;
}
