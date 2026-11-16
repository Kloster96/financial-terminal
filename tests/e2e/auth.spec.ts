import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';

// Steps build on each other (first run creates the PIN), so the file runs in order.
test.describe.configure({ mode: 'serial' });
test.use({ dataScope: 'auth' });

const PIN = '482915';

/** Each test gets a fresh browser context (no cookies), so it signs in on its own. */
async function signIn(page: Page) {
  await page.goto('/');
  await page.getByLabel('Contraseña o PIN').fill(PIN);
  await page.getByRole('button', { name: 'Ingresar' }).click();
  await expect(page.getByRole('heading', { name: 'Inicio' })).toBeVisible();
}

async function openSettings(page: Page, isMobile: boolean) {
  if (isMobile) {
    await page.getByRole('navigation', { name: 'Navegación principal' }).getByRole('link', { name: 'Más' }).click();
    await page.getByRole('link', { name: 'Configuración' }).click();
  } else {
    await page.getByRole('link', { name: 'Configuración' }).click();
  }
  await expect(page.getByRole('heading', { name: 'Configuración' })).toBeVisible();
}

async function hasNoHorizontalScroll(page: Page) {
  return page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);
}

test('first run: creates a PIN on this PC and enters the app', async ({ page }) => {
  const response = await page.goto('/');
  expect(response?.headers()['content-security-policy']).toContain("default-src 'self'");

  await expect(page.getByText('Primer uso')).toBeVisible();
  await page.getByLabel('PIN', { exact: true }).fill(PIN);
  await page.getByLabel('Repetir PIN').fill('482916');
  await page.getByRole('button', { name: 'Crear y entrar' }).click();
  await expect(page.getByRole('alert')).toHaveText('Las dos entradas no coinciden.');

  await page.getByLabel('Repetir PIN').fill(PIN);
  await page.getByRole('button', { name: 'Crear y entrar' }).click();
  await expect(page.getByRole('heading', { name: 'Inicio' })).toBeVisible();
});

test('navigation adapts to the device and every section has its own URL', async ({ page, isMobile }) => {
  await signIn(page);
  const bottomBar = page.locator('nav.fixed[aria-label="Navegación principal"]');
  const sidebar = page.locator('aside[aria-label="Navegación principal"]');
  if (isMobile) {
    await expect(bottomBar).toBeVisible();
    await expect(bottomBar.getByRole('link')).toHaveCount(5);
    await expect(sidebar).toBeHidden();
  } else {
    await expect(sidebar).toBeVisible();
    await expect(bottomBar).toBeHidden();
  }
  expect(await hasNoHorizontalScroll(page)).toBe(true);

  const nav = isMobile ? bottomBar : sidebar;
  await nav.getByRole('link', { name: 'Movimientos' }).click();
  await expect(page).toHaveURL(/\/movimientos$/);
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Movimientos' })).toBeVisible();
  expect(await hasNoHorizontalScroll(page)).toBe(true);
});

test('idle timeout setting is saved', async ({ page, isMobile }) => {
  await signIn(page);
  await openSettings(page, isMobile);
  const select = page.getByLabel('Cerrar la sesión tras un período sin uso de');
  await expect(select).toHaveValue('30');
  await select.selectOption({ label: '2 horas' });
  await expect(select).toHaveValue('120');
  await page.reload();
  await expect(page.getByLabel('Cerrar la sesión tras un período sin uso de')).toHaveValue('120');
});

test('phone access can be turned on and explains that a restart is needed', async ({ page, isMobile }) => {
  await signIn(page);
  await openSettings(page, isMobile);
  const panel = page.getByRole('region', { name: 'Acceso desde el celular' });
  await expect(panel.getByText('Desactivado')).toBeVisible();

  await panel.getByRole('button', { name: 'Activar' }).click();
  await expect(panel.getByText('Para aplicarlo, hay que cerrar y volver a abrir Financial Terminal.')).toBeVisible();

  await panel.getByRole('button', { name: 'Desactivar' }).click();
  await expect(panel.getByText('Desactivado')).toBeVisible();
});

test('logout, a wrong PIN shows a Spanish error, the right PIN signs back in', async ({ page, isMobile }) => {
  await signIn(page);
  await openSettings(page, isMobile);
  await page.getByRole('button', { name: 'Cerrar sesión' }).click();
  await expect(page.getByRole('heading', { name: 'Ingresar' })).toBeVisible();

  await page.getByLabel('Contraseña o PIN').fill('000000');
  await page.getByRole('button', { name: 'Ingresar' }).click();
  await expect(page.getByRole('alert')).toHaveText('Contraseña o PIN incorrecto.');

  await page.getByLabel('Contraseña o PIN').fill(PIN);
  await page.getByRole('button', { name: 'Ingresar' }).click();
  // Signing back in returns to the page the user was on.
  await expect(page.getByRole('heading', { name: 'Configuración' })).toBeVisible();
});
