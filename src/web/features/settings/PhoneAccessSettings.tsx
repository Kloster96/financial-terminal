import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { NetworkStatus } from '../../../shared/schemas/settings';
import { apiFetch } from '../../api/client';
import { Button, ErrorMessage, Panel } from '../../ui/primitives';

const networkKey = ['system', 'network'] as const;

/** Opt-in LAN access (ADR 0013). Turning it on binds on the next start; turning it off is immediate. */
export function PhoneAccessSettings() {
  const queryClient = useQueryClient();
  const network = useQuery({ queryKey: networkKey, queryFn: () => apiFetch<NetworkStatus>('/system/network') });
  const toggle = useMutation({
    mutationFn: (enabled: boolean) => apiFetch('/settings/lan', { method: 'PUT', body: { enabled } }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: networkKey }),
  });

  const status = network.data;
  const phoneUrls = status?.urls.filter((url) => !url.includes('localhost')) ?? [];
  const pendingRestart = status?.lanEnabled && status.listening === 'localhost';

  return (
    <Panel title="Acceso desde el celular">
      <div className="flex flex-col gap-4 text-sm">
        <p className="text-muted">
          Estado: <span className={status?.lanEnabled ? 'text-green' : 'text-fg'}>{status?.lanEnabled ? 'Activado' : 'Desactivado'}</span>
        </p>

        {pendingRestart && <p className="font-semibold text-fg">Para aplicarlo, hay que cerrar y volver a abrir Financial Terminal.</p>}

        {status?.listening === 'lan' && phoneUrls.length > 0 && (
          <div className="flex flex-col gap-1">
            <p className="text-muted">Desde el celular, conectado a la misma red WiFi, abrir:</p>
            {phoneUrls.map((url) => (
              <p key={url} className="font-mono text-base break-all text-cyan">
                {url}
              </p>
            ))}
          </div>
        )}

        {status?.lanEnabled && status.listening === 'lan' && phoneUrls.length === 0 && (
          <p className="font-semibold text-fg">No se encontró una red WiFi o cableada en esta PC.</p>
        )}

        <p className="text-xs text-muted">
          La conexión dentro de la red de la casa no va cifrada: conviene activarlo solo en una WiFi propia y protegida con contraseña.
        </p>

        <ErrorMessage message={network.error?.message ?? toggle.error?.message} />
        <Button
          variant="secondary"
          disabled={!status || toggle.isPending}
          onClick={() => status && toggle.mutate(!status.lanEnabled)}
        >
          {status?.lanEnabled ? 'Desactivar' : 'Activar'}
        </Button>
      </div>
    </Panel>
  );
}
