import { ArrowUp } from 'lucide-react';
import type { HomeModule } from '../../../shared/schemas/home';
import { Button, ErrorMessage, Panel } from '../../ui/primitives';
import { useSavedValue } from '../../ui/useSavedValue';
import { useSettings } from '../goals/api';
import { useSaveHomeModules } from './api';
import { MODULE_TITLES } from './HomeModules';

/** Show/hide and reorder the three home modules (§8.18). The Patrimonio Global block cannot be hidden. */
export function HomeModulesSettings() {
  const settings = useSettings();
  const save = useSaveHomeModules();
  const saved = useSavedValue(settings.data?.homeModules ?? [], (next) => save.mutateAsync(next));
  const modules = saved.value;
  const store = saved.set;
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
                <input type="checkbox" checked={m.visible} disabled={saved.saving} onChange={() => toggle(index)} aria-label={`Mostrar ${MODULE_TITLES[m.key]}`} />
                {MODULE_TITLES[m.key]}
              </label>
              {index > 0 && (
                <Button variant="secondary" className="min-h-9 px-2" aria-label={`Subir ${MODULE_TITLES[m.key]}`} disabled={saved.saving} onClick={() => moveUp(index)}>
                  <ArrowUp aria-hidden className="size-4" />
                </Button>
              )}
            </li>
          ))}
        </ul>
        <ErrorMessage message={saved.error?.message} />
      </section>
    </Panel>
  );
}
