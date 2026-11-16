import { expect, test } from '@playwright/test';
import { ensureSignedIn, openPrimary } from './helpers';

// Last in file-name order: it adds a backdated movement, which would change the counts other specs check.
test('a movement dated in a closed month raises a notice and the closed months can be recalculated', async ({ page, isMobile, baseURL }) => {
  const today = new Date();
  test.skip(today.getMonth() === 0, 'In January the previous month belongs to a year without a period');
  const previous = new Date(today.getFullYear(), today.getMonth() - 1, 5);
  const openingDate = `${previous.getFullYear()}-${String(previous.getMonth() + 1).padStart(2, '0')}-05`;
  await ensureSignedIn(page);
  await openPrimary(page, isMobile, 'Objetivos');
  await expect(page.getByTestId('annual-period').first()).toBeVisible(); // the closed months have their snapshots
  await expect(page.getByRole('region', { name: 'Aviso de meses cerrados' })).toHaveCount(0);

  const created = await page.request.post('/api/accounts', {
    headers: { 'Idempotency-Key': crypto.randomUUID(), Origin: baseURL as string },
    data: { name: 'Cuenta cargada tarde', openingBalance: '250000', openingDate },
  });
  expect(created.status()).toBe(201);
  await page.reload();

  const notice = page.getByRole('region', { name: 'Aviso de meses cerrados' });
  await expect(notice).toContainText('fecha de meses ya cerrados');
  await notice.getByRole('button', { name: 'Recalcular meses cerrados' }).click();
  const dialog = page.getByRole('dialog', { name: 'Recalcular meses cerrados' });
  await expect(dialog.getByLabel('Desde el mes')).toHaveValue(`${openingDate.slice(0, 7)}-01`);
  await dialog.getByRole('button', { name: 'Recalcular' }).click();
  await expect(dialog.getByRole('status')).toContainText('Se recalcularon');
  await dialog.getByRole('button', { name: 'Cerrar' }).click();
  await expect(notice).toHaveCount(0);
});
