import type { Page } from '@playwright/test';
import { ensureSignedIn, hasNoHorizontalScroll, normalized, openPrimary, openSection } from './helpers';
import { expect, test } from './fixtures';

test.describe.configure({ mode: 'serial' });
test.use({ dataScope: 'home', clockStart: '2026-11-15T15:00:00.000Z' });

const text = async (page: Page, testId: string) => normalized(await page.getByTestId(testId).textContent());

async function seed(page: Page, baseURL: string) {
  const post = async (path: string, data: object) => {
    const res = await page.request.post(path, { headers: { 'Idempotency-Key': crypto.randomUUID(), Origin: baseURL }, data });
    expect(res.status(), await res.text()).toBe(201);
    return res.json() as Promise<Record<string, string>>;
  };
  const { id } = await post('/api/accounts', { name: 'Galicia', openingBalance: '45520000', openingDate: '2026-01-01' });
  await post('/api/accounts', { name: 'Mercado Pago', openingBalance: '0', openingDate: '2026-01-01' });
  await post('/api/pending/interest', { amount: '1400000', concept: 'Intereses del fondo', bookedOn: '2026-11-10' });
  await post('/api/goals', { kind: 'total', name: 'Primer objetivo', target: '47000000' });
  await post('/api/goals', { kind: 'monthly', name: 'Ahorro del mes', target: '500000' });
  await post('/api/annual-periods', { year: 2026, initialCapital: '30000000', targetGrowthPercent: '50' }); // renders the chart too
  await post('/api/transactions/income', { accountId: id, amount: '80000', bookedOn: '2026-10-20', description: 'Venta' }); // 45.520.000 + 80.000 = 45.600.000
  const rate = await page.request.put('/api/exchange-rates/manual', { headers: { Origin: baseURL }, data: { rateType: 'mep', buy: '1500', rateDate: '2026-11-14' } });
  expect(rate.status()).toBe(200);
}

test('CASO 2 and CASO 7: the same figures on PC and phone, pending interest counted once and shown in violet', async ({ page, baseURL }) => {
  await ensureSignedIn(page);
  await seed(page, baseURL as string);
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Inicio', level: 1 })).toBeVisible();

  await expect.poll(() => text(page, 'patrimony-total')).toBe('$ 47.000.000,00');
  expect(await text(page, 'patrimony-available')).toBe('$ 45.600.000,00');
  expect(await text(page, 'patrimony-pending-interest')).toBe('$ 1.400.000,00');

  const goal = page.getByRole('region', { name: 'Metas patrimoniales' }).getByTestId('patrimonial-goal');
  await expect(goal).toContainText('Primer objetivo');
  await expect(goal).toContainText('100,00 %');
  await expect.poll(async () => normalized(await goal.getByTestId('segment-legend').textContent())).toContain('Intereses pendientes: $ 1.400.000,00');
  expect(await hasNoHorizontalScroll(page)).toBe(true);
});

test('filters: dollars, previous month and one account change what is shown, and live in the URL', async ({ page, isMobile }) => {
  await ensureSignedIn(page);
  await openPrimary(page, isMobile, 'Inicio');

  await page.getByRole('radio', { name: 'Dólares' }).check({ force: true });
  await expect(page).toHaveURL(/moneda=USD/);
  await expect.poll(() => text(page, 'patrimony-total')).toBe('US$ 31.333,33');
  await expect(page.getByTestId('rate-used')).toContainText('MEP');
  await expect(page.getByRole('radio', { name: /Euros/ })).toBeDisabled();

  await page.getByLabel('Período').selectOption({ label: 'Mes anterior' });
  await expect.poll(() => text(page, 'period-income')).toBe('US$ 53,33');

  await page.getByLabel('Cuenta').selectOption({ label: 'Mercado Pago' });
  await expect.poll(() => text(page, 'patrimony-total')).toBe('US$ 0,00');
  await expect(page.getByTestId('scope-note')).toContainText('Las metas se miden contra el patrimonio total');

  await page.reload();
  await expect.poll(() => text(page, 'patrimony-total')).toBe('US$ 0,00'); // the filters survive a reload
});

test('quick actions: new movement, contribution to a goal and CASO 3 crediting pending interest', async ({ page }) => {
  await ensureSignedIn(page);
  await page.goto('/');

  await page.getByRole('button', { name: 'Nuevo movimiento' }).first().click();
  const movement = page.getByRole('dialog', { name: 'Registrar movimiento' });
  await movement.locator('label').filter({ hasText: /^Egreso$/ }).click();
  await movement.getByLabel('Cuenta').selectOption({ label: 'Galicia' });
  await movement.getByLabel('Importe').fill('20.000');
  await movement.getByRole('button', { name: 'Guardar' }).click();
  await expect(movement).toBeHidden();
  await expect.poll(() => text(page, 'period-expenses')).toBe('$ 20.000,00');

  await page.getByRole('button', { name: 'Aportar a una meta' }).click();
  const contribute = page.getByRole('dialog', { name: 'Aportar a una meta' });
  await contribute.getByLabel('Meta').selectOption({ label: 'Ahorro del mes' });
  await contribute.getByLabel('Monto').fill('100.000');
  await contribute.getByRole('button', { name: 'Guardar aporte' }).click();
  await contribute.getByRole('button', { name: 'Cerrar' }).click();
  await expect(page.getByRole('region', { name: 'Metas secundarias' })).toContainText('20,00 %');

  const before = await text(page, 'patrimony-total');
  await page.getByRole('button', { name: 'Acreditar pendiente' }).click();
  const credit = page.getByRole('dialog', { name: 'Acreditar pendiente' });
  const pending = credit.getByLabel('Pendiente');
  await pending.selectOption((await pending.locator('option', { hasText: 'Intereses del fondo' }).getAttribute('value')) as string);
  await credit.getByLabel('Cuenta de destino').selectOption({ label: 'Galicia' });
  await credit.getByRole('button', { name: 'Confirmar acreditación' }).click();
  await expect(credit).toBeHidden();
  await expect.poll(() => text(page, 'patrimony-pending-interest')).toBe('$ 0,00');
  expect(await text(page, 'patrimony-total')).toBe(before); // the patrimony stays the same
});

test('modules can be hidden and reordered from Settings; the patrimony block always stays', async ({ page, isMobile }) => {
  await ensureSignedIn(page);
  await openSection(page, isMobile, 'Configuración');
  const settings = page.getByRole('region', { name: 'Módulos del Inicio' });
  await settings.getByLabel('Mostrar Metas secundarias').uncheck();
  await settings.getByRole('button', { name: 'Subir Evolución anual' }).click();
  await expect(settings.getByRole('listitem').nth(1)).toContainText('Evolución anual');

  await openPrimary(page, isMobile, 'Inicio');
  const modules = page.getByTestId('home-module');
  await expect(modules).toHaveCount(2);
  await expect(modules.nth(0)).toHaveAttribute('aria-label', 'Metas patrimoniales');
  await expect(modules.nth(1)).toHaveAttribute('aria-label', 'Evolución anual');
  await expect(page.getByTestId('patrimony-total')).toBeVisible();
});
