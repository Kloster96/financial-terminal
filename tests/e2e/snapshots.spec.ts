import { ensureSignedIn, openPrimary } from './helpers';
import { expect, test } from './fixtures';

// Mid-July on both the server and the browser: there are closed months every time this runs.
test.use({ dataScope: 'snapshots', clockStart: '2026-07-15T15:00:00.000Z' });

test('a movement dated in a closed month raises a notice and the closed months can be recalculated', async ({ page, isMobile, baseURL }) => {
  const post = (path: string, data: object) => page.request.post(path, { headers: { 'Idempotency-Key': crypto.randomUUID(), Origin: baseURL as string }, data });
  await ensureSignedIn(page);
  expect((await post('/api/accounts', { name: 'Banco', openingBalance: '30000000', openingDate: '2026-01-01' })).status()).toBe(201);
  expect((await post('/api/annual-periods', { year: 2026, initialCapital: '30000000', targetGrowthPercent: '50' })).status()).toBe(201);

  await openPrimary(page, isMobile, 'Objetivos');
  const annual = page.getByTestId('annual-period').first();
  await annual.getByRole('button', { name: 'Ver tabla' }).click();
  await expect(annual.getByRole('row')).toHaveCount(1 + 1 + 6 + 1); // header, initial capital, January to June, today
  await expect(page.getByRole('region', { name: 'Aviso de meses cerrados' })).toHaveCount(0);

  expect((await post('/api/accounts', { name: 'Cuenta cargada tarde', openingBalance: '250000', openingDate: '2026-03-05' })).status()).toBe(201);
  await page.reload();

  const notice = page.getByRole('region', { name: 'Aviso de meses cerrados' });
  await expect(notice).toContainText('fecha de meses ya cerrados');
  await expect(notice).toContainText('marzo de 2026');
  await notice.getByRole('button', { name: 'Recalcular meses cerrados' }).click();
  const dialog = page.getByRole('dialog', { name: 'Recalcular meses cerrados' });
  await expect(dialog.getByLabel('Desde el mes')).toHaveValue('2026-03-01');
  await dialog.getByRole('button', { name: 'Recalcular' }).click();
  await expect(dialog.getByRole('status')).toContainText('Se recalcularon 4 meses');
  await dialog.getByRole('button', { name: 'Cerrar' }).click();
  await expect(notice).toHaveCount(0);
});
