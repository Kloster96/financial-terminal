import { Plus } from 'lucide-react';
import { useState } from 'react';
import type { CurrencyCode } from '../../../core';
import type { PendingDto } from '../../../shared/schemas/pending';
import { formatMoney } from '../../lib/format';
import { Dialog } from '../../ui/Dialog';
import { Button } from '../../ui/primitives';
import { useGoals } from '../goals/api';
import { ContributionPanel } from '../goals/ContributionPanel';
import { MovementForm } from '../movements/MovementForm';
import { usePending } from '../pending/api';
import { CreditForm } from '../pending/PendingPage';

type Action = 'movement' | 'contribute' | 'credit' | null;

function Picker({ label, value, onChange, options }: { label: string; value: string; onChange: (id: string) => void; options: { id: string; label: string }[] }) {
  return (
    <label className="flex flex-col gap-1.5 text-sm text-muted">
      {label}
      <select className="min-h-11 rounded-md border border-line bg-bg px-3 text-fg" value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">Elegir…</option>
        {options.map((o) => (
          <option key={o.id} value={o.id}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  );
}

/** Contributions use the goal as stored (in pesos), never the converted home figures. */
function ContributeAction({ initialGoalId, onDone }: { initialGoalId: string; onDone: () => void }) {
  const goals = useGoals(false);
  const [goalId, setGoalId] = useState(initialGoalId);
  const open = (goals.data?.goals ?? []).filter((g) => g.kind !== 'total' && g.period?.status === 'open');
  const goal = open.find((g) => g.id === goalId);
  return (
    <div className="flex flex-col gap-4">
      <Picker label="Meta" value={goalId} onChange={setGoalId} options={open.map((g) => ({ id: g.id, label: g.name }))} />
      {open.length === 0 && goals.isSuccess && <p className="text-sm text-muted">No hay metas que reciban aportes. Creá una en Objetivos.</p>}
      {goal ? (
        <ContributionPanel key={goal.id} goal={goal} onDone={onDone} />
      ) : (
        <Button variant="secondary" onClick={onDone}>
          Cerrar
        </Button>
      )}
    </div>
  );
}

function CreditAction({ onDone }: { onDone: () => void }) {
  const pending = usePending('pending');
  // The chosen item is kept, not looked up in the list: once credited, the refetched list no longer has
  // it, and unmounting CreditForm then would drop its onSuccess, leaving the dialog open.
  const [item, setItem] = useState<PendingDto | undefined>();
  const items = pending.data?.pending ?? [];
  return (
    <div className="flex flex-col gap-4">
      <Picker
        label="Pendiente"
        value={item?.id ?? ''}
        onChange={(id) => setItem(items.find((p) => p.id === id))}
        options={items.map((p) => ({ id: p.id, label: `${p.concept} · ${formatMoney(p.amount, p.currency as CurrencyCode)}` }))}
      />
      {items.length === 0 && pending.isSuccess && <p className="text-sm text-muted">No hay dinero pendiente para acreditar.</p>}
      {item ? (
        <CreditForm key={item.id} item={item} onDone={onDone} />
      ) : (
        <Button variant="secondary" onClick={onDone}>
          Cerrar
        </Button>
      )}
    </div>
  );
}

/** The three quick actions of the home screen (§8.18); on phones "Nuevo movimiento" is also a floating button. */
export function QuickActions({ contributeTo, onContributeHandled }: { contributeTo: string | null; onContributeHandled: () => void }) {
  const [action, setAction] = useState<Action>(null);
  const current: Action = contributeTo ? 'contribute' : action;
  const close = () => {
    setAction(null);
    onContributeHandled();
  };

  return (
    <>
      <div className="flex flex-wrap gap-2">
        <Button onClick={() => setAction('movement')}>Nuevo movimiento</Button>
        <Button variant="secondary" onClick={() => setAction('contribute')}>
          Aportar a una meta
        </Button>
        <Button variant="secondary" onClick={() => setAction('credit')}>
          Acreditar pendiente
        </Button>
      </div>
      <Button
        aria-label="Nuevo movimiento"
        className="fixed right-4 bottom-[calc(5.5rem+env(safe-area-inset-bottom))] z-20 size-14 rounded-full p-0 shadow-lg md:hidden"
        onClick={() => setAction('movement')}
      >
        <Plus aria-hidden className="size-6" />
      </Button>

      <Dialog open={current === 'movement'} title="Registrar movimiento" onClose={close}>
        {current === 'movement' && <MovementForm onDone={close} />}
      </Dialog>
      <Dialog open={current === 'contribute'} title="Aportar a una meta" onClose={close}>
        {current === 'contribute' && <ContributeAction initialGoalId={contributeTo ?? ''} onDone={close} />}
      </Dialog>
      <Dialog open={current === 'credit'} title="Acreditar pendiente" onClose={close}>
        {current === 'credit' && <CreditAction onDone={close} />}
      </Dialog>
    </>
  );
}
