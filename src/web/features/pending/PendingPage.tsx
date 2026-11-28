import { useState, type FormEvent, type ReactNode } from 'react';
import type { CurrencyCode } from '../../../core';
import type { PendingDto } from '../../../shared/schemas/pending';
import { formatDate, formatMoney } from '../../lib/format';
import { parseAmountInput, todayLocal } from '../../lib/input';
import { Dialog } from '../../ui/Dialog';
import { Button, ErrorMessage, Panel, TextField } from '../../ui/primitives';
import { useOperationId } from '../../ui/useOperationId';
import { useAccounts } from '../accounts/api';
import { usePatrimony, usePending, usePendingAction } from './api';

type Mode = 'loan' | 'interest' | null;

// Composition colors are reserved for pending money (spec §8, ADR 0016).
const KIND = {
  interest: { label: 'Interés pendiente', className: 'text-violet' },
  loan_return: { label: 'Devolución de préstamo', className: 'text-violet-light' },
} as const;

function AccountSelect({ label, value, onChange }: { label: string; value: string; onChange: (id: string) => void }) {
  const accounts = useAccounts();
  const active = (accounts.data?.accounts ?? []).filter((a) => !a.archived);
  return (
    <label className="flex flex-col gap-1.5 text-sm text-muted">
      {label}
      <select className="min-h-11 rounded-md border border-line bg-bg px-3 text-fg" value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">Elegir…</option>
        {active.map((a) => (
          <option key={a.id} value={a.id}>
            {a.name}
          </option>
        ))}
      </select>
    </label>
  );
}

/** One form for both registrations: loans also need the source account. */
function RegisterForm({ mode, onDone }: { mode: 'loan' | 'interest'; onDone: () => void }) {
  const action = usePendingAction();
  const op = useOperationId();
  const opId = op.id;
  const [accountId, setAccountId] = useState('');
  const [amount, setAmount] = useState('');
  const [concept, setConcept] = useState('');
  const [origin, setOrigin] = useState('');
  const [bookedOn, setBookedOn] = useState(todayLocal);
  const [expectedOn, setExpectedOn] = useState('');
  const [problem, setProblem] = useState<string>();

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const parsed = parseAmountInput(amount);
    if (!parsed) return setProblem('El importe tiene que ser un número positivo con hasta 2 decimales.');
    if (!concept.trim()) return setProblem('Falta el concepto.');
    if (mode === 'loan' && !accountId) return setProblem('Falta elegir una cuenta.');
    setProblem(undefined);
    const body = {
      amount: parsed,
      concept: concept.trim(),
      bookedOn,
      ...(expectedOn ? { expectedOn } : {}),
      ...(origin.trim() ? { origin: origin.trim() } : {}),
      ...(mode === 'loan' ? { fromAccountId: accountId } : {}),
    };
    action.mutate({ path: mode === 'loan' ? '/loans' : '/interest', body, opId }, { onSuccess: onDone, onError: op.afterError });
  };

  return (
    <form className="flex flex-col gap-4" onSubmit={submit} noValidate>
      {mode === 'loan' && <AccountSelect label="Desde la cuenta" value={accountId} onChange={setAccountId} />}
      <TextField label="Importe" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0,00" />
      <TextField
        label="Concepto"
        value={concept}
        onChange={(e) => setConcept(e.target.value)}
        maxLength={120}
        hint={mode === 'loan' ? 'Por ejemplo, a quién se le prestó.' : 'Por ejemplo, de qué inversión vienen los intereses.'}
      />
      <TextField label="Origen (opcional)" value={origin} onChange={(e) => setOrigin(e.target.value)} maxLength={120} />
      <TextField label="Fecha" type="date" value={bookedOn} onChange={(e) => setBookedOn(e.target.value)} />
      <TextField
        label={mode === 'loan' ? 'Fecha esperada de devolución (opcional)' : 'Fecha esperada de cobro (opcional)'}
        type="date"
        value={expectedOn}
        onChange={(e) => setExpectedOn(e.target.value)}
      />
      <ErrorMessage message={problem ?? action.error?.message} />
      <div className="grid grid-cols-2 gap-2">
        <Button type="button" variant="secondary" onClick={onDone}>
          Cancelar
        </Button>
        <Button type="submit" disabled={action.isPending}>
          Guardar
        </Button>
      </div>
    </form>
  );
}

export function CreditForm({ item, onDone }: { item: PendingDto; onDone: () => void }) {
  const action = usePendingAction();
  const op = useOperationId();
  const opId = op.id;
  const [accountId, setAccountId] = useState('');
  const [creditedOn, setCreditedOn] = useState(todayLocal);
  const [problem, setProblem] = useState<string>();
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!accountId) return setProblem('Falta elegir una cuenta.');
    action.mutate({ path: `/${item.id}/credit`, body: { toAccountId: accountId, creditedOn }, opId }, { onSuccess: onDone, onError: op.afterError });
  };
  return (
    <form className="flex flex-col gap-4" onSubmit={submit} noValidate>
      <p className="text-sm">
        «{item.concept}» por {formatMoney(item.amount, item.currency as CurrencyCode)} pasa de pendiente a disponible. El patrimonio total no
        cambia.
      </p>
      <AccountSelect label="Cuenta de destino" value={accountId} onChange={setAccountId} />
      <TextField label="Fecha de acreditación" type="date" value={creditedOn} onChange={(e) => setCreditedOn(e.target.value)} />
      <ErrorMessage message={problem ?? action.error?.message} />
      <div className="grid grid-cols-2 gap-2">
        <Button type="button" variant="secondary" onClick={onDone}>
          Cancelar
        </Button>
        <Button type="submit" disabled={action.isPending}>
          Confirmar acreditación
        </Button>
      </div>
    </form>
  );
}

function VoidConfirm({ item, onDone }: { item: PendingDto; onDone: () => void }) {
  const action = usePendingAction();
  const op = useOperationId();
  const opId = op.id;
  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm">
        Anular «{item.concept}» deshace su registro (por ejemplo, devuelve el dinero prestado a su cuenta). Queda en el historial como anulado.
      </p>
      <ErrorMessage message={action.error?.message} />
      <div className="grid grid-cols-2 gap-2">
        <Button variant="secondary" onClick={onDone}>
          Cancelar
        </Button>
        <Button
          variant="danger"
          disabled={action.isPending}
          onClick={() => action.mutate({ path: `/${item.id}/void`, body: { bookedOn: todayLocal() }, opId }, { onSuccess: onDone, onError: op.afterError })}
        >
          Confirmar anulación
        </Button>
      </div>
    </div>
  );
}

function statusText(item: PendingDto): ReactNode {
  if (item.status === 'credited') return `Acreditado el ${formatDate(item.creditedOn as string)}`;
  if (item.status === 'cancelled') return 'Anulado';
  return item.expectedOn ? `Se espera el ${formatDate(item.expectedOn)}` : 'Sin fecha esperada';
}

function Total({ testId, label, value, className }: { testId: string; label: string; value: string | undefined; className: string }) {
  return (
    <Panel>
      <p className="text-xs tracking-wide text-muted uppercase">{label}</p>
      <p data-testid={testId} className={`tabular mt-1 font-mono text-2xl ${className}`}>
        {value !== undefined ? formatMoney(value, 'ARS') : '—'}
      </p>
    </Panel>
  );
}

export function PendingPage() {
  const [view, setView] = useState<'pending' | 'all'>('pending');
  const [mode, setMode] = useState<Mode>(null);
  const [toCredit, setToCredit] = useState<PendingDto | null>(null);
  const [toVoid, setToVoid] = useState<PendingDto | null>(null);
  const patrimony = usePatrimony();
  const list = usePending(view);
  const items = (list.data?.pending ?? []).filter((p) => view === 'pending' || p.status !== 'pending');

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-lg font-semibold">Pendientes</h1>
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" onClick={() => setMode('interest')}>
            Registrar interés pendiente
          </Button>
          <Button onClick={() => setMode('loan')}>Registrar préstamo</Button>
        </div>
      </div>
      <p className="text-sm text-muted">Dinero que ya es parte del patrimonio pero todavía no está disponible.</p>

      <div className="grid gap-4 md:grid-cols-2">
        <Total testId="pending-interest-total" label="Intereses pendientes" value={patrimony.data?.pendingInterest} className="text-violet" />
        <Total testId="pending-loans-total" label="Devoluciones de préstamos" value={patrimony.data?.pendingLoans} className="text-violet-light" />
      </div>

      <Panel>
        <fieldset className="mb-3 flex gap-2">
          <legend className="sr-only">Vista</legend>
          {(['pending', 'all'] as const).map((option) => (
            <label
              key={option}
              className={`flex min-h-10 cursor-pointer items-center rounded-md border px-4 text-sm ${view === option ? 'border-green text-green' : 'border-line text-muted'}`}
            >
              <input type="radio" name="pending-view" checked={view === option} onChange={() => setView(option)} className="sr-only" />
              {option === 'pending' ? 'Abiertos' : 'Historial'}
            </label>
          ))}
        </fieldset>
        <ErrorMessage message={list.error?.message ?? patrimony.error?.message} />
        {list.isSuccess && items.length === 0 && (
          <p className="text-sm text-muted">{view === 'pending' ? 'No hay dinero pendiente.' : 'Todavía no hay pendientes acreditados ni anulados.'}</p>
        )}
        <ul className="flex flex-col divide-y divide-line">
          {items.map((item) => (
            <li key={item.id} data-testid="pending-item" className="flex flex-wrap items-center justify-between gap-3 py-3">
              <div className="min-w-0">
                <p className="truncate">{item.concept}</p>
                <p className="text-xs text-muted">
                  <span className={KIND[item.kind].className}>{KIND[item.kind].label}</span>
                  {' · '}
                  {statusText(item)}
                  {item.origin && ` · ${item.origin}`}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <span className={`tabular font-mono ${KIND[item.kind].className}`}>{formatMoney(item.amount, item.currency as CurrencyCode)}</span>
                {item.status === 'pending' && (
                  <>
                    <Button className="min-h-9 px-3 text-xs" onClick={() => setToCredit(item)}>
                      Acreditar
                    </Button>
                    <Button variant="secondary" className="min-h-9 px-3 text-xs" onClick={() => setToVoid(item)}>
                      Anular
                    </Button>
                  </>
                )}
              </div>
            </li>
          ))}
        </ul>
      </Panel>

      <Dialog open={mode !== null} title={mode === 'loan' ? 'Registrar préstamo' : 'Registrar interés pendiente'} onClose={() => setMode(null)}>
        {mode && <RegisterForm key={mode} mode={mode} onDone={() => setMode(null)} />}
      </Dialog>
      <Dialog open={toCredit !== null} title="Acreditar" onClose={() => setToCredit(null)}>
        {toCredit && <CreditForm item={toCredit} onDone={() => setToCredit(null)} />}
      </Dialog>
      <Dialog open={toVoid !== null} title="Anular pendiente" onClose={() => setToVoid(null)}>
        {toVoid && <VoidConfirm item={toVoid} onDone={() => setToVoid(null)} />}
      </Dialog>
    </div>
  );
}
