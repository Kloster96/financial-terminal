import { useState, type FormEvent } from 'react';
import { GOAL_COLOR_KEYS, GOAL_ICON_KEYS, type GoalColorKey, type GoalIconKey } from '../../../shared/goals';
import type { GoalDto, GoalKind } from '../../../shared/schemas/goals';
import { parseAmountInput } from '../../lib/input';
import { GOAL_ICONS } from '../../ui/goal-icons';
import { Button, ErrorMessage, TextField } from '../../ui/primitives';
import { useOperationId } from '../../ui/useOperationId';
import { GOAL_COLORS } from '../../ui/tokens/colors';
import { useCreateGoal, useUpdateGoal } from './api';
import { COLOR_LABELS, ICON_LABELS, KIND_LABELS } from './labels';

function OptionChip({ name, checked, onChange, children, label }: { name: string; checked: boolean; onChange: () => void; children: React.ReactNode; label: string }) {
  return (
    <label className={`flex size-11 cursor-pointer items-center justify-center rounded-md border ${checked ? 'border-cyan' : 'border-line'}`} title={label}>
      <input type="radio" name={name} checked={checked} onChange={onChange} className="sr-only" aria-label={label} />
      {children}
    </label>
  );
}

/** Create or edit a goal (§8.12). The kind is fixed once created. */
export function GoalForm({ goal, onDone }: { goal?: GoalDto; onDone: () => void }) {
  const create = useCreateGoal();
  const update = useUpdateGoal();
  const op = useOperationId();
  const opId = op.id;
  const [kind, setKind] = useState<GoalKind>(goal?.kind ?? 'monthly');
  const [name, setName] = useState(goal?.name ?? '');
  const [target, setTarget] = useState(goal?.target ?? '');
  const [startsOn, setStartsOn] = useState(goal?.startsOn ?? '');
  const [endsOn, setEndsOn] = useState(goal?.endsOn ?? '');
  const [colorKey, setColorKey] = useState<GoalColorKey | null>((goal?.colorKey as GoalColorKey | null) ?? null);
  const [icon, setIcon] = useState<GoalIconKey | null>((goal?.icon as GoalIconKey | null) ?? null);
  const [problem, setProblem] = useState<string>();

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const amount = parseAmountInput(target);
    if (!name.trim()) return setProblem('Falta el nombre.');
    if (!amount || !/[1-9]/.test(amount)) return setProblem('El monto tiene que ser un número positivo con hasta 2 decimales.');
    if (startsOn && endsOn && endsOn < startsOn) return setProblem('La fecha de fin no puede ser anterior a la de inicio.');
    setProblem(undefined);
    const dated = kind !== 'total';
    if (goal) {
      update.mutate(
        {
          id: goal.id,
          name: name.trim(),
          target: amount,
          colorKey,
          icon,
          ...(dated ? { startsOn: startsOn || null, endsOn: endsOn || null } : {}),
        },
        { onSuccess: onDone, onError: op.afterError },
      );
    } else {
      create.mutate(
        {
          opId,
          kind,
          name: name.trim(),
          target: amount,
          ...(colorKey ? { colorKey } : {}),
          ...(icon ? { icon } : {}),
          ...(dated && startsOn ? { startsOn } : {}),
          ...(dated && endsOn ? { endsOn } : {}),
        },
        { onSuccess: onDone, onError: op.afterError },
      );
    }
  };

  return (
    <form className="flex flex-col gap-4" onSubmit={submit} noValidate>
      {!goal && (
        <fieldset className="grid grid-cols-3 gap-2">
          <legend className="mb-1 text-sm text-muted">Tipo de meta</legend>
          {(Object.keys(KIND_LABELS) as GoalKind[]).map((option) => (
            <label
              key={option}
              className={`flex min-h-11 cursor-pointer items-center justify-center rounded-md border px-2 text-center text-sm ${kind === option ? 'border-green text-green' : 'border-line text-muted'}`}
            >
              <input type="radio" name="goal-kind" checked={kind === option} onChange={() => setKind(option)} className="sr-only" />
              {KIND_LABELS[option]}
            </label>
          ))}
        </fieldset>
      )}
      <TextField label="Nombre" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} />
      <TextField label="Monto objetivo" inputMode="decimal" value={target} onChange={(e) => setTarget(e.target.value)} placeholder="0,00" />
      {kind !== 'total' && (
        <div className="grid grid-cols-2 gap-3">
          <TextField label="Desde (opcional)" type="date" value={startsOn} onChange={(e) => setStartsOn(e.target.value)} />
          <TextField label="Hasta (opcional)" type="date" value={endsOn} onChange={(e) => setEndsOn(e.target.value)} />
        </div>
      )}
      <fieldset>
        <legend className="mb-2 text-sm text-muted">Color</legend>
        <div className="flex flex-wrap gap-2">
          <OptionChip name="goal-color" label="Sin color" checked={colorKey === null} onChange={() => setColorKey(null)}>
            <span aria-hidden className="text-xs text-muted">—</span>
          </OptionChip>
          {GOAL_COLOR_KEYS.map((key) => (
            <OptionChip key={key} name="goal-color" label={COLOR_LABELS[key]} checked={colorKey === key} onChange={() => setColorKey(key)}>
              <span aria-hidden className="size-6 rounded-full" style={{ backgroundColor: GOAL_COLORS[key] }} />
            </OptionChip>
          ))}
        </div>
      </fieldset>
      <fieldset>
        <legend className="mb-2 text-sm text-muted">Ícono</legend>
        <div className="flex flex-wrap gap-2">
          {GOAL_ICON_KEYS.map((key) => {
            const Icon = GOAL_ICONS[key];
            return (
              <OptionChip key={key} name="goal-icon" label={ICON_LABELS[key]} checked={icon === key} onChange={() => setIcon(key)}>
                <Icon aria-hidden className="size-5" />
              </OptionChip>
            );
          })}
        </div>
      </fieldset>
      <ErrorMessage message={problem ?? create.error?.message ?? update.error?.message} />
      <div className="grid grid-cols-2 gap-2">
        <Button type="button" variant="secondary" onClick={onDone}>
          Cancelar
        </Button>
        <Button type="submit" disabled={create.isPending || update.isPending}>
          Guardar
        </Button>
      </div>
    </form>
  );
}
