import { Hono } from 'hono';
import { displayRateTypeSchema, manualRateSchema } from '../../shared/schemas/rates';
import type { Database } from '../db/connection';
import { setDisplayRateType } from '../db/repositories/settings';
import { parseBody } from '../http/errors';
import { rejectFutureDates } from '../http/dates';
import type { AppEnv } from '../http/session';
import { currentRates, refreshRates, setManualRate, type RatesFetcher } from '../services/rates';

export function rateRoutes(db: Database, now: () => Date, fetchRates: RatesFetcher): Hono<AppEnv> {
  const routes = new Hono<AppEnv>();

  routes.get('/exchange-rates', (c) => c.json(currentRates(db, now())));

  routes.post('/exchange-rates/refresh', async (c) => c.json(await refreshRates(db, fetchRates, now())));

  routes.put('/exchange-rates/manual', async (c) => {
    const body = await parseBody(c, manualRateSchema);
    rejectFutureDates(db, now(), body.rateDate);
    return c.json(setManualRate(db, body, now()));
  });

  routes.put('/settings/rate-type', async (c) => {
    const { rateType } = await parseBody(c, displayRateTypeSchema);
    setDisplayRateType(db, rateType, now());
    return c.json(currentRates(db, now()));
  });

  return routes;
}
