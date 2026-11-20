import { test as base, expect } from '@playwright/test';
import { spawn, type ChildProcess } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

interface WorkerFixtures {
  /**
   * Every spec declares its own value with test.use({ dataScope }). A different worker-option value
   * makes Playwright start a new worker, so each spec file gets its own server and empty database.
   */
  dataScope: string | undefined;
  /** Fixed start for the server and browser clocks (ISO instant), or undefined for the real date. */
  clockStart: string | undefined;
  appServer: { url: string };
}

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const probe = createServer();
    probe.once('error', reject);
    probe.listen(0, '127.0.0.1', () => {
      const { port } = probe.address() as { port: number };
      probe.close(() => resolve(port));
    });
  });
}

async function waitForHealth(url: string, server: ChildProcess, output: () => string): Promise<void> {
  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline) {
    if (server.exitCode !== null) throw new Error(`The E2E server exited early:\n${output()}`);
    try {
      if ((await fetch(`${url}/api/health`)).ok) return;
    } catch {
      // not listening yet
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`The E2E server did not become healthy:\n${output()}`);
}

export const test = base.extend<{ fixedClock: void }, WorkerFixtures>({
  dataScope: [undefined, { option: true, scope: 'worker' }],
  clockStart: [undefined, { option: true, scope: 'worker' }],

  appServer: [
    async ({ dataScope, clockStart }, use) => {
      if (!dataScope) throw new Error('Every E2E spec must call test.use({ dataScope: "<spec name>" }) to get its own database.');
      const dataDir = mkdtempSync(join(tmpdir(), `ft-e2e-${dataScope}-`));
      const port = await freePort();
      let output = '';
      // FT_RATES=off: E2E never depends on the internet; rates are entered by the tests.
      // node itself (not npx), so the SIGINT below reaches the server and no process is left behind.
      // FT_E2E_EXECUTABLE runs the suite against a single executable instead (npm run build:windows -- --host).
      const executable = process.env.FT_E2E_EXECUTABLE;
      const [command, args] = executable ? [executable, ['--no-browser']] : [process.execPath, ['--import', 'tsx', 'src/server/main.ts']];
      const server = spawn(command, args, {
        env: { ...process.env, FT_PORT: String(port), FT_DATA_DIR: dataDir, FT_RATES: 'off', ...(clockStart ? { FT_CLOCK_START: clockStart, FT_TEST_MODE: '1' } : {}) },
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      server.stdout?.on('data', (chunk: Buffer) => (output += chunk.toString()));
      server.stderr?.on('data', (chunk: Buffer) => (output += chunk.toString()));
      const url = `http://localhost:${port}`;
      try {
        await waitForHealth(url, server, () => output);
        await use({ url });
      } finally {
        // A server that died at startup already emitted 'exit': waiting for it again would hang the run.
        if (server.exitCode === null && server.signalCode === null) {
          const exited = new Promise((resolve) => server.once('exit', resolve));
          server.kill('SIGINT');
          await exited;
        }
        rmSync(dataDir, { recursive: true, force: true });
      }
    },
    { scope: 'worker' },
  ],

  baseURL: async ({ appServer }, use) => use(appServer.url),

  // The browser sees the same fixed date as the server.
  fixedClock: [
    async ({ page, clockStart }, use) => {
      if (clockStart) await page.clock.setFixedTime(new Date(clockStart));
      await use();
    },
    { auto: true },
  ],
});

export { expect };
