import { describe, expect, it } from 'vitest';
import type { AccountDto, MovementDto } from '../../../shared/schemas/movements';
import { balanceTable, csvAmount, movementTable, toCsv, withHeader } from './export';

const movement = (overrides: Partial<MovementDto>): MovementDto => ({
  id: 'm1',
  type: 'expense',
  bookedOn: '2026-11-08',
  description: 'Super; "Coto"',
  category: 'Comida',
  currency: 'ARS',
  amount: '250000.00',
  patrimonyEffect: '-250000.00',
  counterAmount: null,
  counterCurrency: null,
  from: 'Galicia',
  to: null,
  reversesId: null,
  reversedById: null,
  reversible: true,
  ...overrides,
});

describe('CSV for Excel in Argentina', () => {
  it('uses semicolons, decimal commas, quotes when needed, CRLF and a BOM for accents', () => {
    expect(toCsv([['Descripción', 'Importe'], ['Super; "Coto"', csvAmount('-1234.50')]])).toBe('\uFEFFDescripción;Importe\r\n"Super; ""Coto""";-1234,50\r\n');
  });

  it('defuses cells that a spreadsheet would run as formulas', () => {
    expect(toCsv([['=HYPERLINK("x")', '+1x', '@SUM(A1)', '-texto']])).toBe(`\uFEFF"'=HYPERLINK(""x"")";'+1x;'@SUM(A1);'-texto\r\n`);
    expect(toCsv([[csvAmount('-5.00')]])).toBe('\uFEFF-5,00\r\n'); // amounts keep their sign
  });
});

describe('tables', () => {
  it('lists movements with every real amount and its own currency', () => {
    const table = movementTable([
      movement({}),
      movement({ id: 'm2', type: 'fx_exchange', description: 'Compra', category: null, amount: '150000.00', patrimonyEffect: '0.00', counterAmount: '100.00', counterCurrency: 'USD', to: 'Dólares' }),
    ]);
    expect(table.columns.map((c) => c.title)).toEqual([
      'Fecha',
      'Tipo',
      'Descripción',
      'Categoría',
      'Desde',
      'Hacia',
      'Importe',
      'Moneda',
      'Efecto en el patrimonio',
      'Recibido',
      'Moneda recibida',
    ]);
    expect(table.rows[0]).toEqual([{ date: '2026-11-08' }, 'Egreso', 'Super; "Coto"', 'Comida', 'Galicia', '', { amount: '250000.00' }, 'ARS', { amount: '-250000.00' }, '', '']);
    expect(table.rows[1]?.slice(9)).toEqual([{ amount: '100.00' }, 'USD']);
  });

  it('lists account balances', () => {
    const accounts: AccountDto[] = [{ id: 'a', name: 'Galicia', institution: null, currency: 'ARS', balance: '35750000.00', archived: false }];
    expect(balanceTable(accounts).rows).toEqual([['Galicia', '', 'ARS', { amount: '35750000.00' }]]);
  });

  it('adds the generation date and currency note on top (spec §14)', () => {
    const rows = withHeader(balanceTable([]), new Date('2026-11-15T15:00:00Z'));
    expect(rows.slice(0, 3)).toEqual([['Financial Terminal'], ['Generado', '15/11/2026 12:00'], ['Moneda', 'La de cada fila']]);
    expect(rows[4]).toEqual(['Cuenta', 'Institución', 'Moneda', 'Saldo']);
  });
});

describe('dates', () => {
  it('stay real dates for Excel and read dd/mm/yyyy in the CSV', async () => {
    const { csvRows } = await import('./export');
    const { toSheetData } = await import('./xlsx');
    const table = movementTable([movement({})]);
    expect(csvRows(table.rows)[0]?.[0]).toBe('08/11/2026');
    expect(toSheetData(table.rows, -1)[0]?.[0]).toEqual({ value: new Date('2026-11-08T00:00:00Z'), type: Date, format: 'dd/mm/yyyy' });
  });
});
