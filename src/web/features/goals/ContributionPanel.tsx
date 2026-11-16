import { useState, type FormEvent } from 'react';
import type { CurrencyCode } from '../../../core';
import type { GoalDto } from '../../../shared/schemas/goals';
import { formatDate, formatMoney } from '../../lib/format';
import { newOperationId, parseAmountInput, todayLocal } from '../../lib/input';
import { Button, ErrorMessage, TextField } from '../../ui/primitives';
import { useOperationId } from '../../ui/useOperationId';
import { useContribute, useContributions, useReverseContribution } from './api';

/** Contributions are allocations, not money movements; corrections are reversals (§5). */
export function ContributionPanel({ goal, onDone }: { goal: GoalDto; onDone: () => void }) {
  const period = goal.period as NonNullable<GoalDto['period']>;
  const contributions = useContributions(period.id);
  const contribute = useContribute();
  const reverse = useReverseContribution();
  const op = useOperationId();
  const opId = op.id;
  const [amount, setAmount] = useState('');
  const [contributedOn, setContributedOn] = useState(todayLocal);
  const [note, setNote] = useState('');
  const [problem, setProblem] = useState<string>();

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const parsed = parseAmountInput(amount);
    if (!parsed || !/[1-9]/.test(parsed)) return setProblem('El monto tiene que ser un número positivo con hasta 2 decimales.');
    setProblem(undefined);
    contribute.mutate(
      { periodId: period.id, opId, amount: parsed, contributedOn, ...(note.trim() ? { note: note.trim() } : {}) },
      {
        onSuccess: () => {
          op.renew();
          setAmount('');
          setNote('');
        },
        onError: op.afterError,
      },
    );
  };

  return (
    <div className="flex flex-col gap-4">
      <form className="flex flex-col gap-3" onSubmit={submit} noValidate>
        <TextField label={`Monto (${goal.currency})`} inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0,00" />
        <TextField label="Fecha" type="date" value={contributedOn} onChange={(e) => setContributedOn(e.target.value)} />
        <TextField label="Nota (opcional)" value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} />
        <ErrorMessage message={problem ?? contribute.error?.message ?? reverse.error?.message} />
        <Button type="submit" disabled={contribute.isPending}>
          Guardar aporte
        </Button>
      </form>
      <ul className="flex flex-col divide-y divide-line text-sm">
        {contributions.data?.contributions.map((c) => (
          <li key={c.id} className="flex items-center justify-between gap-3 py-2">
            <span className="text-muted">
              {formatDate(c.contributedOn)}
              {c.note && ` · ${c.note}`}
              {c.source === 'reversal' && ' · Reversión'}
            </span>
            <span className="flex items-center gap-2">
              <span className={`tabular font-mono ${c.amount.startsWith('-') ? 'text-red' : ''}`}>{formatMoney(c.amount, goal.currency as CurrencyCode)}</span>
              {c.reversible && (
                <Button variant="secondary" className="min-h-8 px-2 text-xs" disabled={reverse.isPending} onClick={() => reverse.mutate({ id: c.id, opId: newOperationId() })}>
                  Revertir
                </Button>
              )}
            </span>
          </li>
        ))}
      </ul>
      <Button variant="secondary" onClick={onDone}>
        Cerrar
      </Button>
    </div>
  );
}
