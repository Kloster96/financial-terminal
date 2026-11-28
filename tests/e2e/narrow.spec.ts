import { ensureSignedIn, hasNoHorizontalScroll, openPrimary, openSection } from './helpers';
import { expect, test } from './fixtures';

// Small phones, and larger system fonts or other platforms' fonts (CI runs on Linux), leave less room
// than the default device widths: every main screen must still fit without sideways scrolling.
test.use({ dataScope: 'narrow', viewport: { width: 330, height: 700 }, clockStart: '2026-11-15T15:00:00.000Z' });

test('the main screens fit a narrow phone', async ({ page, isMobile, baseURL }) => {
  test.skip(!isMobile, 'phone layout only');
  await ensureSignedIn(page);
  const post = async (path: string, data: object) => {
    const res = await page.request.post(path, { headers: { 'Idempotency-Key': crypto.randomUUID(), Origin: baseURL as string }, data });
    expect(res.status(), await res.text()).toBe(201);
    return res.json() as Promise<Record<string, string>>;
  };
  const { id } = await post('/api/accounts', { name: 'Caja de ahorro Banco Galicia', openingBalance: '123456789.12', openingDate: '2026-01-01' });
  await post('/api/transactions/expense', { accountId: id, amount: '1234567.89', bookedOn: '2026-11-10', description: 'Una descripción bastante larga de un gasto' });
  await post('/api/pending/interest', { amount: '1400000', concept: 'Intereses del plazo fijo', bookedOn: '2026-11-10' });
  await post('/api/goals', { kind: 'monthly', name: 'Ahorro mensual para el auto', target: '5000000' });

  for (const [open, name] of [
    [openPrimary, 'Inicio'],
    [openPrimary, 'Movimientos'],
    [openPrimary, 'Objetivos'],
    [openSection, 'Cuentas'],
    [openSection, 'Pendientes'],
    [openSection, 'Proyecciones'],
    [openSection, 'Reportes'],
    [openSection, 'Configuración'],
  ] as const) {
    await open(page, isMobile, name);
    expect(await hasNoHorizontalScroll(page), `${name} scrolls sideways`).toBe(true);
  }
});
