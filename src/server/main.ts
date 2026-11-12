import { serve } from '@hono/node-server';
import { getConnInfo } from '@hono/node-server/conninfo';
import { mkdirSync } from 'node:fs';
import { homedir, networkInterfaces } from 'node:os';
import { join } from 'node:path';
import { createApp } from './app';
import { resetCredential } from './cli/reset-credential';
import { DB_FILE_NAME, isLoopbackAddress, lanAddresses, listenHostname, parsePort, resolveDataDir } from './config';
import { openDatabase } from './db/connection';
import { migrate } from './db/migrate';
import { migrations } from './db/migrations';
import { getSettings } from './db/repositories/settings';

const dataDir = resolveDataDir(process.platform, process.env, homedir());
mkdirSync(dataDir, { recursive: true });
const db = openDatabase(join(dataDir, DB_FILE_NAME));
migrate(db, migrations);

if (process.argv[2] === 'reset-password') {
  const existed = resetCredential(db);
  db.close();
  console.log(
    existed
      ? 'Password removed. Open Financial Terminal on this PC to create a new one. Your financial data was not touched.'
      : 'No password was set. Open Financial Terminal on this PC to create one.',
  );
  process.exit(0);
}

const { lanEnabled } = getSettings(db);
const port = parsePort(process.env);
const app = createApp({
  db,
  network: {
    port,
    listeningOnLan: lanEnabled,
    lanAddresses: () => lanAddresses(networkInterfaces()),
    isLoopbackRequest: (c) => isLoopbackAddress(getConnInfo(c).remote.address),
  },
});

const server = serve({ fetch: app.fetch, port, hostname: listenHostname(lanEnabled) }, () => {
  console.log(`Financial Terminal is running at http://localhost:${port}`);
  console.log(`Data folder: ${dataDir}`);
  if (lanEnabled) console.log('Phone access over the local network is ON.');
});

server.on('error', (error: NodeJS.ErrnoException) => {
  console.error(
    error.code === 'EADDRINUSE'
      ? `Port ${port} is already in use. Is Financial Terminal already running?`
      : `Could not start the server: ${error.message}`,
  );
  db.close();
  process.exit(1);
});

const shutdown = () => {
  server.close();
  db.close();
  process.exit(0);
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
