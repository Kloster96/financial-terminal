import { ArrowDown, ArrowUp, ArrowUpDown } from 'lucide-react';
import type { CurrencyCode } from '../../../core';
import type { MovementDto } from '../../../shared/schemas/movements';
import { formatMoney } from '../../lib/format';
import { Button } from '../../ui/primitives';

export const TYPE_LABELS: Record<string, string> = {
  opening_balance: 'Saldo inicial',
  income: 'Ingreso',
  expense: 'Egreso',
  transfer: 'Transferencia',
  fx_exchange: 'Cambio de moneda',
  loan_out: 'Préstamo otorgado',
  pending_recognition: 'Interés pendiente',
  pending_credit: 'Acreditación',
  reversal: 'Reversión',
};

export type SortKey = 'date' | 'description' | 'category' | 'account' | 'amount';
export interface Sort {
  key: SortKey;
  dir: 'asc' | 'desc';
}

interface ViewProps {
  movements: MovementDto[];
  onReverse: (movement: MovementDto) => void;
}

const shownAmount = (m: MovementDto) => (m.patrimonyEffect.startsWith('-') ? `-${m.amount}` : m.amount);
const amountClass = (m: MovementDto) =>
  m.patrimonyEffect.startsWith('-') ? 'text-red' : /[1-9]/.test(m.patrimonyEffect) ? 'text-green' : 'text-fg';
const title = (m: MovementDto) => m.description || TYPE_LABELS[m.type] || m.type;
const route = (m: MovementDto) => {
  const accounts = [m.from, m.to].filter(Boolean).join(' → ');
  // A currency exchange also shows what came in, in its own currency.
  return m.counterAmount && m.counterCurrency ? `${accounts} (${formatMoney(m.counterAmount, m.counterCurrency as CurrencyCode)})` : accounts;
};
const meta = (m: MovementDto) =>
  [TYPE_LABELS[m.type] ?? m.type, m.reversedById ? 'Revertido' : null].filter(Boolean).join(' · ');

function ReverseButton({ movement, onReverse }: { movement: MovementDto; onReverse: ViewProps['onReverse'] }) {
  if (!movement.reversible) return null;
  return (
    <Button variant="secondary" className="min-h-9 px-3 text-xs" onClick={() => onReverse(movement)}>
      Revertir
    </Button>
  );
}

const COLUMNS: { key: SortKey; label: string; className?: string }[] = [
  { key: 'date', label: 'Fecha', className: 'w-28' },
  { key: 'description', label: 'Descripción' },
  { key: 'category', label: 'Categoría' },
  { key: 'account', label: 'Cuenta' },
  { key: 'amount', label: 'Importe', className: 'text-right' },
];

const dateFormat = new Intl.DateTimeFormat('es-AR', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'UTC' });
const shortDate = (date: string) => dateFormat.format(new Date(`${date}T00:00:00Z`));

/** PC: the table the spec asks for, sortable on the server (§9). */
export function MovementsTable({ movements, onReverse, sort, onSort }: ViewProps & { sort: Sort; onSort: (sort: Sort) => void }) {
  const toggle = (key: SortKey) =>
    onSort(sort.key === key ? { key, dir: sort.dir === 'desc' ? 'asc' : 'desc' } : { key, dir: key === 'description' || key === 'category' || key === 'account' ? 'asc' : 'desc' });
  return (
    <div className="overflow-x-auto">
      <table aria-label="Movimientos" className="w-full text-sm">
        <thead>
          <tr className="border-b border-line text-left text-xs text-muted">
            {COLUMNS.map((column) => {
              const active = sort.key === column.key;
              const Icon = !active ? ArrowUpDown : sort.dir === 'asc' ? ArrowUp : ArrowDown;
              return (
                <th
                  key={column.key}
                  scope="col"
                  aria-sort={active ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none'}
                  className={`py-2 pr-3 font-medium ${column.className ?? ''}`}
                >
                  <button type="button" onClick={() => toggle(column.key)} className="inline-flex min-h-9 items-center gap-1 hover:text-fg">
                    {column.label}
                    <Icon aria-hidden className={`size-3.5 ${active ? 'text-cyan' : ''}`} />
                  </button>
                </th>
              );
            })}
            <th scope="col" className="py-2">
              <span className="sr-only">Acciones</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {movements.map((m) => (
            <tr key={m.id} data-testid="movement" className="border-b border-line/60 align-middle">
              <td className="py-2.5 pr-3 text-muted tabular">{shortDate(m.bookedOn)}</td>
              <td className="py-2.5 pr-3">
                <p className="max-w-[22rem] truncate">{title(m)}</p>
                <p className="text-xs text-muted">{meta(m)}</p>
              </td>
              <td className="py-2.5 pr-3 text-muted">{m.category ?? '—'}</td>
              <td className="py-2.5 pr-3 text-muted">{route(m)}</td>
              <td className={`tabular py-2.5 pr-3 text-right font-mono ${amountClass(m)}`}>{formatMoney(shownAmount(m), m.currency as CurrencyCode)}</td>
              <td className="py-2.5 text-right">
                <ReverseButton movement={m} onReverse={onReverse} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const dayFormat = new Intl.DateTimeFormat('es-AR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
const dayTitle = (date: string) => {
  const text = dayFormat.format(new Date(`${date}T00:00:00Z`));
  return text.charAt(0).toUpperCase() + text.slice(1);
};

/** Phone: cards grouped by date, newest first (§9). */
export function MovementsByDate({ movements, onReverse }: ViewProps) {
  const groups = new Map<string, MovementDto[]>();
  for (const m of movements) groups.set(m.bookedOn, [...(groups.get(m.bookedOn) ?? []), m]);
  return (
    <div className="flex flex-col gap-5">
      {[...groups].map(([date, items]) => (
        <section key={date} aria-label={dayTitle(date)}>
          <h3 className="mb-1 text-xs font-semibold text-muted">{dayTitle(date)}</h3>
          <ul className="flex flex-col divide-y divide-line">
            {items.map((m) => (
              <li key={m.id} data-testid="movement" className="flex flex-col gap-2 py-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="truncate">{title(m)}</p>
                    <p className="text-xs text-muted">{[meta(m), m.category].filter(Boolean).join(' · ')}</p>
                    {route(m) && <p className="text-xs text-muted">{route(m)}</p>}
                  </div>
                  <span className={`tabular shrink-0 font-mono ${amountClass(m)}`}>{formatMoney(shownAmount(m), m.currency as CurrencyCode)}</span>
                </div>
                {m.reversible && (
                  <div className="flex justify-end">
                    <ReverseButton movement={m} onReverse={onReverse} />
                  </div>
                )}
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
