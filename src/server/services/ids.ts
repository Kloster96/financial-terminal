import { randomUUID } from 'node:crypto';

/** Ids for rows the server creates on its own (e.g. a goal's monthly periods). */
export const newServerId = (): string => randomUUID();
