import { beforeEach, describe, expect, it } from 'vitest';
import { signedInClient, type TestClient } from '../__fixtures__/http';

let client: TestClient;
let now: Date;

const errorCode = (body: unknown) => (body as { error: { code: string } }).error.code;

type Period = {
  year: number;
  status: string;
  initialCapital: string;
  targetGrowthPercent: string;
  targetPatrimony: string;
  current: string;
  growthAmount: string;
  growthPercent: string;
  differenceVsTarget: string;
  progress: { percent: string; band: string };
  snapshots: { month: string; patrimony: string }[];
};
type Listing = { periods: Period[]; suggestion: { year: number; initialCapital: string } };

const listing = async () => (await client.request('/api/annual-periods')).body as Listing;
const period = async (year: number) => (await listing()).periods.find((p) => p.year === year) as Period;
const post = (path: string, body: Record<string, unknown>) => client.request(path, { method: 'POST', idempotencyKey: client.nextKey(), body });
const openPeriod = (year: number, initialCapital: string, targetGrowthPercent = '50') =>
  post('/api/annual-periods', { year, initialCapital, targetGrowthPercent });

beforeEach(async () => {
  now = new Date('2026-11-15T15:00:00Z');
  client = signedInClient(() => now);
  await post('/api/accounts', { name: 'Galicia', openingBalance: '30000000', openingDate: '2026-01-01' });
});

describe('spec §6: the year is measured against its initial capital', () => {
  it('30M at +50 % targets 45M; 36M today is +6M, +20 %, 9M short', async () => {
    expect((await openPeriod(2026, '30000000')).status).toBe(201);
    await post('/api/transactions/income', { accountId: await galicia(), amount: '6000000', bookedOn: '2026-06-10', description: 'Bono' });
    expect(await period(2026)).toMatchObject({
      status: 'open',
      initialCapital: '30000000.00',
      targetGrowthPercent: '50',
      targetPatrimony: '45000000.00',
      current: '36000000.00',
      growthAmount: '6000000.00',
      growthPercent: '20.00',
      differenceVsTarget: '-9000000.00',
      progress: { percent: '80.00', band: 'green' },
    });
  });

  it('keeps one closing snapshot per finished month, never comparing against the previous month', async () => {
    await openPeriod(2026, '30000000');
    await post('/api/transactions/income', { accountId: await galicia(), amount: '6000000', bookedOn: '2026-06-10', description: 'Bono' });
    const { snapshots } = await period(2026);
    expect(snapshots.map((s) => s.month)).toEqual(
      ['01', '02', '03', '04', '05', '06', '07', '08', '09', '10'].map((m) => `2026-${m}-01`),
    );
    expect(snapshots[4]).toEqual({ month: '2026-05-01', patrimony: '30000000.00' });
    expect(snapshots[5]).toEqual({ month: '2026-06-01', patrimony: '36000000.00' });
    await listing(); // taking snapshots again must not duplicate them
    expect((await period(2026)).snapshots).toHaveLength(10);
  });

  it('values dollars in a snapshot with the rate in force at the end of that month', async () => {
    await openPeriod(2026, '30000000');
    await post('/api/accounts', { name: 'Dólares', currency: 'USD', openingBalance: '1000', openingDate: '2026-09-01' });
    await client.request('/api/exchange-rates/manual', { method: 'PUT', body: { rateType: 'mep', buy: '1000', rateDate: '2026-09-15' } });
    await client.request('/api/exchange-rates/manual', { method: 'PUT', body: { rateType: 'mep', buy: '1500', rateDate: '2026-11-01' } });
    const p = await period(2026);
    expect(p.snapshots.find((s) => s.month === '2026-10-01')?.patrimony).toBe('31000000.00');
    expect(p.current).toBe('31500000.00');
  });
});

describe('creating, editing and closing periods', () => {
  it('suggests the current patrimony for the first year and validates input', async () => {
    expect((await listing()).suggestion).toEqual({ year: 2026, initialCapital: '30000000.00' });
    expect((await openPeriod(2027, '1')).status).toBe(400); // future years cannot start yet
    expect(errorCode((await openPeriod(2026, '0')).body)).toBe('INVALID_AMOUNT');
    expect((await post('/api/annual-periods', { year: 2026, initialCapital: '1', targetGrowthPercent: 'mucho' })).status).toBe(400);
    await openPeriod(2026, '30000000');
    expect(errorCode((await openPeriod(2026, '30000000')).body)).toBe('ANNUAL_PERIOD_EXISTS');
  });

  it('edits the target and the initial capital of an open period', async () => {
    await openPeriod(2026, '30000000');
    expect((await client.request('/api/annual-periods/2026', { method: 'PATCH', body: { targetGrowthPercent: '40', initialCapital: '25000000' } })).status).toBe(200);
    expect(await period(2026)).toMatchObject({ targetGrowthPercent: '40', initialCapital: '25000000.00', targetPatrimony: '35000000.00' });
  });

  it('closes a year when the next one starts; the new year starts from the previous closing and the old one stays', async () => {
    await openPeriod(2026, '30000000');
    await post('/api/transactions/income', { accountId: await galicia(), amount: '1000000', bookedOn: '2026-12-20', description: 'Aguinaldo' });

    now = new Date('2027-01-10T15:00:00Z');
    client.renewSession();
    await post('/api/transactions/income', { accountId: await galicia(), amount: '500000', bookedOn: '2027-01-05', description: 'Sueldo' });
    const { periods, suggestion } = await listing();
    expect(periods[0]).toMatchObject({ year: 2026, status: 'closed', current: '31000000.00' });
    expect(periods[0]?.snapshots).toHaveLength(12);
    expect(suggestion).toEqual({ year: 2027, initialCapital: '31000000.00' });

    await openPeriod(2027, suggestion.initialCapital, '30');
    expect((await listing()).periods.map((p) => [p.year, p.status])).toEqual([
      [2027, 'open'],
      [2026, 'closed'],
    ]);
    expect(errorCode((await client.request('/api/annual-periods/2026', { method: 'PATCH', body: { targetGrowthPercent: '10' } })).body)).toBe('PERIOD_CLOSED');
  });

  it('closes the open year by hand with the patrimony of today', async () => {
    await openPeriod(2026, '30000000');
    expect((await post('/api/annual-periods/2026/close', {})).status).toBe(200);
    expect(await period(2026)).toMatchObject({ status: 'closed', current: '30000000.00' });
    expect(errorCode((await post('/api/annual-periods/2026/close', {})).body)).toBe('PERIOD_CLOSED');
    expect((await post('/api/annual-periods/2020/close', {})).status).toBe(404);
  });
});

async function galicia(): Promise<string> {
  const { accounts } = (await client.request('/api/accounts')).body as { accounts: { id: string; name: string }[] };
  return (accounts.find((a) => a.name === 'Galicia') as { id: string }).id;
}

describe('annual period edge cases', () => {
  const patch = (year: string, body: Record<string, unknown>) => client.request(`/api/annual-periods/${year}`, { method: 'PATCH', body });

  it('answers 404 for unknown or malformed years and rejects a zero initial capital', async () => {
    expect((await patch('2020', { targetGrowthPercent: '10' })).status).toBe(404);
    expect((await patch('dosmil', { targetGrowthPercent: '10' })).status).toBe(404);
    await openPeriod(2026, '30000000');
    expect(errorCode((await patch('2026', { initialCapital: '0' })).body)).toBe('INVALID_AMOUNT');
    expect((await patch('2026', { targetGrowthPercent: '25' })).status).toBe(200);
    expect(await period(2026)).toMatchObject({ initialCapital: '30000000.00', targetGrowthPercent: '25' });
  });

  it('closing a past year by hand takes its December 31st patrimony', async () => {
    await openPeriod(2025, '1000000');
    expect((await post('/api/annual-periods/2025/close', {})).status).toBe(200);
    expect(await period(2025)).toMatchObject({ status: 'closed', current: '0.00', growthPercent: '-100.00' });
  });
});
