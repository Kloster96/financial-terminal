import { mkdirSync } from 'node:fs';
import { homedir, networkInterfaces } from 'node:os';
import { join } from 'node:path';
import { createApp } from './app';
import { resetCredential } from './cli/reset-credential';
import { clockFromEnv, DB_FILE_NAME, lanAddresses, listenAddresses, parsePort, resolveDataDir, resolveWebDir } from './config';
import { openDatabase } from './db/connection';
import { migrate } from './db/migrate';
import { migrations } from './db/migrations';
import { getSettings } from './db/repositories/settings';
import { isLoopbackConnection, startListeners, type Listeners } from './net/listeners';
import { fetchDollarRates } from './rates/dolarapi';
import { refreshRates } from './services/rates';
import { fsWebAssets } from './web-assets';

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
const now = clockFromEnv(process.env);
const lan = lanAddresses(networkInterfaces());
let listeners: Listeners | undefined;

const app = createApp({
  db,
  now,
  webAssets: fsWebAssets(resolveWebDir(process.env, process.cwd())),
  network: {
    port,
    lanAddresses: () => lanAddresses(networkInterfaces()),
    isLoopbackRequest: isLoopbackConnection,
    isListeningOnLan: () => listeners?.listeningOnLan() ?? false,
    closeLan: () => listeners?.closeLan(),
  },
});

try {
  listeners = await startListeners(app.fetch, { port, addresses: listenAddresses(lanEnabled, lan) });
} catch (error) {
  const code = (error as NodeJS.ErrnoException).code;
  console.error(
    code === 'EADDRINUSE'
      ? `Port ${port} is already in use. Is Financial Terminal already running?`
      : `Could not start the server: ${(error as Error).message}`,
  );
  db.close();
  process.exit(1);
}

console.log(`Financial Terminal is running at http://localhost:${port}`);
console.log(`Data folder: ${dataDir}`);
if (lanEnabled) {
  console.log(
    lan.length > 0
      ? `Phone access is ON at: ${lan.map((ip) => `http://${ip}:${port}`).join(', ')}`
      : 'Phone access is ON, but no private network address was found.',
  );
}

// Dollar rates: at startup and every 24 h. Without internet the last saved rates stay (ADR 0017).
const refreshDaily = async () => {
  try {
    await refreshRates(db, () => fetchDollarRates(), now());
  } catch (error) {
    console.warn(`Exchange rates not updated: ${(error as Error).message}`);
  }
};
if (process.env.FT_RATES !== 'off') {
  void refreshDaily();
  setInterval(() => void refreshDaily(), 24 * 60 * 60 * 1000).unref();
}

const shutdown = async () => {
  await listeners?.closeAll();
  db.close();
  process.exit(0);
};
process.on('SIGINT', () => void shutdown());
process.on('SIGTERM', () => void shutdown());
