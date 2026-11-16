import type { CurrencyCode } from '../../core';

/** A decimal amount as sent by the API, e.g. "287671.23". Never parsed into a float. */
export type DecimalString = `${number}`;

const moneyFormats = new Map<CurrencyCode, Intl.NumberFormat>();

/** Intl formats numeric strings exactly, so large amounts keep every digit. */
export function formatMoney(amount: string, currency: CurrencyCode): string {
  let format = moneyFormats.get(currency);
  if (!format) {
    format = new Intl.NumberFormat('es-AR', { style: 'currency', currency, minimumFractionDigits: 2, maximumFractionDigits: 2 });
    moneyFormats.set(currency, format);
  }
  return format.format(amount as DecimalString);
}

const percentFormat = new Intl.NumberFormat('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** `percent` is already ×100 (the Finance Core's real percentage, possibly above 100). */
export const formatPercent = (percent: string): string => `${percentFormat.format(percent as DecimalString)} %`;

const dateFormat = new Intl.DateTimeFormat('es-AR', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'UTC' });

/** Formats a calendar date (YYYY-MM-DD) as dd/mm/yyyy, read in UTC so it never shifts a day. */
export const formatDate = (date: string): string => dateFormat.format(new Date(`${date}T00:00:00Z`));

const inputFormat = new Intl.NumberFormat('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** An API amount as the user would type it ("30.000.000,00"), to prefill a field. */
export const toAmountInput = (amount: string): string => inputFormat.format(amount as DecimalString);

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** Months until a goal, as people say it: "2 años y 3 meses". */
export function formatMonths(months: number): string {
  if (months === 0) return 'ya alcanzada';
  const years = Math.floor(months / 12);
  const rest = months % 12;
  if (years === 0) return plural(rest, 'mes', 'meses');
  return rest === 0 ? plural(years, 'año', 'años') : `${plural(years, 'año', 'años')} y ${plural(rest, 'mes', 'meses')}`;
}
