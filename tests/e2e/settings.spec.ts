import { ensureSignedIn, openSection } from './helpers';
import { expect, test } from './fixtures';

test.use({ dataScope: 'settings' });

// Every control that shows a stored setting goes through useSavedValue. Each one is read right after the
// change, without retries: a control bound straight to server data snaps back for a moment and fails here.
test('every stored-setting control keeps the chosen value at once and after a reload', async ({ page, isMobile }) => {
  await ensureSignedIn(page);
  await openSection(page, isMobile, 'Configuración');

  const goalColor = page.getByLabel('Usar el color de cada meta en su barra de progreso');
  await goalColor.check(); // check() itself fails if the box snaps back
  const secondary = page.getByLabel('Mostrar Metas secundarias');
  await secondary.uncheck();

  const idle = page.getByLabel('Cerrar la sesión tras un período sin uso de');
  await idle.selectOption('120');
  expect(await idle.inputValue()).toBe('120');

  const rateType = page.getByLabel('Cotización usada para los totales');
  await rateType.selectOption('oficial');
  expect(await rateType.inputValue()).toBe('oficial');

  await expect(idle).toBeEnabled(); // saving finished
  await page.reload();
  await expect(page.getByLabel('Usar el color de cada meta en su barra de progreso')).toBeChecked();
  await expect(page.getByLabel('Mostrar Metas secundarias')).not.toBeChecked();
  await expect(page.getByLabel('Cerrar la sesión tras un período sin uso de')).toHaveValue('120');
  await expect(page.getByLabel('Cotización usada para los totales')).toHaveValue('oficial');
});
