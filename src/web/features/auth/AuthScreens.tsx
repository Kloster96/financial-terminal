import { useState, type FormEvent, type ReactNode } from 'react';
import { Button, ErrorMessage, Panel, TextField } from '../../ui/primitives';
import { useLogin, useSetup } from './api';
import { credentialProblem, type CredentialKind } from './credential-rules';

function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <main className="flex min-h-full items-center justify-center p-4">
      <div className="w-full max-w-sm">
        <p className="mb-6 text-center font-mono text-sm font-semibold tracking-[0.3em] text-green">FINANCIAL TERMINAL</p>
        {children}
      </div>
    </main>
  );
}

export function SetupScreen() {
  const setup = useSetup();
  const [kind, setKind] = useState<CredentialKind>('pin');
  const [secret, setSecret] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [problem, setProblem] = useState<string>();

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const found = credentialProblem(kind, secret, confirmation);
    setProblem(found);
    if (!found) setup.mutate({ kind, secret });
  };

  const isPin = kind === 'pin';
  return (
    <AuthLayout>
      <Panel title="Primer uso">
        <form className="flex flex-col gap-4" onSubmit={submit} noValidate>
          <p className="text-sm text-muted">Elegir cómo proteger el acceso. Este paso solo puede hacerse desde la PC donde corre la app.</p>
          <fieldset className="flex gap-2">
            <legend className="sr-only">Tipo de clave</legend>
            {(['pin', 'password'] as const).map((option) => (
              <label
                key={option}
                className={`flex min-h-11 flex-1 cursor-pointer items-center justify-center rounded-md border text-sm ${kind === option ? 'border-green text-green' : 'border-line text-muted'}`}
              >
                <input type="radio" name="kind" value={option} checked={kind === option} onChange={() => setKind(option)} className="sr-only" />
                {option === 'pin' ? 'Usar PIN' : 'Usar contraseña'}
              </label>
            ))}
          </fieldset>
          <TextField
            label={isPin ? 'PIN' : 'Contraseña'}
            type="password"
            inputMode={isPin ? 'numeric' : 'text'}
            autoComplete="new-password"
            value={secret}
            onChange={(e) => setSecret(e.target.value)}
            hint={isPin ? 'Entre 6 y 12 números.' : 'Al menos 10 caracteres.'}
          />
          <TextField
            label={isPin ? 'Repetir PIN' : 'Repetir contraseña'}
            type="password"
            inputMode={isPin ? 'numeric' : 'text'}
            autoComplete="new-password"
            value={confirmation}
            onChange={(e) => setConfirmation(e.target.value)}
          />
          <ErrorMessage message={problem ?? setup.error?.message} />
          <Button type="submit" disabled={setup.isPending}>
            {setup.isPending ? 'Guardando…' : 'Crear y entrar'}
          </Button>
        </form>
      </Panel>
    </AuthLayout>
  );
}

export function LoginScreen() {
  const login = useLogin();
  const [secret, setSecret] = useState('');

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (secret) login.mutate({ secret }, { onError: () => setSecret('') });
  };

  return (
    <AuthLayout>
      <Panel title="Ingresar">
        <form className="flex flex-col gap-4" onSubmit={submit}>
          <TextField
            label="Contraseña o PIN"
            type="password"
            autoComplete="current-password"
            autoFocus
            value={secret}
            onChange={(e) => setSecret(e.target.value)}
          />
          <ErrorMessage message={login.error?.message} />
          <Button type="submit" disabled={login.isPending || !secret}>
            {login.isPending ? 'Verificando…' : 'Ingresar'}
          </Button>
        </form>
      </Panel>
    </AuthLayout>
  );
}
