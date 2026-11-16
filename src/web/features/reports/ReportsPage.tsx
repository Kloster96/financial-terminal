import { useState } from 'react';
import type { AccountDto, MovementDto, MovementPage } from '../../../shared/schemas/movements';
import { apiFetch } from '../../api/client';
import { todayLocal } from '../../lib/input';
import { Button, ErrorMessage, Panel, TextField } from '../../ui/primitives';
import { balanceTable, csvRows, download, movementTable, toCsv, withHeader, type Table } from './export';
import { xlsxBlob } from './xlsx';

type Format = 'csv' | 'xlsx';
const TITLE_ROW = 4; // after the generation header (see withHeader)

/** Every movement in the range, page by page (the list endpoint returns at most 200 at a time). */
async function allMovements(from: string, to: string): Promise<MovementDto[]> {
  const movements: MovementDto[] = [];
  for (let offset = 0; ; offset += 200) {
    const params = new URLSearchParams({ limit: '200', offset: String(offset), ...(from ? { from } : {}), ...(to ? { to } : {}) });
    const page = await apiFetch<MovementPage>(`/transactions?${params.toString()}`);
    movements.push(...page.movements);
    if (!page.hasMore) return movements;
  }
}

async function save(table: Table, format: Format, name: string, sheet: string): Promise<string> {
  const rows = withHeader(table, new Date());
  const fileName = `${name}-${todayLocal()}.${format}`;
  const blob =
    format === 'csv'
      ? new Blob([toCsv(csvRows(rows))], { type: 'text/csv;charset=utf-8' })
      : await xlsxBlob(rows, TITLE_ROW, table.columns, sheet);
  download(blob, fileName);
  return `Se descargó ${fileName} (${table.rows.length} ${table.rows.length === 1 ? 'fila' : 'filas'}).`;
}

function useExport() {
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<string>();
  const [error, setError] = useState<string>();
  const run = async (work: () => Promise<string>) => {
    setBusy(true);
    setError(undefined);
    setResult(undefined);
    try {
      setResult(await work());
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return { busy, result, error, run };
}

function Downloads({ busy, onExport }: { busy: boolean; onExport: (format: Format) => void }) {
  return (
    <div className="grid grid-cols-2 gap-2">
      <Button variant="secondary" disabled={busy} onClick={() => onExport('csv')}>
        Descargar CSV
      </Button>
      <Button variant="secondary" disabled={busy} onClick={() => onExport('xlsx')}>
        Descargar Excel
      </Button>
    </div>
  );
}

function MovementsExport() {
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const job = useExport();
  const invalid = from !== '' && to !== '' && from > to;
  return (
    <Panel title="Movimientos">
      <section aria-label="Exportar movimientos" className="flex flex-col gap-3">
        <div className="grid grid-cols-2 gap-3">
          <TextField label="Desde (opcional)" type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
          <TextField label="Hasta (opcional)" type="date" value={to} onChange={(e) => setTo(e.target.value)} />
        </div>
        <Downloads busy={job.busy || invalid} onExport={(format) => void job.run(async () => save(movementTable(await allMovements(from, to)), format, 'movimientos', 'Movimientos'))} />
        {invalid && <p className="text-sm text-muted">La fecha "hasta" no puede ser anterior a "desde".</p>}
        {job.result && <p role="status" className="text-sm text-green">{job.result}</p>}
        <ErrorMessage message={job.error} />
      </section>
    </Panel>
  );
}

function BalancesExport() {
  const job = useExport();
  return (
    <Panel title="Saldos de cuentas">
      <section aria-label="Exportar saldos" className="flex flex-col gap-3">
        <p className="text-sm text-muted">El saldo de hoy de cada cuenta, en su moneda.</p>
        <Downloads
          busy={job.busy}
          onExport={(format) =>
            void job.run(async () => {
              const { accounts } = await apiFetch<{ accounts: AccountDto[] }>('/accounts');
              return save(balanceTable(accounts.filter((a) => !a.archived)), format, 'saldos', 'Saldos');
            })
          }
        />
        {job.result && <p role="status" className="text-sm text-green">{job.result}</p>}
        <ErrorMessage message={job.error} />
      </section>
    </Panel>
  );
}

/** Exports generated in the browser (spec §14): CSV for any program, Excel with numeric amounts. */
export function ReportsPage() {
  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-lg font-semibold">Reportes</h1>
      <p className="text-sm text-muted">Cada archivo indica la fecha en que se generó. Los importes van en la moneda de cada cuenta o movimiento.</p>
      <MovementsExport />
      <BalancesExport />
    </div>
  );
}
