import type { Migration } from '../migrate';
import { initial } from './001-initial';
import { splitLoginThrottle } from './002-split-login-throttle';

// Append-only: never edit a released migration, add a new one.
export const migrations: readonly Migration[] = [initial, splitLoginThrottle];
