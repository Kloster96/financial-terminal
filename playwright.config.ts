import { defineConfig, devices } from '@playwright/test';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// One server and one fresh data folder per device project, so projects never share state.
// The frontend must be built first: `npm run test:e2e` does it.
const runId = Date.now();
const targets = [
  { name: 'desktop', port: 4381, device: devices['Desktop Chrome'] },
  { name: 'android', port: 4382, device: devices['Pixel 7'] },
  { name: 'iphone', port: 4383, device: devices['iPhone 14'] },
] as const;

export default defineConfig({
  testDir: 'tests/e2e',
  fullyParallel: false,
  // Spec files share each project's server and data, so they run one at a time, in file-name order.
  // auth.spec.ts must sort first: it covers the first-run setup that every other spec relies on.
  workers: 1,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? 'github' : 'list',
  use: { trace: 'retain-on-failure' },
  projects: targets.map((t) => ({ name: t.name, use: { ...t.device, baseURL: `http://localhost:${t.port}` } })),
  webServer: targets.map((t) => ({
    command: 'npx tsx src/server/main.ts',
    url: `http://localhost:${t.port}/api/health`,
    reuseExistingServer: false,
    timeout: 30_000,
    // FT_RATES=off: E2E never depends on the internet; rates are entered manually in tests.
    env: { FT_PORT: String(t.port), FT_DATA_DIR: join(tmpdir(), `ft-e2e-${runId}-${t.name}`), FT_RATES: 'off' },
  })),
});
