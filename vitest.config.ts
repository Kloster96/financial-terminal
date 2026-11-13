import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['src/**/*.test.ts'],
    coverage: {
      provider: 'v8',
      // Web UI components are covered by Playwright; unit coverage targets the web's pure logic.
      include: ['src/core/**/*.ts', 'src/server/**/*.ts', 'src/shared/**/*.ts', 'src/web/{lib,i18n,ui}/**/*.ts'],
      exclude: ['src/**/*.test.ts', 'src/**/__fixtures__/**', 'src/core/index.ts', 'src/server/main.ts'],
      thresholds: { lines: 95, branches: 95, functions: 95, statements: 95 },
    },
  },
});
