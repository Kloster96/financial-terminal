import { PERIOD_PRESETS, type PeriodPreset } from './periods';

/** Home filters in the URL (§8.18): absent keys mean the defaults (pesos, this month, all accounts). */
export interface HomeSearch {
  moneda?: 'USD' | undefined;
  periodo?: PeriodPreset | undefined;
  desde?: string | undefined;
  hasta?: string | undefined;
  cuenta?: string | undefined;
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const pick = (value: unknown, valid: (v: string) => boolean) => (typeof value === 'string' && valid(value) ? value : undefined);

/** Ignores anything unexpected in a hand-edited URL instead of failing. */
export function parseHomeSearch(search: Record<string, unknown>): HomeSearch {
  return {
    moneda: search.moneda === 'USD' ? 'USD' : undefined,
    periodo: pick(search.periodo, (v) => (PERIOD_PRESETS as readonly string[]).includes(v)) as PeriodPreset | undefined,
    desde: pick(search.desde, (v) => DATE.test(v)),
    hasta: pick(search.hasta, (v) => DATE.test(v)),
    cuenta: pick(search.cuenta, (v) => UUID.test(v)),
  };
}
