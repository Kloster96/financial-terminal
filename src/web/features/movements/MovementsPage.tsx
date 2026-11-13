import { useState } from 'react';
import type { CurrencyCode } from '../../../core';
import type { MovementDto } from '../../../shared/schemas/movements';
import { formatDate, formatMoney } from '../../lib/format';
import { newOperationId, todayLocal } from '../../lib/input';
import { Dialog } from '../../ui/Dialog';
import { Button, ErrorMessage, Panel } from '../../ui/primitives';
import { useAccounts } from '../accounts/api';
import { useMovements, useReverseMovement, type MovementFilters } from './api';
import { MovementForm } from './MovementForm';

const TYPE_LABELS: Record<string, string> = {
  opening_balance: 'Saldo inicial',
  income: 'Ingreso',
  expense: 'Egreso',
  transfer: 'Transferencia',
  reversal: 'Reversión',
};

function effectClass(effect: string): string {
  if (effect.startsWith('-')) return 'text-red';
  return /[1-9]/.test(effect) ? 'text-green' : 'text-fg';
}

function MovementRow({ movement, onReverse }: { movement: MovementDto; onReverse: (m: MovementDto) => void }) {
  const route = [movement.from, movement.to].filter(Boolean).join(' → ');
  const shown = movement.patrimonyEffect.startsWith('-') ? `-${movement.amount}` : movement.amount;
  return (
    <li data-testid="movement" className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1 py-3 md:grid-cols-[7rem_1fr_12rem_10rem_auto] md:items-center">
      <span className="text-xs text-muted md:text-sm">{formatDate(movement.bookedOn)}</span>
      <span className={`tabular row-span-2 self-center text-right font-mono md:order-4 md:row-span-1 ${effectClass(movement.patrimonyEffect)}`}>
        {formatMoney(shown, movement.currency as CurrencyCode)}
      </span>
      <div className="min-w-0 md:order-2">
        <p className="truncate">{movement.description || TYPE_LABELS[movement.type]}</p>
        <p className="text-xs text-muted">
          {TYPE_LABELS[movement.type] ?? movement.type}
          {movement.category && ` · ${movement.category}`}
          {movement.reversedById && ' · Revertido'}
        </p>
      </div>
      <span className="truncate text-xs text-muted md:order-3 md:text-sm">{route}</span>
      <div className="col-span-2 flex justify-end md:order-5 md:col-span-1">
        {movement.reversible && (
          <Button variant="secondary" className="min-h-9 px-3 text-xs" onClick={() => onReverse(movement)}>
            Revertir
          </Button>
        )}
      </div>
    </li>
  );
}

function ReverseDialog({ movement, onClose }: { movement: MovementDto | null; onClose: () => void }) {
  const reverse = useReverseMovement();
  const [opId, setOpId] = useState(newOperationId);
  return (
    <Dialog open={movement !== null} title="Revertir movimiento" onClose={onClose}>
      {movement && (
        <>
          <p className="text-sm">
            Se va a registrar el movimiento opuesto a «{movement.description || TYPE_LABELS[movement.type]}» por{' '}
            {formatMoney(movement.amount, movement.currency as CurrencyCode)}. El original queda en el historial.
          </p>
          <ErrorMessage message={reverse.error?.message} />
          <div className="grid grid-cols-2 gap-2">
            <Button variant="secondary" onClick={onClose}>
              Cancelar
            </Button>
            <Button
              variant="danger"
              disabled={reverse.isPending}
              onClick={() =>
                reverse.mutate(
                  { id: movement.id, opId, body: { bookedOn: todayLocal() } },
                  {
                    onSuccess: () => {
                      setOpId(newOperationId());
                      onClose();
                    },
                  },
                )
              }
            >
              Confirmar reversión
            </Button>
          </div>
        </>
      )}
    </Dialog>
  );
}

function Filters({ value, onChange }: { value: MovementFilters; onChange: (f: MovementFilters) => void }) {
  const accounts = useAccounts();
  const field = 'min-h-11 rounded-md border border-line bg-bg px-3 text-sm text-fg';
  const set = (key: keyof MovementFilters, v: string) => onChange({ ...value, [key]: v || undefined });
  return (
    <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
      <label className="col-span-2 flex flex-col gap-1 text-xs text-muted md:col-span-1">
        Buscar
        <input className={field} type="search" value={value.q ?? ''} onChange={(e) => set('q', e.target.value)} placeholder="Descripción" />
      </label>
      <label className="flex flex-col gap-1 text-xs text-muted">
        Cuenta
        <select className={field} value={value.accountId ?? ''} onChange={(e) => set('accountId', e.target.value)}>
          <option value="">Todas</option>
          {accounts.data?.accounts.map((a) => (
            <option key={a.id} value={a.id}>
              {a.name}
            </option>
          ))}
        </select>
      </label>
      <label className="flex flex-col gap-1 text-xs text-muted">
        Tipo
        <select className={field} value={value.type ?? ''} onChange={(e) => set('type', e.target.value)}>
          <option value="">Todos</option>
          {Object.entries(TYPE_LABELS).map(([type, label]) => (
            <option key={type} value={type}>
              {label}
            </option>
          ))}
        </select>
      </label>
      <label className="flex flex-col gap-1 text-xs text-muted">
        Desde
        <input className={field} type="date" value={value.from ?? ''} onChange={(e) => set('from', e.target.value)} />
      </label>
      <label className="flex flex-col gap-1 text-xs text-muted">
        Hasta
        <input className={field} type="date" value={value.to ?? ''} onChange={(e) => set('to', e.target.value)} />
      </label>
    </div>
  );
}

export function MovementsPage() {
  const [filters, setFilters] = useState<MovementFilters>({});
  const [formOpen, setFormOpen] = useState(false);
  const [toReverse, setToReverse] = useState<MovementDto | null>(null);
  const movements = useMovements(filters);
  const rows = movements.data?.pages.flatMap((page) => page.movements) ?? [];

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-lg font-semibold">Movimientos</h1>
        <Button onClick={() => setFormOpen(true)}>Registrar movimiento</Button>
      </div>
      <Panel>
        <Filters value={filters} onChange={setFilters} />
      </Panel>
      <Panel>
        <ErrorMessage message={movements.error?.message} />
        {movements.isSuccess && rows.length === 0 && <p className="text-sm text-muted">No hay movimientos para mostrar.</p>}
        <ul className="flex flex-col divide-y divide-line">
          {rows.map((movement) => (
            <MovementRow key={movement.id} movement={movement} onReverse={setToReverse} />
          ))}
        </ul>
        {movements.hasNextPage && (
          <Button variant="secondary" className="mt-3 w-full" disabled={movements.isFetchingNextPage} onClick={() => void movements.fetchNextPage()}>
            Cargar más
          </Button>
        )}
      </Panel>

      <Dialog open={formOpen} title="Registrar movimiento" onClose={() => setFormOpen(false)}>
        <MovementForm onDone={() => setFormOpen(false)} />
      </Dialog>
      <ReverseDialog movement={toReverse} onClose={() => setToReverse(null)} />
    </div>
  );
}
