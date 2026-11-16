import type { Page } from '@playwright/test';
import { ensureSignedIn, normalized } from './helpers';
import { expect, test } from './fixtures';

test.describe.configure({ mode: 'serial' });
test.use({ dataScope: 'home-filters', clockStart: '2026-11-15T15:00:00.000Z' });

// Review findings on the home filters: figures must never belong to another filter, currency or scope.
const text = async (page: Page, testId: string) => normalized(await page.getByTestId(testId).textContent());

test('without a rate, dollars are disabled and the reason is visible, not only in a tooltip', async ({ page, baseURL }) => {
  await ensureSignedIn(page);
  const post = (path: string, data: object) => page.request.post(path, { headers: { 'Idempotency-Key': crypto.randomUUID(), Origin: baseURL as string }, data });
  expect((await post('/api/accounts', { name: 'Galicia', openingBalance: '36000000', openingDate: '2026-01-01' })).status()).toBe(201);
  expect((await post('/api/accounts', { name: 'Caja', openingBalance: '500000', openingDate: '2026-01-01' })).status()).toBe(201);
  expect((await post('/api/annual-periods', { year: 2026, initialCapital: '30000000', targetGrowthPercent: '50' })).status()).toBe(201);

  await page.goto('/');
  await expect(page.getByRole('radio', { name: 'Dólares' })).toBeDisabled();
  await expect(page.getByText('Para ver en dólares, cargá una cotización en Configuración.')).toBeVisible();
});

test('in dollars the year stays in pesos and says so', async ({ page, baseURL }) => {
  await ensureSignedIn(page);
  await page.request.put('/api/exchange-rates/manual', { headers: { Origin: baseURL as string }, data: { rateType: 'mep', buy: '1500', rateDate: '2026-11-14' } });
  await page.goto('/?moneda=USD');
  await expect.poll(() => text(page, 'patrimony-total')).toBe('US$ 24.333,33');
  await expect(page.getByText('Capital inicial del año (en pesos)')).toBeVisible();
  const annual = page.getByRole('region', { name: 'Evolución anual' });
  await expect(annual).toContainText('Se muestra en pesos');
  await expect(annual).toContainText('$ 30.000.000,00');
});

test('one account: the year figures say they are the whole patrimony', async ({ page }) => {
  await ensureSignedIn(page);
  await page.goto('/');
  await page.getByLabel('Cuenta').selectOption({ label: 'Caja' });
  await expect.poll(() => text(page, 'patrimony-total')).toBe('$ 500.000,00');
  await expect(page.getByText('Capital inicial del año (patrimonio total)')).toBeVisible();
});

test('an incomplete custom period shows no figures at all', async ({ page }) => {
  await ensureSignedIn(page);
  await page.goto('/');
  await expect(page.getByTestId('patrimony-total')).toBeVisible();
  await page.getByLabel('Período').selectOption({ label: 'Personalizado' });
  await expect(page.getByText('Elegí las fechas desde y hasta')).toBeVisible();
  await expect(page.getByTestId('patrimony-total')).toHaveCount(0);
});

test('an unknown account in the URL falls back to all accounts', async ({ page }) => {
  await ensureSignedIn(page);
  await page.goto('/?cuenta=00000000-0000-4000-8000-999999999999');
  await expect(page).not.toHaveURL(/cuenta=/);
  await expect.poll(() => text(page, 'patrimony-total')).toBe('$ 36.500.000,00');
});
