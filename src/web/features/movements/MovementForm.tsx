import { useState, type FormEvent } from 'react';
import { Link } from '@tanstack/react-router';
import { formatMoney } from '../../lib/format';
import { parseAmountInput, todayLocal } from '../../lib/input';
import { Button, ErrorMessage, TextField } from '../../ui/primitives';
import { useOperationId } from '../../ui/useOperationId';
import { useAccounts } from '../accounts/api';
import { useCategories, useCreateCategory, useRecordMovement } from './api';

type Kind = 'expense' | 'income' | 'transfer' | 'exchange';
const KIND_LABELS: Record<Kind, string> = { expense: 'Egreso', income: 'Ingreso', transfer: 'Transferencia', exchange: 'Cambio de moneda' };

/** Pesos per dollar implied by the two real amounts (display only). */
function impliedRate(fromCurrency: string | undefined, toCurrency: string | undefined, fromAmount: string | null, toAmount: string | null): string | null {
  if (!fromAmount || !toAmount || !fromCurrency || !toCurrency || fromCurrency === toCurrency) return null;
  const [pesos, dollars] = fromCurrency === 'ARS' ? [Number(fromAmount), Number(toAmount)] : [Number(toAmount), Number(fromAmount)];
  return dollars > 0 ? (pesos / dollars).toFixed(2) : null;
}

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

  // Kept across network retries (never duplicates), renewed after a rejection (useOperationId).
  const op = useOperationId();
  const categoryOp = useOperationId();
  const opId = op.id;
  const [kind, setKind] = useState<Kind>('expense');
  const [accountId, setAccountId] = useState('');
  const [toAccountId, setToAccountId] = useState('');
  const [amount, setAmount] = useState('');
  const [toAmount, setToAmount] = useState('');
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
  const currencyOf = (id: string) => active.find((a) => a.id === id)?.currency;
  const withCurrency = (label: string, id: string) => (currencyOf(id) ? `${label} (${currencyOf(id)})` : label);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const parsed = parseAmountInput(amount);
    if (!parsed) return setProblem('El importe tiene que ser un número positivo con hasta 2 decimales.');
    const twoAccounts = kind === 'transfer' || kind === 'exchange';
    if (!selectedAccount || (twoAccounts && !toAccountId)) return setProblem('Falta elegir una cuenta.');
    const parsedTo = kind === 'exchange' ? parseAmountInput(toAmount) : null;
    if (kind === 'exchange' && !parsedTo) return setProblem('El importe que entra tiene que ser un número positivo con hasta 2 decimales.');
    setProblem(undefined);
    const described = description.trim() ? { description: description.trim() } : {};
    const common = { amount: parsed, bookedOn, ...described };
    try {
      if (kind === 'exchange') {
        await record.mutateAsync({
          kind,
          opId,
          body: { fromAccountId: selectedAccount, toAccountId, fromAmount: parsed, toAmount: parsedTo as string, bookedOn, ...described },
        });
      } else if (kind === 'transfer') {
        await record.mutateAsync({ kind, opId, body: { ...common, fromAccountId: selectedAccount, toAccountId } });
      } else {
        let categoryId: string | undefined;
        const name = category.trim();
        if (name) {
          const existing = categories.data?.categories.find((c) => c.name.toLowerCase() === name.toLowerCase());
          if (!existing) {
            try {
              categoryId = (await createCategory.mutateAsync({ opId: categoryOp.id, name, direction: kind })).id;
            } catch (error) {
              categoryOp.afterError(error);
              throw error;
            }
          } else {
            categoryId = existing.id;
          }
        }
        await record.mutateAsync({ kind, opId, body: { ...common, accountId: selectedAccount, ...(categoryId ? { categoryId } : {}) } });
      }
      onDone();
    } catch (error) {
      // The error is shown from the mutation state below; a rejected movement needs a new key to be resubmitted.
      if (!createCategory.isError) op.afterError(error);
    }
  };

  return (
    <form className="flex flex-col gap-4" onSubmit={(e) => void submit(e)} noValidate>
      <fieldset className="grid grid-cols-2 gap-2 sm:grid-cols-4">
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

      {kind === 'transfer' || kind === 'exchange' ? (
        <>
          <Select label="Desde" value={selectedAccount} onChange={setAccountId} options={active} />
          <Select label="Hacia" value={toAccountId} onChange={setToAccountId} options={active} />
        </>
      ) : (
        <Select label="Cuenta" value={selectedAccount} onChange={setAccountId} options={active} />
      )}
      {kind === 'exchange' ? (
        <>
          <TextField label={withCurrency('Importe que sale', selectedAccount)} inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0,00" />
          <TextField label={withCurrency('Importe que entra', toAccountId)} inputMode="decimal" value={toAmount} onChange={(e) => setToAmount(e.target.value)} placeholder="0,00" />
          {(() => {
            const from = active.find((a) => a.id === selectedAccount);
            const to = active.find((a) => a.id === toAccountId);
            const rate = impliedRate(from?.currency, to?.currency, parseAmountInput(amount), parseAmountInput(toAmount));
            return rate ? <p className="text-sm text-muted">Cotización resultante: {formatMoney(rate, 'ARS')} por dólar</p> : null;
          })()}
        </>
      ) : (
        <TextField label={withCurrency('Importe', selectedAccount)} inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0,00" />
      )}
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
