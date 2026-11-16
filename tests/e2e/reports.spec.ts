import type { Download, Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { ensureSignedIn, openSection } from './helpers';
import { expect, test } from './fixtures';

test.describe.configure({ mode: 'serial' });
test.use({ dataScope: 'reports', clockStart: '2026-11-15T15:00:00.000Z' });

async function downloadFrom(page: Page, region: string, button: string): Promise<Download> {
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('region', { name: region }).getByRole('button', { name: button }).click()]);
  return download;
}

test('exports movements as CSV that Excel in Spanish reads, with every movement of the range', async ({ page, isMobile, baseURL }) => {
  await ensureSignedIn(page);
  const post = async (path: string, data: object) => {
    const res = await page.request.post(path, { headers: { 'Idempotency-Key': crypto.randomUUID(), Origin: baseURL as string }, data });
    expect(res.status(), await res.text()).toBe(201);
    return res.json() as Promise<Record<string, string>>;
  };
  const { id } = await post('/api/accounts', { name: 'Galicia', openingBalance: '1000000', openingDate: '2026-01-01' });
  await post('/api/transactions/expense', { accountId: id, amount: '1234.50', bookedOn: '2026-11-08', description: 'Super; "Coto"' });
  await post('/api/transactions/income', { accountId: id, amount: '500000', bookedOn: '2026-10-01', description: 'Sueldo' });

  await openSection(page, isMobile, 'Reportes');
  const all = await downloadFrom(page, 'Exportar movimientos', 'Descargar CSV');
  expect(all.suggestedFilename()).toBe('movimientos-2026-11-15.csv');
  const csv = readFileSync(await all.path(), 'utf8');
  expect(csv.startsWith('\uFEFFFinancial Terminal')).toBe(true);
  expect(csv).toContain('Generado;15/11/2026 12:00');
  expect(csv).toContain('08/11/2026;Egreso;"Super; ""Coto""";;Galicia;;1234,50;ARS;-1234,50;;');
  expect(csv).toContain('Sueldo');
  await expect(page.getByRole('region', { name: 'Exportar movimientos' }).getByRole('status')).toContainText('(3 filas)'); // opening balance, income, expense

  const region = page.getByRole('region', { name: 'Exportar movimientos' });
  await region.getByLabel('Desde (opcional)').fill('2026-11-01');
  const november = readFileSync(await (await downloadFrom(page, 'Exportar movimientos', 'Descargar CSV')).path(), 'utf8');
  expect(november).not.toContain('Sueldo');
});

test('exports account balances as an Excel file', async ({ page, isMobile }) => {
  await ensureSignedIn(page);
  await openSection(page, isMobile, 'Reportes');
  const xlsx = await downloadFrom(page, 'Exportar saldos', 'Descargar Excel');
  expect(xlsx.suggestedFilename()).toBe('saldos-2026-11-15.xlsx');
  const bytes = readFileSync(await xlsx.path());
  expect(bytes.subarray(0, 2).toString()).toBe('PK'); // an XLSX is a zip
  await expect(page.getByRole('region', { name: 'Exportar saldos' }).getByRole('status')).toContainText('(1 fila)');
});
