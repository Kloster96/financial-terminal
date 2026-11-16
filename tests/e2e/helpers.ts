import { expect, type Page } from '@playwright/test';

export const PIN = '482915';

/** Signs in, doing the first-run setup if this project's server has no credential yet. */
export async function ensureSignedIn(page: Page) {
  await page.goto('/');
  const setup = page.getByText('Primer uso');
  const login = page.getByRole('heading', { name: 'Ingresar' });
  const signedIn = page.getByRole('heading', { name: 'Inicio', level: 1 });
  await expect(setup.or(login).or(signedIn)).toBeVisible();
  if (await signedIn.isVisible()) return;
  if (await setup.isVisible()) {
    await page.getByLabel('PIN', { exact: true }).fill(PIN);
    await page.getByLabel('Repetir PIN').fill(PIN);
    await page.getByRole('button', { name: 'Crear y entrar' }).click();
  } else {
    await page.getByLabel('Contraseña o PIN').fill(PIN);
    await page.getByRole('button', { name: 'Ingresar' }).click();
  }
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
}

/** Opens a secondary section: directly in the PC sidebar, through "Más" on phones. */
export async function openSection(page: Page, isMobile: boolean, name: string) {
  if (isMobile) {
    await page.locator('nav.fixed[aria-label="Navegación principal"]').getByRole('link', { name: 'Más' }).click();
    await page.getByRole('navigation', { name: 'Más secciones' }).getByRole('link', { name }).click();
  } else {
    await page.locator('aside[aria-label="Navegación principal"]').getByRole('link', { name }).click();
  }
  await expect(page.getByRole('heading', { name, level: 1 })).toBeVisible();
}

export async function openPrimary(page: Page, isMobile: boolean, name: string) {
  const nav = isMobile ? page.locator('nav.fixed[aria-label="Navegación principal"]') : page.locator('aside[aria-label="Navegación principal"]');
  await nav.getByRole('link', { name }).click();
  await expect(page.getByRole('heading', { name, level: 1 })).toBeVisible();
}

export const hasNoHorizontalScroll = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);

/** Intl output uses no-break spaces; compare amounts on normalized text. */
export const normalized = (text: string | null) => (text ?? '').replace(/\s/g, ' ');
