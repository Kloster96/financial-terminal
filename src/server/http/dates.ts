import { toLocalDate } from '../../core';
import type { Database } from '../db/connection';
import { getSettings } from '../db/repositories/settings';
import { HttpError } from './errors';

/**
 * Money that has not moved yet is not part of today's patrimony, and a rate cannot be dated
 * ahead (it would hide every later one). "Today" is the user's calendar day (review 2026-11-16).
 */
export function rejectFutureDates(db: Database, now: Date, ...dates: (string | undefined)[]): void {
  const today = toLocalDate(now, getSettings(db).timezone);
  if (dates.some((date) => date !== undefined && date > today)) {
    throw new HttpError(400, 'FUTURE_DATE', `Dates after ${today} are not allowed`);
  }
}
