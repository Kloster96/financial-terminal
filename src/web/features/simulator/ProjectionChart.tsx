import { useState, type PointerEvent } from 'react';
import { toMajorString, type CurrencyCode, type ViewedProjection } from '../../../core';
import { formatMoney, formatMonths } from '../../lib/format';
import { niceTicks, useWidth } from '../annual/AnnualChart';

const HEIGHT = 220;
const PAD = { top: 16, right: 16, bottom: 28, left: 56 };
const compact = new Intl.NumberFormat('es-AR', { notation: 'compact', maximumFractionDigits: 1 });

/**
 * Projected patrimony (solid) against what was put in (dashed): the gap between them is the interest.
 * Two series are told apart by line style and a legend, never by color alone. Floats only place pixels.
 */
export function ProjectionChart({ name, projection }: { name: string; projection: ViewedProjection }) {
  const { ref, width } = useWidth();
  const [active, setActive] = useState<number | null>(null);
  const currency = projection.currency as CurrencyCode;
  const points = projection.points;
  const last = points[points.length - 1];
  if (!last) return null;
  const totals = points.map((p) => Number(toMajorString(p.total)));
  const principals = points.map((p) => Number(toMajorString(p.principal)));
  const high = Math.max(...totals, ...principals) * 1.05 || 1;
  const plotWidth = Math.max(width - PAD.left - PAD.right, 1);
  const plotHeight = HEIGHT - PAD.top - PAD.bottom;
  const xOf = (month: number) => PAD.left + (month / last.month) * plotWidth;
  const yOf = (value: number) => PAD.top + (1 - value / high) * plotHeight;
  const path = (values: number[]) => values.map((v, i) => `${i === 0 ? 'M' : 'L'}${xOf(i).toFixed(1)},${yOf(v).toFixed(1)}`).join(' ');
  const yearStep = Math.max(12, Math.ceil(last.month / 12 / (width < 480 ? 3 : 6)) * 12);
  const years = Array.from({ length: Math.floor(last.month / yearStep) }, (_, i) => (i + 1) * yearStep);
  const shown = active !== null ? points[active] : undefined;

  const pick = (event: PointerEvent<SVGRectElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    setActive(Math.min(last.month, Math.max(0, Math.round(((event.clientX - box.left) / box.width) * last.month))));
  };

  return (
    <div ref={ref} className="relative w-full min-w-0 overflow-hidden">
      <ul className="mb-1 flex flex-wrap gap-x-4 text-xs text-muted">
        <li className="flex items-center gap-1.5">
          <span aria-hidden className="inline-block h-0.5 w-4 bg-fg" />
          Patrimonio proyectado
        </li>
        <li className="flex items-center gap-1.5">
          <span aria-hidden className="inline-block w-4 border-t border-dashed border-muted" />
          Capital y aportes
        </li>
      </ul>
      <svg
        role="img"
        aria-label={`Proyección del escenario ${name}: de ${formatMoney(toMajorString(points[0]!.total), currency)} hoy a ${formatMoney(toMajorString(last.total), currency)} en ${formatMonths(last.month)}.`}
        width={width}
        height={HEIGHT}
        className="block text-muted"
      >
        {niceTicks(0, high).map((tick) => (
          <g key={tick}>
            <line x1={PAD.left} x2={width - PAD.right} y1={yOf(tick)} y2={yOf(tick)} stroke="var(--color-line)" strokeWidth={1} />
            <text x={PAD.left - 8} y={yOf(tick)} dy="0.32em" textAnchor="end" fontSize={11} fill="currentColor">
              {compact.format(tick)}
            </text>
          </g>
        ))}
        {years.map((m) => (
          <text key={m} x={xOf(m)} y={HEIGHT - 8} textAnchor="middle" fontSize={11} fill="currentColor">
            {m / 12} {m === 12 ? 'año' : 'años'}
          </text>
        ))}
        <path d={path(principals)} fill="none" stroke="var(--color-muted)" strokeWidth={1.5} strokeDasharray="5 4" />
        <path d={path(totals)} fill="none" stroke="var(--color-fg)" strokeWidth={2} strokeLinejoin="round" />
        {shown && <line x1={xOf(shown.month)} x2={xOf(shown.month)} y1={PAD.top} y2={HEIGHT - PAD.bottom} stroke="var(--color-muted)" strokeWidth={1} />}
        <rect x={PAD.left} y={PAD.top} width={plotWidth} height={plotHeight} fill="transparent" onPointerMove={pick} onPointerDown={pick} onPointerLeave={() => setActive(null)} />
      </svg>
      {shown && (
        <div
          role="status"
          className="pointer-events-none absolute top-6 rounded-md border border-line bg-panel-raised px-3 py-2 text-xs shadow"
          style={xOf(shown.month) > width / 2 ? { right: width - xOf(shown.month) + 8 } : { left: xOf(shown.month) + 8 }}
        >
          <p className="text-muted">{shown.month === 0 ? 'Hoy' : `En ${formatMonths(shown.month)}`}</p>
          <p className="tabular font-mono text-fg">{formatMoney(toMajorString(shown.total), currency)}</p>
          <p className="tabular font-mono text-muted">Aportado: {formatMoney(toMajorString(shown.principal), currency)}</p>
        </div>
      )}
    </div>
  );
}
