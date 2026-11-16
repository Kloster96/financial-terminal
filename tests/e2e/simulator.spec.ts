import type { Page } from '@playwright/test';
import { fromMajor, simulateProjection, toMajorString, viewProjection } from '../../src/core';
import { ensureSignedIn, hasNoHorizontalScroll, normalized, openSection } from './helpers';
import { expect, test } from './fixtures';

test.describe.configure({ mode: 'serial' });
test.use({ dataScope: 'simulator', clockStart: '2026-11-15T15:00:00.000Z' });

const ars = (major: string) => fromMajor(major, 'ARS');
const money = (amount: string, symbol = '$') => `${symbol} ${new Intl.NumberFormat('es-AR', { minimumFractionDigits: 2 }).format(Number(amount))}`;
const scenario = (page: Page, name: string) => page.getByRole('region', { name: `Escenario ${name}` });

// What the screen must show, computed with the same core it uses.
const projected = simulateProjection({
  initialCapital: ars('1000000'),
  tna: '0.365',
  termDays: 30,
  reinvest: true,
  monthlyContribution: ars('100000'),
  extraContributions: [],
  horizonMonths: 24,
  targets: [ars('5000000')],
});

async function fillConservative(page: Page, isMobile: boolean) {
  await ensureSignedIn(page);
  await openSection(page, isMobile, 'Proyecciones');
  await page.getByLabel('Capital inicial').fill('1.000.000');
  await page.getByLabel('Horizonte (meses)').fill('24');
  if (isMobile) await page.getByRole('tab', { name: 'Conservador' }).click();
  const conservative = scenario(page, 'Conservador');
  await conservative.getByLabel('TNA (%)').fill('36,5');
  await conservative.getByLabel('Aporte mensual').fill('100.000');
  return conservative;
}

test('starts from today\'s patrimony and says it is a projection, not a guarantee', async ({ page, isMobile, baseURL }) => {
  await ensureSignedIn(page);
  const res = await page.request.post('/api/accounts', {
    headers: { 'Idempotency-Key': crypto.randomUUID(), Origin: baseURL as string },
    data: { name: 'Galicia', openingBalance: '30000000', openingDate: '2026-01-01' },
  });
  expect(res.status()).toBe(201);
  await openSection(page, isMobile, 'Proyecciones');
  await expect(page.getByLabel('Capital inicial')).toHaveValue('30.000.000,00');
  await expect(page.getByRole('note')).toContainText('Es una proyección, no una garantía');
  await expect(page.getByTestId('view-label')).toContainText('nominales');
  expect(await hasNoHorizontalScroll(page)).toBe(true);
});

test('projects a scenario with its rates, term and contributions in sight', async ({ page, isMobile }) => {
  const conservative = await fillConservative(page, isMobile);
  const last = projected.points[24]!;
  await expect.poll(async () => normalized(await conservative.getByTestId('projected-total').textContent())).toBe(money(toMajorString(last.total)));
  await expect(conservative.getByTestId('scenario-parameters')).toContainText('TNA 36,5 %');
  await expect(conservative.getByTestId('scenario-parameters')).toContainText('plazos de 30 días');
  await expect(conservative.getByTestId('scenario-parameters')).toContainText('$ 100.000,00 por mes');
  await expect(conservative.getByRole('img', { name: /Proyección del escenario Conservador/ })).toBeVisible();
  if (isMobile) {
    await page.getByRole('tab', { name: 'Optimista' }).click();
    await expect(scenario(page, 'Optimista')).toBeVisible();
    await expect(scenario(page, 'Conservador')).toHaveCount(0);
  } else {
    await expect(scenario(page, 'Optimista')).toBeVisible(); // side by side on PC
  }
});

test('in today\'s pesos and in dollars, the view says which one it is and uses the estimates entered', async ({ page, isMobile, baseURL }) => {
  await ensureSignedIn(page); // each test starts without a session cookie
  const rate = await page.request.put('/api/exchange-rates/manual', { headers: { Origin: baseURL as string }, data: { rateType: 'mep', buy: '1000', rateDate: '2026-11-14' } });
  expect(rate.status()).toBe(200);
  const conservative = await fillConservative(page, isMobile);

  await page.getByRole('radio', { name: 'Pesos de hoy' }).check({ force: true });
  await page.getByLabel('Inflación estimada (%)').fill('3');
  const real = viewProjection(projected, { kind: 'real', inflation: { rate: '0.03', per: 'month' } });
  await expect(page.getByTestId('view-label')).toContainText('pesos de hoy, con una inflación estimada de 3 % mensual');
  await expect.poll(async () => normalized(await conservative.getByTestId('projected-total').textContent())).toBe(money(toMajorString(real.points[24]!.total)));
  await expect(conservative.getByTestId('scenario-parameters')).toContainText('inflación 3 % mensual');

  await page.getByRole('radio', { name: 'Dólares' }).check({ force: true });
  await page.getByLabel('Devaluación estimada (%)').fill('2');
  const usd = viewProjection(projected, { kind: 'usd', rate: '1000', devaluation: { rate: '0.02', per: 'month' } });
  await expect(page.getByTestId('view-label')).toContainText('dólares');
  await expect.poll(async () => normalized(await conservative.getByTestId('projected-total').textContent())).toBe(money(toMajorString(usd.points[24]!.total), 'US$'));
  await expect(conservative.getByTestId('scenario-parameters')).toContainText('devaluación 2 % mensual');
});
