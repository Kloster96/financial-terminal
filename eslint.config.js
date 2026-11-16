import js from '@eslint/js';
import tseslint from 'typescript-eslint';

// Layer rules (ARCHITECTURE_PROPOSAL §8.4): web → shared · server → core, shared · core → nothing.
// `no-restricted-imports` does not merge across config blocks, so each layer lists its full set.
const coreDeepImports = {
  group: ['**/core/*', '!**/core/index'],
  message: 'Import the Finance Core through its public index (src/core), never its internals.',
};
const nodeBuiltins = { group: ['node:*'], message: 'This layer must not do I/O.' };
const serverImports = { group: ['**/server', '**/server/**'], message: 'Only the server may import server code.' };
const webImports = { group: ['**/web', '**/web/**'], message: 'Only the web app may import web code.' };
const sharedImports = { group: ['**/shared', '**/shared/**'], message: 'The Finance Core depends on nothing.' };
const frameworks = {
  group: ['react', 'react-*', 'react/*', 'hono', 'hono/*', '@hono/*', 'zod'],
  message: 'The Finance Core is pure TypeScript (ADR 0010).',
};
const sqliteOutsideDb = {
  group: ['node:sqlite'],
  message: 'Only src/server/db talks to SQLite; use a repository.',
};

const restrict = (...patterns) => ({ 'no-restricted-imports': ['error', { patterns }] });

export default tseslint.config(
  { ignores: ['dist/**', 'coverage/**', 'node_modules/**'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    // Build scripts run on Node directly.
    files: ['scripts/**/*.mjs'],
    languageOptions: { globals: { process: 'readonly', fetch: 'readonly', Buffer: 'readonly', console: 'readonly' } },
  },
  {
    files: ['**/*.ts', '**/*.tsx'],
    rules: {
      '@typescript-eslint/consistent-type-imports': 'error',
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
      eqeqeq: ['error', 'always'],
    },
  },
  {
    files: ['src/core/**/*.ts'],
    rules: restrict(nodeBuiltins, serverImports, webImports, sharedImports, frameworks),
  },
  {
    files: ['src/shared/**/*.ts'],
    rules: restrict(coreDeepImports, nodeBuiltins, serverImports, webImports),
  },
  {
    files: ['src/server/**/*.ts'],
    ignores: ['src/server/db/**'],
    rules: restrict(coreDeepImports, webImports, sqliteOutsideDb),
  },
  {
    files: ['src/server/db/**/*.ts'],
    rules: restrict(coreDeepImports, webImports),
  },
  {
    files: ['src/web/**/*.{ts,tsx}'],
    rules: restrict(coreDeepImports, nodeBuiltins, serverImports),
  },
);
