import { describe, expect, it } from 'vitest';
import { browserCommand, isAppRunning, launchOptions } from './launcher';

describe('browserCommand', () => {
  it('opens the default browser on Windows without a shell, so the URL is never parsed by cmd', () => {
    expect(browserCommand('win32', 'http://localhost:4280')).toEqual(['rundll32', ['url.dll,FileProtocolHandler', 'http://localhost:4280']]);
  });

  it('uses open on macOS and xdg-open elsewhere', () => {
    expect(browserCommand('darwin', 'http://localhost:4280')).toEqual(['open', ['http://localhost:4280']]);
    expect(browserCommand('linux', 'http://localhost:4280')).toEqual(['xdg-open', ['http://localhost:4280']]);
  });
});

describe('launchOptions', () => {
  it('as the double-clicked executable, opens the browser and keeps the window open on errors', () => {
    expect(launchOptions(['FinancialTerminal.exe', 'FinancialTerminal.exe'], true)).toEqual({ openBrowser: true, pauseOnError: true });
  });

  it('started with --no-browser (for example, with Windows), does not open the browser', () => {
    expect(launchOptions(['FinancialTerminal.exe', 'FinancialTerminal.exe', '--no-browser'], true).openBrowser).toBe(false);
  });

  it('in development, behaves as a plain server', () => {
    expect(launchOptions(['node', 'src/server/main.ts'], false)).toEqual({ openBrowser: false, pauseOnError: false });
  });
});

describe('isAppRunning', () => {
  const answering = (status: number, body: unknown) => async () => new Response(JSON.stringify(body), { status });

  it('recognizes Financial Terminal by its health check', async () => {
    expect(await isAppRunning(4280, answering(200, { status: 'ok', app: 'financial-terminal', schemaVersion: 4 }))).toBe(true);
  });

  it('asks the loopback address on the given port', async () => {
    let asked = '';
    await isAppRunning(4281, async (url) => {
      asked = String(url);
      return new Response('{}');
    });
    expect(asked).toBe('http://127.0.0.1:4281/api/health');
  });

  it.each([
    ['another program on the port', answering(200, { status: 'ok' })],
    ['an error response', answering(500, { app: 'financial-terminal' })],
    ['a response that is not JSON', async () => new Response('<html>')],
    ['no answer at all', async () => Promise.reject(new Error('ECONNREFUSED'))],
  ])('is false for %s', async (_case, fetcher) => {
    expect(await isAppRunning(4280, fetcher)).toBe(false);
  });
});
