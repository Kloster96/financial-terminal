import { beforeEach, describe, expect, it } from 'vitest';
import { signedInClient, type TestClient } from '../__fixtures__/http';

let client: TestClient;
let galicia: string;
let mercadoPago: string;

const errorCode = (body: unknown) => (body as { error: { code: string } }).error.code;

async function createAccount(name: string, openingBalance?: string) {
  const res = await client.request('/api/accounts', {
    method: 'POST',
    idempotencyKey: client.nextKey(),
    body: { name, ...(openingBalance ? { openingBalance, openingDate: '2026-11-01' } : {}) },
  });
  return (res.body as { id: string }).id;
}

const post = (path: string, body: unknown, idempotencyKey = client.nextKey()) =>
  client.request(`/api/pending${path}`, { method: 'POST', idempotencyKey, body });

const patrimony = async () =>
  (await client.request('/api/patrimony')).body as { total: string; available: string; investments: string; pendingInterest: string; pendingLoans: string };

type Pending = { id: string; kind: string; concept: string; amount: string; status: string; expectedOn: string | null; origin: string | null };
const pendingList = async (status = 'pending') => ((await client.request(`/api/pending?status=${status}`)).body as { pending: Pending[] }).pending;

beforeEach(async () => {
  client = signedInClient();
  galicia = await createAccount('Galicia', '1000000');
  mercadoPago = await createAccount('Mercado Pago');
});

describe('loans', () => {
  it('moves cash into a loan-return receivable without changing the patrimony', async () => {
    const before = await patrimony();
    const res = await post('/loans', {
      fromAccountId: galicia,
      amount: '300000',
      concept: 'Préstamo a Juan',
      bookedOn: '2026-11-10',
      expectedOn: '2026-12-10',
      origin: 'Personal',
    });
    expect(res.status).toBe(201);
    expect(await pendingList()).toEqual([
      expect.objectContaining({ kind: 'loan_return', concept: 'Préstamo a Juan', amount: '300000.00', status: 'pending', expectedOn: '2026-12-10', origin: 'Personal' }),
    ]);
    expect(await patrimony()).toEqual({ ...before, available: '700000.00', pendingLoans: '300000.00' });
  });

  it('refuses a loan from an archived or unknown account', async () => {
    const old = await createAccount('Vieja');
    await client.request(`/api/accounts/${old}`, { method: 'PATCH', body: { archived: true } });
    expect(errorCode((await post('/loans', { fromAccountId: old, amount: '1', concept: 'X', bookedOn: '2026-11-10' })).body)).toBe('ACCOUNT_ARCHIVED');
    expect(errorCode((await post('/loans', { fromAccountId: '00000000-0000-4000-8000-999999999999', amount: '1', concept: 'X', bookedOn: '2026-11-10' })).body)).toBe(
      'UNKNOWN_ACCOUNT',
    );
  });

  it('validates the request shape', async () => {
    expect((await post('/loans', { fromAccountId: galicia, amount: '1', bookedOn: '2026-11-10' })).status).toBe(400);
    expect((await post('/loans', { fromAccountId: galicia, amount: '1', concept: 'X', bookedOn: '2026-11-10', expectedOn: '2026-02-30' })).status).toBe(422);
  });
});

describe('pending interest and crediting', () => {
  it('recognizes interest income as pending: the patrimony grows now', async () => {
    expect((await post('/interest', { amount: '200000', concept: 'Intereses FCI', bookedOn: '2026-11-10' })).status).toBe(201);
    expect(await patrimony()).toMatchObject({ total: '1200000.00', available: '1000000.00', pendingInterest: '200000.00' });
  });

  it('CASO 3 via the API: crediting 200.000 moves it from pending to available, total unchanged', async () => {
    const created = await post('/interest', { amount: '200000', concept: 'Intereses', bookedOn: '2026-11-10' });
    const id = (created.body as { id: string }).id;
    const before = await patrimony();

    const credited = await post(`/${id}/credit`, { toAccountId: mercadoPago, creditedOn: '2026-11-12' });
    expect(credited.status).toBe(201);
    const after = await patrimony();
    expect(after.total).toBe(before.total);
    expect(after.available).toBe('1200000.00');
    expect(after.pendingInterest).toBe('0.00');
    expect(await pendingList('credited')).toEqual([expect.objectContaining({ id, status: 'credited' })]);
  });

  it('cannot credit the same receivable twice, even with different keys', async () => {
    const id = ((await post('/interest', { amount: '10', concept: 'X', bookedOn: '2026-11-10' })).body as { id: string }).id;
    await post(`/${id}/credit`, { toAccountId: galicia, creditedOn: '2026-11-12' });
    const again = await post(`/${id}/credit`, { toAccountId: galicia, creditedOn: '2026-11-12' });
    expect(again.status).toBe(422);
    expect(errorCode(again.body)).toBe('PENDING_NOT_OPEN');
    expect((await patrimony()).available).toBe('1000010.00');
  });

  it('replays the same credit for the same key without crediting twice', async () => {
    const id = ((await post('/interest', { amount: '10', concept: 'X', bookedOn: '2026-11-10' })).body as { id: string }).id;
    const key = client.nextKey();
    const first = await post(`/${id}/credit`, { toAccountId: galicia, creditedOn: '2026-11-12' }, key);
    const retry = await post(`/${id}/credit`, { toAccountId: galicia, creditedOn: '2026-11-12' }, key);
    expect(retry.body).toEqual(first.body);
    expect((await patrimony()).available).toBe('1000010.00');
  });

  it('answers 404 for an unknown receivable', async () => {
    expect((await post('/00000000-0000-4000-8000-999999999999/credit', { toAccountId: galicia, creditedOn: '2026-11-12' })).status).toBe(404);
  });
});

describe('voiding', () => {
  it('voids a loan registered by mistake, returning the money', async () => {
    const id = ((await post('/loans', { fromAccountId: galicia, amount: '300000', concept: 'Error', bookedOn: '2026-11-10' })).body as { id: string }).id;
    expect((await post(`/${id}/void`, { bookedOn: '2026-11-11' })).status).toBe(201);
    expect(await patrimony()).toMatchObject({ available: '1000000.00', pendingLoans: '0.00', total: '1000000.00' });
    expect(await pendingList('cancelled')).toEqual([expect.objectContaining({ id, status: 'cancelled' })]);
    expect(errorCode((await post(`/${id}/void`, { bookedOn: '2026-11-11' })).body)).toBe('PENDING_NOT_OPEN');
  });

  it('keeps loans and pending credits out of the raw reversal path', async () => {
    await post('/loans', { fromAccountId: galicia, amount: '1', concept: 'X', bookedOn: '2026-11-10' });
    const movements = ((await client.request('/api/transactions?type=loan_out')).body as { movements: { id: string; reversible: boolean }[] }).movements;
    expect(movements[0]?.reversible).toBe(false);
    const res = await client.request(`/api/transactions/${movements[0]?.id}/reverse`, { method: 'POST', idempotencyKey: client.nextKey(), body: { bookedOn: '2026-11-11' } });
    expect(errorCode(res.body)).toBe('NOT_REVERSIBLE');
  });
});

describe('listing', () => {
  it('filters by status and rejects unknown ones', async () => {
    await post('/interest', { amount: '1', concept: 'Abierto', bookedOn: '2026-11-10' });
    expect((await pendingList('all')).map((p) => p.concept)).toEqual(['Abierto']);
    expect(await pendingList('credited')).toEqual([]);
    expect((await client.request('/api/pending?status=lost')).status).toBe(400);
  });
});
