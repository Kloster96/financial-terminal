import type { SheetData } from 'write-excel-file/browser';
import type { Cell } from './export';

/**
 * Amounts become numeric cells so Excel can sum them. Excel stores every number as a double, which is
 * exact to the cent up to about 90 billion million: far beyond any personal balance.
 */
export function toSheetData(rows: Cell[][], titleRow: number): SheetData {
  return rows.map((row, index) =>
    row.map((cell) =>
      typeof cell === 'string'
        ? { value: cell, type: String, ...(index === titleRow ? { fontWeight: 'bold' as const } : {}) }
        : 'amount' in cell
          ? { value: Number(cell.amount), type: Number, format: '#,##0.00' }
          : // Midnight UTC: Excel shows the calendar day as stored, with no time zone shift.
            { value: new Date(`${cell.date}T00:00:00Z`), type: Date, format: 'dd/mm/yyyy' },
    ),
  );
}

/** Loaded only when the user exports, so the library stays out of the main bundle. */
export async function xlsxBlob(rows: Cell[][], titleRow: number, columns: { width: number }[], sheet: string): Promise<Blob> {
  const { default: writeXlsxFile } = await import('write-excel-file/browser');
  return writeXlsxFile(toSheetData(rows, titleRow), { columns, sheet }).toBlob();
}
