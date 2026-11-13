import { useState, type FormEvent } from 'react';
import { Link } from '@tanstack/react-router';
import { newOperationId, parseAmountInput, todayLocal } from '../../lib/input';
import { Button, ErrorMessage, TextField } from '../../ui/primitives';
import { useAccounts } from '../accounts/api';
import { useCategories, useCreateCategory, useRecordMovement } from './api';

type Kind = 'expense' | 'income' | 'transfer';
const KIND_LABELS: Record<Kind, string> = { expense: 'Egreso', income: 'Ingreso', transfer: 'Transferencia' };

function Select({ label, value, onChange, options }: { label: string; value: string; onChange: (v: string) => void; options: { id: string; name: string }[] }) {
  return (
    <label className="flex flex-col gap-1.5 text-sm text-muted">
      {label}
      <select className="min-h-11 rounded-md border border-line bg-bg px-3 text-fg" value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">Elegir…</option>
        {options.map((o) => (
          <option key={o.id} value={o.id}>
            {o.name}
          </option>
        ))}
      </select>
    </label>
  );
}

export function MovementForm({ onDone }: { onDone: () => void }) {
  const accounts = useAccounts();
  const categories = useCategories();
  const record = useRecordMovement();
  const createCategory = useCreateCategory();
  const active = (accounts.data?.accounts ?? []).filter((a) => !a.archived);

  // Ids are fixed for this form instance: retrying after a network error never duplicates.
  const [opId] = useState(newOperationId);
  const [categoryOpId] = useState(newOperationId);
  const [kind, setKind] = useState<Kind>('expense');
  const [accountId, setAccountId] = useState('');
  const [toAccountId, setToAccountId] = useState('');
  const [amount, setAmount] = useState('');
  const [bookedOn, setBookedOn] = useState(todayLocal);
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState('');
  const [problem, setProblem] = useState<string>();

  if (accounts.isSuccess && active.length === 0) {
    return (
      <p className="text-sm text-muted">
        Para registrar movimientos, primero hay que crear una cuenta en{' '}
        <Link to="/cuentas" className="text-cyan underline" onClick={onDone}>
          Cuentas
        </Link>
        .
      </p>
    );
  }

  const selectedAccount = accountId || active[0]?.id || '';

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const parsed = parseAmountInput(amount);
    if (!parsed) return setProblem('El importe tiene que ser un número positivo con hasta 2 decimales.');
    if (!selectedAccount || (kind === 'transfer' && !toAccountId)) return setProblem('Falta elegir una cuenta.');
    setProblem(undefined);
    const common = { amount: parsed, bookedOn, ...(description.trim() ? { description: description.trim() } : {}) };
    try {
      if (kind === 'transfer') {
        await record.mutateAsync({ kind, opId, body: { ...common, fromAccountId: selectedAccount, toAccountId } });
      } else {
        let categoryId: string | undefined;
        const name = category.trim();
        if (name) {
          const existing = categories.data?.categories.find((c) => c.name.toLowerCase() === name.toLowerCase());
          categoryId = existing?.id ?? (await createCategory.mutateAsync({ opId: categoryOpId, name, direction: kind })).id;
        }
        await record.mutateAsync({ kind, opId, body: { ...common, accountId: selectedAccount, ...(categoryId ? { categoryId } : {}) } });
      }
      onDone();
    } catch {
      // The error is shown from the mutation state below.
    }
  };

  return (
    <form className="flex flex-col gap-4" onSubmit={(e) => void submit(e)} noValidate>
      <fieldset className="grid grid-cols-3 gap-2">
        <legend className="sr-only">Tipo de movimiento</legend>
        {(Object.keys(KIND_LABELS) as Kind[]).map((option) => (
          <label
            key={option}
            className={`flex min-h-11 cursor-pointer items-center justify-center rounded-md border text-sm ${kind === option ? 'border-green text-green' : 'border-line text-muted'}`}
          >
            <input type="radio" name="movement-kind" checked={kind === option} onChange={() => setKind(option)} className="sr-only" />
            {KIND_LABELS[option]}
          </label>
        ))}
      </fieldset>

      {kind === 'transfer' ? (
        <>
          <Select label="Desde" value={selectedAccount} onChange={setAccountId} options={active} />
          <Select label="Hacia" value={toAccountId} onChange={setToAccountId} options={active} />
        </>
      ) : (
        <Select label="Cuenta" value={selectedAccount} onChange={setAccountId} options={active} />
      )}
      <TextField label="Importe" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0,00" />
      <TextField label="Fecha" type="date" value={bookedOn} onChange={(e) => setBookedOn(e.target.value)} />
      <TextField label="Descripción" value={description} onChange={(e) => setDescription(e.target.value)} maxLength={280} />
      {kind !== 'transfer' && (
        <>
          <TextField label="Categoría (opcional)" list="category-options" value={category} onChange={(e) => setCategory(e.target.value)} />
          <datalist id="category-options">
            {categories.data?.categories.map((c) => (
              <option key={c.id} value={c.name} />
            ))}
          </datalist>
        </>
      )}
      <ErrorMessage message={problem ?? createCategory.error?.message ?? record.error?.message} />
      <div className="grid grid-cols-2 gap-2">
        <Button type="button" variant="secondary" onClick={onDone}>
          Cancelar
        </Button>
        <Button type="submit" disabled={record.isPending || createCategory.isPending}>
          Guardar
        </Button>
      </div>
    </form>
  );
}
