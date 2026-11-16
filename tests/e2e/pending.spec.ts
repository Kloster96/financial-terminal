import { expect, test } from './fixtures';
import { ensureSignedIn, normalized, openSection } from './helpers';

test.describe.configure({ mode: 'serial' });
test.use({ dataScope: 'pending' });

test('loan and pending interest: register, credit, void; the account balance adds up', async ({ page, isMobile }) => {
  await ensureSignedIn(page);
  await openSection(page, isMobile, 'Cuentas');
  await page.getByLabel('Nombre de la cuenta').fill('Caja chica');
  await page.getByLabel('Saldo inicial (opcional)').fill('500.000');
  await page.getByRole('button', { name: 'Crear cuenta' }).click();
  await expect(page.getByRole('listitem').filter({ hasText: 'Caja chica' })).toBeVisible();

  await openSection(page, isMobile, 'Pendientes');
  const interestTotal = page.getByTestId('pending-interest-total');
  const loansTotal = page.getByTestId('pending-loans-total');

  await page.getByRole('button', { name: 'Registrar préstamo' }).click();
  const loanForm = page.getByRole('dialog', { name: 'Registrar préstamo' });
  await loanForm.getByLabel('Desde la cuenta').selectOption({ label: 'Caja chica' });
  await loanForm.getByLabel('Importe').fill('100.000');
  await loanForm.getByLabel('Concepto').fill('Préstamo a Ana');
  await loanForm.getByRole('button', { name: 'Guardar' }).click();
  await expect(loanForm).toBeHidden();
  await expect.poll(async () => normalized(await loansTotal.textContent())).toBe('$ 100.000,00');

  await page.getByRole('button', { name: 'Registrar interés pendiente' }).click();
  const interestForm = page.getByRole('dialog', { name: 'Registrar interés pendiente' });
  await interestForm.getByLabel('Importe').fill('20.000');
  await interestForm.getByLabel('Concepto').fill('Intereses del fondo');
  await interestForm.getByRole('button', { name: 'Guardar' }).click();
  await expect(interestForm).toBeHidden();
  await expect.poll(async () => normalized(await interestTotal.textContent())).toBe('$ 20.000,00');

  await page.getByTestId('pending-item').filter({ hasText: 'Intereses del fondo' }).getByRole('button', { name: 'Acreditar' }).click();
  const credit = page.getByRole('dialog', { name: 'Acreditar' });
  await credit.getByLabel('Cuenta de destino').selectOption({ label: 'Caja chica' });
  await credit.getByRole('button', { name: 'Confirmar acreditación' }).click();
  await expect(credit).toBeHidden();
  await expect.poll(async () => normalized(await interestTotal.textContent())).toBe('$ 0,00');

  await page.getByTestId('pending-item').filter({ hasText: 'Préstamo a Ana' }).getByRole('button', { name: 'Anular' }).click();
  const voidDialog = page.getByRole('dialog', { name: 'Anular pendiente' });
  await voidDialog.getByRole('button', { name: 'Confirmar anulación' }).click();
  await expect(voidDialog).toBeHidden();
  await expect.poll(async () => normalized(await loansTotal.textContent())).toBe('$ 0,00');
  await expect(page.getByTestId('pending-item')).toHaveCount(0);

  await page.getByRole('radio', { name: 'Historial' }).locator('..').click();
  await expect(page.getByTestId('pending-item')).toHaveCount(2);
  await expect(page.getByTestId('pending-item').filter({ hasText: 'Intereses del fondo' })).toContainText('Acreditado');
  await expect(page.getByTestId('pending-item').filter({ hasText: 'Préstamo a Ana' })).toContainText('Anulado');

  // 500.000 − 100.000 (loan) + 20.000 (interest credited) + 100.000 (loan voided)
  await openSection(page, isMobile, 'Cuentas');
  const balance = page.getByRole('listitem').filter({ hasText: 'Caja chica' }).getByTestId('account-balance');
  await expect.poll(async () => normalized(await balance.textContent())).toBe('$ 520.000,00');
});
