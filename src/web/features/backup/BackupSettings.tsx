import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { DatabaseBackup } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import type { BackupSettingsRequest, BackupStatusDto } from '../../../shared/schemas/backup';
import { apiFetch } from '../../api/client';
import { Button, ErrorMessage, Panel, TextField } from '../../ui/primitives';
import { useSavedValue } from '../../ui/useSavedValue';

const backupKey = ['backups'] as const;
export const useBackupStatus = () => useQuery({ queryKey: backupKey, queryFn: () => apiFetch<BackupStatusDto>('/backups') });

function useBackupWrite<T, R = unknown>(request: (input: T) => Promise<R>) {
  const queryClient = useQueryClient();
  return useMutation({ mutationFn: request, onSuccess: () => queryClient.invalidateQueries({ queryKey: backupKey }) });
}

const dateTime = new Intl.DateTimeFormat('es-AR', { dateStyle: 'short', timeStyle: 'short' });
const KEEP_OPTIONS = [7, 30, 90] as const;

/** Daily copies of the data (ADR 0015): where they go, how many are kept, and a copy on demand. */
export function BackupSettings() {
  const status = useBackupStatus();
  const runNow = useBackupWrite(() => apiFetch<{ status: string; error?: string }>('/backups/run', { method: 'POST', body: {} }));
  const save = useBackupWrite((body: BackupSettingsRequest) => apiFetch('/settings/backup', { method: 'PUT', body }));
  const [dir, setDir] = useState<string | null>(null);
  const data = status.data;
  const keep = useSavedValue(data?.keep ?? 30, (next) => save.mutateAsync({ dir: data?.custom ? data.dir : null, keep: next }));
  const folder = dir ?? (data?.custom ? data.dir : '');

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!data) return;
    save.mutate({ dir: folder.trim() || null, keep: keep.value }, { onSuccess: () => setDir(null) });
  };

  return (
    <Panel title="Copias de seguridad">
      <section aria-label="Opciones de copias de seguridad" className="flex flex-col gap-4">
        <p className="text-sm text-muted">
          Todos los días se guarda una copia completa de tus datos. Conviene elegir una carpeta de Google Drive u OneDrive, así la copia queda también en la nube si
          a la PC le pasa algo.
        </p>
        {data && (
          <dl className="grid gap-2 text-sm md:grid-cols-2">
            <div>
              <dt className="text-xs text-muted">Carpeta</dt>
              <dd className="break-all font-mono text-xs">{data.dir}</dd>
            </div>
            <div>
              <dt className="text-xs text-muted">Última copia</dt>
              <dd data-testid="backup-last">{data.lastSuccessAt ? dateTime.format(new Date(data.lastSuccessAt)) : 'Todavía no hay copias'}</dd>
            </div>
          </dl>
        )}
        {data?.lastError && <ErrorMessage message={`La última copia falló: ${data.lastError}`} />}
        <form className="flex flex-col gap-3" onSubmit={submit}>
          <TextField
            label="Guardar las copias en (opcional)"
            value={folder}
            onChange={(e) => setDir(e.target.value)}
            placeholder="Vacío: la carpeta de datos de la app"
            hint="Solo se puede cambiar desde la PC. Se guardan archivos con nombre financial-terminal-backup-…"
          />
          {data && data.suggestions.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {data.suggestions.map((suggestion) => (
                <Button key={suggestion} type="button" variant="secondary" className="min-h-9 text-xs" onClick={() => setDir(suggestion)}>
                  Usar {suggestion}
                </Button>
              ))}
            </div>
          )}
          <label className="flex flex-col gap-1.5 text-sm text-muted">
            Copias que se conservan
            <select
              className="min-h-11 rounded-md border border-line bg-bg px-3 text-fg"
              value={keep.value}
              disabled={!data || keep.saving}
              onChange={(e) => keep.set(Number(e.target.value))}
            >
              {KEEP_OPTIONS.map((n) => (
                <option key={n} value={n}>
                  Las últimas {n}
                </option>
              ))}
            </select>
          </label>
          <ErrorMessage message={save.error?.message} />
          <div className="grid gap-2 md:grid-cols-2">
            <Button type="submit" variant="secondary" disabled={!data || save.isPending || dir === null}>
              Guardar carpeta
            </Button>
            <Button type="button" disabled={runNow.isPending} onClick={() => runNow.mutate(undefined)}>
              {runNow.isPending ? 'Copiando…' : 'Hacer una copia ahora'}
            </Button>
          </div>
          {runNow.data?.status === 'succeeded' && (
            <p role="status" className="text-sm">
              Copia guardada.
            </p>
          )}
          <ErrorMessage message={runNow.error?.message} />
        </form>
      </section>
    </Panel>
  );
}

/** Shown on every screen when there is no successful copy in more than 3 days (ADR 0015). */
export function BackupWarning() {
  const status = useBackupStatus();
  if (!status.data?.stale) return null;
  return (
    <section aria-label="Aviso de copias de seguridad" className="flex items-start gap-2 rounded-lg border border-line bg-panel-raised p-4 text-sm">
      <DatabaseBackup aria-hidden className="mt-0.5 size-4 shrink-0 text-muted" />
      <span>
        {status.data.lastSuccessAt ? 'Hace más de 3 días que no se guarda una copia de tus datos.' : 'Todavía no se guardó ninguna copia de tus datos.'} Revisalo en
        Configuración → Copias de seguridad.
      </span>
    </section>
  );
}
