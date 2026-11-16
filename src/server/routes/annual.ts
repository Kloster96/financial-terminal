import { Hono } from 'hono';
import { createAnnualPeriodSchema, recalculateSnapshotsSchema, updateAnnualPeriodSchema } from '../../shared/schemas/annual';
import type { Database } from '../db/connection';
import { HttpError, parseBody } from '../http/errors';
import type { AppEnv } from '../http/session';
import { closeAnnual, createAnnualPeriod, listAnnual, recalculateSnapshots, updateAnnual } from '../services/annual';

function yearParam(value: string): number {
  if (!/^\d{4}$/.test(value)) throw new HttpError(404, 'NOT_FOUND', `No annual period for ${value}`);
  return Number(value);
}

export function annualRoutes(db: Database, now: () => Date): Hono<AppEnv> {
  const routes = new Hono<AppEnv>();

  routes.get('/annual-periods', (c) => c.json(listAnnual(db, now())));

  routes.post('/annual-periods', async (c) => {
    const body = await parseBody(c, createAnnualPeriodSchema);
    return c.json(createAnnualPeriod(db, c.req.header('Idempotency-Key') ?? '', body, now()).result, 201);
  });

  routes.post('/annual-periods/snapshots/recalculate', async (c) => {
    const body = await parseBody(c, recalculateSnapshotsSchema);
    return c.json(recalculateSnapshots(db, c.req.header('Idempotency-Key') ?? '', body, now()).result);
  });

  routes.patch('/annual-periods/:year', async (c) => {
    const body = await parseBody(c, updateAnnualPeriodSchema);
    updateAnnual(db, yearParam(c.req.param('year')), body, now());
    return c.json({ ok: true });
  });

  routes.post('/annual-periods/:year/close', (c) =>
    c.json(closeAnnual(db, c.req.header('Idempotency-Key') ?? '', yearParam(c.req.param('year')), now()).result),
  );

  return routes;
}
