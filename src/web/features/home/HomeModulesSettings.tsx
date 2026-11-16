import { ArrowUp } from 'lucide-react';
import { useState } from 'react';
import type { HomeModule } from '../../../shared/schemas/home';
import { Button, ErrorMessage, Panel } from '../../ui/primitives';
import { useSettings } from '../goals/api';
import { useSaveHomeModules } from './api';
import { MODULE_TITLES } from './HomeModules';

/** Show/hide and reorder the three home modules (§8.18). The Patrimonio Global block cannot be hidden. */
export function HomeModulesSettings() {
  const settings = useSettings();
  const save = useSaveHomeModules();
  // Set synchronously on click: mutation state arrives a tick later, and until then React would undo the checkbox.
  const [saving, setSaving] = useState<HomeModule[] | null>(null);
  const modules: HomeModule[] = saving ?? settings.data?.homeModules ?? [];

  const store = (next: HomeModule[]) => {
    setSaving(next);
    save.mutate(next, { onSettled: () => setSaving(null) });
  };
  const toggle = (index: number) => store(modules.map((m, i) => (i === index ? { ...m, visible: !m.visible } : m)));
  const moveUp = (index: number) => {
    const next = [...modules];
    [next[index - 1], next[index]] = [next[index] as HomeModule, next[index - 1] as HomeModule];
    store(next);
  };

  return (
    <Panel title="Inicio">
      <section aria-label="Módulos del Inicio" className="flex flex-col gap-3">
        <p className="text-xs text-muted">Elegí qué módulos ver y en qué orden. El patrimonio global siempre se muestra arriba.</p>
        <ul className="flex flex-col divide-y divide-line">
          {modules.map((m, index) => (
            <li key={m.key} className="flex items-center justify-between gap-3 py-2">
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={m.visible} disabled={saving !== null} onChange={() => toggle(index)} aria-label={`Mostrar ${MODULE_TITLES[m.key]}`} />
                {MODULE_TITLES[m.key]}
              </label>
              {index > 0 && (
                <Button variant="secondary" className="min-h-9 px-2" aria-label={`Subir ${MODULE_TITLES[m.key]}`} disabled={saving !== null} onClick={() => moveUp(index)}>
                  <ArrowUp aria-hidden className="size-4" />
                </Button>
              )}
            </li>
          ))}
        </ul>
        <ErrorMessage message={save.error?.message} />
      </section>
    </Panel>
  );
}
