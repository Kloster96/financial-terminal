import { useEffect, useState } from 'react';
import { toMajorString, type CurrencyCode } from '../../../core';
import { formatMoney, formatMonths, toAmountInput } from '../../lib/format';
import { Button, Panel, TextField } from '../../ui/primitives';
import { useMediaQuery } from '../../ui/useMediaQuery';
import { useGoals } from '../goals/api';
import { usePatrimony } from '../pending/api';
import { useRates } from '../rates/api';
import {
  describeScenario,
  describeView,
  initialState,
  runScenario,
  SPEC_TARGETS,
  TERM_OPTIONS,
  type EstimateInput,
  type ScenarioInput,
  type SimulatorState,
  type ViewKind,
} from './model';
import { ProjectionChart } from './ProjectionChart';

const STORAGE_KEY = 'ft-simulator-v1';
const SIDE_BY_SIDE = '(min-width: 1024px)';
const field = 'min-h-11 rounded-md border border-line bg-bg px-3 text-fg';

/** The simulator's inputs are a personal scratchpad: kept in this browser only, never financial records. */
function loadSaved(): SimulatorState | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? (JSON.parse(raw) as SimulatorState) : null;
  } catch {
    return null;
  }
}

function EstimateField({ label, value, onChange }: { label: string; value: EstimateInput; onChange: (next: EstimateInput) => void }) {
  return (
    <div className="grid grid-cols-[1fr_auto] items-end gap-2">
      <TextField label={label} inputMode="decimal" value={value.rate} onChange={(e) => onChange({ ...value, rate: e.target.value })} placeholder="Ej.: 3" />
      <select aria-label={`Período de la ${label.replace(" (%)", "").toLowerCase()}`} className={field} value={value.per} onChange={(e) => onChange({ ...value, per: e.target.value as 'month' | 'year' })}>
        <option value="month">mensual</option>
        <option value="year">anual</option>
      </select>
    </div>
  );
}

function ScenarioPanel({ state, index, usdRate, onChange }: { state: SimulatorState; index: number; usdRate: string | null; onChange: (next: ScenarioInput) => void }) {
  const input = state.scenarios[index] as ScenarioInput;
  const outcome = runScenario(state, input, usdRate);
  const set = (changes: Partial<ScenarioInput>) => onChange({ ...input, ...changes });

  return (
    <section aria-label={`Escenario ${input.name}`} className="flex min-w-0 flex-col gap-4 rounded-lg border border-line bg-panel p-4">
      <h2 className="font-semibold">{input.name}</h2>
      <div className="grid grid-cols-2 gap-3">
        <TextField label="TNA (%)" inputMode="decimal" value={input.tna} onChange={(e) => set({ tna: e.target.value })} placeholder="Ej.: 35" />
        <label className="flex flex-col gap-1.5 text-sm text-muted">
          Plazo
          <select className={field} value={input.termDays} onChange={(e) => set({ termDays: Number(e.target.value) })}>
            {TERM_OPTIONS.map((days) => (
              <option key={days} value={days}>
                {days} días
              </option>
            ))}
          </select>
        </label>
      </div>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={input.reinvest} onChange={(e) => set({ reinvest: e.target.checked })} />
        Reinvertir los intereses en cada renovación
      </label>
      <TextField label="Aporte mensual" inputMode="decimal" value={input.monthly} onChange={(e) => set({ monthly: e.target.value })} placeholder="0,00" />
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 text-sm text-muted">Aportes extraordinarios</legend>
        {input.extras.map((extra, i) => (
          <div key={i} className="grid grid-cols-[5rem_1fr_auto] items-end gap-2">
            <TextField label="Mes" inputMode="numeric" value={extra.month} onChange={(e) => set({ extras: input.extras.map((x, j) => (j === i ? { ...x, month: e.target.value } : x)) })} />
            <TextField label="Monto" inputMode="decimal" value={extra.amount} onChange={(e) => set({ extras: input.extras.map((x, j) => (j === i ? { ...x, amount: e.target.value } : x)) })} />
            <Button type="button" variant="secondary" aria-label={`Quitar el aporte extraordinario ${i + 1}`} onClick={() => set({ extras: input.extras.filter((_, j) => j !== i) })}>
              Quitar
            </Button>
          </div>
        ))}
        <Button type="button" variant="secondary" onClick={() => set({ extras: [...input.extras, { month: '12', amount: '' }] })}>
          Agregar aporte extraordinario
        </Button>
      </fieldset>

      <p data-testid="scenario-parameters" className="rounded-md bg-panel-raised px-3 py-2 text-xs text-muted">
        {describeScenario(state, input)}
      </p>

      {!outcome.ok && <p className="text-sm text-muted">{outcome.problem}</p>}
      {outcome.ok && <ScenarioResult name={input.name} outcome={outcome.view} />}
    </section>
  );
}

function ScenarioResult({ name, outcome }: { name: string; outcome: Extract<ReturnType<typeof runScenario>, { ok: true }>['view'] }) {
  const currency = outcome.currency as CurrencyCode;
  const money = (m: Parameters<typeof toMajorString>[0]) => formatMoney(toMajorString(m), currency);
  const first = outcome.points[0];
  const last = outcome.points[outcome.points.length - 1];
  if (!first || !last) return null;
  return (
    <div className="flex flex-col gap-3">
      <dl className="grid grid-cols-2 gap-3 text-sm">
        <div>
          <dt className="text-xs text-muted">Capital inicial</dt>
          <dd className="tabular font-mono">{money(first.principal)}</dd>
        </div>
        <div>
          <dt className="text-xs text-muted">Aportes adicionales</dt>
          <dd className="tabular font-mono">{money(last.contributions)}</dd>
        </div>
        <div>
          <dt className="text-xs text-muted">Intereses acumulados</dt>
          <dd className="tabular font-mono">{money(last.interest)}</dd>
        </div>
        <div>
          <dt className="text-xs text-muted">Patrimonio proyectado en {formatMonths(last.month)}</dt>
          <dd data-testid="projected-total" className="tabular font-mono font-semibold">
            {money(last.total)}
          </dd>
        </div>
      </dl>
      {outcome.goals.length > 0 && (
        <ul className="flex flex-col divide-y divide-line text-sm" aria-label="Tiempo estimado para cada meta">
          {outcome.goals.map((goal) => (
            <li key={toMajorString(goal.target)} className="flex flex-wrap justify-between gap-2 py-1.5">
              <span className="tabular font-mono">{money(goal.target)}</span>
              <span className="text-muted">{goal.month === null ? `no se alcanza en ${formatMonths(last.month)}` : formatMonths(goal.month)}</span>
            </li>
          ))}
        </ul>
      )}
      <ProjectionChart name={name} projection={outcome} />
    </div>
  );
}

const VIEW_OPTIONS: { value: ViewKind; label: string }[] = [
  { value: 'nominal', label: 'Nominal' },
  { value: 'real', label: 'Pesos de hoy' },
  { value: 'usd', label: 'Dólares' },
];

/** Spec §10: compound interest, renewals, contributions and scenarios. Nominal unless an estimate is entered. */
export function SimulatorPage() {
  const patrimony = usePatrimony();
  const goals = useGoals(false);
  const rates = useRates();
  const sideBySide = useMediaQuery(SIDE_BY_SIDE);
  const [state, setState] = useState<SimulatorState | null>(loadSaved);
  const [tab, setTab] = useState(0);
  const usdRate = rates.data ? (rates.data[rates.data.displayRateType]?.buy ?? null) : null;

  // First visit: today's patrimony and the user's own patrimonial goals (or the spec's).
  useEffect(() => {
    if (state || !patrimony.data || !goals.data) return;
    const own = goals.data.goals.filter((g) => g.kind === 'total').map((g) => toAmountInput(g.target));
    setState(initialState(toAmountInput(patrimony.data.total), own.length > 0 ? own : SPEC_TARGETS.map(toAmountInput)));
  }, [state, patrimony.data, goals.data]);

  useEffect(() => {
    if (!state) return;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      // private mode or blocked storage: the simulator still works, it just forgets
    }
  }, [state]);

  if (!state) return <h1 className="text-lg font-semibold">Proyecciones</h1>;
  const update = (changes: Partial<SimulatorState>) => setState({ ...state, ...changes });
  const setScenario = (index: number, next: ScenarioInput) => update({ scenarios: state.scenarios.map((s, i) => (i === index ? next : s)) });

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-lg font-semibold">Proyecciones</h1>
        <Button variant="secondary" onClick={() => setState(null)}>
          Empezar de nuevo
        </Button>
      </div>
      <p role="note" className="rounded-lg border border-line bg-panel-raised p-4 text-sm">
        <strong>Es una proyección, no una garantía.</strong> Supone que las tasas, los plazos, los aportes y las estimaciones que cargás se mantienen
        durante todo el período. Los resultados reales van a ser distintos.
      </p>

      <Panel title="Datos de partida">
        <div className="grid gap-3 md:grid-cols-2">
          <TextField label="Capital inicial" inputMode="decimal" value={state.initialCapital} onChange={(e) => update({ initialCapital: e.target.value })} />
          <TextField label="Horizonte (meses)" inputMode="numeric" value={state.horizonMonths} onChange={(e) => update({ horizonMonths: e.target.value })} />
        </div>
        <fieldset className="mt-3 flex flex-col gap-2">
          <legend className="mb-1 text-sm text-muted">Metas</legend>
          <div className="flex flex-wrap gap-2">
            {state.targets.map((target, i) => (
              <div key={i} className="flex items-end gap-1">
                <TextField label={`Meta ${i + 1}`} inputMode="decimal" value={target} onChange={(e) => update({ targets: state.targets.map((t, j) => (j === i ? e.target.value : t)) })} />
                <Button type="button" variant="secondary" aria-label={`Quitar la meta ${i + 1}`} onClick={() => update({ targets: state.targets.filter((_, j) => j !== i) })}>
                  ×
                </Button>
              </div>
            ))}
          </div>
          <Button type="button" variant="secondary" className="self-start" onClick={() => update({ targets: [...state.targets, ''] })}>
            Agregar meta
          </Button>
        </fieldset>
        <fieldset className="mt-3 flex flex-col gap-3">
          <legend className="mb-1 text-sm text-muted">Ver los importes en</legend>
          <div className="flex flex-wrap gap-1">
            {VIEW_OPTIONS.map((option) => {
              const disabled = option.value === 'usd' && !usdRate;
              return (
                <label
                  key={option.value}
                  className={`flex min-h-11 items-center rounded-md border px-3 text-sm ${state.view === option.value ? 'border-green text-green' : 'border-line text-muted'} ${disabled ? 'cursor-not-allowed opacity-50' : 'cursor-pointer'}`}
                >
                  <input type="radio" name="simulator-view" className="sr-only" checked={state.view === option.value} disabled={disabled} onChange={() => update({ view: option.value })} />
                  {option.label}
                </label>
              );
            })}
          </div>
          {!usdRate && <p className="text-xs text-muted">Para ver en dólares, cargá una cotización en Configuración.</p>}
          {state.view === 'real' && <EstimateField label="Inflación estimada (%)" value={state.inflation} onChange={(inflation) => update({ inflation })} />}
          {state.view === 'usd' && <EstimateField label="Devaluación estimada (%)" value={state.devaluation} onChange={(devaluation) => update({ devaluation })} />}
        </fieldset>
      </Panel>

      <p data-testid="view-label" className="text-sm font-semibold">
        {describeView(state, usdRate)}
      </p>

      {sideBySide ? (
        <div className="grid grid-cols-3 gap-4">
          {state.scenarios.map((s, i) => (
            <ScenarioPanel key={s.name} state={state} index={i} usdRate={usdRate} onChange={(next) => setScenario(i, next)} />
          ))}
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          <div role="tablist" aria-label="Escenarios" className="grid grid-cols-3 gap-1">
            {state.scenarios.map((s, i) => (
              <button
                key={s.name}
                type="button"
                role="tab"
                aria-selected={tab === i}
                className={`min-h-11 rounded-md border text-sm ${tab === i ? 'border-green text-green' : 'border-line text-muted'}`}
                onClick={() => setTab(i)}
              >
                {s.name}
              </button>
            ))}
          </div>
          <div role="tabpanel">
            <ScenarioPanel key={state.scenarios[tab]?.name} state={state} index={tab} usdRate={usdRate} onChange={(next) => setScenario(tab, next)} />
          </div>
        </div>
      )}
    </div>
  );
}
