import { ArrowDown, ArrowUp } from 'lucide-react';
import { useState } from 'react';
import type { CurrencyCode } from '../../../core';
import { isGoalIconKey } from '../../../shared/goals';
import type { GoalDto, GoalProgressDto } from '../../../shared/schemas/goals';
import { formatDate, formatMoney, formatPercent } from '../../lib/format';
import { Dialog } from '../../ui/Dialog';
import { GOAL_ICONS } from '../../ui/goal-icons';
import { Button } from '../../ui/primitives';
import { goalColor, STATUS_COLORS } from '../../ui/tokens/colors';
import { useArchiveGoal, useGoalHistory } from './api';
import { ContributionPanel } from './ContributionPanel';
import { GoalForm } from './GoalForm';
import { KIND_LABELS, statusLabel } from './labels';

export type BarColorMode = 'status' | 'goal';

/** Width capped at 100 %, real value in text and aria (spec §4). The status is always written out. */
export function ProgressBar({ progress, color, mode, label }: { progress: GoalProgressDto; color: string; mode: BarColorMode; label: string }) {
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={Math.max(100, Number(progress.percent))}
      aria-valuenow={Number(progress.percent)}
      aria-valuetext={`${formatPercent(progress.percent)}, ${statusLabel(progress)}`}
      data-band={progress.band}
      data-color-mode={mode}
      className="h-2.5 w-full overflow-hidden rounded-full bg-line"
    >
      <div className="h-full rounded-full" style={{ width: `${progress.barPercent}%`, backgroundColor: color }} />
    </div>
  );
}

function periodText(goal: GoalDto): string | null {
  if (goal.kind === 'monthly' && goal.period) return `Mes desde ${formatDate(goal.period.start)}`;
  if (goal.kind === 'purchase' && goal.period?.end) return `Hasta ${formatDate(goal.period.end)}`;
  if (goal.kind === 'purchase') return 'Sin fecha límite';
  return null;
}

function HistoryList({ goal }: { goal: GoalDto }) {
  const history = useGoalHistory(goal.id, true);
  const currency = goal.currency as CurrencyCode;
  return (
    <ul className="flex flex-col divide-y divide-line text-sm">
      {history.data?.periods.map((period) => (
        <li key={period.id} className="flex items-center justify-between gap-3 py-2">
          <span className="text-muted">
            {formatDate(period.start)} · {period.status === 'open' ? 'En curso' : 'Cerrado'}
          </span>
          <span className="tabular font-mono">
            {formatMoney(period.progress.current, currency)} · {formatPercent(period.progress.percent)}
          </span>
        </li>
      ))}
    </ul>
  );
}

type Panel = 'edit' | 'contribute' | 'history' | null;

export function GoalCard({
  goal,
  colorMode,
  onMoveUp,
  onMoveDown,
  reordering = false,
}: {
  goal: GoalDto;
  colorMode: BarColorMode;
  onMoveUp?: (() => void) | undefined;
  onMoveDown?: (() => void) | undefined;
  /** While a new order is saved, a second click would be computed from the old one. */
  reordering?: boolean;
}) {
  const archive = useArchiveGoal();
  const [panel, setPanel] = useState<Panel>(null);
  const close = () => setPanel(null);
  const currency = goal.currency as CurrencyCode;
  const Icon = goal.icon && isGoalIconKey(goal.icon) ? GOAL_ICONS[goal.icon] : null;
  const identity = goalColor(goal.colorKey);
  const barColor = colorMode === 'goal' ? identity : STATUS_COLORS[goal.progress.band];
  const canContribute = goal.kind !== 'total' && goal.period?.status === 'open' && !goal.archived;
  const period = periodText(goal);

  return (
    <article data-testid="goal" className="flex flex-col gap-3 rounded-lg border border-line bg-panel p-4" style={{ borderLeft: `4px solid ${identity}` }}>
      <header className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-3">
          {Icon && <Icon aria-hidden className="size-5 shrink-0" style={{ color: identity }} />}
          <div>
            <h3 className="font-semibold">{goal.name}</h3>
            <p className="text-xs text-muted">
              {KIND_LABELS[goal.kind]}
              {period && ` · ${period}`}
              {goal.archived && ' · Archivada'}
            </p>
          </div>
        </div>
        <div className="flex gap-1">
          {onMoveUp && (
            <Button variant="secondary" className="min-h-9 px-2" aria-label={`Subir ${goal.name}`} disabled={reordering} onClick={onMoveUp}>
              <ArrowUp aria-hidden className="size-4" />
            </Button>
          )}
          {onMoveDown && (
            <Button variant="secondary" className="min-h-9 px-2" aria-label={`Bajar ${goal.name}`} disabled={reordering} onClick={onMoveDown}>
              <ArrowDown aria-hidden className="size-4" />
            </Button>
          )}
        </div>
      </header>

      <ProgressBar progress={goal.progress} color={barColor} mode={colorMode} label={`Progreso de ${goal.name}`} />
      <div className="flex flex-wrap items-baseline justify-between gap-2 text-sm">
        <span>
          <span className="tabular font-mono font-semibold">{formatPercent(goal.progress.percent)}</span>
          <span className="text-muted"> · {statusLabel(goal.progress)}</span>
        </span>
        <span className="tabular font-mono">
          {formatMoney(goal.progress.current, currency)} / {formatMoney(goal.target, currency)}
        </span>
      </div>
      <p className="text-xs text-muted">
        {goal.progress.surplus !== '0.00' ? `Excedente: ${formatMoney(goal.progress.surplus, currency)}` : `Falta: ${formatMoney(goal.progress.missing, currency)}`}
      </p>

      <div className="flex flex-wrap gap-2">
        {canContribute && <Button onClick={() => setPanel('contribute')}>Aportar</Button>}
        {goal.kind === 'monthly' && (
          <Button variant="secondary" onClick={() => setPanel('history')}>
            Historial
          </Button>
        )}
        {!goal.archived && (
          <Button variant="secondary" onClick={() => setPanel('edit')}>
            Editar
          </Button>
        )}
        <Button variant="secondary" disabled={archive.isPending} onClick={() => archive.mutate({ id: goal.id, archived: !goal.archived })}>
          {goal.archived ? 'Desarchivar' : 'Archivar'}
        </Button>
      </div>

      <Dialog open={panel === 'edit'} title="Editar meta" onClose={close}>
        {panel === 'edit' && <GoalForm goal={goal} onDone={close} />}
      </Dialog>
      <Dialog open={panel === 'contribute'} title={`Aportar a ${goal.name}`} onClose={close}>
        {panel === 'contribute' && <ContributionPanel goal={goal} onDone={close} />}
      </Dialog>
      <Dialog open={panel === 'history'} title={`Historial de ${goal.name}`} onClose={close}>
        {panel === 'history' && <HistoryList goal={goal} />}
      </Dialog>
    </article>
  );
}
