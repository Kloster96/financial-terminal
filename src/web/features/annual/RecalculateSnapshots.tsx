import { CalendarClock } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Dialog } from '../../ui/Dialog';
import { Button, ErrorMessage } from '../../ui/primitives';
import { useOperationId } from '../../ui/useOperationId';
import { useAnnualPeriods, useRecalculateSnapshots } from './api';

const monthLabel = new Intl.DateTimeFormat('es-AR', { month: 'long', year: 'numeric', timeZone: 'UTC' });
export const formatMonth = (month: string) => monthLabel.format(new Date(`${month}T00:00:00Z`));

/** Rebuilds the closed months from the ledger, from a chosen month on, after an explicit confirmation. */
function RecalculateForm({ months, initial, onDone }: { months: string[]; initial: string; onDone: () => void }) {
  const recalculate = useRecalculateSnapshots();
  const op = useOperationId();
  const opId = op.id;
  const [fromMonth, setFromMonth] = useState(initial);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    recalculate.mutate({ opId, fromMonth }, { onError: op.afterError });
  };

  if (recalculate.data) {
    return (
      <div className="flex flex-col gap-4">
        <p role="status" className="text-sm text-green">
          {recalculate.data.changed === 0
            ? 'Las fotos ya coincidían con los movimientos: no hubo cambios.'
            : `Se recalcularon ${recalculate.data.changed} ${recalculate.data.changed === 1 ? 'mes' : 'meses'}.`}
        </p>
        <Button variant="secondary" onClick={onDone}>
          Cerrar
        </Button>
      </div>
    );
  }

  return (
    <form className="flex flex-col gap-4" onSubmit={submit}>
      <div className="flex flex-col gap-1.5">
        <label htmlFor="recalculate-from" className="text-sm text-muted">
          Desde el mes
        </label>
        <select
          id="recalculate-from"
          className="min-h-11 rounded-md border border-line bg-bg px-3 text-fg"
          value={fromMonth}
          onChange={(e) => setFromMonth(e.target.value)}
        >
          {months.map((month) => (
            <option key={month} value={month}>
              {formatMonth(month)}
            </option>
          ))}
        </select>
      </div>
      <p className="text-sm text-muted">
        Se rehacen las fotos de fin de mes desde {formatMonth(fromMonth)} con todos los movimientos cargados hasta hoy. Cada mes conserva la cotización del dólar
        con la que se valuó. El cambio queda registrado.
      </p>
      <ErrorMessage message={recalculate.error?.message} />
      <div className="grid grid-cols-2 gap-2">
        <Button type="button" variant="secondary" onClick={onDone}>
          Cancelar
        </Button>
        <Button type="submit" disabled={recalculate.isPending}>
          Recalcular
        </Button>
      </div>
    </form>
  );
}

/** Closed months that have a snapshot, oldest first. */
function useClosedMonths(): string[] {
  const annual = useAnnualPeriods();
  return [...new Set(annual.data?.periods.flatMap((p) => p.snapshots.map((s) => s.month)) ?? [])].sort();
}

export function RecalculateButton({
  initial,
  variant = 'secondary',
  onOpenChange,
}: {
  initial?: string | null | undefined;
  variant?: 'primary' | 'secondary';
  onOpenChange?: (open: boolean) => void;
}) {
  const months = useClosedMonths();
  const [open, setOpen] = useState(false);
  const toggle = (next: boolean) => {
    setOpen(next);
    onOpenChange?.(next);
  };
  if (months.length === 0) return null;
  return (
    <>
      <Button variant={variant} onClick={() => toggle(true)}>
        Recalcular meses cerrados
      </Button>
      <Dialog open={open} title="Recalcular meses cerrados" onClose={() => toggle(false)}>
        {open && <RecalculateForm months={months} initial={initial ?? (months[0] as string)} onDone={() => toggle(false)} />}
      </Dialog>
    </>
  );
}

/** Shown on every screen while a backdated movement left closed months out of date. */
export function StaleSnapshotsNotice() {
  const annual = useAnnualPeriods();
  const staleFrom = annual.data?.staleFrom;
  // Recalculating clears staleFrom; the notice stays mounted until its dialog closes so the result can be read.
  const [dialogOpen, setDialogOpen] = useState(false);
  const [shownFrom, setShownFrom] = useState<string | null>(null);
  if (staleFrom && staleFrom !== shownFrom) setShownFrom(staleFrom);
  const month = staleFrom ?? (dialogOpen ? shownFrom : null);
  if (!month) return null;
  return (
    <section aria-label="Aviso de meses cerrados" className="flex flex-col gap-3 rounded-lg border border-line bg-panel-raised p-4 md:flex-row md:items-center md:justify-between">
      <p className="flex items-start gap-2 text-sm">
        <CalendarClock aria-hidden className="mt-0.5 size-4 shrink-0 text-muted" />
        <span>
          Hay movimientos con fecha de meses ya cerrados. Las fotos mensuales desde <strong>{formatMonth(month)}</strong> no los incluyen.
        </span>
      </p>
      <RecalculateButton initial={month} variant="primary" onOpenChange={setDialogOpen} />
    </section>
  );
}
