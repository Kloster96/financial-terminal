import { Hono } from 'hono';
import {
  creditPendingSchema,
  loanSchema,
  PENDING_STATUS_FILTERS,
  pendingInterestSchema,
  voidPendingSchema,
  type PendingStatusFilter,
} from '../../shared/schemas/pending';
import type { Database } from '../db/connection';
import { HttpError, parseBody } from '../http/errors';
import { rejectFutureDates } from '../http/dates';
import type { AppEnv } from '../http/session';
import { creditPending, lendMoney, listPending, patrimony, recognizeInterest, voidPending } from '../services/pending';

export function pendingRoutes(db: Database, now: () => Date): Hono<AppEnv> {
  const routes = new Hono<AppEnv>();
  const key = (header: string | undefined) => header ?? '';

  routes.get('/patrimony', (c) => c.json(patrimony(db, now())));

  routes.get('/pending', (c) => {
    const status = c.req.query('status') ?? 'pending';
    if (!(PENDING_STATUS_FILTERS as readonly string[]).includes(status)) throw new HttpError(400, 'VALIDATION_ERROR', 'Invalid status');
    return c.json({ pending: listPending(db, status as PendingStatusFilter) });
  });

  routes.post('/pending/loans', async (c) => {
    const body = await parseBody(c, loanSchema);
    rejectFutureDates(db, now(), body.bookedOn);
    return c.json(lendMoney(db, key(c.req.header('Idempotency-Key')), body).result, 201);
  });

  routes.post('/pending/interest', async (c) => {
    const body = await parseBody(c, pendingInterestSchema);
    rejectFutureDates(db, now(), body.bookedOn);
    return c.json(recognizeInterest(db, key(c.req.header('Idempotency-Key')), body).result, 201);
  });

  routes.post('/pending/:id/credit', async (c) => {
    const body = await parseBody(c, creditPendingSchema);
    rejectFutureDates(db, now(), body.creditedOn);
    return c.json(creditPending(db, key(c.req.header('Idempotency-Key')), c.req.param('id'), body).result, 201);
  });

  routes.post('/pending/:id/void', async (c) => {
    const body = await parseBody(c, voidPendingSchema);
    rejectFutureDates(db, now(), body.bookedOn);
    return c.json(voidPending(db, key(c.req.header('Idempotency-Key')), c.req.param('id'), body).result, 201);
  });

  return routes;
}
