import type { Migration } from '../migrate';

// Order and visibility of the home screen modules (§8.18). By default the three modules of the spec.
const sql = `
ALTER TABLE app_settings ADD COLUMN home_modules TEXT NOT NULL
  DEFAULT '[{"key":"patrimonial","visible":true},{"key":"secondary","visible":true},{"key":"annual","visible":true}]'
  CHECK (json_valid(home_modules) AND json_type(home_modules) = 'array');
`;

export const homeModules: Migration = { version: 4, name: 'home-modules', sql };
