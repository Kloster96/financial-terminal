import { Link } from '@tanstack/react-router';
import { Panel } from '../ui/primitives';
import { SECONDARY_NAV } from './navigation';

/** Placeholder for sections built in later stages. Shows no figures: no fictitious data (spec §15). */
export function ComingSoon({ title }: { title: string }) {
  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-lg font-semibold">{title}</h1>
      <Panel>
        <p className="text-sm text-muted">Esta sección se habilita en una próxima etapa.</p>
      </Panel>
    </div>
  );
}

export function MorePage() {
  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-lg font-semibold">Más</h1>
      <nav aria-label="Más secciones" className="flex flex-col gap-2">
        {SECONDARY_NAV.map((item) => {
          const Icon = item.icon;
          return (
            <Link key={item.to} to={item.to} className="flex min-h-12 items-center gap-3 rounded-lg border border-line bg-panel px-4 text-sm">
              <Icon aria-hidden className="size-5 text-muted" />
              {item.label}
            </Link>
          );
        })}
      </nav>
    </div>
  );
}
