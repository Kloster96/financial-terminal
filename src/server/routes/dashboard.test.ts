import { beforeEach, describe, expect, it } from 'vitest';
import { signedInClient, type TestClient } from '../__fixtures__/http';

let client: TestClient;

const errorCode = (body: unknown) => (body as { error: { code: string } }).error.code;

type Dashboard = {
  currency: string;
  rate: { type: string; buy: string; date: string } | null;
  scope: { accountId: string; accountName: string } | null;
  patrimony: { total: string; available: string; investments: string; pendingInterest: string; pendingLoans: string };
  year: { year: number; initialCapital: string; growthAmount: string; growthPercent: string } | null;
  period: { from: string; to: string; income: string; expenses: string; net: string; converted: boolean };
  patrimonialGoals: { name: string; target: string; progress: { percent: string; missing: string }; segments: { kind: string; amount: string; widthPercent: string }[] }[];
  secondaryGoals: { name: string; progress: { current: string } }[];
  annual: { year: number; initialCapital: string } | null;
  modules: { key: string; visible: boolean }[];
};

const dashboard = async (query = '') => {
  const res = await client.request(`/api/dashboard${query}`);
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return res.body as Dashboard;
};
const post = async (path: string, body: Record<string, unknown>) => {
  const res = await client.request(path, { method: 'POST', idempotencyKey: client.nextKey(), body });
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return res.body as { id: string };
};
const account = (name: string, openingBalance: string, currency = 'ARS') =>
  post('/api/accounts', { name, currency, openingBalance, openingDate: '2026-01-01' }).then((r) => r.id);
const setMep = (buy: string) => client.request('/api/exchange-rates/manual', { method: 'PUT', body: { rateType: 'mep', buy, rateDate: '2026-11-14' } });

beforeEach(() => {
  client = signedInClient(() => new Date('2026-11-15T15:00:00Z'));
});

describe('Patrimonio Global and module 01', () => {
  it('CASO 2: 47M with 1.4M of pending interest counts it once, in its own segment', async () => {
    await account('Galicia', '45600000');
    await post('/api/pending/interest', { amount: '1400000', concept: 'Intereses', bookedOn: '2026-11-10' });
    await post('/api/goals', { kind: 'total', name: 'Primer objetivo', target: '47000000' });

    const view = await dashboard();
    expect(view.patrimony).toEqual({ total: '47000000.00', available: '45600000.00', investments: '0.00', pendingInterest: '1400000.00', pendingLoans: '0.00' });
    const [goal] = view.patrimonialGoals;
    expect(goal?.progress.percent).toBe('100.00');
    expect(goal?.segments).toEqual([
      { kind: 'capital', amount: '45600000.00', widthPercent: '97.02' },
      { kind: 'pendingInterest', amount: '1400000.00', widthPercent: '2.98' },
      { kind: 'pendingLoans', amount: '0.00', widthPercent: '0.00' },
    ]);
  });

  it('shows the initial capital and nominal growth of the current year', async () => {
    await account('Galicia', '36000000');
    await post('/api/annual-periods', { year: 2026, initialCapital: '30000000', targetGrowthPercent: '50' });
    const view = await dashboard();
    expect(view.year).toEqual({ year: 2026, currency: 'ARS', initialCapital: '30000000.00', growthAmount: '6000000.00', growthPercent: '20.00' });
    expect(view.annual).toMatchObject({ year: 2026, initialCapital: '30000000.00' });
  });
});

describe('currency filter', () => {
  it('shows everything in dollars with the inverse of the chosen rate, keeping percentages', async () => {
    await account('Galicia', '1500000');
    await account('Dólares', '1000', 'USD');
    await setMep('1500');
    await post('/api/goals', { kind: 'total', name: 'Meta', target: '6000000' });

    const pesos = await dashboard();
    expect(pesos.patrimony.total).toBe('3000000.00');
    const dollars = await dashboard('?currency=USD');
    expect(dollars.currency).toBe('USD');
    expect(dollars.rate).toMatchObject({ type: 'mep', buy: '1500' });
    expect(dollars.patrimony.total).toBe('2000.00');
    expect(dollars.patrimonialGoals[0]).toMatchObject({ target: '4000.00', progress: { percent: '50.00', missing: '2000.00' } });
  });

  it('refuses dollars without a rate instead of showing wrong figures', async () => {
    await account('Galicia', '1000');
    const res = await client.request('/api/dashboard?currency=USD');
    expect(res.status).toBe(422);
    expect(errorCode(res.body)).toBe('NO_RATE');
    expect((await client.request('/api/dashboard?currency=EUR')).status).toBe(400);
  });
});

describe('period filter', () => {
  it('sums income and expenses of the current month by default, or of a chosen period', async () => {
    const galicia = await account('Galicia', '1000000');
    await post('/api/transactions/income', { accountId: galicia, amount: '100000', bookedOn: '2026-11-05' });
    await post('/api/transactions/expense', { accountId: galicia, amount: '30000', bookedOn: '2026-11-10' });
    await post('/api/transactions/income', { accountId: galicia, amount: '50000', bookedOn: '2026-10-20' });

    expect((await dashboard()).period).toEqual({ from: '2026-11-01', to: '2026-11-30', income: '100000.00', expenses: '30000.00', net: '70000.00', converted: false });
    expect((await dashboard('?from=2026-10-01&to=2026-10-31')).period).toMatchObject({ income: '50000.00', expenses: '0.00', net: '50000.00' });
    expect((await client.request('/api/dashboard?from=2026-11-30&to=2026-11-01')).status).toBe(400);
  });

  it('ignores opening balances and nets out reversals', async () => {
    const galicia = await account('Galicia', '1000000');
    const expense = (await post('/api/transactions/expense', { accountId: galicia, amount: '30000', bookedOn: '2026-11-10' })) as unknown as { transactionId: string };
    await post(`/api/transactions/${expense.transactionId}/reverse`, { bookedOn: '2026-11-11' });
    expect((await dashboard()).period).toMatchObject({ income: '0.00', expenses: '0.00', net: '0.00' });
  });

  it('converts flows in another currency with today\'s rate and says so', async () => {
    const dollars = await account('Dólares', '0', 'USD');
    await setMep('1500');
    await post('/api/transactions/income', { accountId: dollars, amount: '10', bookedOn: '2026-11-05' });
    expect((await dashboard()).period).toMatchObject({ income: '15000.00', converted: true });
    expect((await dashboard('?currency=USD')).period).toMatchObject({ income: '10.00', converted: false });
  });
});

describe('account filter', () => {
  it('limits the patrimony block and the period summary to one account; goals keep the total', async () => {
    const galicia = await account('Galicia', '1000000');
    const mp = await account('Mercado Pago', '200000');
    await post('/api/transactions/expense', { accountId: mp, amount: '5000', bookedOn: '2026-11-03' });
    await post('/api/transactions/expense', { accountId: galicia, amount: '7000', bookedOn: '2026-11-04' });
    await post('/api/goals', { kind: 'total', name: 'Meta', target: '2000000' });

    const view = await dashboard(`?accountId=${mp}`);
    expect(view.scope).toEqual({ accountId: mp, accountName: 'Mercado Pago' });
    expect(view.patrimony.total).toBe('195000.00');
    expect(view.period.expenses).toBe('5000.00');
    expect(view.patrimonialGoals[0]?.progress.percent).toBe('59.40'); // 1.188.000 of 2.000.000: the whole patrimony
    expect((await client.request('/api/dashboard?accountId=00000000-0000-4000-8000-999999999999')).status).toBe(404);
  });
});

describe('home modules', () => {
  it('shows the three modules of the spec by default and saves order and visibility', async () => {
    expect((await dashboard()).modules).toEqual([
      { key: 'patrimonial', visible: true },
      { key: 'secondary', visible: true },
      { key: 'annual', visible: true },
    ]);
    const modules = [
      { key: 'annual', visible: true },
      { key: 'patrimonial', visible: true },
      { key: 'secondary', visible: false },
    ];
    expect((await client.request('/api/settings/home-modules', { method: 'PUT', body: { modules } })).status).toBe(200);
    expect((await dashboard()).modules).toEqual(modules);
  });

  it('requires each of the three modules exactly once', async () => {
    const put = (modules: unknown) => client.request('/api/settings/home-modules', { method: 'PUT', body: { modules } });
    expect((await put([{ key: 'annual', visible: true }])).status).toBe(400);
    expect(
      (
        await put([
          { key: 'annual', visible: true },
          { key: 'annual', visible: false },
          { key: 'secondary', visible: true },
        ])
      ).status,
    ).toBe(400);
  });
});
