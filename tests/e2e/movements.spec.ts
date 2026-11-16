import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { ensureSignedIn, hasNoHorizontalScroll, normalized, openPrimary, openSection } from './helpers';

test.describe.configure({ mode: 'serial' });
test.use({ dataScope: 'movements' });

async function balanceOf(page: Page, account: string) {
  const row = page.getByRole('listitem').filter({ hasText: account });
  return normalized(await row.getByTestId('account-balance').textContent());
}

test('creates accounts with an opening balance', async ({ page, isMobile }) => {
  await ensureSignedIn(page);
  await openSection(page, isMobile, 'Cuentas');

  await page.getByLabel('Nombre de la cuenta').fill('Banco Galicia');
  await page.getByLabel('Saldo inicial (opcional)').fill('1.000.000');
  await page.getByRole('button', { name: 'Crear cuenta' }).click();
  await expect.poll(() => balanceOf(page, 'Banco Galicia')).toBe('$ 1.000.000,00');

  await page.getByLabel('Nombre de la cuenta').fill('Mercado Pago');
  await page.getByRole('button', { name: 'Crear cuenta' }).click();
  await expect.poll(() => balanceOf(page, 'Mercado Pago')).toBe('$ 0,00');
  expect(await hasNoHorizontalScroll(page)).toBe(true);
});

test('registers an expense with a new category and a transfer', async ({ page, isMobile }) => {
  await ensureSignedIn(page);
  await openPrimary(page, isMobile, 'Movimientos');

  await page.getByRole('button', { name: 'Registrar movimiento' }).click();
  const form = page.getByRole('dialog', { name: 'Registrar movimiento' });
  await form.locator('label').filter({ hasText: /^Egreso$/ }).click();
  await form.getByLabel('Cuenta').selectOption({ label: 'Banco Galicia' });
  await form.getByLabel('Importe').fill('1.500,50');
  await form.getByLabel('Descripción').fill('Supermercado del barrio');
  await form.getByLabel('Categoría (opcional)').fill('Supermercado');
  await form.getByRole('button', { name: 'Guardar' }).click();
  await expect(form).toBeHidden();
  await expect(page.getByText('Supermercado del barrio')).toBeVisible();

  await page.getByRole('button', { name: 'Registrar movimiento' }).click();
  await form.locator('label').filter({ hasText: /^Transferencia$/ }).click();
  await expect(form.getByRole('radio', { name: 'Transferencia' })).toBeChecked();
  await form.getByLabel('Desde').selectOption({ label: 'Banco Galicia' });
  await form.getByLabel('Hacia').selectOption({ label: 'Mercado Pago' });
  await form.getByLabel('Importe').fill('200000');
  await form.getByRole('button', { name: 'Guardar' }).click();
  await expect(form).toBeHidden();

  // Galicia opening balance + expense + transfer (Mercado Pago had no opening balance).
  await expect(page.getByTestId('movement')).toHaveCount(3);
  expect(await hasNoHorizontalScroll(page)).toBe(true);

  await openSection(page, isMobile, 'Cuentas');
  await expect.poll(() => balanceOf(page, 'Banco Galicia')).toBe('$ 798.499,50');
  await expect.poll(() => balanceOf(page, 'Mercado Pago')).toBe('$ 200.000,00');
});

test('shows a Spanish validation message for an invalid amount', async ({ page, isMobile }) => {
  await ensureSignedIn(page);
  await openPrimary(page, isMobile, 'Movimientos');
  await page.getByRole('button', { name: 'Registrar movimiento' }).click();
  const form = page.getByRole('dialog', { name: 'Registrar movimiento' });
  await form.getByLabel('Importe').fill('10,005');
  await form.getByRole('button', { name: 'Guardar' }).click();
  await expect(form.getByRole('alert')).toHaveText('El importe tiene que ser un número positivo con hasta 2 decimales.');
  await form.getByRole('button', { name: 'Cancelar' }).click();
  await expect(form).toBeHidden();
});

test('corrects a movement by reversing it after confirmation', async ({ page, isMobile }) => {
  await ensureSignedIn(page);
  await openPrimary(page, isMobile, 'Movimientos');
  const expense = page.getByTestId('movement').filter({ hasText: 'Supermercado del barrio' });
  await expense.getByRole('button', { name: 'Revertir' }).click();
  const confirm = page.getByRole('dialog', { name: 'Revertir movimiento' });
  await expect(confirm).toContainText('Supermercado del barrio');
  await confirm.getByRole('button', { name: 'Confirmar reversión' }).click();
  await expect(confirm).toBeHidden();

  await expect(page.getByTestId('movement')).toHaveCount(4);
  await expect(expense).toContainText('Revertido');
  await expect(expense.getByRole('button', { name: 'Revertir' })).toHaveCount(0);

  await openSection(page, isMobile, 'Cuentas');
  await expect.poll(() => balanceOf(page, 'Banco Galicia')).toBe('$ 800.000,00');
});

test('filters movements by type', async ({ page, isMobile }) => {
  await ensureSignedIn(page);
  await openPrimary(page, isMobile, 'Movimientos');
  await page.getByLabel('Tipo').selectOption({ label: 'Transferencia' });
  await expect(page.getByTestId('movement')).toHaveCount(1);
  await page.getByLabel('Tipo').selectOption({ label: 'Todos' });
  await expect(page.getByTestId('movement')).toHaveCount(4);
});

test('PC shows a sortable table; phones show a list grouped by date', async ({ page, isMobile }) => {
  await ensureSignedIn(page);
  await openPrimary(page, isMobile, 'Movimientos');
  if (isMobile) {
    await expect(page.getByRole('table')).toHaveCount(0);
    await expect(page.getByRole('heading', { level: 3 }).first()).toBeVisible();
    return;
  }
  const table = page.getByRole('table', { name: 'Movimientos' });
  for (const column of ['Fecha', 'Descripción', 'Categoría', 'Cuenta', 'Importe']) {
    await expect(table.getByRole('columnheader', { name: column })).toBeVisible();
  }
  const amountHeader = table.getByRole('columnheader', { name: 'Importe' });
  await amountHeader.getByRole('button').click();
  await expect(amountHeader).toHaveAttribute('aria-sort', 'descending');
  await expect(table.getByTestId('movement').first()).toContainText('1.000.000,00');
  await amountHeader.getByRole('button').click();
  await expect(amountHeader).toHaveAttribute('aria-sort', 'ascending');
  await expect(table.getByTestId('movement').first()).toContainText('-$');
});

test('renames an account', async ({ page, isMobile }) => {
  await ensureSignedIn(page);
  await openSection(page, isMobile, 'Cuentas');
  const row = page.getByRole('listitem').filter({ hasText: 'Mercado Pago' });
  await row.getByRole('button', { name: 'Renombrar' }).click();
  // In edit mode the name is the input's value, not text, so the row filter no longer matches.
  const input = page.getByLabel('Nuevo nombre');
  await input.fill('Billetera Mercado Pago');
  await page.getByRole('button', { name: 'Guardar' }).click();
  await expect(page.getByText('Billetera Mercado Pago')).toBeVisible();
  await page.reload();
  await expect(page.getByText('Billetera Mercado Pago')).toBeVisible();
});
