import { Link } from '@tanstack/react-router';
import type { CurrencyCode } from '../../../core';
import type { DashboardDto, HomeModuleKey, PatrimonialGoalDto } from '../../../shared/schemas/home';
import { formatMoney, formatPercent } from '../../lib/format';
import { todayLocal } from '../../lib/input';
import { Button } from '../../ui/primitives';
import { COMPOSITION_COLORS, STATUS_COLORS } from '../../ui/tokens/colors';
import { AnnualChart } from '../annual/AnnualChart';
import { ProgressBar } from '../goals/GoalCard';
import { statusLabel } from '../goals/labels';

export const MODULE_TITLES: Record<HomeModuleKey, string> = {
  patrimonial: 'Metas patrimoniales',
  secondary: 'Metas secundarias',
  annual: 'Evolución anual',
};

const SEGMENTS = {
  capital: { label: 'Capital disponible', color: (goal: PatrimonialGoalDto) => STATUS_COLORS[goal.progress.band] },
  pendingInterest: { label: 'Intereses pendientes', color: () => COMPOSITION_COLORS.pendingInterest },
  pendingLoans: { label: 'Devoluciones pendientes', color: () => COMPOSITION_COLORS.pendingLoans },
} as const;

/** Spec §4: capital in the progress color, pending money in violet, never above 100 %, amounts also in text. */
function SegmentedBar({ goal, currency }: { goal: PatrimonialGoalDto; currency: CurrencyCode }) {
  return (
    <div className="flex flex-col gap-2">
      <div
        role="progressbar"
        aria-label={`Progreso de ${goal.name}`}
        aria-valuemin={0}
        aria-valuemax={Math.max(100, Number(goal.progress.percent))}
        aria-valuenow={Number(goal.progress.percent)}
        aria-valuetext={`${formatPercent(goal.progress.percent)}, ${statusLabel(goal.progress)}`}
        data-band={goal.progress.band}
        className="flex h-2.5 w-full gap-0.5 overflow-hidden rounded-full bg-line"
      >
        {goal.segments
          .filter((s) => Number(s.widthPercent) > 0)
          .map((s) => (
            <div
              key={s.kind}
              title={`${SEGMENTS[s.kind].label}: ${formatMoney(s.amount, currency)}`}
              className="h-full first:rounded-l-full last:rounded-r-full"
              style={{ width: `${s.widthPercent}%`, backgroundColor: SEGMENTS[s.kind].color(goal) }}
            />
          ))}
      </div>
      <ul data-testid="segment-legend" className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted">
        {goal.segments
          .filter((s) => s.amount !== '0.00')
          .map((s) => (
            <li key={s.kind} className="flex items-center gap-1.5">
              <span aria-hidden className="size-2.5 rounded-full" style={{ backgroundColor: SEGMENTS[s.kind].color(goal) }} />
              {SEGMENTS[s.kind].label}: {formatMoney(s.amount, currency)}
            </li>
          ))}
      </ul>
    </div>
  );
}

function Empty({ children }: { children: React.ReactNode }) {
  return <p className="text-sm text-muted">{children}</p>;
}

function PatrimonialModule({ data, currency }: { data: DashboardDto; currency: CurrencyCode }) {
  if (data.patrimonialGoals.length === 0) {
    return (
      <Empty>
        Todavía no hay metas patrimoniales. <Link to="/objetivos" className="text-fg underline">Crear una en Objetivos</Link>
      </Empty>
    );
  }
  return (
    <>
      {data.patrimonialGoals.map((goal) => (
        <article key={goal.id} data-testid="patrimonial-goal" className="flex flex-col gap-2 border-t border-line pt-3 first:border-0 first:pt-0">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h3 className="font-semibold">{goal.name}</h3>
            <span className="tabular font-mono text-sm">{formatMoney(goal.target, currency)}</span>
          </div>
          <SegmentedBar goal={goal} currency={currency} />
          <p className="text-sm">
            <span className="tabular font-mono font-semibold">{formatPercent(goal.progress.percent)}</span>
            <span className="text-muted"> · {statusLabel(goal.progress)} · </span>
            <span className="text-muted">
              {goal.progress.surplus !== '0.00' ? `Excedente: ${formatMoney(goal.progress.surplus, currency)}` : `Falta: ${formatMoney(goal.progress.missing, currency)}`}
            </span>
          </p>
        </article>
      ))}
    </>
  );
}

function SecondaryModule({ data, currency, onContribute }: { data: DashboardDto; currency: CurrencyCode; onContribute: (goalId: string) => void }) {
  if (data.secondaryGoals.length === 0) {
    return (
      <Empty>
        Todavía no hay metas secundarias. <Link to="/objetivos" className="text-fg underline">Crear una en Objetivos</Link>
      </Empty>
    );
  }
  return (
    <>
      {data.secondaryGoals.map((goal) => (
        <article key={goal.id} className="flex flex-col gap-2 border-t border-line pt-3 first:border-0 first:pt-0">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h3 className="font-semibold">{goal.name}</h3>
            <span className="tabular font-mono text-sm">
              {formatMoney(goal.progress.current, currency)} / {formatMoney(goal.target, currency)}
            </span>
          </div>
          <ProgressBar progress={goal.progress} color={STATUS_COLORS[goal.progress.band]} mode="status" label={`Progreso de ${goal.name}`} />
          <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
            <span>
              <span className="tabular font-mono font-semibold">{formatPercent(goal.progress.percent)}</span>
              <span className="text-muted"> · {statusLabel(goal.progress)}</span>
            </span>
            {goal.period?.status === 'open' && (
              <Button variant="secondary" className="min-h-9" onClick={() => onContribute(goal.id)}>
                Aportar
              </Button>
            )}
          </div>
        </article>
      ))}
    </>
  );
}

function AnnualModule({ data, currency: view }: { data: DashboardDto; currency: CurrencyCode }) {
  const period = data.annual;
  // The year stays in its own currency (pesos): past months are not revalued at today's rate.
  const currency = (period?.currency ?? view) as CurrencyCode;
  if (!period) {
    return (
      <Empty>
        No hay período anual para este año. <Link to="/objetivos" className="text-fg underline">Empezarlo en Objetivos</Link>
      </Empty>
    );
  }
  return (
    <div className="flex flex-col gap-3">
      <dl className="grid grid-cols-2 gap-3">
        {[
          ['Capital inicial', formatMoney(period.initialCapital, currency)],
          ['Patrimonio actual', formatMoney(period.current, currency)],
          ['Crecimiento nominal', `${formatMoney(period.growthAmount, currency)} (${formatPercent(period.growthPercent)})`],
          ['Patrimonio objetivo', formatMoney(period.targetPatrimony, currency)],
        ].map(([label, value]) => (
          <div key={label}>
            <dt className="text-xs text-muted">{label}</dt>
            <dd className="tabular font-mono text-sm">{value}</dd>
          </div>
        ))}
      </dl>
      <ProgressBar progress={period.progress} color={STATUS_COLORS[period.progress.band]} mode="status" label={`Avance hacia el objetivo de ${period.year}`} />
      <p className="text-xs text-muted">
        Crecimiento nominal, no ajustado por inflación, contra el capital inicial del año.
        {currency !== view && " Se muestra en pesos: convertir los meses pasados con la cotización de hoy daría un crecimiento en dólares engañoso."}
      </p>
      <AnnualChart period={period} today={todayLocal()} />
    </div>
  );
}

export function HomeModuleSection({
  moduleKey,
  data,
  onContribute,
}: {
  moduleKey: HomeModuleKey;
  data: DashboardDto;
  onContribute: (goalId: string) => void;
}) {
  const currency = data.currency as CurrencyCode;
  return (
    // min-w-0: a grid item otherwise grows to its widest child (the chart) and overflows the phone screen.
    <section data-testid="home-module" aria-label={MODULE_TITLES[moduleKey]} className="flex min-w-0 flex-col gap-3 rounded-lg border border-line bg-panel p-4">
      <h2 className="text-sm font-semibold tracking-wide text-muted uppercase">{MODULE_TITLES[moduleKey]}</h2>
      {moduleKey === 'patrimonial' && <PatrimonialModule data={data} currency={currency} />}
      {moduleKey === 'secondary' && <SecondaryModule data={data} currency={currency} onContribute={onContribute} />}
      {moduleKey === 'annual' && <AnnualModule data={data} currency={currency} />}
    </section>
  );
}
