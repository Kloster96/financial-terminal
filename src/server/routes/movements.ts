import { Hono, type Context } from 'hono';
import {
  createAccountSchema,
  createCategorySchema,
  dateSchema,
  incomeExpenseSchema,
  MOVEMENT_TYPES,
  reverseSchema,
  transferSchema,
  updateAccountSchema,
} from '../../shared/schemas/movements';
import { exchangeSchema } from '../../shared/schemas/rates';
import type { Database } from '../db/connection';
import { listCategories } from '../db/repositories/categories';
import { MOVEMENT_SORTS, type MovementFilters, type MovementSort } from '../db/repositories/ledger';
import { HttpError, parseBody } from '../http/errors';
import { rejectFutureDates } from '../http/dates';
import type { AppEnv } from '../http/session';
import {
  createAccount,
  createCategory,
  listAccounts,
  listMovements,
  recordExchange,
  recordIncomeOrExpense,
  recordTransfer,
  reverseMovement,
  updateAccount,
} from '../services/movements';

/** Every state-changing POST carries the client's operation id (ADR 0011). */
const idempotencyKey = (c: Context): string => c.req.header('Idempotency-Key') ?? '';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function parseFilters(c: Context): MovementFilters {
  const query = c.req.query();
  const invalid = (what: string) => new HttpError(400, 'VALIDATION_ERROR', `Invalid ${what}`);
  if (query.accountId !== undefined && !UUID.test(query.accountId)) throw invalid('accountId');
  if (query.type !== undefined && !(MOVEMENT_TYPES as readonly string[]).includes(query.type)) throw invalid('type');
  for (const key of ['from', 'to'] as const) {
    if (query[key] !== undefined && !dateSchema.safeParse(query[key]).success) throw invalid(key);
  }
  if (query.sort !== undefined && !(MOVEMENT_SORTS as readonly string[]).includes(query.sort)) throw invalid('sort');
  if (query.dir !== undefined && query.dir !== 'asc' && query.dir !== 'desc') throw invalid('dir');
  const limit = query.limit === undefined ? 50 : Number(query.limit);
  const offset = query.offset === undefined ? 0 : Number(query.offset);
  if (!Number.isInteger(limit) || limit < 1 || limit > 200) throw invalid('limit');
  if (!Number.isInteger(offset) || offset < 0) throw invalid('offset');
  return {
    limit,
    offset,
    ...(query.accountId ? { accountId: query.accountId } : {}),
    ...(query.type ? { type: query.type } : {}),
    ...(query.from ? { from: query.from } : {}),
    ...(query.to ? { to: query.to } : {}),
    ...(query.q?.trim() ? { text: query.q.trim() } : {}),
    ...(query.sort ? { sort: query.sort as MovementSort } : {}),
    ...(query.dir ? { dir: query.dir as 'asc' | 'desc' } : {}),
  };
}

export function movementRoutes(db: Database, now: () => Date): Hono<AppEnv> {
  const routes = new Hono<AppEnv>();

  routes.get('/accounts', (c) => c.json({ accounts: listAccounts(db) }));

  routes.post('/accounts', async (c) => {
    const body = await parseBody(c, createAccountSchema);
    rejectFutureDates(db, now(), body.openingDate);
    return c.json(createAccount(db, idempotencyKey(c), body).result, 201);
  });

  routes.patch('/accounts/:id', async (c) => {
    const body = await parseBody(c, updateAccountSchema);
    return c.json(updateAccount(db, c.req.param('id'), body, now()));
  });

  routes.get('/categories', (c) => c.json({ categories: listCategories(db) }));

  routes.post('/categories', async (c) => {
    const body = await parseBody(c, createCategorySchema);
    return c.json(createCategory(db, idempotencyKey(c), body).result, 201);
  });

  routes.get('/transactions', (c) => c.json(listMovements(db, parseFilters(c))));

  for (const type of ['income', 'expense'] as const) {
    routes.post(`/transactions/${type}`, async (c) => {
      const body = await parseBody(c, incomeExpenseSchema);
      rejectFutureDates(db, now(), body.bookedOn);
      return c.json(recordIncomeOrExpense(db, idempotencyKey(c), type, body).result, 201);
    });
  }

  routes.post('/transactions/transfer', async (c) => {
    const body = await parseBody(c, transferSchema);
    rejectFutureDates(db, now(), body.bookedOn);
    return c.json(recordTransfer(db, idempotencyKey(c), body).result, 201);
  });

  routes.post('/transactions/exchange', async (c) => {
    const body = await parseBody(c, exchangeSchema);
    rejectFutureDates(db, now(), body.bookedOn);
    return c.json(recordExchange(db, idempotencyKey(c), body).result, 201);
  });

  routes.post('/transactions/:id/reverse', async (c) => {
    const body = await parseBody(c, reverseSchema);
    rejectFutureDates(db, now(), body.bookedOn);
    return c.json(reverseMovement(db, idempotencyKey(c), c.req.param('id'), body).result, 201);
  });

  return routes;
}
