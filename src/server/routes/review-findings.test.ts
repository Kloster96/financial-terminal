import { beforeEach, describe, expect, it } from 'vitest';
import { signedInClient, type TestClient } from '../__fixtures__/http';

// Findings of the independent review of stages 7–9 (2026-11-16), one test each.
let client: TestClient;
let now: Date;

const errorCode = (body: unknown) => (body as { error: { code: string } }).error.code;
const post = (path: string, body: Record<string, unknown>, idempotencyKey: string | null = client.nextKey()) =>
  client.request(path, { method: 'POST', ...(idempotencyKey ? { idempotencyKey } : {}), body });
const created = async (path: string, body: Record<string, unknown>) => {
  const res = await post(path, body);
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return res.body as Record<string, string>;
};
const account = async (name: string, openingBalance: string, currency = 'ARS', openingDate = '2026-01-01') =>
  (await created('/api/accounts', { name, currency, openingBalance, openingDate })).id as string;
const setMep = (buy: string, rateDate = '2026-11-14') => client.request('/api/exchange-rates/manual', { method: 'PUT', body: { rateType: 'mep', buy, rateDate } });
const moveClock = (iso: string) => {
  now = new Date(iso);
  client.renewSession();
};
type Goal = { id: string; name: string; target: string; period: { id: string; status: string; end: string | null } | null; progress: { percent: string; missing: string; current: string } };
const goal = async (name: string) =>
  ((await client.request('/api/goals?archived=all')).body as { goals: Goal[] }).goals.find((g) => g.name === name) as Goal;

beforeEach(() => {
  now = new Date('2026-11-15T15:00:00Z');
  client = signedInClient(() => now);
});

describe('1. closed months and years cannot be written before anything is read', () => {
  it('rejects a contribution to last month once the month is over, even if nobody opened the goals', async () => {
    await created('/api/goals', { kind: 'monthly', name: 'Ahorro', target: '500000' });
    const november = (await goal('Ahorro')).period!.id;
    moveClock('2026-12-02T15:00:00Z');
    const res = await post(`/api/goals/periods/${november}/contributions`, { amount: '700', contributedOn: '2026-11-30' });
    expect(errorCode(res.body)).toBe('PERIOD_CLOSED');
  });

  it('rejects editing a finished year that has not been closed by a read yet', async () => {
    moveClock('2025-06-15T15:00:00Z');
    await account('Galicia', '1000', 'ARS', '2025-01-01');
    await created('/api/annual-periods', { year: 2025, initialCapital: '1000', targetGrowthPercent: '50' });
    moveClock('2026-01-03T15:00:00Z');
    const res = await client.request('/api/annual-periods/2025', { method: 'PATCH', body: { initialCapital: '999' } });
    expect(errorCode(res.body)).toBe('PERIOD_CLOSED');
  });
});

describe('2–3. dates after today are refused', () => {
  it('refuses future movements, contributions, opening balances, pending money and rates', async () => {
    const galicia = await account('Galicia', '1000');
    const future = '2026-11-16';
    expect(errorCode((await post('/api/transactions/income', { accountId: galicia, amount: '500', bookedOn: future })).body)).toBe('FUTURE_DATE');
    expect(errorCode((await post('/api/accounts', { name: 'X', openingBalance: '1', openingDate: future })).body)).toBe('FUTURE_DATE');
    expect(errorCode((await post('/api/pending/interest', { amount: '1', concept: 'X', bookedOn: future })).body)).toBe('FUTURE_DATE');
    expect(errorCode((await setMep('1', '2099-01-01')).body)).toBe('FUTURE_DATE');
    await created('/api/goals', { kind: 'purchase', name: 'Moto', target: '1000' });
    expect(errorCode((await post(`/api/goals/periods/${(await goal('Moto')).period!.id}/contributions`, { amount: '1', contributedOn: future })).body)).toBe(
      'FUTURE_DATE',
    );
  });

  it('still accepts today in the user time zone and an expected date in the future', async () => {
    moveClock('2026-11-16T02:30:00Z'); // still the 15th in Buenos Aires
    const galicia = await account('Galicia', '1000');
    expect((await post('/api/transactions/income', { accountId: galicia, amount: '1', bookedOn: '2026-11-15' })).status).toBe(201);
    expect((await post('/api/pending/interest', { amount: '1', concept: 'X', bookedOn: '2026-11-15', expectedOn: '2027-01-10' })).status).toBe(201);
  });
});

describe('5. a rate must be positive', () => {
  it('refuses a zero rate instead of breaking every screen', async () => {
    expect((await setMep('0')).status).toBe(400);
    expect((await setMep('0.00')).status).toBe(400);
  });
});

describe('4, 7, 8, 11. the home screen never fails or mixes figures', () => {
  it('shows the pesos view without a rate, leaving dollar flows out and saying so', async () => {
    const dollars = await account('Dólares', '0', 'USD');
    await created('/api/transactions/income', { accountId: dollars, amount: '10', bookedOn: '2026-11-05' });
    const res = await client.request('/api/dashboard');
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ excludedCurrencies: ['USD'], period: { income: '0.00' } });
  });

  it('in dollars, the patrimony block and the patrimonial goals show the same total to the cent', async () => {
    await account('Galicia', '550000');
    await setMep('1500');
    await created('/api/goals', { kind: 'total', name: 'Meta', target: '1000000' });
    const view = (await client.request('/api/dashboard?currency=USD')).body as { patrimony: { total: string }; patrimonialGoals: Goal[] };
    expect(view.patrimonialGoals[0]?.progress.current).toBe(view.patrimony.total);
  });

  it('reports currencies left out of the modules even when one peso account is filtered', async () => {
    const galicia = await account('Galicia', '1000');
    await account('Dólares', '100', 'USD');
    const view = (await client.request(`/api/dashboard?accountId=${galicia}`)).body as { excludedCurrencies: string[] };
    expect(view.excludedCurrencies).toEqual(['USD']);
  });

  it('keeps the annual evolution in pesos in the dollar view instead of valuing the past at today\'s rate', async () => {
    await account('Galicia', '36000000');
    await setMep('1500');
    await created('/api/annual-periods', { year: 2026, initialCapital: '30000000', targetGrowthPercent: '50' });
    const view = (await client.request('/api/dashboard?currency=USD')).body as { year: { currency: string; initialCapital: string }; annual: { currency: string; initialCapital: string } };
    expect(view.year).toMatchObject({ currency: 'ARS', initialCapital: '30000000.00' });
    expect(view.annual).toMatchObject({ currency: 'ARS', initialCapital: '30000000.00' });
  });
});

describe('6. editing a goal keeps the target shown and the progress on the same basis', () => {
  it('extending a closed deadline with a new amount reopens the period with that amount', async () => {
    moveClock('2026-11-01T15:00:00Z');
    await created('/api/goals', { kind: 'purchase', name: 'Moto', target: '1000', startsOn: '2026-11-01', endsOn: '2026-11-30' });
    await created(`/api/goals/periods/${(await goal('Moto')).period!.id}/contributions`, { amount: '500', contributedOn: '2026-11-01' });
    moveClock('2026-12-05T15:00:00Z');
    expect((await goal('Moto')).period?.status).toBe('closed');
    await client.request(`/api/goals/${(await goal('Moto')).id}`, { method: 'PATCH', body: { target: '2000', endsOn: '2026-12-31' } });
    expect(await goal('Moto')).toMatchObject({ target: '2000.00', period: { status: 'open' }, progress: { percent: '25.00', missing: '1500.00' } });
  });

  it('a new amount on a closed period leaves that period as it was, and the goal shows the amount it was measured with', async () => {
    moveClock('2026-11-01T15:00:00Z');
    await created('/api/goals', { kind: 'purchase', name: 'Moto', target: '1000', startsOn: '2026-11-01', endsOn: '2026-11-30' });
    moveClock('2026-12-05T15:00:00Z');
    await client.request(`/api/goals/${(await goal('Moto')).id}`, { method: 'PATCH', body: { target: '4000' } });
    expect(await goal('Moto')).toMatchObject({ target: '1000.00', progress: { missing: '1000.00' } });
  });
});

describe('9. every mutating POST requires an Idempotency-Key', () => {
  it('refuses archive, reorder and close without one', async () => {
    const { id } = await created('/api/goals', { kind: 'purchase', name: 'Moto', target: '1000' });
    await created('/api/annual-periods', { year: 2026, initialCapital: '1', targetGrowthPercent: '10' });
    expect((await post(`/api/goals/${id}/archive`, {}, null)).status).toBe(400);
    expect((await post('/api/goals/reorder', { ids: [id] }, null)).status).toBe(400);
    expect((await post('/api/annual-periods/2026/close', {}, null)).status).toBe(400);
    expect((await post(`/api/goals/${id}/archive`, {})).status).toBe(200);
  });
});

describe('10. a backdated movement that only moves money between buckets is detected', () => {
  it('flags a month whose total did not change but whose composition did', async () => {
    const galicia = await account('Galicia', '1000000');
    await created('/api/annual-periods', { year: 2026, initialCapital: '1000000', targetGrowthPercent: '10' });
    await client.request('/api/annual-periods'); // snapshots taken
    await created('/api/pending/loans', { fromAccountId: galicia, amount: '100000', concept: 'Préstamo', bookedOn: '2026-03-10' });
    expect(((await client.request('/api/annual-periods')).body as { staleFrom: string }).staleFrom).toBe('2026-03-01');
  });
});

describe('12. unarchiving a monthly goal does not invent months', () => {
  it('starts again from the current month', async () => {
    const { id } = await created('/api/goals', { kind: 'monthly', name: 'Ahorro', target: '500000' });
    await post(`/api/goals/${id}/archive`, {});
    moveClock('2027-02-10T15:00:00Z');
    await post(`/api/goals/${id}/unarchive`, {});
    const history = (await client.request(`/api/goals/${id}/history`)).body as { periods: { start: string }[] };
    expect(history.periods.map((p) => p.start)).toEqual(['2027-02-01', '2026-11-01']);
  });
});
