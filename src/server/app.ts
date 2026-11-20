import { Hono, type Context } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Database } from './db/connection';
import { getSettings } from './db/repositories/settings';
import { toErrorResponse } from './errors';
import { HttpError } from './http/errors';
import { hostGuard, originGuard, securityHeaders } from './http/security';
import { requireSession, type AppEnv } from './http/session';
import { annualRoutes } from './routes/annual';
import { authRoutes } from './routes/auth';
import { backupRoutes } from './routes/backups';
import { dashboardRoutes } from './routes/dashboard';
import { goalRoutes } from './routes/goals';
import { movementRoutes } from './routes/movements';
import { pendingRoutes } from './routes/pending';
import { rateRoutes } from './routes/rates';
import { fetchDollarRates } from './rates/dolarapi';
import type { RatesFetcher } from './services/rates';
import { systemRoutes, type NetworkDeps } from './routes/system';
import { APP_ID } from './launcher';
import { mountWebAssets, type WebAssets } from './web-assets';

export interface AppDeps {
  readonly db: Database;
  readonly now?: () => Date;
  readonly network?: NetworkDeps & {
    /** True when the TCP peer is this PC (127.0.0.1 / ::1). Defaults to false: setup is refused. */
    readonly isLoopbackRequest?: (c: Context) => boolean;
  };
  /** Receives unexpected (500) errors; clients only ever see a generic message. */
  readonly logError?: (error: unknown) => void;
  /** The compiled frontend; omitted in API-only tests. */
  readonly webAssets?: WebAssets;
  /** Source of the daily dollar rates; injected in tests so they never touch the internet. */
  readonly fetchRates?: RatesFetcher;
  /** Folder holding the database; backups default to a folder inside it. */
  readonly dataDir?: string;
  /** Cloud-synced folders on this PC, offered as backup destinations. */
  readonly cloudFolders?: () => string[];
}

// No legitimate request body comes close; reject before buffering to avoid memory exhaustion.
const MAX_BODY_BYTES = 64 * 1024;

const LOCAL_HOSTS = ['localhost', '127.0.0.1', '[::1]'];

/** Composes the HTTP app. Kept free of I/O setup so tests can drive it with `app.request()`. */
export function createApp({
  db,
  now = () => new Date(),
  network,
  logError = console.error,
  webAssets,
  fetchRates = () => fetchDollarRates(),
  dataDir = join(tmpdir(), 'financial-terminal-data'),
  cloudFolders = () => [],
}: AppDeps): Hono<AppEnv> {
  const net = { port: 4280, lanAddresses: () => [], isLoopbackRequest: () => false, ...network };
  const allowedHosts = () => new Set([...LOCAL_HOSTS, ...(getSettings(db).lanEnabled ? net.lanAddresses() : [])]);

  const app = new Hono<AppEnv>();
  app.use('*', securityHeaders());
  app.use('*', hostGuard(allowedHosts));
  app.use('/api/*', originGuard());
  app.use(
    '/api/*',
    bodyLimit({
      maxSize: MAX_BODY_BYTES,
      onError: () => {
        throw new HttpError(413, 'PAYLOAD_TOO_LARGE', 'Request body too large');
      },
    }),
  );

  const api = new Hono<AppEnv>();
  // Public routes first: Hono runs middleware and handlers in registration order.
  api.get('/health', (c) => {
    const { user_version } = db.prepare('PRAGMA user_version').get() as { user_version: bigint };
    return c.json({ status: 'ok', app: APP_ID, schemaVersion: Number(user_version) });
  });
  api.route('/auth', authRoutes({ db, now, isLoopbackRequest: net.isLoopbackRequest }));

  api.use('*', requireSession(db, now));
  api.route('/', systemRoutes(db, now, net));
  api.route('/', movementRoutes(db, now));
  api.route('/', pendingRoutes(db, now));
  api.route('/', rateRoutes(db, now, fetchRates));
  api.route('/', goalRoutes(db, now));
  api.route('/', annualRoutes(db, now));
  api.route('/', dashboardRoutes(db, now));
  api.route('/', backupRoutes(db, now, { dataDir, isLoopbackRequest: net.isLoopbackRequest, cloudFolders }));

  app.route('/api', api);
  if (webAssets) mountWebAssets(app as unknown as Hono, webAssets);
  // Hono ignores notFound on mounted sub-apps, so the API 404 lives on the root app.
  app.notFound((c) => {
    if (c.req.path.startsWith('/api/')) throw new HttpError(404, 'NOT_FOUND', 'Not found');
    return c.text('Not found', 404);
  });
  app.onError((error, c) => {
    const { status, body, headers } = toErrorResponse(error);
    if (status === 500) logError(error);
    return c.json(body, status, headers);
  });
  return app;
}
