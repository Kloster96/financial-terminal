import { beforeEach, describe, expect, it } from 'vitest';
import { signedInClient, type TestClient } from '../__fixtures__/http';

let client: TestClient;
beforeEach(() => {
  client = signedInClient();
});

const errorCode = (body: unknown) => (body as { error: { code: string } }).error.code;

async function createAccount(name: string, openingBalance?: string) {
  const res = await client.request('/api/accounts', {
    method: 'POST',
    idempotencyKey: client.nextKey(),
    body: { name, ...(openingBalance ? { openingBalance, openingDate: '2026-11-01' } : {}) },
  });
  expect(res.status).toBe(201);
  return (res.body as { id: string }).id;
}

async function listAccounts() {
  const res = await client.request('/api/accounts');
  return (res.body as { accounts: { id: string; name: string; balance: string; archived: boolean }[] }).accounts;
}

const balanceOf = async (id: string) => (await listAccounts()).find((a) => a.id === id)?.balance;

describe('accounts', () => {
  it('creates a cash account with its opening balance in one atomic operation', async () => {
    const id = await createAccount('Banco Galicia', '30000000');
    expect(await listAccounts()).toEqual([{ id, name: 'Banco Galicia', institution: null, currency: 'ARS', balance: '30000000.00', archived: false }]);
  });

  it('creates an account without opening balance', async () => {
    const id = await createAccount('Efectivo');
    expect(await balanceOf(id)).toBe('0.00');
  });

  it('requires an idempotency key and creates nothing twice for the same key', async () => {
    expect((await client.request('/api/accounts', { method: 'POST', body: { name: 'X' } })).status).toBe(400);
    const key = client.nextKey();
    const first = await client.request('/api/accounts', { method: 'POST', idempotencyKey: key, body: { name: 'Galicia', openingBalance: '100' , openingDate: '2026-11-01' } });
    const retry = await client.request('/api/accounts', { method: 'POST', idempotencyKey: key, body: { name: 'Galicia', openingBalance: '100', openingDate: '2026-11-01' } });
    expect(retry.body).toEqual(first.body);
    expect(await listAccounts()).toHaveLength(1);
  });

  it('rejects amounts with more than 2 decimals or a sign', async () => {
    for (const openingBalance of ['10.005', '-5', '1e3', '']) {
      const res = await client.request('/api/accounts', {
        method: 'POST',
        idempotencyKey: client.nextKey(),
        body: { name: 'X', openingBalance, openingDate: '2026-11-01' },
      });
      expect(res.status, openingBalance).toBe(400);
    }
  });

  it('renames an account and only archives it when its balance is zero', async () => {
    const full = await createAccount('Galicia', '10');
    const empty = await createAccount('Vieja');
    expect((await client.request(`/api/accounts/${full}`, { method: 'PATCH', body: { name: 'Galicia CA' } })).status).toBe(200);
    const blocked = await client.request(`/api/accounts/${full}`, { method: 'PATCH', body: { archived: true } });
    expect(blocked.status).toBe(422);
    expect(errorCode(blocked.body)).toBe('ACCOUNT_NOT_EMPTY');
    expect((await client.request(`/api/accounts/${empty}`, { method: 'PATCH', body: { archived: true } })).status).toBe(200);
    expect((await listAccounts()).map((a) => [a.name, a.archived])).toEqual([
      ['Galicia CA', false],
      ['Vieja', true],
    ]);
  });
});

describe('account edits', () => {
  it('sets and clears the institution, and reactivates an archived account', async () => {
    const id = await createAccount('Caja');
    const set = await client.request(`/api/accounts/${id}`, { method: 'PATCH', body: { institution: 'Banco Nación' } });
    expect((set.body as { institution: string }).institution).toBe('Banco Nación');
    const cleared = await client.request(`/api/accounts/${id}`, { method: 'PATCH', body: { institution: null, archived: true } });
    expect(cleared.body).toMatchObject({ institution: null, archived: true });
    const reactivated = await client.request(`/api/accounts/${id}`, { method: 'PATCH', body: { archived: false } });
    expect((reactivated.body as { archived: boolean }).archived).toBe(false);
  });

  it('answers 404 for an account that does not exist', async () => {
    const res = await client.request('/api/accounts/00000000-0000-4000-8000-999999999999', { method: 'PATCH', body: { name: 'X' } });
    expect(res.status).toBe(404);
  });
});

describe('movements', () => {
  let galicia: string;
  let mercadoPago: string;
  beforeEach(async () => {
    galicia = await createAccount('Galicia', '1000000');
    mercadoPago = await createAccount('Mercado Pago');
  });

  const post = (path: string, body: unknown, idempotencyKey = client.nextKey()) =>
    client.request(`/api/transactions/${path}`, { method: 'POST', idempotencyKey, body });

  it('records income and expense against the cash account', async () => {
    expect((await post('income', { accountId: galicia, amount: '250000', bookedOn: '2026-11-05', description: 'Sueldo' })).status).toBe(201);
    expect((await post('expense', { accountId: galicia, amount: '50000.50', bookedOn: '2026-11-06', description: 'Super' })).status).toBe(201);
    expect(await balanceOf(galicia)).toBe('1199999.50');
  });

  it('CASO 4 via the API: a transfer between own accounts leaves the total unchanged', async () => {
    const before = (await listAccounts()).reduce((sum, a) => sum + Number(a.balance), 0);
    expect((await post('transfer', { fromAccountId: galicia, toAccountId: mercadoPago, amount: '500000', bookedOn: '2026-11-07' })).status).toBe(201);
    expect(await balanceOf(galicia)).toBe('500000.00');
    expect(await balanceOf(mercadoPago)).toBe('500000.00');
    const after = (await listAccounts()).reduce((sum, a) => sum + Number(a.balance), 0);
    expect(after).toBe(before);
  });

  it('CASO 6, reinterpreted: sending the same movement twice records it once', async () => {
    const key = client.nextKey();
    const body = { accountId: galicia, amount: '1000', bookedOn: '2026-11-05', description: 'Doble toque' };
    const first = await post('income', body, key);
    const second = await post('income', body, key);
    expect(second.body).toEqual(first.body);
    expect(await balanceOf(galicia)).toBe('1001000.00');
  });

  it('rejects a transfer to the same account, unknown accounts and archived accounts in Spanish-translatable codes', async () => {
    expect(errorCode((await post('transfer', { fromAccountId: galicia, toAccountId: galicia, amount: '1', bookedOn: '2026-11-07' })).body)).toBe('SAME_ACCOUNT');
    expect(errorCode((await post('income', { accountId: '00000000-0000-4000-8000-999999999999', amount: '1', bookedOn: '2026-11-07' })).body)).toBe('UNKNOWN_ACCOUNT');
    const old = await createAccount('Vieja');
    await client.request(`/api/accounts/${old}`, { method: 'PATCH', body: { archived: true } });
    expect(errorCode((await post('income', { accountId: old, amount: '1', bookedOn: '2026-11-07' })).body)).toBe('ACCOUNT_ARCHIVED');
  });

  it('rejects impossible dates', async () => {
    expect((await post('income', { accountId: galicia, amount: '1', bookedOn: '2026-02-30' })).status).toBe(422);
  });

  it('corrects a movement by reversing it, once, and never edits history', async () => {
    const income = await post('income', { accountId: galicia, amount: '1000', bookedOn: '2026-11-05', description: 'Error de carga' });
    const id = (income.body as { transactionId: string }).transactionId;
    const reversal = await client.request(`/api/transactions/${id}/reverse`, { method: 'POST', idempotencyKey: client.nextKey(), body: { bookedOn: '2026-11-06' } });
    expect(reversal.status).toBe(201);
    expect(await balanceOf(galicia)).toBe('1000000.00');

    const again = await client.request(`/api/transactions/${id}/reverse`, { method: 'POST', idempotencyKey: client.nextKey(), body: { bookedOn: '2026-11-06' } });
    expect(errorCode(again.body)).toBe('ALREADY_REVERSED');
    const missing = await client.request('/api/transactions/00000000-0000-4000-8000-999999999999/reverse', {
      method: 'POST',
      idempotencyKey: client.nextKey(),
      body: { bookedOn: '2026-11-06' },
    });
    expect(missing.status).toBe(404);
  });

  it('assigns categories and refuses unknown ones', async () => {
    const created = await client.request('/api/categories', { method: 'POST', idempotencyKey: client.nextKey(), body: { name: 'Sueldo', direction: 'income' } });
    expect(created.status).toBe(201);
    const categoryId = (created.body as { id: string }).id;
    expect((await client.request('/api/categories')).body).toEqual({ categories: [{ id: categoryId, name: 'Sueldo', direction: 'income' }] });
    expect((await post('income', { accountId: galicia, amount: '1', bookedOn: '2026-11-05', categoryId })).status).toBe(201);
    expect(errorCode((await post('income', { accountId: galicia, amount: '1', bookedOn: '2026-11-05', categoryId: '00000000-0000-4000-8000-999999999999' })).body)).toBe('UNKNOWN_CATEGORY');
  });
});

describe('movement list', () => {
  let galicia: string;
  let mercadoPago: string;
  beforeEach(async () => {
    galicia = await createAccount('Galicia', '1000000');
    mercadoPago = await createAccount('Mercado Pago');
    const post = (path: string, body: unknown) => client.request(`/api/transactions/${path}`, { method: 'POST', idempotencyKey: client.nextKey(), body });
    await post('income', { accountId: galicia, amount: '250000', bookedOn: '2026-11-05', description: 'Sueldo noviembre' });
    await post('expense', { accountId: mercadoPago, amount: '100', bookedOn: '2026-11-06', description: 'Café' });
    await post('transfer', { fromAccountId: galicia, toAccountId: mercadoPago, amount: '500000', bookedOn: '2026-11-07', description: 'Ahorro' });
  });

  type Movement = { type: string; bookedOn: string; description: string; category: string | null; amount: string; patrimonyEffect: string; from: string | null; to: string | null; reversible: boolean };
  const list = async (query = '') => ((await client.request(`/api/transactions${query}`)).body as { movements: Movement[]; hasMore: boolean }).movements;

  it('lists newest first with derived origin, destination and patrimony effect', async () => {
    const movements = await list();
    expect(movements.map((m) => [m.type, m.bookedOn, m.amount, m.patrimonyEffect, m.from, m.to])).toEqual([
      ['transfer', '2026-11-07', '500000.00', '0.00', 'Galicia', 'Mercado Pago'],
      ['expense', '2026-11-06', '100.00', '-100.00', 'Mercado Pago', null],
      ['income', '2026-11-05', '250000.00', '250000.00', null, 'Galicia'],
      ['opening_balance', '2026-11-01', '1000000.00', '1000000.00', null, 'Galicia'],
    ]);
    expect(movements.every((m) => m.reversible)).toBe(true);
  });

  it('filters by account, type, date range and text', async () => {
    expect((await list(`?accountId=${mercadoPago}`)).map((m) => m.type)).toEqual(['transfer', 'expense']);
    expect((await list('?type=income')).map((m) => m.description)).toEqual(['Sueldo noviembre']);
    expect((await list('?from=2026-11-06&to=2026-11-06')).map((m) => m.type)).toEqual(['expense']);
    expect((await list('?q=sueldo')).map((m) => m.type)).toEqual(['income']);
  });

  it.each([
    '?accountId=not-a-uuid',
    '?type=fd_maturity',
    '?from=2026-13-01x',
    '?to=yesterday',
    '?limit=0',
    '?limit=500',
    '?offset=-1',
  ])('rejects invalid filter %s with 400', async (query) => {
    expect((await client.request(`/api/transactions${query}`)).status).toBe(400);
  });

  it.each([
    ['?sort=amount&dir=desc', ['opening_balance', 'transfer', 'income', 'expense']],
    ['?sort=amount&dir=asc', ['expense', 'income', 'transfer', 'opening_balance']],
    ['?sort=description&dir=asc', ['opening_balance', 'transfer', 'expense', 'income']],
    ['?sort=account&dir=asc', ['transfer', 'income', 'opening_balance', 'expense']],
    ['?sort=date&dir=asc', ['opening_balance', 'income', 'expense', 'transfer']],
  ])('sorts on the server so pagination stays correct (%s)', async (query, expected) => {
    expect((await list(query)).map((m) => m.type)).toEqual(expected);
  });

  it('sorts by category with uncategorized movements last', async () => {
    const created = await client.request('/api/categories', { method: 'POST', idempotencyKey: client.nextKey(), body: { name: 'Bar', direction: 'expense' } });
    await client.request('/api/transactions/expense', {
      method: 'POST',
      idempotencyKey: client.nextKey(),
      body: { accountId: mercadoPago, amount: '5', bookedOn: '2026-11-08', categoryId: (created.body as { id: string }).id },
    });
    expect((await list('?sort=category&dir=asc'))[0]?.category).toBe('Bar');
  });

  it.each(['?sort=balance', '?dir=sideways'])('rejects invalid sort %s', async (query) => {
    expect((await client.request(`/api/transactions${query}`)).status).toBe(400);
  });

  it('paginates', async () => {
    const res = await client.request('/api/transactions?limit=2');
    expect((res.body as { movements: unknown[]; hasMore: boolean }).movements).toHaveLength(2);
    expect((res.body as { hasMore: boolean }).hasMore).toBe(true);
    const next = await client.request('/api/transactions?limit=2&offset=2');
    expect((next.body as { hasMore: boolean }).hasMore).toBe(false);
  });
});
