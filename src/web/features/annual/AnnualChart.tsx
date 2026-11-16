import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import type { CurrencyCode } from '../../../core';
import type { AnnualPeriodDto } from '../../../shared/schemas/annual';
import { formatDate, formatMoney } from '../../lib/format';

interface Point {
  /** Position on the year: 0 = start, 1..12 = end of each month. */
  x: number;
  label: string;
  value: string;
}

const HEIGHT = 220;
const PAD = { top: 16, right: 16, bottom: 28, left: 56 };
const monthName = new Intl.DateTimeFormat('es-AR', { month: 'short', timeZone: 'UTC' });
const compact = new Intl.NumberFormat('es-AR', { notation: 'compact', maximumFractionDigits: 1 });
const MONTH_TICKS = Array.from({ length: 12 }, (_, i) => i + 1);

/** Chart points: the initial capital, each month's closing, and today while the year is open. */
export function annualPoints(period: AnnualPeriodDto, today: string): Point[] {
  const points: Point[] = [{ x: 0, label: 'Capital inicial', value: period.initialCapital }];
  for (const snapshot of period.snapshots) {
    const month = Number(snapshot.month.slice(5, 7));
    points.push({ x: month, label: `Cierre de ${monthName.format(new Date(`${snapshot.month}T00:00:00Z`))}`, value: snapshot.patrimony });
  }
  if (period.status === 'open' && Number(today.slice(0, 4)) === period.year) {
    const month = Number(today.slice(5, 7));
    const day = Number(today.slice(8, 10));
    points.push({ x: month - 1 + day / 31, label: `Hoy (${formatDate(today)})`, value: period.current });
  }
  return points;
}

/** Round gridline values (1, 2 or 5 × 10ⁿ apart), about four of them, inside [low, high]. */
export function niceTicks(low: number, high: number): number[] {
  const raw = (high - low) / 4;
  const magnitude = 10 ** Math.floor(Math.log10(raw));
  const step = ([1, 2, 5, 10].find((m) => m * magnitude >= raw) as number) * magnitude;
  const ticks: number[] = [];
  for (let tick = Math.ceil(low / step) * step; tick <= high; tick += step) ticks.push(tick + 0); // + 0 turns -0 into 0
  return ticks;
}

export function useWidth() {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(600);
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => entry && setWidth(entry.contentRect.width));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return { ref, width };
}

/**
 * Monthly evolution of the patrimony against the initial capital and the target (spec §6).
 * Numbers are converted to floats only to place pixels; every figure shown comes from the API.
 */
export function AnnualChart({ period, today }: { period: AnnualPeriodDto; today: string }) {
  const { ref, width } = useWidth();
  const [active, setActive] = useState<number | null>(null);
  const currency = period.currency as CurrencyCode;
  const points = annualPoints(period, today);
  const values = [...points.map((p) => Number(p.value)), Number(period.targetPatrimony)];
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || Math.abs(max) || 1;
  const low = min - span * 0.08;
  const high = max + span * 0.08;
  const plotWidth = Math.max(width - PAD.left - PAD.right, 1);
  const plotHeight = HEIGHT - PAD.top - PAD.bottom;
  const xOf = (x: number) => PAD.left + (x / 12) * plotWidth;
  const yOf = (value: string | number) => PAD.top + (1 - (Number(value) - low) / (high - low)) * plotHeight;
  const ticks = niceTicks(low, high);
  const monthStep = width < 480 ? 3 : 1;
  const path = points.map((p, i) => `${i === 0 ? 'M' : 'L'}${xOf(p.x).toFixed(1)},${yOf(p.value).toFixed(1)}`).join(' ');
  const shown = active !== null ? points[active] : undefined;
  const last = points[points.length - 1] as Point;

  const pick = (event: PointerEvent<SVGRectElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    const x = ((event.clientX - box.left) / box.width) * 12;
    let nearest = 0;
    points.forEach((p, i) => {
      if (Math.abs(p.x - x) < Math.abs((points[nearest] as Point).x - x)) nearest = i;
    });
    setActive(nearest);
  };
  const step = (event: KeyboardEvent<SVGSVGElement>) => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    const delta = event.key === 'ArrowRight' ? 1 : -1;
    setActive((index) => Math.min(Math.max((index ?? (delta > 0 ? -1 : points.length)) + delta, 0), points.length - 1));
  };

  return (
    // overflow-hidden: before the first measurement the SVG is drawn at a default width that must not widen the page.
    <div ref={ref} className="relative w-full min-w-0 overflow-hidden">
      <svg
        role="img"
        aria-label={`Evolución del patrimonio en ${period.year}: de ${formatMoney(period.initialCapital, currency)} a ${formatMoney(last.value, currency)}. Objetivo ${formatMoney(period.targetPatrimony, currency)}.`}
        width={width}
        height={HEIGHT}
        tabIndex={0}
        onKeyDown={step}
        onBlur={() => setActive(null)}
        className="block text-muted outline-none focus-visible:ring-2 focus-visible:ring-cyan"
      >
        {ticks.map((tick) => (
          <g key={tick}>
            <line x1={PAD.left} x2={width - PAD.right} y1={yOf(tick)} y2={yOf(tick)} stroke="var(--color-line)" strokeWidth={1} />
            <text x={PAD.left - 8} y={yOf(tick)} dy="0.32em" textAnchor="end" fontSize={11} fill="currentColor">
              {compact.format(tick)}
            </text>
          </g>
        ))}
        {MONTH_TICKS.filter((m) => m % monthStep === 0).map((m) => (
          <text key={m} x={xOf(m)} y={HEIGHT - 8} textAnchor="middle" fontSize={11} fill="currentColor">
            {monthName.format(new Date(Date.UTC(2000, m - 1, 1)))}
          </text>
        ))}
        <line x1={PAD.left} x2={width - PAD.right} y1={yOf(period.targetPatrimony)} y2={yOf(period.targetPatrimony)} stroke="currentColor" strokeWidth={1.5} strokeDasharray="6 4" />
        <text x={width - PAD.right} y={yOf(period.targetPatrimony) - 6} textAnchor="end" fontSize={11} fill="currentColor">
          Objetivo
        </text>
        <line x1={PAD.left} x2={width - PAD.right} y1={yOf(period.initialCapital)} y2={yOf(period.initialCapital)} stroke="currentColor" strokeWidth={1} strokeDasharray="2 3" />
        <path d={path} fill="none" stroke="var(--color-fg)" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
        {shown && <line x1={xOf(shown.x)} x2={xOf(shown.x)} y1={PAD.top} y2={HEIGHT - PAD.bottom} stroke="var(--color-muted)" strokeWidth={1} />}
        {points.map((p, i) => (
          <circle key={`${p.x}-${p.label}`} cx={xOf(p.x)} cy={yOf(p.value)} r={i === active ? 5 : 4} fill="var(--color-fg)" stroke="var(--color-panel)" strokeWidth={2} />
        ))}
        <rect
          x={PAD.left}
          y={PAD.top}
          width={plotWidth}
          height={plotHeight}
          fill="transparent"
          onPointerMove={pick}
          onPointerDown={pick}
          onPointerLeave={() => setActive(null)}
        />
      </svg>
      {shown && (
        <div
          role="status"
          className="pointer-events-none absolute top-1 rounded-md border border-line bg-panel-raised px-3 py-2 text-xs shadow"
          style={xOf(shown.x) > width / 2 ? { right: width - xOf(shown.x) + 8 } : { left: xOf(shown.x) + 8 }}
        >
          <p className="text-muted">{shown.label}</p>
          <p className="tabular font-mono text-fg">{formatMoney(shown.value, currency)}</p>
        </div>
      )}
    </div>
  );
}
