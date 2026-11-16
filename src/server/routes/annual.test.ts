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
    now = new Date('2026-12-20T15:00:00Z');
    client.renewSession();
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

  it('a past year is already closed with its December 31st patrimony, so it cannot be closed by hand', async () => {
    await openPeriod(2025, '1000000');
    expect(errorCode((await post('/api/annual-periods/2025/close', {})).body)).toBe('PERIOD_CLOSED');
    expect(await period(2025)).toMatchObject({ status: 'closed', current: '0.00', growthPercent: '-100.00' });
  });
});

describe('recalculating closed months from the ledger', () => {
  const staleFrom = async () => ((await client.request('/api/annual-periods')).body as { staleFrom: string | null }).staleFrom;
  const recalculate = (fromMonth: string, idempotencyKey = client.nextKey()) =>
    client.request('/api/annual-periods/snapshots/recalculate', { method: 'POST', idempotencyKey, body: { fromMonth } });
  const snapshot = async (month: string) => (await period(2026)).snapshots.find((s) => s.month === month)?.patrimony;
  const income = async (amount: string, bookedOn: string) =>
    post('/api/transactions/income', { accountId: await galicia(), amount, bookedOn, description: 'Cargado tarde' });

  it('flags the first closed month a backdated movement changed, and recalculates from a chosen month', async () => {
    await openPeriod(2026, '30000000');
    expect(await staleFrom()).toBeNull();
    await income('1000000', '2026-03-10');
    expect(await staleFrom()).toBe('2026-03-01');
    expect(await snapshot('2026-03-01')).toBe('30000000.00'); // nothing rewrites history on its own

    const res = await recalculate('2026-03-01');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ months: 8, changed: 8 });
    expect(await snapshot('2026-02-01')).toBe('30000000.00');
    expect(await snapshot('2026-03-01')).toBe('31000000.00');
    expect(await snapshot('2026-10-01')).toBe('31000000.00');
    expect(await staleFrom()).toBeNull();
  });

  it('records each recalculation in the audit log with before and after, once per idempotency key', async () => {
    await openPeriod(2026, '30000000');
    await listing();
    await income('1000000', '2026-09-10');
    const key = client.nextKey();
    await recalculate('2026-09-01', key);
    await recalculate('2026-09-01', key);
    const rows = client.db.prepare("SELECT entity_id, action, op_id, before, after FROM audit_log WHERE entity = 'monthly_snapshots'").all() as {
      entity_id: string;
      action: string;
      op_id: string;
      before: string;
      after: string;
    }[];
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ entity_id: '2026-09-01', action: 'update', op_id: key });
    expect(JSON.parse(rows[0]?.before as string)).toEqual([
      { month: '2026-09-01', patrimonyMinor: '3000000000' },
      { month: '2026-10-01', patrimonyMinor: '3000000000' },
    ]);
    expect(JSON.parse(rows[0]?.after as string)).toEqual([
      { month: '2026-09-01', patrimonyMinor: '3100000000' },
      { month: '2026-10-01', patrimonyMinor: '3100000000' },
    ]);
  });

  it('keeps the rate each month was valued with, even if a rate for that day is loaded later', async () => {
    await openPeriod(2026, '30000000');
    await post('/api/accounts', { name: 'Dólares', currency: 'USD', openingBalance: '1000', openingDate: '2026-09-01' });
    await client.request('/api/exchange-rates/manual', { method: 'PUT', body: { rateType: 'mep', buy: '1000', rateDate: '2026-09-15' } });
    expect(await snapshot('2026-10-01')).toBe('31000000.00');

    await client.request('/api/exchange-rates/manual', { method: 'PUT', body: { rateType: 'mep', buy: '2000', rateDate: '2026-10-31' } });
    await income('500000', '2026-10-05');
    expect(await staleFrom()).toBe('2026-10-01'); // the movement counts; the later rate does not
    await recalculate('2026-10-01');
    expect(await snapshot('2026-10-01')).toBe('31500000.00');
  });

  it('updates the closing of a year that closed on December 31st', async () => {
    await openPeriod(2026, '30000000');
    now = new Date('2027-01-10T15:00:00Z');
    client.renewSession();
    expect(await period(2026)).toMatchObject({ status: 'closed', current: '30000000.00' });
    await income('2000000', '2026-12-20');
    expect(await staleFrom()).toBe('2026-12-01');
    await recalculate('2026-12-01');
    expect(await period(2026)).toMatchObject({ status: 'closed', current: '32000000.00' });
  });

  it('keeps the closing of a year closed by hand during the year', async () => {
    await openPeriod(2026, '30000000');
    await post('/api/annual-periods/2026/close', {});
    now = new Date('2027-01-10T15:00:00Z');
    client.renewSession();
    await listing(); // December's snapshot is taken here, before the backdated movement
    await income('1000000', '2026-12-20');
    expect((await recalculate('2026-12-01')).body).toEqual({ months: 1, changed: 1 });
    expect(await snapshot('2026-12-01')).toBe('31000000.00');
    expect(await period(2026)).toMatchObject({ status: 'closed', current: '30000000.00' });
  });

  it('only recalculates closed months, given as the first day of a month', async () => {
    await openPeriod(2026, '30000000');
    expect((await recalculate('2026-10-15')).status).toBe(400);
    expect((await recalculate('2026-11-01')).status).toBe(400); // the current month is not closed yet
    expect((await recalculate('2026-10-01')).body).toEqual({ months: 1, changed: 0 });
  });
});
