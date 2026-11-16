import { useState, type FormEvent } from 'react';
import type { CurrencyCode } from '../../../core';
import type { AnnualPeriodDto } from '../../../shared/schemas/annual';
import { formatMoney, formatPercent, toAmountInput } from '../../lib/format';
import { parseAmountInput, todayLocal } from '../../lib/input';
import { Dialog } from '../../ui/Dialog';
import { Button, ErrorMessage, TextField } from '../../ui/primitives';
import { useOperationId } from '../../ui/useOperationId';
import { STATUS_COLORS } from '../../ui/tokens/colors';
import { ProgressBar } from '../goals/GoalCard';
import { annualPoints, AnnualChart } from './AnnualChart';
import { useAnnualPeriods, useCloseAnnualPeriod, useCreateAnnualPeriod, useUpdateAnnualPeriod } from './api';
import { RecalculateButton } from './RecalculateSnapshots';

const PERCENT = /^-?\d{1,6}(?:[.,]\d{1,4})?$/;

/** Creates a period (with `year`) or edits an open one (with `period`). */
function AnnualForm({ year, suggested, period, onDone }: { year: number; suggested?: string; period?: AnnualPeriodDto; onDone: () => void }) {
  const create = useCreateAnnualPeriod();
  const update = useUpdateAnnualPeriod();
  const op = useOperationId();
  const opId = op.id;
  const [capital, setCapital] = useState(() => toAmountInput(period?.initialCapital ?? suggested ?? '0'));
  const [percent, setPercent] = useState(period?.targetGrowthPercent.replace('.', ',') ?? '50');
  const [problem, setProblem] = useState<string>();

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const amount = parseAmountInput(capital);
    if (!amount || !/[1-9]/.test(amount)) return setProblem('El capital inicial tiene que ser un número positivo con hasta 2 decimales.');
    if (!PERCENT.test(percent.trim())) return setProblem('El objetivo tiene que ser un porcentaje, por ejemplo 50.');
    setProblem(undefined);
    const targetGrowthPercent = percent.trim().replace(',', '.');
    if (period) update.mutate({ year: period.year, initialCapital: amount, targetGrowthPercent }, { onSuccess: onDone, onError: op.afterError });
    else create.mutate({ opId, year, initialCapital: amount, targetGrowthPercent }, { onSuccess: onDone, onError: op.afterError });
  };

  return (
    <form className="flex flex-col gap-4" onSubmit={submit} noValidate>
      <TextField
        label="Capital inicial del año"
        inputMode="decimal"
        value={capital}
        onChange={(e) => setCapital(e.target.value)}
        {...(period ? {} : { hint: 'Sugerido: el cierre del año anterior o, si no hay, el patrimonio de hoy.' })}
      />
      <TextField label="Objetivo de crecimiento (%)" inputMode="decimal" value={percent} onChange={(e) => setPercent(e.target.value)} />
      <ErrorMessage message={problem ?? create.error?.message ?? update.error?.message} />
      <div className="grid grid-cols-2 gap-2">
        <Button type="button" variant="secondary" onClick={onDone}>
          Cancelar
        </Button>
        <Button type="submit" disabled={create.isPending || update.isPending}>
          Guardar
        </Button>
      </div>
    </form>
  );
}

function Figure({ label, value, tone }: { label: string; value: string; tone?: 'up' | 'down' | undefined }) {
  return (
    <div className="flex flex-col">
      <dt className="text-xs text-muted">{label}</dt>
      <dd className={`tabular font-mono text-sm ${tone === 'up' ? 'text-green' : tone === 'down' ? 'text-red' : ''}`}>{value}</dd>
    </div>
  );
}

const toneOf = (amount: string) => (amount.startsWith('-') ? 'down' : amount === '0.00' ? undefined : 'up');
const signed = (text: string, amount: string) => (amount.startsWith('-') || amount === '0.00' ? text : `+${text}`);

function PeriodCard({ period, today }: { period: AnnualPeriodDto; today: string }) {
  const close = useCloseAnnualPeriod();
  const [editing, setEditing] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [table, setTable] = useState(false);
  const currency = period.currency as CurrencyCode;
  const open = period.status === 'open';

  return (
    <article data-testid="annual-period" className="flex flex-col gap-4 rounded-lg border border-line bg-panel p-4">
      <header className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="font-semibold">Período {period.year}</h3>
        <span className="text-xs text-muted">{open ? 'En curso' : 'Cerrado'}</span>
      </header>
      <dl className="grid grid-cols-2 gap-3 md:grid-cols-3">
        <Figure label="Capital inicial" value={formatMoney(period.initialCapital, currency)} />
        <Figure label={open ? 'Patrimonio actual' : 'Patrimonio al cierre'} value={formatMoney(period.current, currency)} />
        <Figure label="Crecimiento nominal" value={signed(formatMoney(period.growthAmount, currency), period.growthAmount)} tone={toneOf(period.growthAmount)} />
        <Figure label="Crecimiento %" value={signed(formatPercent(period.growthPercent), period.growthAmount)} tone={toneOf(period.growthAmount)} />
        <Figure label="Patrimonio objetivo" value={formatMoney(period.targetPatrimony, currency)} />
        <Figure
          label={`Diferencia con el objetivo (${period.targetGrowthPercent.startsWith('-') ? '' : '+'}${formatPercent(period.targetGrowthPercent)})`}
          value={signed(formatMoney(period.differenceVsTarget, currency), period.differenceVsTarget)}
          tone={toneOf(period.differenceVsTarget)}
        />
      </dl>
      <ProgressBar progress={period.progress} color={STATUS_COLORS[period.progress.band]} mode="status" label={`Avance hacia el objetivo de ${period.year}`} />
      <p className="text-xs text-muted">
        Crecimiento nominal, no ajustado por inflación. Se compara siempre contra el capital inicial del año e incluye aportes, ahorros e intereses: no es la
        rentabilidad de las inversiones.
      </p>
      <AnnualChart period={period} today={today} />
      <div className="flex flex-wrap gap-2">
        <Button variant="secondary" onClick={() => setTable((v) => !v)} aria-expanded={table}>
          {table ? 'Ocultar tabla' : 'Ver tabla'}
        </Button>
        {open && (
          <Button variant="secondary" onClick={() => setEditing(true)}>
            Editar
          </Button>
        )}
        {open && !confirming && (
          <Button variant="secondary" onClick={() => setConfirming(true)}>
            Cerrar el período
          </Button>
        )}
        {open && confirming && (
          <>
            <Button variant="danger" disabled={close.isPending} onClick={() => close.mutate(period.year, { onSettled: () => setConfirming(false) })}>
              Confirmar cierre
            </Button>
            <Button variant="secondary" onClick={() => setConfirming(false)}>
              Cancelar
            </Button>
          </>
        )}
      </div>
      {confirming && <p className="text-xs text-muted">Se guarda el patrimonio de hoy como cierre del año. Un período cerrado ya no se puede editar.</p>}
      <ErrorMessage message={close.error?.message} />
      {table && (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs text-muted">
                <th className="py-1 font-normal">Mes</th>
                <th className="py-1 text-right font-normal">Patrimonio</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {annualPoints(period, today).map((point) => (
                <tr key={`${point.x}-${point.label}`}>
                  <td className="py-1.5">{point.label}</td>
                  <td className="tabular py-1.5 text-right font-mono">{formatMoney(point.value, currency)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <Dialog open={editing} title={`Editar período ${period.year}`} onClose={() => setEditing(false)}>
        {editing && <AnnualForm year={period.year} period={period} onDone={() => setEditing(false)} />}
      </Dialog>
    </article>
  );
}

/** Module 03 (spec §6): one period per year, previous years kept as history. */
export function AnnualSection() {
  const annual = useAnnualPeriods();
  const [creating, setCreating] = useState(false);
  const today = todayLocal();
  const suggestion = annual.data?.suggestion ?? null;

  return (
    <section aria-label="Evolución anual" className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-semibold text-muted">Evolución anual</h2>
        <div className="flex flex-wrap gap-2">
          <RecalculateButton />
          {suggestion && <Button onClick={() => setCreating(true)}>Empezar el período {suggestion.year}</Button>}
        </div>
      </div>
      <ErrorMessage message={annual.error?.message} />
      {annual.data?.periods.length === 0 && <p className="text-sm text-muted">Todavía no hay períodos anuales.</p>}
      {annual.data?.periods.map((period) => <PeriodCard key={period.year} period={period} today={today} />)}
      {suggestion && (
        <Dialog open={creating} title="Nuevo período anual" onClose={() => setCreating(false)}>
          {creating && <AnnualForm year={suggestion.year} suggested={suggestion.initialCapital} onDone={() => setCreating(false)} />}
        </Dialog>
      )}
    </section>
  );
}
