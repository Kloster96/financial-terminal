import { useState, type FormEvent } from 'react';
import type { RateDto, RateTypeName } from '../../../shared/schemas/rates';
import { formatDate, formatMoney } from '../../lib/format';
import { parseAmountInput, todayLocal } from '../../lib/input';
import { Button, ErrorMessage, Panel, TextField } from '../../ui/primitives';
import { useSavedValue } from '../../ui/useSavedValue';
import { usePatrimony } from '../pending/api';
import { useDisplayRateType, useManualRate, useRates, useRefreshRates } from './api';

export const RATE_LABELS: Record<RateTypeName, string> = { oficial: 'Oficial', mep: 'MEP' };

export const rateText = (type: RateTypeName, rate: RateDto) => `${RATE_LABELS[type]} ${formatMoney(rate.buy, 'ARS')} · ${formatDate(rate.date)}`;

/** Header: which dollar rate converts the totals, always with its date (spec §3). */
export function RateSelector() {
  const rates = useRates();
  const choose = useDisplayRateType();
  const saved = useSavedValue<RateTypeName>(rates.data?.displayRateType ?? 'mep', (next) => choose.mutateAsync(next));
  if (!rates.data) return null;
  const type = saved.value;
  const rate = rates.data[type];
  return (
    <label className="flex items-center gap-2 text-xs text-muted">
      <span className="sr-only">Cotización usada para los totales</span>
      <select
        className="rounded border border-line bg-bg px-2 py-1 text-xs text-fg"
        value={type}
        disabled={saved.saving}
        onChange={(e) => saved.set(e.target.value as RateTypeName)}
        aria-label="Cotización usada para los totales"
      >
        <option value="mep">Dólar MEP</option>
        <option value="oficial">Dólar oficial</option>
      </select>
      {saved.error && (
        <span role="alert" className="text-red">
          {saved.error.message}
        </span>
      )}
      {/* Status colors are reserved for progress bars (ADR 0016): staleness is said in words. */}
      <span className={`hidden sm:inline ${rate?.stale ? 'font-semibold text-fg' : ''}`}>
        {rate ? `${formatMoney(rate.buy, 'ARS')} · ${formatDate(rate.date)}${rate.stale ? ' (desactualizada)' : ''}` : 'Sin cotización'}
      </span>
    </label>
  );
}

/** Converted total with the rate used and any currency left out (ADR 0017). */
export function PatrimonyTotal() {
  const patrimony = usePatrimony();
  const data = patrimony.data;
  return (
    <Panel title="Patrimonio total">
      <ErrorMessage message={patrimony.error?.message} />
      {data && (
        <div className="flex flex-col gap-2">
          <p data-testid="patrimony-total" className="tabular font-mono text-2xl text-green">
            {formatMoney(data.total, 'ARS')}
          </p>
          {data.rate && (
            <p className={`text-xs ${data.rate.stale ? 'font-semibold text-fg' : 'text-muted'}`}>
              Dólares convertidos con {rateText(data.rate.type, data.rate)} (compra){data.rate.stale ? '. La cotización está desactualizada.' : ''}
            </p>
          )}
          {data.excludedCurrencies.includes('USD') && (
            <p className="text-xs font-semibold text-fg">
              Los dólares no están incluidos en el total: todavía no hay cotización. Se puede cargar en Configuración.
            </p>
          )}
        </div>
      )}
    </Panel>
  );
}

function RateLine({ type, rate }: { type: RateTypeName; rate: RateDto | null }) {
  if (!rate) return <p className="text-sm text-muted">{RATE_LABELS[type]}: sin cotización guardada.</p>;
  return (
    <p className={`text-sm ${rate.stale ? 'font-semibold' : ''}`}>
      {RATE_LABELS[type]}: compra {formatMoney(rate.buy, 'ARS')}
      {rate.sell && ` · venta ${formatMoney(rate.sell, 'ARS')}`} · {formatDate(rate.date)} ({rate.source === 'api' ? 'automática' : 'manual'})
      {rate.stale && ' · desactualizada'}
    </p>
  );
}

/** Settings: refresh now, or enter a rate by hand when there is no internet. */
export function RateSettings() {
  const rates = useRates();
  const refresh = useRefreshRates();
  const manual = useManualRate();
  const [rateType, setRateType] = useState<RateTypeName>('mep');
  const [buy, setBuy] = useState('');
  const [rateDate, setRateDate] = useState(todayLocal);
  const [problem, setProblem] = useState<string>();

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const value = parseAmountInput(buy);
    if (!value || !/[1-9]/.test(value)) return setProblem('La cotización tiene que ser un número positivo.');
    setProblem(undefined);
    manual.mutate({ rateType, buy: value, rateDate }, { onSuccess: () => setBuy('') });
  };

  return (
    <Panel title="Cotización del dólar">
      <div className="flex flex-col gap-4">
        <div className="flex flex-col gap-1">
          <RateLine type="mep" rate={rates.data?.mep ?? null} />
          <RateLine type="oficial" rate={rates.data?.oficial ?? null} />
        </div>
        <p className="text-xs text-muted">Se actualiza sola una vez por día. Sin internet se usa la última guardada.</p>
        <Button variant="secondary" disabled={refresh.isPending} onClick={() => refresh.mutate()}>
          {refresh.isPending ? 'Actualizando…' : 'Actualizar ahora'}
        </Button>
        <form className="grid gap-3 md:grid-cols-3" onSubmit={submit} noValidate>
          <label className="flex flex-col gap-1.5 text-sm text-muted">
            Tipo de cotización
            <select className="min-h-11 rounded-md border border-line bg-bg px-3 text-fg" value={rateType} onChange={(e) => setRateType(e.target.value as RateTypeName)}>
              <option value="mep">MEP</option>
              <option value="oficial">Oficial</option>
            </select>
          </label>
          <TextField label="Compra" inputMode="decimal" value={buy} onChange={(e) => setBuy(e.target.value)} placeholder="0,00" />
          <TextField label="Fecha" type="date" value={rateDate} onChange={(e) => setRateDate(e.target.value)} />
          <div className="md:col-span-3">
            <Button type="submit" disabled={manual.isPending} className="w-full">
              Guardar cotización
            </Button>
          </div>
        </form>
        <ErrorMessage message={problem ?? manual.error?.message ?? refresh.error?.message ?? rates.error?.message} />
      </div>
    </Panel>
  );
}
