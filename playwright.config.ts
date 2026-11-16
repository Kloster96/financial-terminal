import { defineConfig, devices } from '@playwright/test';

// Each spec file gets its own server and empty database through the appServer fixture
// (tests/e2e/fixtures.ts), so no spec depends on another one or on file order.
// The frontend must be built first: `npm run test:e2e` does it.
export default defineConfig({
  testDir: 'tests/e2e',
  fullyParallel: false,
  // Tests inside a spec build on each other (serial mode); one worker keeps the run predictable.
  workers: 1,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? 'github' : 'list',
  use: { trace: 'retain-on-failure' },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'] } },
    { name: 'android', use: { ...devices['Pixel 7'] } },
    { name: 'iphone', use: { ...devices['iPhone 14'] } },
  ],
});
