import type { Migration } from '../migrate';

// Separate brute-force counters for the PC itself and the network, so a device on the LAN
// can lock out phone access but never the owner sitting at the PC (security review, 2026-11-12).
const sql = `
ALTER TABLE app_user RENAME COLUMN failed_attempts TO local_failed_attempts;
ALTER TABLE app_user RENAME COLUMN locked_until TO local_locked_until;
ALTER TABLE app_user ADD COLUMN remote_failed_attempts INTEGER NOT NULL DEFAULT 0 CHECK (remote_failed_attempts >= 0);
ALTER TABLE app_user ADD COLUMN remote_locked_until TEXT;
`;

export const splitLoginThrottle: Migration = { version: 2, name: 'split-login-throttle', sql };
