import { getRouteApi } from '@tanstack/react-router';
import { useEffect, useState } from 'react';
import type { CurrencyCode } from '../../../core';
import type { DashboardDto } from '../../../shared/schemas/home';
import { formatDate, formatMoney, formatPercent } from '../../lib/format';
import { todayLocal } from '../../lib/input';
import { ErrorMessage, Panel, TextField } from '../../ui/primitives';
import { useAccounts } from '../accounts/api';
import { useRates } from '../rates/api';
import { useDashboard } from './api';
import { HomeModuleSection } from './HomeModules';
import { PERIOD_LABELS, PERIOD_PRESETS, periodRange, type PeriodPreset } from './periods';
import { QuickActions } from './QuickActions';
import type { HomeSearch } from './search';

const route = getRouteApi('/');

const CURRENCY_OPTIONS = [
  { value: 'ARS', label: 'Pesos', enabled: true },
  { value: 'USD', label: 'Dólares', enabled: true },
  { value: 'EUR', label: 'Euros (sin cotización)', enabled: false },
] as const;

function Filters({ search, usdAvailable }: { search: HomeSearch; usdAvailable: boolean }) {
  const navigate = route.useNavigate();
  const accounts = useAccounts();
  const set = (changes: Partial<HomeSearch>) => void navigate({ to: '/', search: { ...search, ...changes }, replace: true });
  const active = (accounts.data?.accounts ?? []).filter((a) => !a.archived);
  // An account in the URL that is unknown or archived would leave the select showing another scope: drop it.
  useEffect(() => {
    if (accounts.data && search.cuenta && !accounts.data.accounts.some((a) => a.id === search.cuenta && !a.archived)) {
      void navigate({ to: '/', search: { ...search, cuenta: undefined }, replace: true });
    }
  }, [accounts.data, search, navigate]);

  return (
    <Panel>
      <div className="grid gap-3 md:grid-cols-[auto_1fr_1fr] md:items-end">
        <fieldset className="flex flex-col gap-1.5">
          <legend className="mb-1.5 text-sm text-muted">Moneda</legend>
          <div className="flex flex-wrap gap-1">
            {CURRENCY_OPTIONS.map((option) => {
              const enabled = option.enabled && (option.value !== 'USD' || usdAvailable);
              const checked = (search.moneda ?? 'ARS') === option.value;
              return (
                <label
                  key={option.value}
                  title={option.value === 'EUR' ? 'La app todavía no tiene cotización del euro' : !enabled ? 'Cargá una cotización del dólar en Configuración' : undefined}
                  className={`flex min-h-11 items-center rounded-md border px-3 text-sm ${checked ? 'border-green text-green' : 'border-line text-muted'} ${enabled ? 'cursor-pointer' : 'cursor-not-allowed opacity-50'}`}
                >
                  <input
                    type="radio"
                    name="home-currency"
                    className="sr-only"
                    checked={checked}
                    disabled={!enabled}
                    onChange={() => set({ moneda: option.value === 'ARS' ? undefined : (option.value as 'USD') })}
                  />
                  {option.label}
                </label>
              );
            })}
          </div>
          {/* Visible text, not just a tooltip: phones and screen readers never show a title. */}
          {!usdAvailable && <p className="text-xs text-muted">Para ver en dólares, cargá una cotización en Configuración.</p>}
        </fieldset>
        <div className="flex flex-col gap-1.5">
          <label htmlFor="home-period" className="text-sm text-muted">
            Período
          </label>
          <select
            id="home-period"
            className="min-h-11 rounded-md border border-line bg-bg px-3 text-fg"
            value={search.periodo ?? 'mes'}
            onChange={(e) => set({ periodo: e.target.value === 'mes' ? undefined : (e.target.value as PeriodPreset) })}
          >
            {PERIOD_PRESETS.map((preset) => (
              <option key={preset} value={preset}>
                {PERIOD_LABELS[preset]}
              </option>
            ))}
          </select>
        </div>
        <div className="flex flex-col gap-1.5">
          <label htmlFor="home-account" className="text-sm text-muted">
            Cuenta
          </label>
          <select
            id="home-account"
            className="min-h-11 rounded-md border border-line bg-bg px-3 text-fg"
            value={search.cuenta ?? ''}
            onChange={(e) => set({ cuenta: e.target.value || undefined })}
          >
            <option value="">Todas</option>
            {active.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
          </select>
        </div>
      </div>
      {search.periodo === 'personalizado' && (
        <div className="mt-3 grid grid-cols-2 gap-3">
          <TextField label="Desde" type="date" value={search.desde ?? ''} onChange={(e) => set({ desde: e.target.value || undefined })} />
          <TextField label="Hasta" type="date" value={search.hasta ?? ''} onChange={(e) => set({ hasta: e.target.value || undefined })} />
        </div>
      )}
    </Panel>
  );
}

function Figure({ label, value, testId, className = '' }: { label: string; value: string; testId?: string; className?: string }) {
  return (
    <div>
      <dt className="text-xs text-muted">{label}</dt>
      <dd data-testid={testId} className={`tabular font-mono text-sm ${className}`}>
        {value}
      </dd>
    </div>
  );
}

/** Spec §3: the Patrimonio Global block, always shown, full width on PC. */
function GlobalBlock({ data }: { data: DashboardDto }) {
  const currency = data.currency as CurrencyCode;
  const money = (amount: string) => formatMoney(amount, currency);
  const yearMoney = (amount: string) => formatMoney(amount, (data.year?.currency ?? currency) as CurrencyCode);
  const notes = [data.scope ? 'patrimonio total' : null, data.year && data.year.currency !== currency ? 'en pesos' : null].filter(Boolean);
  const yearNote = notes.length > 0 ? ` (${notes.join(', ')})` : '';
  return (
    <Panel>
      <div className="flex flex-col gap-4">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <p className="text-xs tracking-wide text-muted uppercase">{data.scope ? `Patrimonio · ${data.scope.accountName}` : 'Patrimonio global'}</p>
            <p data-testid="patrimony-total" className="tabular font-mono text-3xl font-semibold">
              {money(data.patrimony.total)}
            </p>
          </div>
          {data.rate && (
            <p data-testid="rate-used" className="text-xs text-muted">
              Dólar {data.rate.type === 'mep' ? 'MEP' : 'oficial'} {formatMoney(data.rate.buy, 'ARS')} del {formatDate(data.rate.date)}
              {data.rate.stale && ' (desactualizada)'}
            </p>
          )}
        </div>
        {data.scope && (
          <p data-testid="scope-note" className="text-xs text-muted">
            Se muestra solo la cuenta {data.scope.accountName}. Las metas se miden contra el patrimonio total.
          </p>
        )}
        {data.excludedCurrencies.length > 0 && (
          <p className="text-xs text-muted">Sin cotización cargada para {data.excludedCurrencies.join(', ')}: esos saldos no están en el total.</p>
        )}
        <dl className="grid grid-cols-2 gap-3 md:grid-cols-5">
          {/* The year is always the whole patrimony and always in pesos: say so whenever the view differs. */}
          <Figure label={`Capital inicial del año${yearNote}`} value={data.year ? yearMoney(data.year.initialCapital) : '—'} />
          <Figure
            label={`Crecimiento nominal anual${yearNote}`}
            value={data.year ? `${yearMoney(data.year.growthAmount)} (${formatPercent(data.year.growthPercent)})` : '—'}
          />
          <Figure label="Capital disponible" value={money(data.patrimony.available)} testId="patrimony-available" />
          <Figure label="Intereses pendientes" value={money(data.patrimony.pendingInterest)} testId="patrimony-pending-interest" className="text-violet" />
          <Figure label="Devoluciones pendientes" value={money(data.patrimony.pendingLoans)} testId="patrimony-pending-loans" className="text-violet-light" />
        </dl>
        <div className="border-t border-line pt-3">
          <p className="text-xs text-muted">
            Período {formatDate(data.period.from)} al {formatDate(data.period.to)}
            {data.period.converted && ' · los importes en otra moneda se convierten con la cotización de hoy'}
          </p>
          <dl className="mt-2 grid grid-cols-2 gap-3 md:grid-cols-3">
            <Figure label="Ingresos" value={money(data.period.income)} testId="period-income" />
            <Figure label="Gastos" value={money(data.period.expenses)} testId="period-expenses" />
            <Figure label="Resultado" value={money(data.period.net)} testId="period-net" className={data.period.net.startsWith('-') ? 'text-red' : ''} />
          </dl>
        </div>
      </div>
    </Panel>
  );
}

export function HomePage() {
  const search = route.useSearch();
  const range = periodRange({ preset: search.periodo ?? 'mes', from: search.desde, to: search.hasta }, todayLocal());
  const dashboard = useDashboard(range ? { currency: search.moneda ?? 'ARS', ...range, accountId: search.cuenta } : null);
  // Dollars need a rate: known from the rates themselves, not from figures that may not be loaded.
  const rates = useRates();
  const usdAvailable = rates.data ? rates.data[rates.data.displayRateType] !== null : false;
  const [contributeTo, setContributeTo] = useState<string | null>(null);
  // No figures without a valid range; previous figures shown while a new filter loads are marked as such.
  const data = range ? dashboard.data : undefined;
  const updating = dashboard.isPlaceholderData;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-lg font-semibold">Inicio</h1>
        <QuickActions contributeTo={contributeTo} onContributeHandled={() => setContributeTo(null)} />
      </div>
      <Filters search={search} usdAvailable={usdAvailable} />
      {!range && <p className="text-sm text-muted">Elegí las fechas desde y hasta (en orden) para ver el período.</p>}
      <ErrorMessage message={dashboard.error?.message} />
      {updating && (
        <p role="status" className="text-sm text-muted">
          Actualizando las cifras para el filtro elegido…
        </p>
      )}
      {data && (
        <div aria-busy={updating} className={`flex flex-col gap-4 transition-opacity ${updating ? 'opacity-40' : ''}`}>
          <GlobalBlock data={data} />
          <div className="grid gap-4 xl:grid-cols-2">
            {data.modules
              .filter((m) => m.visible)
              .map((m) => (
                <HomeModuleSection key={m.key} moduleKey={m.key} data={data} onContribute={setContributeTo} />
              ))}
          </div>
        </div>
      )}
    </div>
  );
}
