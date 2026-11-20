import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync } from 'node:fs';
import { homedir, networkInterfaces } from 'node:os';
import { join } from 'node:path';
import { getAsset, isSea } from 'node:sea';
import { createApp } from './app';
import { resetCredential } from './cli/reset-credential';
import { clockFromEnv, cloudFolderSuggestions, DB_FILE_NAME, lanAddresses, listenAddresses, parsePort, resolveDataDir, resolveWebDir } from './config';
import { openDatabase } from './db/connection';
import { migrate } from './db/migrate';
import { migrations } from './db/migrations';
import { getSettings } from './db/repositories/settings';
import { browserCommand, isAppRunning, launchOptions } from './launcher';
import { isLoopbackConnection, startListeners, type Listeners } from './net/listeners';
import { fetchDollarRates } from './rates/dolarapi';
import { backupIfDue, backupStatus, runBackup } from './services/backup';
import { refreshRates } from './services/rates';
import { embeddedWebAssets, fsWebAssets } from './web-assets';

// The Windows single executable (Stage 12) behaves like an app: it opens the browser and keeps its
// window open on errors. Its user reads Spanish, so it also gets Spanish console messages.
const executable = isSea();
const launch = launchOptions(process.argv, executable);
const say = (spanish: string) => {
  if (executable) console.log(spanish);
};
const openBrowser = (url: string) => {
  const [command, args] = browserCommand(process.platform, url);
  spawn(command, args, { detached: true, stdio: 'ignore' }).on('error', () => say(`Abrí el navegador en ${url}`)).unref();
};
const exitWithError = async (message: string, spanish: string): Promise<never> => {
  console.error(message);
  if (launch.pauseOnError) {
    console.error(`\n${spanish}\nPresioná Enter para cerrar esta ventana.`);
    await new Promise((resolve) => process.stdin.once('data', resolve));
  }
  process.exit(1);
};

const dataDir = resolveDataDir(process.platform, process.env, homedir());
mkdirSync(dataDir, { recursive: true });
const db = openDatabase(join(dataDir, DB_FILE_NAME));
const now = clockFromEnv(process.env);

// A new version of the app brings migrations: copy the existing data first, so a failed upgrade can
// always be undone from that copy (ADR 0015).
const schemaVersion = Number((db.prepare('PRAGMA user_version').get() as { user_version: bigint }).user_version);
if (schemaVersion > 0 && schemaVersion < migrations.length) {
  const { dir, keep } = backupStatus(db, now(), dataDir);
  const copy = runBackup(db, { dir, keep, now: now() });
  if (copy.status === 'failed') {
    db.close();
    await exitWithError(
      `Could not back up the data before upgrading (${copy.error}). Nothing was changed.`,
      'No se pudo hacer la copia de seguridad antes de actualizar. No se cambió nada en tus datos.',
    );
  } else {
    console.log(`Data backed up before upgrading: ${copy.path}`);
  }
}
migrate(db, migrations);

if (process.argv[2] === 'reset-password') {
  const existed = resetCredential(db);
  db.close();
  console.log(
    existed
      ? 'Password removed. Open Financial Terminal on this PC to create a new one. Your financial data was not touched.'
      : 'No password was set. Open Financial Terminal on this PC to create one.',
  );
  say('\nListo. Abrí Financial Terminal en esta PC para crear una clave nueva. Tus datos no se tocaron.');
  process.exit(0);
}

const { lanEnabled } = getSettings(db);
const port = parsePort(process.env);
const listFolder = (path: string): string[] => {
  try {
    return readdirSync(path);
  } catch {
    return [];
  }
};
const lan = lanAddresses(networkInterfaces());
let listeners: Listeners | undefined;

const app = createApp({
  db,
  now,
  dataDir,
  cloudFolders: () => cloudFolderSuggestions(process.platform, process.env, homedir(), existsSync, listFolder),
  webAssets: executable
    ? embeddedWebAssets((key) => {
        try {
          return getAsset(key);
        } catch {
          return undefined; // getAsset throws for a key that was not embedded
        }
      })
    : fsWebAssets(resolveWebDir(process.env, process.cwd())),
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
  db.close();
  // A second double click: the app is already open, so show it instead of failing.
  if (code === 'EADDRINUSE' && (await isAppRunning(port))) {
    console.log(`Financial Terminal is already running at http://localhost:${port}`);
    say('Financial Terminal ya estaba abierto. Se abre en el navegador.');
    if (launch.openBrowser) openBrowser(`http://localhost:${port}`);
    process.exit(0);
  }
  await exitWithError(
    code === 'EADDRINUSE' ? `Port ${port} is already in use by another program.` : `Could not start the server: ${(error as Error).message}`,
    code === 'EADDRINUSE'
      ? `Otro programa está usando el puerto ${port}. Cerralo e iniciá Financial Terminal de nuevo.`
      : 'Financial Terminal no pudo arrancar.',
  );
}

console.log(`Financial Terminal is running at http://localhost:${port}`);
console.log(`Data folder: ${dataDir}`);
say(`\nFinancial Terminal está abierto en http://localhost:${port}\nNo cierres esta ventana mientras uses la app. Para salir, cerrala.\n`);
if (launch.openBrowser) openBrowser(`http://localhost:${port}`);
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

// Daily backup (ADR 0015): checked at startup and every hour, made when the last copy is a day old.
const backupDaily = () => {
  const copy = backupIfDue(db, now(), dataDir);
  if (copy?.status === 'succeeded') console.log(`Backup saved: ${copy.path}`);
  if (copy?.status === 'failed') console.warn(`Backup failed: ${copy.error}`);
};
backupDaily();
setInterval(backupDaily, 60 * 60 * 1000).unref();
