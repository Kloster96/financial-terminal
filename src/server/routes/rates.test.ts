import { beforeEach, describe, expect, it } from 'vitest';
import { signedInClient, type TestClient } from '../__fixtures__/http';
import type { FetchedRate } from '../rates/dolarapi';

let client: TestClient;
let fetched: FetchedRate[] | Error;
// 2026-11-15 21:00 UTC is 18:00 in Buenos Aires.
const now = new Date('2026-11-15T21:00:00Z');

const errorCode = (body: unknown) => (body as { error: { code: string } }).error.code;

async function createAccount(name: string, currency: 'ARS' | 'USD', openingBalance?: string) {
  const res = await client.request('/api/accounts', {
    method: 'POST',
    idempotencyKey: client.nextKey(),
    body: { name, currency, ...(openingBalance ? { openingBalance, openingDate: '2026-11-01' } : {}) },
  });
  expect(res.status).toBe(201);
  return (res.body as { id: string }).id;
}

const refresh = () => client.request('/api/exchange-rates/refresh', { method: 'POST', body: {} });
const rates = async () => (await client.request('/api/exchange-rates')).body as Record<string, unknown>;
const patrimony = async () => (await client.request('/api/patrimony')).body as Record<string, unknown>;

beforeEach(() => {
  fetched = [
    { type: 'oficial', buy: '1520', sell: '1570', updatedAt: '2026-11-13T18:55:00.000Z' },
    { type: 'mep', buy: '1575.5', sell: '1580.9', updatedAt: '2026-11-15T20:57:00.000Z' },
  ];
  client = signedInClient(() => now, {
    fetchRates: async () => {
      if (fetched instanceof Error) throw fetched;
      return fetched;
    },
  });
});

describe('exchange rates', () => {
  it('starts empty and stores both rates on refresh, dated in the user time zone', async () => {
    expect(await rates()).toEqual({ displayRateType: 'mep', oficial: null, mep: null });
    expect((await refresh()).status).toBe(200);
    expect(await rates()).toEqual({
      displayRateType: 'mep',
      oficial: { buy: '1520', sell: '1570', date: '2026-11-13', source: 'api', stale: false },
      mep: { buy: '1575.5', sell: '1580.9', date: '2026-11-15', source: 'api', stale: false },
    });
  });

  it('keeps the last saved rates when there is no internet', async () => {
    await refresh();
    fetched = new Error('getaddrinfo ENOTFOUND dolarapi.com');
    const failed = await refresh();
    expect(failed.status).toBe(503);
    expect(errorCode(failed.body)).toBe('RATES_UNAVAILABLE');
    expect((await rates()).mep).toMatchObject({ buy: '1575.5' });
  });

  it('accepts a manual rate, which wins over the API on the same day', async () => {
    await refresh();
    const res = await client.request('/api/exchange-rates/manual', { method: 'PUT', body: { rateType: 'mep', buy: '1600', rateDate: '2026-11-15' } });
    expect(res.status).toBe(200);
    expect((await rates()).mep).toEqual({ buy: '1600', sell: null, date: '2026-11-15', source: 'manual', stale: false });
  });

  it('validates manual rates', async () => {
    expect((await client.request('/api/exchange-rates/manual', { method: 'PUT', body: { rateType: 'blue', buy: '1600', rateDate: '2026-11-15' } })).status).toBe(400);
    expect((await client.request('/api/exchange-rates/manual', { method: 'PUT', body: { rateType: 'mep', buy: '-1', rateDate: '2026-11-15' } })).status).toBe(400);
    expect((await client.request('/api/exchange-rates/manual', { method: 'PUT', body: { rateType: 'mep', buy: '1600', rateDate: '2026-02-30' } })).status).toBe(422);
  });

  it('flags a rate older than 3 days as stale', async () => {
    await client.request('/api/exchange-rates/manual', { method: 'PUT', body: { rateType: 'oficial', buy: '1500', rateDate: '2026-11-11' } });
    expect((await rates()).oficial).toMatchObject({ stale: true });
  });
});

describe('patrimony in pesos and dollars', () => {
  beforeEach(async () => {
    await createAccount('Galicia', 'ARS', '500000');
    await createAccount('Dólares', 'USD', '1000');
  });

  it('leaves dollars out, and says so, while there is no rate', async () => {
    expect(await patrimony()).toMatchObject({ total: '500000.00', excludedCurrencies: ['USD'], rate: null });
  });

  it('converts with the MEP buy rate by default, and with the oficial when chosen', async () => {
    await refresh();
    expect(await patrimony()).toMatchObject({
      total: '2075500.00',
      excludedCurrencies: [],
      rate: { type: 'mep', buy: '1575.5', date: '2026-11-15', source: 'api', stale: false },
    });
    expect((await client.request('/api/settings/rate-type', { method: 'PUT', body: { rateType: 'oficial' } })).status).toBe(200);
    expect(await patrimony()).toMatchObject({ total: '2020000.00', rate: { type: 'oficial', buy: '1520' } });
  });

  it('lists each account in its own currency', async () => {
    const accounts = ((await client.request('/api/accounts')).body as { accounts: { name: string; currency: string; balance: string }[] }).accounts;
    expect(accounts.map((a) => [a.name, a.currency, a.balance])).toEqual([
      ['Galicia', 'ARS', '500000.00'],
      ['Dólares', 'USD', '1000.00'],
    ]);
  });
});

describe('buying and selling dollars', () => {
  let pesos: string;
  let dollars: string;
  beforeEach(async () => {
    pesos = await createAccount('Galicia', 'ARS', '2000000');
    dollars = await createAccount('Dólares', 'USD');
  });

  const exchange = (body: unknown, idempotencyKey = client.nextKey()) =>
    client.request('/api/transactions/exchange', { method: 'POST', idempotencyKey, body });

  it('records both real amounts', async () => {
    const res = await exchange({ fromAccountId: pesos, toAccountId: dollars, fromAmount: '1580900', toAmount: '1000', bookedOn: '2026-11-15', description: 'Compra MEP' });
    expect(res.status).toBe(201);
    const accounts = ((await client.request('/api/accounts')).body as { accounts: { name: string; balance: string }[] }).accounts;
    expect(accounts.map((a) => a.balance)).toEqual(['419100.00', '1000.00']);
    const movement = ((await client.request('/api/transactions?type=fx_exchange')).body as { movements: Record<string, unknown>[] }).movements[0];
    expect(movement).toMatchObject({ type: 'fx_exchange', from: 'Galicia', to: 'Dólares', reversible: true });
  });

  it('refuses same-currency exchanges and is idempotent', async () => {
    const other = await createAccount('Mercado Pago', 'ARS');
    expect(errorCode((await exchange({ fromAccountId: pesos, toAccountId: other, fromAmount: '1', toAmount: '1', bookedOn: '2026-11-15' })).body)).toBe('CURRENCY_MISMATCH');
    const key = client.nextKey();
    const body = { fromAccountId: pesos, toAccountId: dollars, fromAmount: '1580', toAmount: '1', bookedOn: '2026-11-15' };
    const first = await exchange(body, key);
    expect((await exchange(body, key)).body).toEqual(first.body);
    const accounts = ((await client.request('/api/accounts')).body as { accounts: { balance: string }[] }).accounts;
    expect(accounts[1]?.balance).toBe('1.00');
  });

  it('refuses a transfer between currencies, pointing to the exchange instead', async () => {
    const res = await client.request('/api/transactions/transfer', {
      method: 'POST',
      idempotencyKey: client.nextKey(),
      body: { fromAccountId: pesos, toAccountId: dollars, amount: '1', bookedOn: '2026-11-15' },
    });
    expect(errorCode(res.body)).toBe('CURRENCY_MISMATCH');
  });
});
