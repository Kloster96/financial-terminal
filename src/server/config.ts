import type { NetworkInterfaceInfo } from 'node:os';
import { posix, win32 } from 'node:path';

export const APP_DIR_NAME = 'FinancialTerminal';
export const DB_FILE_NAME = 'financial-terminal.db';
export const DEFAULT_PORT = 4280;

type Env = Readonly<Record<string, string | undefined>>;

/**
 * Data lives in the user's profile, never next to the executable (§8.13), so replacing or
 * deleting the app never touches the database.
 */
export function resolveDataDir(platform: NodeJS.Platform, env: Env, home: string): string {
  if (env.FT_DATA_DIR) return env.FT_DATA_DIR;
  if (platform === 'win32') {
    return win32.join(env.APPDATA ?? win32.join(home, 'AppData', 'Roaming'), APP_DIR_NAME);
  }
  if (platform === 'darwin') {
    return posix.join(home, 'Library', 'Application Support', APP_DIR_NAME);
  }
  return posix.join(env.XDG_DATA_HOME ?? posix.join(home, '.local', 'share'), APP_DIR_NAME);
}

/** The compiled frontend (vite build output). Stage 11 replaces it with assets embedded in the .exe. */
export const resolveWebDir = (env: Env, cwd: string): string => env.FT_WEB_DIR ?? posix.join(cwd, 'dist', 'web');

/**
 * The server's clock. FT_CLOCK_START (an ISO instant) starts it at a fixed date that keeps running,
 * so E2E tests that depend on month boundaries behave the same any day of the year.
 */
export function clockFromEnv(env: Env, realNow: () => number = Date.now): () => Date {
  if (env.FT_CLOCK_START === undefined) return () => new Date(realNow());
  // A shifted clock closes months and years and writes snapshots for real: tests only.
  if (env.FT_TEST_MODE !== '1') throw new Error('FT_CLOCK_START is only allowed together with FT_TEST_MODE=1');
  const start = Date.parse(env.FT_CLOCK_START);
  if (Number.isNaN(start)) throw new Error(`FT_CLOCK_START must be an ISO date-time, got "${env.FT_CLOCK_START}"`);
  const startedAt = realNow();
  return () => new Date(start + (realNow() - startedAt));
}

export function parsePort(env: Env): number {
  if (env.FT_PORT === undefined) return DEFAULT_PORT;
  const port = Number(env.FT_PORT);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`FT_PORT must be an integer between 1 and 65535, got "${env.FT_PORT}"`);
  }
  return port;
}

/** RFC 1918 ranges: the addresses a home router hands out. Public and CGNAT ranges are excluded. */
function isPrivateIPv4(address: string): boolean {
  const [a, b] = address.split('.').map(Number) as [number, number];
  return a === 10 || (a === 192 && b === 168) || (a === 172 && b >= 16 && b <= 31);
}

/** Private IPv4 addresses a phone on the same Wi-Fi can reach. */
export function lanAddresses(interfaces: NodeJS.Dict<NetworkInterfaceInfo[]>): string[] {
  return Object.values(interfaces)
    .flatMap((infos) => infos ?? [])
    .filter((info) => info.family === 'IPv4' && !info.internal && isPrivateIPv4(info.address))
    .map((info) => info.address);
}

export function isLoopbackAddress(address: string | undefined): boolean {
  if (!address) return false;
  return address === '::1' || address.startsWith('127.') || address.startsWith('::ffff:127.');
}

/**
 * Localhost only by default; with LAN access on, also the private LAN addresses. Never 0.0.0.0,
 * which would expose the app on VPNs, virtual switches and any public Wi-Fi (security review).
 */
export const listenAddresses = (lanEnabled: boolean, lan: readonly string[]): string[] =>
  lanEnabled ? ['127.0.0.1', ...lan] : ['127.0.0.1'];

const BACKUP_SUBFOLDER = 'Financial Terminal backups';

/**
 * Cloud-synced folders found on this PC, as backup destinations (ADR 0015). Paths are built with the
 * platform's own separators; `exists` and `list` are injected so this stays testable on any OS.
 */
export function cloudFolderSuggestions(
  platform: NodeJS.Platform,
  env: Env,
  home: string,
  exists: (path: string) => boolean,
  list: (path: string) => string[],
): string[] {
  const path = platform === 'win32' ? win32 : posix;
  const roots: string[] = [];
  if (platform === 'win32') {
    roots.push(...[env.OneDrive, env.OneDriveConsumer, env.OneDriveCommercial].filter((p): p is string => Boolean(p)));
    roots.push('G:\\Mi unidad', 'G:\\My Drive');
  } else if (platform === 'darwin') {
    const storage = path.join(home, 'Library', 'CloudStorage');
    for (const entry of list(storage)) {
      if (entry.startsWith('GoogleDrive-')) roots.push(path.join(storage, entry, 'My Drive'));
      else if (entry.startsWith('OneDrive')) roots.push(path.join(storage, entry));
    }
  }
  return [...new Set(roots)].filter(exists).map((root) => path.join(root, BACKUP_SUBFOLDER));
}
