import { useState, type FormEvent } from 'react';
import type { CurrencyCode } from '../../../core';
import { formatMoney } from '../../lib/format';
import { parseAmountInput, todayLocal } from '../../lib/input';
import { Button, ErrorMessage, Panel, TextField } from '../../ui/primitives';
import { useOperationId } from '../../ui/useOperationId';
import { PatrimonyTotal } from '../rates/RateWidgets';
import { useAccounts, useCreateAccount, useUpdateAccount } from './api';

function CreateAccountForm() {
  const create = useCreateAccount();
  // One operation id per submission attempt; kept on failure so a retry cannot create twice.
  const op = useOperationId();
  const opId = op.id;
  const [name, setName] = useState('');
  const [institution, setInstitution] = useState('');
  const [opening, setOpening] = useState('');
  const [currency, setCurrency] = useState<'ARS' | 'USD'>('ARS');
  const [openingDate, setOpeningDate] = useState(todayLocal);
  const [problem, setProblem] = useState<string>();

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const amount = opening.trim() ? parseAmountInput(opening) : undefined;
    if (amount === null) return setProblem('El saldo inicial tiene que ser un número positivo con hasta 2 decimales.');
    if (!name.trim()) return setProblem('Falta el nombre de la cuenta.');
    setProblem(undefined);
    create.mutate(
      {
        opId,
        name: name.trim(),
        currency,
        ...(institution.trim() ? { institution: institution.trim() } : {}),
        ...(amount ? { openingBalance: amount, openingDate } : {}),
      },
      {
        onSuccess: () => {
          op.renew();
          setName('');
          setInstitution('');
          setOpening('');
        },
        onError: op.afterError,
      },
    );
  };

  return (
    <form className="grid gap-4 md:grid-cols-2" onSubmit={submit} noValidate>
      <TextField label="Nombre de la cuenta" value={name} onChange={(e) => setName(e.target.value)} placeholder="Ej.: Caja de ahorro Galicia" />
      <TextField label="Entidad (opcional)" value={institution} onChange={(e) => setInstitution(e.target.value)} />
      <label className="flex flex-col gap-1.5 text-sm text-muted">
        Moneda
        <select className="min-h-11 rounded-md border border-line bg-bg px-3 text-fg" value={currency} onChange={(e) => setCurrency(e.target.value as 'ARS' | 'USD')}>
          <option value="ARS">Pesos (ARS)</option>
          <option value="USD">Dólares (USD)</option>
        </select>
      </label>
      <TextField label="Saldo inicial (opcional)" inputMode="decimal" value={opening} onChange={(e) => setOpening(e.target.value)} placeholder="0,00" />
      <TextField label="Fecha del saldo inicial" type="date" value={openingDate} onChange={(e) => setOpeningDate(e.target.value)} />
      <div className="flex flex-col gap-3 md:col-span-2">
        <ErrorMessage message={problem ?? create.error?.message} />
        <Button type="submit" disabled={create.isPending}>
          Crear cuenta
        </Button>
      </div>
    </form>
  );
}

function RenameForm({ id, current, onDone }: { id: string; current: string; onDone: () => void }) {
  const update = useUpdateAccount();
  const [name, setName] = useState(current);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (name.trim() && name.trim() !== current) update.mutate({ id, name: name.trim() }, { onSuccess: onDone });
    else onDone();
  };
  return (
    <form onSubmit={submit} className="flex w-full flex-col gap-2 md:flex-row md:items-end">
      <div className="flex-1">
        <TextField label="Nuevo nombre" value={name} onChange={(e) => setName(e.target.value)} autoFocus maxLength={80} />
      </div>
      <div className="flex gap-2">
        <Button type="button" variant="secondary" onClick={onDone}>
          Cancelar
        </Button>
        <Button type="submit" disabled={update.isPending}>
          Guardar
        </Button>
      </div>
      <ErrorMessage message={update.error?.message} />
    </form>
  );
}

export function AccountsPage() {
  const accounts = useAccounts();
  const update = useUpdateAccount();
  const [renaming, setRenaming] = useState<string>();
  const list = accounts.data?.accounts ?? [];

  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-lg font-semibold">Cuentas</h1>
      <PatrimonyTotal />
      <Panel title="Mis cuentas">
        <ErrorMessage message={accounts.error?.message ?? update.error?.message} />
        {accounts.isSuccess && list.length === 0 && <p className="text-sm text-muted">Todavía no hay cuentas. Crear la primera abajo.</p>}
        <ul className="flex flex-col divide-y divide-line">
          {list.map((account) => (
            <li key={account.id} className={`flex flex-wrap items-center justify-between gap-3 py-3 ${account.archived ? 'opacity-60' : ''}`}>
              {renaming === account.id ? (
                <RenameForm id={account.id} current={account.name} onDone={() => setRenaming(undefined)} />
              ) : (
              <>
              <div className="min-w-0">
                <p className="truncate font-medium">{account.name}</p>
                <p className="text-xs text-muted">
                  {account.institution ?? 'Sin entidad'}
                  {account.archived && ' · Archivada'}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <span data-testid="account-balance" className="tabular font-mono text-base">
                  {formatMoney(account.balance, account.currency as CurrencyCode)}
                </span>
                <Button
                  variant="secondary"
                  className="min-h-9 px-3 text-xs"
                  disabled={update.isPending}
                  onClick={() => update.mutate({ id: account.id, archived: !account.archived })}
                >
                  {account.archived ? 'Reactivar' : 'Archivar'}
                </Button>
                <Button variant="secondary" className="min-h-9 px-3 text-xs" onClick={() => setRenaming(account.id)}>
                  Renombrar
                </Button>
              </div>
              </>
              )}
            </li>
          ))}
        </ul>
      </Panel>
      <Panel title="Nueva cuenta">
        <CreateAccountForm />
      </Panel>
    </div>
  );
}
