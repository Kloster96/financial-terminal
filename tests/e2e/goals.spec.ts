import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { ensureSignedIn, normalized, openPrimary, openSection } from './helpers';

test.describe.configure({ mode: 'serial' });
test.use({ dataScope: 'goals' });

const card = (page: Page, name: string) => page.getByTestId('goal').filter({ has: page.getByRole('heading', { name, exact: true }) });

async function newGoal(page: Page, fields: { kind: string; name: string; target: string; endsOn?: string; color?: string; icon?: string }) {
  await page.getByRole('button', { name: 'Nueva meta' }).click();
  const form = page.getByRole('dialog', { name: 'Nueva meta' });
  await form.locator('label').filter({ hasText: new RegExp(`^${fields.kind}$`) }).click();
  await form.getByLabel('Nombre').fill(fields.name);
  await form.getByLabel('Monto objetivo').fill(fields.target);
  if (fields.endsOn) await form.getByLabel('Hasta (opcional)').fill(fields.endsOn);
  if (fields.color) await form.getByRole('radio', { name: fields.color }).locator('..').click();
  if (fields.icon) await form.getByRole('radio', { name: fields.icon }).locator('..').click();
  await form.getByRole('button', { name: 'Guardar' }).click();
  await expect(form).toBeHidden();
}

test('CASO 1 on screen: a monthly saving of 500.000 with 600.000 contributed shows 120 %, Superada and the surplus', async ({ page, isMobile }) => {
  await ensureSignedIn(page);
  await openPrimary(page, isMobile, 'Objetivos');
  await newGoal(page, { kind: 'Ahorro mensual', name: 'Ahorro del mes', target: '500.000', color: 'Océano', icon: 'Alcancía' });
  const goal = card(page, 'Ahorro del mes');
  await expect(goal).toContainText('0,00 %');

  await goal.getByRole('button', { name: 'Aportar' }).click();
  const contribution = page.getByRole('dialog', { name: 'Aportar a Ahorro del mes' });
  await contribution.getByLabel('Monto').fill('600.000');
  await contribution.getByRole('button', { name: 'Guardar aporte' }).click();
  await contribution.getByRole('button', { name: 'Cerrar' }).click();

  await expect(goal).toContainText('120,00 %');
  await expect(goal).toContainText('Superada');
  await expect.poll(async () => normalized(await goal.textContent())).toContain('Excedente: $ 100.000,00');
  const bar = goal.getByRole('progressbar');
  await expect(bar).toHaveAttribute('aria-valuenow', '120');
  await expect(bar).toHaveAttribute('data-band', 'cyan');
});

test('one-off purchase with a deadline: create, edit the amount, reorder, archive and restore', async ({ page, isMobile }) => {
  await ensureSignedIn(page);
  await openPrimary(page, isMobile, 'Objetivos');
  await newGoal(page, { kind: 'Compra puntual', name: 'Notebook', target: '2.000.000', endsOn: '2027-03-31', icon: 'Computadora' });
  const notebook = card(page, 'Notebook');
  await expect(notebook).toContainText('Hasta 31/03/2027');

  await notebook.getByRole('button', { name: 'Editar' }).click();
  const edit = page.getByRole('dialog', { name: 'Editar meta' });
  await edit.getByLabel('Monto objetivo').fill('1.500.000');
  await edit.getByRole('button', { name: 'Guardar' }).click();
  await expect(edit).toBeHidden();
  await expect.poll(async () => normalized(await notebook.textContent())).toContain('$ 1.500.000,00');

  const secondary = page.getByRole('region', { name: 'Metas secundarias' });
  await expect(secondary.getByTestId('goal').first()).toContainText('Ahorro del mes');
  await notebook.getByRole('button', { name: 'Subir Notebook' }).click();
  await expect(secondary.getByTestId('goal').first()).toContainText('Notebook');

  await notebook.getByRole('button', { name: 'Archivar' }).click();
  await expect(card(page, 'Notebook')).toHaveCount(0);
  await page.getByLabel('Mostrar archivadas').check();
  await card(page, 'Notebook').getByRole('button', { name: 'Desarchivar' }).click();
  await page.getByLabel('Mostrar archivadas').uncheck();
  await expect(card(page, 'Notebook')).toBeVisible();
});

test('total-amount goals compare against the patrimony, and the bar can use the goal color', async ({ page, isMobile }) => {
  await ensureSignedIn(page);
  await openPrimary(page, isMobile, 'Objetivos');
  await newGoal(page, { kind: 'Monto total', name: 'Primer objetivo', target: '47.000.000', color: 'Magenta' });
  const goal = card(page, 'Primer objetivo');
  await expect(page.getByRole('region', { name: 'Metas patrimoniales' }).getByTestId('goal')).toContainText(['Primer objetivo']);
  await expect(goal.getByRole('progressbar')).toHaveAttribute('data-color-mode', 'status');

  await openSection(page, isMobile, 'Configuración');
  await page.getByLabel('Usar el color de cada meta en su barra de progreso').check();
  await openPrimary(page, isMobile, 'Objetivos');
  await expect(card(page, 'Primer objetivo').getByRole('progressbar')).toHaveAttribute('data-color-mode', 'goal');
});

test('module 03: start the year, read nominal growth, see the history, edit the target and close the year', async ({ page, isMobile }) => {
  const year = new Date().getFullYear();
  await ensureSignedIn(page);
  await openPrimary(page, isMobile, 'Objetivos');
  const annual = page.getByRole('region', { name: 'Evolución anual' });

  await annual.getByRole('button', { name: `Empezar el período ${year}` }).click();
  const form = page.getByRole('dialog', { name: 'Nuevo período anual' });
  await expect(form.getByLabel('Capital inicial del año')).not.toHaveValue('');
  await form.getByLabel('Capital inicial del año').fill('30.000.000');
  await form.getByLabel('Objetivo de crecimiento (%)').fill('50');
  await form.getByRole('button', { name: 'Guardar' }).click();
  await expect(form).toBeHidden();

  const current = annual.getByTestId('annual-period').first();
  await expect(current.getByRole('heading', { name: `Período ${year}` })).toBeVisible();
  await expect.poll(async () => normalized(await current.textContent())).toContain('Capital inicial$ 30.000.000,00');
  await expect.poll(async () => normalized(await current.textContent())).toContain('Patrimonio objetivo$ 45.000.000,00');
  await expect(current).toContainText('Crecimiento nominal, no ajustado por inflación');
  await expect(current.getByRole('img', { name: new RegExp(`Evolución del patrimonio en ${year}`) })).toBeVisible();

  await current.getByRole('button', { name: 'Ver tabla' }).click();
  await expect(current.getByRole('table')).toContainText('Capital inicial');

  await current.getByRole('button', { name: 'Editar' }).click();
  const edit = page.getByRole('dialog', { name: `Editar período ${year}` });
  await edit.getByLabel('Objetivo de crecimiento (%)').fill('40');
  await edit.getByRole('button', { name: 'Guardar' }).click();
  await expect(edit).toBeHidden();
  await expect.poll(async () => normalized(await current.textContent())).toContain('Patrimonio objetivo$ 42.000.000,00');

  await current.getByRole('button', { name: 'Cerrar el período' }).click();
  await current.getByRole('button', { name: 'Confirmar cierre' }).click();
  await expect(current).toContainText('Cerrado');
  await expect(annual.getByRole('button', { name: `Empezar el período ${year}` })).toHaveCount(0);
});
