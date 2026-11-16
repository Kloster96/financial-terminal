import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ensureSignedIn, openSection } from './helpers';
import { expect, test } from './fixtures';

test.use({ dataScope: 'backup' });

test('picks a backup folder and saves a verified copy there on demand', async ({ page, isMobile }) => {
  const cloud = mkdtempSync(join(tmpdir(), 'ft-e2e-cloud-'));
  try {
    await ensureSignedIn(page);
    await openSection(page, isMobile, 'Configuración');
    const section = page.getByRole('region', { name: 'Opciones de copias de seguridad' });
    await expect(section.getByTestId('backup-last')).not.toHaveText('Todavía no hay copias'); // made at startup

    await section.getByLabel('Guardar las copias en (opcional)').fill(cloud);
    await section.getByRole('button', { name: 'Guardar carpeta' }).click();
    await expect(section).toContainText(cloud);

    await section.getByRole('button', { name: 'Hacer una copia ahora' }).click();
    await expect(section.getByRole('status')).toContainText('Copia guardada');
    expect(readdirSync(cloud).filter((f) => f.startsWith('financial-terminal-backup-') && f.endsWith('.db'))).toHaveLength(1);
    await expect(page.getByRole('region', { name: 'Aviso de copias de seguridad' })).toHaveCount(0);
  } finally {
    rmSync(cloud, { recursive: true, force: true });
  }
});
