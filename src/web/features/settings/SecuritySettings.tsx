import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { SESSION_IDLE_OPTIONS, type AppSettings, type SessionIdleMinutes } from '../../../shared/schemas/settings';
import { apiFetch } from '../../api/client';
import { Button, ErrorMessage, Panel, TextField } from '../../ui/primitives';
import { useSavedValue } from '../../ui/useSavedValue';
import { useChangeCredential, useLogout } from '../auth/api';
import { credentialProblem, type CredentialKind } from '../auth/credential-rules';
import { GoalSettings } from '../goals/GoalsPage';
import { HomeModulesSettings } from '../home/HomeModulesSettings';
import { BackupSettings } from '../backup/BackupSettings';
import { RateSettings } from '../rates/RateWidgets';
import { PhoneAccessSettings } from './PhoneAccessSettings';

const settingsKey = ['settings'] as const;

const IDLE_LABELS: Record<SessionIdleMinutes, string> = { 15: '15 minutos', 30: '30 minutos', 120: '2 horas', 480: '8 horas' };

function IdleTimeoutSetting() {
  const queryClient = useQueryClient();
  const settings = useQuery({ queryKey: settingsKey, queryFn: () => apiFetch<AppSettings>('/settings') });
  const update = useMutation({
    mutationFn: (minutes: SessionIdleMinutes) => apiFetch('/settings/session-idle', { method: 'PUT', body: { minutes } }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: settingsKey }),
  });
  const minutes = useSavedValue<SessionIdleMinutes>((settings.data?.sessionIdleMinutes ?? 30) as SessionIdleMinutes, (next) => update.mutateAsync(next));

  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor="idle-timeout" className="text-sm text-muted">
        Cerrar la sesión tras un período sin uso de
      </label>
      <select
        id="idle-timeout"
        className="min-h-11 rounded-md border border-line bg-bg px-3 text-fg"
        value={minutes.value}
        disabled={!settings.data || minutes.saving}
        onChange={(e) => minutes.set(Number(e.target.value) as SessionIdleMinutes)}
      >
        {SESSION_IDLE_OPTIONS.map((minutes) => (
          <option key={minutes} value={minutes}>
            {IDLE_LABELS[minutes]}
          </option>
        ))}
      </select>
      <ErrorMessage message={settings.error?.message ?? minutes.error?.message} />
    </div>
  );
}

function ChangeCredentialForm() {
  const change = useChangeCredential();
  const [current, setCurrent] = useState('');
  const [kind, setKind] = useState<CredentialKind>('pin');
  const [next, setNext] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [problem, setProblem] = useState<string>();

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const found = credentialProblem(kind, next, confirmation);
    setProblem(found);
    if (!found) {
      change.mutate(
        { current, kind, next },
        {
          onSuccess: () => {
            setCurrent('');
            setNext('');
            setConfirmation('');
          },
        },
      );
    }
  };

  return (
    <form className="flex flex-col gap-4" onSubmit={submit} noValidate>
      <TextField label="Clave actual" type="password" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} />
      <div className="flex flex-col gap-1.5">
        <label htmlFor="new-kind" className="text-sm text-muted">
          Tipo de clave nueva
        </label>
        <select
          id="new-kind"
          className="min-h-11 rounded-md border border-line bg-bg px-3 text-fg"
          value={kind}
          onChange={(e) => setKind(e.target.value as CredentialKind)}
        >
          <option value="pin">PIN (6 a 12 números)</option>
          <option value="password">Contraseña (10 caracteres o más)</option>
        </select>
      </div>
      <TextField label="Clave nueva" type="password" autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} />
      <TextField label="Repetir clave nueva" type="password" autoComplete="new-password" value={confirmation} onChange={(e) => setConfirmation(e.target.value)} />
      <ErrorMessage message={problem ?? change.error?.message} />
      {change.isSuccess && (
        <p role="status" className="text-sm text-green">
          Clave actualizada. Se cerraron las demás sesiones.
        </p>
      )}
      <Button type="submit" variant="secondary" disabled={change.isPending || !current}>
        Cambiar clave
      </Button>
    </form>
  );
}

export function SecuritySettings() {
  const logout = useLogout();
  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-lg font-semibold">Configuración</h1>
      <Panel title="Seguridad">
        <div className="flex flex-col gap-6">
          <IdleTimeoutSetting />
          <ChangeCredentialForm />
        </div>
      </Panel>
      <RateSettings />
      <BackupSettings />
      <HomeModulesSettings />
      <GoalSettings />
      <PhoneAccessSettings />
      <Panel title="Sesión">
        <Button variant="danger" onClick={() => logout.mutate({})} disabled={logout.isPending}>
          Cerrar sesión
        </Button>
      </Panel>
    </div>
  );
}
