import type { Migration } from '../migrate';
import { initial } from './001-initial';

// Append-only: never edit a released migration, add a new one.
export const migrations: readonly Migration[] = [initial];
