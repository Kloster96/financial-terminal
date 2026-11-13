import { useState, type FormEvent } from 'react';
import type { CurrencyCode } from '../../../core';
import { formatMoney } from '../../lib/format';
import { newOperationId, parseAmountInput, todayLocal } from '../../lib/input';
import { Button, ErrorMessage, Panel, TextField } from '../../ui/primitives';
import { useAccounts, useCreateAccount, useUpdateAccount } from './api';

function CreateAccountForm() {
  const create = useCreateAccount();
  // One operation id per submission attempt; kept on failure so a retry cannot create twice.
  const [opId, setOpId] = useState(newOperationId);
  const [name, setName] = useState('');
  const [institution, setInstitution] = useState('');
  const [opening, setOpening] = useState('');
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
        ...(institution.trim() ? { institution: institution.trim() } : {}),
        ...(amount ? { openingBalance: amount, openingDate } : {}),
      },
      {
        onSuccess: () => {
          setOpId(newOperationId());
          setName('');
          setInstitution('');
          setOpening('');
        },
      },
    );
  };

  return (
    <form className="grid gap-4 md:grid-cols-2" onSubmit={submit} noValidate>
      <TextField label="Nombre de la cuenta" value={name} onChange={(e) => setName(e.target.value)} placeholder="Ej.: Caja de ahorro Galicia" />
      <TextField label="Entidad (opcional)" value={institution} onChange={(e) => setInstitution(e.target.value)} />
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

export function AccountsPage() {
  const accounts = useAccounts();
  const update = useUpdateAccount();
  const list = accounts.data?.accounts ?? [];

  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-lg font-semibold">Cuentas</h1>
      <Panel title="Mis cuentas">
        <ErrorMessage message={accounts.error?.message ?? update.error?.message} />
        {accounts.isSuccess && list.length === 0 && <p className="text-sm text-muted">Todavía no hay cuentas. Crear la primera abajo.</p>}
        <ul className="flex flex-col divide-y divide-line">
          {list.map((account) => (
            <li key={account.id} className={`flex flex-wrap items-center justify-between gap-3 py-3 ${account.archived ? 'opacity-60' : ''}`}>
              <div className="min-w-0">
                <p className="truncate font-medium">{account.name}</p>
                <p className="text-xs text-muted">
                  {account.institution ?? 'Sin entidad'}
                  {account.archived && ' · Archivada'}
                </p>
              </div>
              <div className="flex items-center gap-3">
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
              </div>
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
