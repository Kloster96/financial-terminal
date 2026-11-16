import type { NetworkInterfaceInfo } from 'node:os';
import { describe, expect, it } from 'vitest';
import { clockFromEnv, cloudFolderSuggestions, isLoopbackAddress, lanAddresses, listenAddresses, parsePort, resolveDataDir, resolveWebDir } from './config';

describe('resolveDataDir', () => {
  it('uses %APPDATA% on Windows, never the program folder', () => {
    expect(resolveDataDir('win32', { APPDATA: 'C:\\Users\\Ana\\AppData\\Roaming' }, 'C:\\Users\\Ana')).toBe(
      'C:\\Users\\Ana\\AppData\\Roaming\\FinancialTerminal',
    );
  });

  it('falls back to the roaming profile path when %APPDATA% is missing', () => {
    expect(resolveDataDir('win32', {}, 'C:\\Users\\Ana')).toBe('C:\\Users\\Ana\\AppData\\Roaming\\FinancialTerminal');
  });

  it('uses Application Support on macOS and XDG on Linux', () => {
    expect(resolveDataDir('darwin', {}, '/Users/ana')).toBe('/Users/ana/Library/Application Support/FinancialTerminal');
    expect(resolveDataDir('linux', {}, '/home/ana')).toBe('/home/ana/.local/share/FinancialTerminal');
    expect(resolveDataDir('linux', { XDG_DATA_HOME: '/data' }, '/home/ana')).toBe('/data/FinancialTerminal');
  });

  it('lets FT_DATA_DIR override everything (development and tests)', () => {
    expect(resolveDataDir('win32', { FT_DATA_DIR: 'D:\\ft', APPDATA: 'C:\\x' }, 'C:\\Users\\Ana')).toBe('D:\\ft');
  });
});

describe('resolveWebDir', () => {
  it('serves dist/web next to the working directory unless FT_WEB_DIR overrides it', () => {
    expect(resolveWebDir({}, '/repo')).toBe('/repo/dist/web');
    expect(resolveWebDir({ FT_WEB_DIR: '/opt/ft/web' }, '/repo')).toBe('/opt/ft/web');
  });
});

describe('network helpers', () => {
  const iface = (address: string, family: 'IPv4' | 'IPv6', internal = false) =>
    ({ address, family, internal, netmask: '', mac: '', cidr: null }) as NetworkInterfaceInfo;

  it('lists private IPv4 addresses only, skipping loopback, link-local and IPv6', () => {
    expect(
      lanAddresses({
        lo: [iface('127.0.0.1', 'IPv4', true)],
        wifi: [iface('192.168.1.20', 'IPv4'), iface('fe80::1', 'IPv6')],
        apipa: [iface('169.254.10.10', 'IPv4')],
        vpn: undefined,
      }),
    ).toEqual(['192.168.1.20']);
  });

  it.each([
    ['127.0.0.1', true],
    ['127.4.5.6', true],
    ['::1', true],
    ['::ffff:127.0.0.1', true],
    ['192.168.1.20', false],
    [undefined, false],
  ])('treats %s as loopback: %s', (address, expected) => {
    expect(isLoopbackAddress(address)).toBe(expected);
  });

  it('binds to localhost, plus the private LAN addresses only when LAN access is enabled (never 0.0.0.0)', () => {
    expect(listenAddresses(false, ['192.168.1.20'])).toEqual(['127.0.0.1']);
    expect(listenAddresses(true, ['192.168.1.20', '10.0.0.5'])).toEqual(['127.0.0.1', '192.168.1.20', '10.0.0.5']);
  });

  it.each([
    ['192.168.1.20', true],
    ['10.0.0.5', true],
    ['172.16.0.1', true],
    ['172.31.255.254', true],
    ['172.32.0.1', false],
    ['100.64.0.1', false],
    ['8.8.8.8', false],
  ])('treats %s as a private home-network address: %s', (address, expected) => {
    expect(lanAddresses({ nic: [iface(address, 'IPv4')] })).toEqual(expected ? [address] : []);
  });

  it('reads the port from FT_PORT, defaulting to 4280', () => {
    expect(parsePort({})).toBe(4280);
    expect(parsePort({ FT_PORT: '5000' })).toBe(5000);
    expect(() => parsePort({ FT_PORT: '70000' })).toThrow(/FT_PORT/);
    expect(() => parsePort({ FT_PORT: 'abc' })).toThrow(/FT_PORT/);
  });
});

describe('clockFromEnv', () => {
  it('uses the real clock by default', () => {
    const now = clockFromEnv({}, () => 1_000);
    expect(now().getTime()).toBe(1_000);
  });

  it('starts at FT_CLOCK_START and keeps running from there (E2E with fixed dates)', () => {
    let real = 50_000;
    const now = clockFromEnv({ FT_CLOCK_START: '2026-07-15T15:00:00.000Z', FT_TEST_MODE: '1' }, () => real);
    expect(now().toISOString()).toBe('2026-07-15T15:00:00.000Z');
    real += 2_500;
    expect(now().toISOString()).toBe('2026-07-15T15:00:02.500Z');
  });

  it('rejects an invalid start instead of running with a broken clock', () => {
    expect(() => clockFromEnv({ FT_CLOCK_START: 'mañana', FT_TEST_MODE: '1' }, () => 0)).toThrow(/FT_CLOCK_START/);
  });

  it('refuses a shifted clock outside test mode: it would close months and years for real', () => {
    expect(() => clockFromEnv({ FT_CLOCK_START: '2030-01-01T00:00:00Z' }, () => 0)).toThrow(/FT_TEST_MODE/);
  });
});

describe('cloudFolderSuggestions', () => {
  it('offers OneDrive and Google Drive folders on Windows, with a subfolder for the copies', () => {
    const exists = (path: string) => ['C:\\Users\\Ana\\OneDrive', 'G:\\Mi unidad'].includes(path);
    expect(cloudFolderSuggestions('win32', { OneDrive: 'C:\\Users\\Ana\\OneDrive', OneDriveConsumer: 'C:\\Users\\Ana\\OneDrive' }, 'C:\\Users\\Ana', exists, () => [])).toEqual([
      'C:\\Users\\Ana\\OneDrive\\Financial Terminal backups',
      'G:\\Mi unidad\\Financial Terminal backups',
    ]);
  });

  it('finds the cloud folders macOS keeps in Library/CloudStorage', () => {
    const list = (path: string) => (path === '/Users/ana/Library/CloudStorage' ? ['GoogleDrive-ana@gmail.com', 'OneDrive-Personal', '.DS_Store'] : []);
    expect(cloudFolderSuggestions('darwin', {}, '/Users/ana', () => true, list)).toEqual([
      '/Users/ana/Library/CloudStorage/GoogleDrive-ana@gmail.com/My Drive/Financial Terminal backups',
      '/Users/ana/Library/CloudStorage/OneDrive-Personal/Financial Terminal backups',
    ]);
  });

  it('suggests nothing when no cloud folder exists', () => {
    expect(cloudFolderSuggestions('win32', {}, 'C:\\Users\\Ana', () => false, () => [])).toEqual([]);
  });
});
