import type { AccountDto, MovementDto } from '../../../shared/schemas/movements';
import { TYPE_LABELS } from '../movements/labels';
import { formatDate } from '../../lib/format';

/** An amount cell: kept as the API's decimal string until a file format decides how to write it. */
export interface AmountCell {
  amount: string;
}
/** A calendar date (YYYY-MM-DD): a real date in Excel, dd/mm/yyyy in the CSV. */
export interface DateCell {
  date: string;
}
export type Cell = string | AmountCell | DateCell;
export interface Table {
  columns: { title: string; width: number }[];
  rows: Cell[][];
}

const isAmount = (cell: Cell): cell is AmountCell => typeof cell !== 'string' && 'amount' in cell;

/** "1234.50" → "1234,50": what Excel in Spanish reads as a number. */
export const csvAmount = (amount: string): string => amount.replace('.', ',');

const PLAIN_NUMBER = /^[-+]?\d+(,\d+)?$/;
/** A leading = + - @ makes a spreadsheet run the cell as a formula; text that starts that way is defused. */
const defuse = (value: string) => (/^[=+\-@\t\r]/.test(value) && !PLAIN_NUMBER.test(value) ? `'${value}` : value);
const quote = (value: string) => (/[;"\r\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value);

/** Semicolon-separated with CRLF and a BOM: Excel in Argentina opens it with accents and columns right. */
export function toCsv(rows: readonly (readonly string[])[]): string {
  return `\uFEFF${rows.map((row) => row.map((cell) => quote(defuse(cell))).join(';')).join('\r\n')}\r\n`;
}

export function movementTable(movements: readonly MovementDto[]): Table {
  return {
    columns: [
      { title: 'Fecha', width: 12 },
      { title: 'Tipo', width: 18 },
      { title: 'Descripción', width: 32 },
      { title: 'Categoría', width: 18 },
      { title: 'Desde', width: 18 },
      { title: 'Hacia', width: 18 },
      { title: 'Importe', width: 16 },
      { title: 'Moneda', width: 8 },
      { title: 'Efecto en el patrimonio', width: 16 },
      { title: 'Recibido', width: 14 },
      { title: 'Moneda recibida', width: 10 },
    ],
    rows: movements.map((m) => [
      { date: m.bookedOn },
      TYPE_LABELS[m.type] ?? m.type,
      m.description,
      m.category ?? '',
      m.from ?? '',
      m.to ?? '',
      { amount: m.amount },
      m.currency,
      { amount: m.patrimonyEffect },
      m.counterAmount ? { amount: m.counterAmount } : '',
      m.counterCurrency ?? '',
    ]),
  };
}

export function balanceTable(accounts: readonly AccountDto[]): Table {
  return {
    columns: [
      { title: 'Cuenta', width: 24 },
      { title: 'Institución', width: 20 },
      { title: 'Moneda', width: 8 },
      { title: 'Saldo', width: 18 },
    ],
    rows: accounts.map((a) => [a.name, a.institution ?? '', a.currency, { amount: a.balance }]),
  };
}

const generatedAt = new Intl.DateTimeFormat('es-AR', {
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
  timeZone: 'America/Argentina/Buenos_Aires',
});

/** Generation date and currency on top of every export (spec §14), then the column titles. */
export function withHeader(table: Table, now: Date): Cell[][] {
  const stamp = generatedAt.format(now).replace(',', '');
  return [['Financial Terminal'], ['Generado', stamp], ['Moneda', 'La de cada fila'], [], table.columns.map((c) => c.title), ...table.rows];
}

export const csvRows = (rows: Cell[][]): string[][] =>
  rows.map((row) => row.map((cell) => (typeof cell === 'string' ? cell : isAmount(cell) ? csvAmount(cell.amount) : formatDate(cell.date))));

/** Saves a file from the browser (works on PC and phones). */
export function download(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.append(link);
  link.click();
  link.remove();
  // iOS Safari asks before saving; revoking too soon makes the download fail.
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
