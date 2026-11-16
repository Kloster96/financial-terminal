import { beforeEach, describe, expect, it } from 'vitest';
import { signedInClient, type TestClient } from '../__fixtures__/http';

let client: TestClient;
let now: Date;

const errorCode = (body: unknown) => (body as { error: { code: string } }).error.code;

type Goal = {
  id: string;
  kind: string;
  name: string;
  target: string;
  startsOn: string | null;
  endsOn: string | null;
  colorKey: string | null;
  icon: string | null;
  archived: boolean;
  sortOrder: number;
  period: { id: string; start: string; end: string | null; status: string } | null;
  progress: { current: string; percent: string; barPercent: string; band: string; missing: string; surplus: string };
};

const goals = async (query = '') => ((await client.request(`/api/goals${query}`)).body as { goals: Goal[] }).goals;
const byName = async (name: string) => (await goals('?archived=all')).find((g) => g.name === name) as Goal;

async function createGoal(body: Record<string, unknown>) {
  const res = await client.request('/api/goals', { method: 'POST', idempotencyKey: client.nextKey(), body });
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return (res.body as { id: string }).id;
}

const contribute = (periodId: string, amount: string, contributedOn: string, idempotencyKey = client.nextKey()) =>
  client.request(`/api/goals/periods/${periodId}/contributions`, { method: 'POST', idempotencyKey, body: { amount, contributedOn } });

beforeEach(() => {
  now = new Date('2026-11-15T15:00:00Z'); // 12:00 in Buenos Aires
  client = signedInClient(() => now);
});

describe('creating the three kinds of goals', () => {
  it('total-amount goals compare against the converted patrimony', async () => {
    await client.request('/api/accounts', { method: 'POST', idempotencyKey: client.nextKey(), body: { name: 'Galicia', openingBalance: '23500000', openingDate: '2026-11-01' } });
    await createGoal({ kind: 'total', name: 'Primer objetivo', target: '47000000', colorKey: 'ocean', icon: 'target' });
    const goal = await byName('Primer objetivo');
    expect(goal).toMatchObject({ kind: 'total', period: null, colorKey: 'ocean', icon: 'target' });
    expect(goal.progress).toEqual({ current: '23500000.00', percent: '50.00', barPercent: '50.00', band: 'yellow', missing: '23500000.00', surplus: '0.00' });
  });

  it('CASO 1: a monthly saving of 500.000 with 600.000 contributed is 120 %, full cyan bar, 100.000 surplus', async () => {
    await createGoal({ kind: 'monthly', name: 'Ahorro mensual', target: '500000' });
    const goal = await byName('Ahorro mensual');
    expect(goal.period).toMatchObject({ start: '2026-11-01', end: '2026-11-30', status: 'open' });
    expect((await contribute(goal.period!.id, '600000', '2026-11-10')).status).toBe(201);
    expect((await byName('Ahorro mensual')).progress).toEqual({
      current: '600000.00',
      percent: '120.00',
      barPercent: '100.00',
      band: 'cyan',
      missing: '0.00',
      surplus: '100000.00',
    });
  });

  it('one-off purchases can be open-ended or have a deadline', async () => {
    await createGoal({ kind: 'purchase', name: 'Notebook', target: '2000000', endsOn: '2027-03-31', icon: 'laptop' });
    await createGoal({ kind: 'purchase', name: 'Viaje', target: '5000000' });
    expect((await byName('Notebook')).period).toMatchObject({ start: '2026-11-15', end: '2027-03-31', status: 'open' });
    expect((await byName('Viaje')).period).toMatchObject({ start: '2026-11-15', end: null, status: 'open' });
  });

  it('validates input: kinds, colors, icons, amounts and dates', async () => {
    const bad = async (body: Record<string, unknown>) =>
      (await client.request('/api/goals', { method: 'POST', idempotencyKey: client.nextKey(), body })).status;
    expect(await bad({ kind: 'weekly', name: 'X', target: '1' })).toBe(400);
    expect(await bad({ kind: 'total', name: 'X', target: '1', colorKey: 'red' })).toBe(400);
    expect(await bad({ kind: 'total', name: 'X', target: '1', icon: 'rocket' })).toBe(400);
    expect(await bad({ kind: 'total', name: 'X', target: '0' })).toBe(422);
    expect(await bad({ kind: 'purchase', name: 'X', target: '1', startsOn: '2026-12-01', endsOn: '2026-11-01' })).toBe(400);
  });
});

describe('contributions', () => {
  it('rejects contributions outside the period and replays the same key once', async () => {
    await createGoal({ kind: 'monthly', name: 'Ahorro', target: '500000' });
    const period = (await byName('Ahorro')).period!.id;
    expect(errorCode((await contribute(period, '1', '2026-10-31')).body)).toBe('DATE_OUT_OF_PERIOD');
    const key = client.nextKey();
    await contribute(period, '1000', '2026-11-10', key);
    await contribute(period, '1000', '2026-11-10', key);
    expect((await byName('Ahorro')).progress.current).toBe('1000.00');
  });

  it('corrects a contribution by reversing it, once', async () => {
    await createGoal({ kind: 'purchase', name: 'Moto', target: '3000000' });
    const period = (await byName('Moto')).period!.id;
    const id = ((await contribute(period, '50000', '2026-11-15')).body as { id: string }).id;
    const reverse = () => client.request(`/api/goals/contributions/${id}/reverse`, { method: 'POST', idempotencyKey: client.nextKey(), body: {} });
    expect((await reverse()).status).toBe(201);
    expect((await byName('Moto')).progress.current).toBe('0.00');
    expect(errorCode((await reverse()).body)).toBe('ALREADY_REVERSED');
  });

  it('lists the contributions of a period', async () => {
    await createGoal({ kind: 'monthly', name: 'Ahorro', target: '500000' });
    const period = (await byName('Ahorro')).period!.id;
    await contribute(period, '100', '2026-11-02');
    const list = (await client.request(`/api/goals/periods/${period}/contributions`)).body as { contributions: { amount: string; contributedOn: string }[] };
    expect(list.contributions).toEqual([expect.objectContaining({ amount: '100.00', contributedOn: '2026-11-02' })]);
  });
});

describe('CASO 5: a new month', () => {
  it('resets monthly goals and keeps the previous month in the history, idempotently', async () => {
    await createGoal({ kind: 'monthly', name: 'Ahorro', target: '500000' });
    const november = (await byName('Ahorro')).period!.id;
    await contribute(november, '600000', '2026-11-10');

    now = new Date('2026-12-01T03:30:00Z'); // 00:30 on Dec 1st in Buenos Aires
    client.renewSession(); // two weeks of inactivity expired the previous session, as it should
    const december = await byName('Ahorro');
    expect(december.period).toMatchObject({ start: '2026-12-01', status: 'open' });
    expect(december.progress.current).toBe('0.00');
    await goals(); // a second rollover must not create anything

    const history = (await client.request(`/api/goals/${december.id}/history`)).body as { periods: { start: string; status: string; progress: { percent: string } }[] };
    expect(history.periods.map((p) => [p.start, p.status, p.progress.percent])).toEqual([
      ['2026-12-01', 'open', '0.00'],
      ['2026-11-01', 'closed', '120.00'],
    ]);
  });
});

describe('editing goals', () => {
  it('changes name, amount, color and icon; the open period takes the new amount', async () => {
    await createGoal({ kind: 'monthly', name: 'Ahorro', target: '500000' });
    const goal = await byName('Ahorro');
    const res = await client.request(`/api/goals/${goal.id}`, { method: 'PATCH', body: { name: 'Ahorro mensual', target: '400000', colorKey: 'sage', icon: 'piggy-bank' } });
    expect(res.status).toBe(200);
    expect(await byName('Ahorro mensual')).toMatchObject({ target: '400000.00', colorKey: 'sage', icon: 'piggy-bank' });
  });

  it('refuses new dates that would leave contributions outside the period', async () => {
    await createGoal({ kind: 'purchase', name: 'Moto', target: '3000000', startsOn: '2026-11-01' });
    const goal = await byName('Moto');
    await contribute(goal.period!.id, '1000', '2026-11-05');
    const res = await client.request(`/api/goals/${goal.id}`, { method: 'PATCH', body: { startsOn: '2026-11-10' } });
    expect(errorCode(res.body)).toBe('DATE_OUT_OF_PERIOD');
    expect((await client.request(`/api/goals/${goal.id}`, { method: 'PATCH', body: { endsOn: '2027-01-31' } })).status).toBe(200);
    expect((await byName('Moto')).period).toMatchObject({ start: '2026-11-01', end: '2027-01-31' });
  });

  it('reorders goals and archives without losing history', async () => {
    const a = await createGoal({ kind: 'purchase', name: 'A', target: '1' });
    const b = await createGoal({ kind: 'purchase', name: 'B', target: '1' });
    expect((await goals()).map((g) => g.name)).toEqual(['A', 'B']);
    expect((await client.request('/api/goals/reorder', { method: 'POST', idempotencyKey: client.nextKey(), body: { ids: [b, a] } })).status).toBe(200);
    expect((await goals()).map((g) => g.name)).toEqual(['B', 'A']);

    expect((await client.request(`/api/goals/${a}/archive`, { method: 'POST', idempotencyKey: client.nextKey(), body: {} })).status).toBe(200);
    expect((await goals()).map((g) => g.name)).toEqual(['B']);
    expect((await byName('A')).archived).toBe(true);
    expect((await client.request(`/api/goals/${a}/unarchive`, { method: 'POST', idempotencyKey: client.nextKey(), body: {} })).status).toBe(200);
    expect((await goals()).map((g) => g.name).sort()).toEqual(['A', 'B']);
  });

  it('answers 404 for unknown goals', async () => {
    expect((await client.request('/api/goals/00000000-0000-4000-8000-999999999999', { method: 'PATCH', body: { name: 'X' } })).status).toBe(404);
  });
});

describe('goal bar color setting', () => {
  it('defaults to status colors and can switch to goal colors', async () => {
    expect(((await client.request('/api/settings')).body as { goalBarColorMode: string }).goalBarColorMode).toBe('status');
    expect((await client.request('/api/settings/goal-bar-color', { method: 'PUT', body: { mode: 'goal' } })).status).toBe(200);
    expect(((await client.request('/api/settings')).body as { goalBarColorMode: string }).goalBarColorMode).toBe('goal');
  });
});

describe('goal edge cases', () => {
  const contributeTo = async (name: string, amount: string, on: string) => contribute((await byName(name)).period!.id, amount, on);

  it('a purchase whose deadline already passed starts closed and refuses contributions', async () => {
    await createGoal({ kind: 'purchase', name: 'Vencida', target: '1000', startsOn: '2026-10-01', endsOn: '2026-10-31' });
    expect((await byName('Vencida')).period).toMatchObject({ status: 'closed' });
    expect(errorCode((await contributeTo('Vencida', '10', '2026-10-15')).body)).toBe('PERIOD_CLOSED');
  });

  it('extending a passed deadline reopens the period; clearing it makes it open-ended', async () => {
    await createGoal({ kind: 'purchase', name: 'Moto', target: '1000', startsOn: '2026-10-01', endsOn: '2026-10-31' });
    const id = (await byName('Moto')).id;
    await client.request(`/api/goals/${id}`, { method: 'PATCH', body: { endsOn: '2026-12-31' } });
    expect((await byName('Moto')).period).toMatchObject({ end: '2026-12-31', status: 'open' });
    await client.request(`/api/goals/${id}`, { method: 'PATCH', body: { endsOn: null } });
    expect((await byName('Moto')).period).toMatchObject({ end: null, status: 'open' });
  });

  it('refuses a new start after the current end', async () => {
    await createGoal({ kind: 'purchase', name: 'Moto', target: '1000', endsOn: '2026-12-31' });
    const id = (await byName('Moto')).id;
    expect((await client.request(`/api/goals/${id}`, { method: 'PATCH', body: { startsOn: '2027-01-15' } })).status).toBe(400);
  });

  it('edits the target of a total-amount goal and rejects a zero target', async () => {
    await createGoal({ kind: 'total', name: 'Meta', target: '1000' });
    const id = (await byName('Meta')).id;
    await client.request(`/api/goals/${id}`, { method: 'PATCH', body: { target: '2000' } });
    expect((await byName('Meta')).target).toBe('2000.00');
    expect((await client.request(`/api/goals/${id}`, { method: 'PATCH', body: { target: '0' } })).status).toBe(422);
  });

  it('rejects zero contributions and reversing a reversal', async () => {
    await createGoal({ kind: 'purchase', name: 'Moto', target: '1000' });
    expect(errorCode((await contributeTo('Moto', '0', '2026-11-15')).body)).toBe('INVALID_AMOUNT');
    const id = ((await contributeTo('Moto', '10', '2026-11-15')).body as { id: string }).id;
    const reversal = await client.request(`/api/goals/contributions/${id}/reverse`, { method: 'POST', idempotencyKey: client.nextKey(), body: {} });
    const reversalId = (reversal.body as { id: string }).id;
    const again = await client.request(`/api/goals/contributions/${reversalId}/reverse`, { method: 'POST', idempotencyKey: client.nextKey(), body: {} });
    expect(errorCode(again.body)).toBe('CANNOT_REVERSE_REVERSAL');
  });

  it('answers 404 for unknown periods, contributions and goal history', async () => {
    const ghost = '00000000-0000-4000-8000-999999999999';
    expect((await contribute(ghost, '1', '2026-11-15')).status).toBe(404);
    expect((await client.request(`/api/goals/periods/${ghost}/contributions`)).status).toBe(404);
    expect((await client.request(`/api/goals/contributions/${ghost}/reverse`, { method: 'POST', idempotencyKey: client.nextKey(), body: {} })).status).toBe(404);
    expect((await client.request(`/api/goals/${ghost}/history`)).status).toBe(404);
    expect((await client.request(`/api/goals/${ghost}/archive`, { method: 'POST', idempotencyKey: client.nextKey(), body: {} })).status).toBe(404);
    expect((await client.request('/api/goals/reorder', { method: 'POST', idempotencyKey: client.nextKey(), body: { ids: [ghost] } })).status).toBe(404);
  });
});
