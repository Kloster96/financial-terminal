import { useState } from 'react';
import type { GoalDto } from '../../../shared/schemas/goals';
import { Dialog } from '../../ui/Dialog';
import { AnnualSection } from '../annual/AnnualSection';
import { Button, ErrorMessage, Panel } from '../../ui/primitives';
import { useGoalBarColor, useGoals, useReorderGoals, useSettings } from './api';
import { GoalCard } from './GoalCard';
import { GoalForm } from './GoalForm';

function GoalSection({ title, goals, colorMode }: { title: string; goals: GoalDto[]; colorMode: 'status' | 'goal' }) {
  const reorder = useReorderGoals();
  const active = goals.filter((g) => !g.archived);
  const move = (index: number, delta: number) => {
    const ids = active.map((g) => g.id);
    [ids[index], ids[index + delta]] = [ids[index + delta] as string, ids[index] as string];
    reorder.mutate(ids);
  };

  return (
    <section aria-label={title} className="flex flex-col gap-3">
      <h2 className="text-sm font-semibold text-muted">{title}</h2>
      {goals.length === 0 && <p className="text-sm text-muted">Todavía no hay metas en esta sección.</p>}
      {goals.map((goal) => {
        const index = active.indexOf(goal);
        return (
          <GoalCard
            key={goal.id}
            goal={goal}
            colorMode={colorMode}
            onMoveUp={index > 0 ? () => move(index, -1) : undefined}
            onMoveDown={index >= 0 && index < active.length - 1 ? () => move(index, 1) : undefined}
          />
        );
      })}
      <ErrorMessage message={reorder.error?.message} />
    </section>
  );
}

export function GoalsPage() {
  const [showArchived, setShowArchived] = useState(false);
  const [creating, setCreating] = useState(false);
  const goals = useGoals(showArchived);
  const settings = useSettings();
  const colorMode = settings.data?.goalBarColorMode ?? 'status';
  const list = goals.data?.goals ?? [];

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-lg font-semibold">Objetivos</h1>
        <Button onClick={() => setCreating(true)}>Nueva meta</Button>
      </div>
      <label className="flex items-center gap-2 text-sm text-muted">
        <input type="checkbox" checked={showArchived} onChange={(e) => setShowArchived(e.target.checked)} />
        Mostrar archivadas
      </label>
      <ErrorMessage message={goals.error?.message} />
      {goals.data && (
        <>
          <GoalSection title="Metas patrimoniales" goals={list.filter((g) => g.kind === 'total')} colorMode={colorMode} />
          <GoalSection title="Metas secundarias" goals={list.filter((g) => g.kind !== 'total')} colorMode={colorMode} />
        </>
      )}
      <AnnualSection />
      <Dialog open={creating} title="Nueva meta" onClose={() => setCreating(false)}>
        {creating && <GoalForm onDone={() => setCreating(false)} />}
      </Dialog>
    </div>
  );
}

export function GoalSettings() {
  const settings = useSettings();
  const update = useGoalBarColor();
  // Set synchronously in onChange: mutation state arrives a tick later, and until then React would snap the box back.
  const [saving, setSaving] = useState<'status' | 'goal'>();
  const mode = saving ?? settings.data?.goalBarColorMode;
  return (
    <Panel title="Metas">
      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          checked={mode === 'goal'}
          disabled={!settings.data || saving !== undefined}
          onChange={(e) => {
            const next = e.target.checked ? 'goal' : 'status';
            setSaving(next);
            update.mutate(next, { onSettled: () => setSaving(undefined) });
          }}
        />
        Usar el color de cada meta en su barra de progreso
      </label>
      <p className="mt-2 text-xs text-muted">El estado (en camino, cumplida, superada) siempre se muestra en texto.</p>
      <ErrorMessage message={update.error?.message} />
    </Panel>
  );
}
