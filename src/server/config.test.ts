import type { NetworkInterfaceInfo } from 'node:os';
import { describe, expect, it } from 'vitest';
import { isLoopbackAddress, lanAddresses, listenHostname, parsePort, resolveDataDir } from './config';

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

describe('network helpers', () => {
  const iface = (address: string, family: 'IPv4' | 'IPv6', internal = false) =>
    ({ address, family, internal, netmask: '', mac: '', cidr: null }) as NetworkInterfaceInfo;

  it('lists external IPv4 addresses only, skipping loopback and link-local', () => {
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

  it('binds to localhost unless LAN access is enabled', () => {
    expect(listenHostname(false)).toBe('127.0.0.1');
    expect(listenHostname(true)).toBe('0.0.0.0');
  });

  it('reads the port from FT_PORT, defaulting to 4280', () => {
    expect(parsePort({})).toBe(4280);
    expect(parsePort({ FT_PORT: '5000' })).toBe(5000);
    expect(() => parsePort({ FT_PORT: '70000' })).toThrow(/FT_PORT/);
    expect(() => parsePort({ FT_PORT: 'abc' })).toThrow(/FT_PORT/);
  });
});
