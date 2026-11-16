import { expect, test } from './fixtures';
import { ensureSignedIn, normalized, openPrimary, openSection } from './helpers';

test.describe.configure({ mode: 'serial' });
test.use({ dataScope: 'rates' });

// The E2E servers run with FT_RATES=off: no internet, rates are entered by hand.
test('dollar accounts stay out of the total until there is a rate, then convert with it', async ({ page, isMobile }) => {
  await ensureSignedIn(page);
  await openSection(page, isMobile, 'Cuentas');
  await page.getByLabel('Nombre de la cuenta').fill('Dólares ahorro');
  await page.getByLabel('Moneda').selectOption({ label: 'Dólares (USD)' });
  await page.getByLabel('Saldo inicial (opcional)').fill('1.000');
  await page.getByRole('button', { name: 'Crear cuenta' }).click();
  const usdRow = page.getByRole('listitem').filter({ hasText: 'Dólares ahorro' });
  await expect.poll(async () => normalized(await usdRow.getByTestId('account-balance').textContent())).toBe('US$ 1.000,00');

  const total = page.getByRole('region', { name: 'Patrimonio total' });
  await expect(total).toContainText('Los dólares no están incluidos en el total');

  await openSection(page, isMobile, 'Configuración');
  const rates = page.getByRole('region', { name: 'Cotización del dólar' });
  await rates.getByLabel('Tipo de cotización').selectOption({ label: 'MEP' });
  await rates.getByLabel('Compra').fill('1500');
  await rates.getByRole('button', { name: 'Guardar cotización' }).click();
  await expect(rates).toContainText('MEP');
  await expect(rates).toContainText('1.500,00');

  await openSection(page, isMobile, 'Cuentas');
  await expect(total).not.toContainText('Los dólares no están incluidos');
  await expect(total).toContainText('MEP');
  await expect(total).toContainText('1.500,00');
});

test('buys dollars recording both real amounts', async ({ page, isMobile }) => {
  await ensureSignedIn(page);
  await openSection(page, isMobile, 'Cuentas');
  await page.getByLabel('Nombre de la cuenta').fill('Pesos para dólares');
  await page.getByLabel('Saldo inicial (opcional)').fill('300.000');
  await page.getByRole('button', { name: 'Crear cuenta' }).click();
  await expect(page.getByRole('listitem').filter({ hasText: 'Pesos para dólares' })).toBeVisible();

  await openPrimary(page, isMobile, 'Movimientos');
  await page.getByRole('button', { name: 'Registrar movimiento' }).click();
  const form = page.getByRole('dialog', { name: 'Registrar movimiento' });
  await form.locator('label').filter({ hasText: /^Cambio de moneda$/ }).click();
  await form.getByLabel('Desde').selectOption({ label: 'Pesos para dólares' });
  await form.getByLabel('Hacia').selectOption({ label: 'Dólares ahorro' });
  await form.getByLabel('Importe que sale').fill('150.000');
  await form.getByLabel('Importe que entra').fill('100');
  await expect(form).toContainText('Cotización resultante: $ 1.500,00 por dólar');
  await form.getByRole('button', { name: 'Guardar' }).click();
  await expect(form).toBeHidden();

  await openSection(page, isMobile, 'Cuentas');
  const balance = (name: string) => page.getByRole('listitem').filter({ hasText: name }).getByTestId('account-balance');
  await expect.poll(async () => normalized(await balance('Pesos para dólares').textContent())).toBe('$ 150.000,00');
  await expect.poll(async () => normalized(await balance('Dólares ahorro').textContent())).toBe('US$ 1.100,00');
});
