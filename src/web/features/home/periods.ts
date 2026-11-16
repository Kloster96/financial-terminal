export const PERIOD_PRESETS = ['mes', 'mes-anterior', 'anio', 'personalizado'] as const;
export type PeriodPreset = (typeof PERIOD_PRESETS)[number];

export const PERIOD_LABELS: Record<PeriodPreset, string> = {
  mes: 'Este mes',
  'mes-anterior': 'Mes anterior',
  anio: 'Este año',
  personalizado: 'Personalizado',
};

const pad = (n: number) => String(n).padStart(2, '0');
/** Day 0 of the next month is the last day of this one; computed in UTC so no time zone shifts it. */
const lastDay = (year: number, month: number) => new Date(Date.UTC(year, month, 0)).getUTCDate();
const monthRange = (year: number, month: number) => ({ from: `${year}-${pad(month)}-01`, to: `${year}-${pad(month)}-${pad(lastDay(year, month))}` });

/** Calendar dates (YYYY-MM-DD) for a period filter, or null while a custom range is incomplete or reversed. */
export function periodRange(filter: { preset: PeriodPreset; from?: string | undefined; to?: string | undefined }, today: string): { from: string; to: string } | null {
  const year = Number(today.slice(0, 4));
  const month = Number(today.slice(5, 7));
  switch (filter.preset) {
    case 'mes':
      return monthRange(year, month);
    case 'mes-anterior':
      return month === 1 ? monthRange(year - 1, 12) : monthRange(year, month - 1);
    case 'anio':
      return { from: `${year}-01-01`, to: `${year}-12-31` };
    case 'personalizado':
      return filter.from && filter.to && filter.from <= filter.to ? { from: filter.from, to: filter.to } : null;
  }
}
