import type { Migration } from '../migrate';
import { initial } from './001-initial';
import { splitLoginThrottle } from './002-split-login-throttle';
import { exchangeRates } from './003-exchange-rates';
import { homeModules } from './004-home-modules';

// Append-only: never edit a released migration, add a new one.
export const migrations: readonly Migration[] = [initial, splitLoginThrottle, exchangeRates, homeModules];
