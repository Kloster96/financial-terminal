import { ensureSignedIn, openPrimary } from './helpers';
import { expect, test } from './fixtures';

test.use({ dataScope: 'forms', clockStart: '2026-11-15T15:00:00.000Z' });

// Review finding: a rejected submit used to spend the form's idempotency key, so the corrected resubmit
// was answered "ya se había enviado con otros datos" until the dialog was reopened.
test('after the server rejects a form, fixing it and saving again works', async ({ page, isMobile, baseURL }) => {
  await ensureSignedIn(page);
  const goal = await page.request.post('/api/goals', {
    headers: { 'Idempotency-Key': crypto.randomUUID(), Origin: baseURL as string },
    data: { kind: 'monthly', name: 'Ahorro', target: '500000' },
  });
  expect(goal.status()).toBe(201);

  await openPrimary(page, isMobile, 'Objetivos');
  await page.getByTestId('goal').filter({ hasText: 'Ahorro' }).getByRole('button', { name: 'Aportar' }).click();
  const dialog = page.getByRole('dialog', { name: 'Aportar a Ahorro' });
  await dialog.getByLabel('Monto (ARS)').fill('1.000'); // the field says which currency it takes
  await dialog.getByLabel('Fecha').fill('2026-10-31');
  await dialog.getByRole('button', { name: 'Guardar aporte' }).click();
  await expect(dialog.getByRole('alert')).toContainText('fuera');

  await dialog.getByLabel('Fecha').fill('2026-11-10');
  await dialog.getByRole('button', { name: 'Guardar aporte' }).click();
  await expect(dialog.getByRole('listitem')).toContainText(['10/11/2026']);
  await expect(dialog.getByRole('alert')).toHaveCount(0);
});
