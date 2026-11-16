import { Link, Outlet } from '@tanstack/react-router';
import { StaleSnapshotsNotice } from '../features/annual/RecalculateSnapshots';
import { BackupWarning } from '../features/backup/BackupSettings';
import { RateSelector } from '../features/rates/RateWidgets';
import { PRIMARY_NAV, SECONDARY_NAV, type NavItem } from './navigation';

const SIDEBAR_ITEMS = [...PRIMARY_NAV.filter((item) => item.to !== '/mas'), ...SECONDARY_NAV];

function SidebarLink({ item }: { item: NavItem }) {
  const Icon = item.icon;
  return (
    <Link
      to={item.to}
      activeOptions={{ exact: item.to === '/' }}
      className="flex min-h-11 items-center gap-3 rounded-md px-3 text-sm text-muted hover:bg-panel-raised hover:text-fg data-[status=active]:bg-panel-raised data-[status=active]:text-green"
    >
      <Icon aria-hidden className="size-5 shrink-0" />
      <span className="hidden xl:inline">{item.label}</span>
      <span className="sr-only xl:hidden">{item.label}</span>
    </Link>
  );
}

/**
 * Phone (< 768 px): bottom bar with the 5 main sections. Tablet: icon sidebar.
 * PC (≥ 1280 px): full sidebar with every section visible (spec §2, §11).
 */
export function AppShell() {
  return (
    <div className="flex min-h-full">
      <aside aria-label="Navegación principal" className="sticky top-0 hidden h-screen w-16 shrink-0 flex-col gap-1 border-r border-line bg-panel p-2 md:flex xl:w-60 xl:p-4">
        <p className="mb-6 hidden px-3 font-mono text-xs font-semibold tracking-[0.25em] text-green xl:block">FINANCIAL TERMINAL</p>
        <nav className="flex flex-col gap-1">
          {SIDEBAR_ITEMS.map((item) => (
            <SidebarLink key={item.to} item={item} />
          ))}
        </nav>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex items-center justify-between border-b border-line px-4 py-3">
          <span className="font-mono text-xs font-semibold tracking-[0.25em] text-green xl:invisible">FINANCIAL TERMINAL</span>
          <div className="flex items-center gap-4">
          <RateSelector />
          <span className="flex items-center gap-2 text-xs text-muted" aria-label="Estado de conexión">
            <span aria-hidden className="size-2 rounded-full bg-green" />
            Conectado
          </span>
          </div>
        </header>
        <main className="flex flex-1 flex-col gap-4 p-4 pb-24 md:pb-6 xl:p-6">
          <BackupWarning />
          <StaleSnapshotsNotice />
          <Outlet />
        </main>
      </div>

      <nav aria-label="Navegación principal" className="fixed inset-x-0 bottom-0 z-10 grid grid-cols-5 border-t border-line bg-panel md:hidden">
        {PRIMARY_NAV.map((item) => {
          const Icon = item.icon;
          return (
            <Link
              key={item.to}
              to={item.to}
              activeOptions={{ exact: item.to === '/' }}
              className="flex min-h-14 flex-col items-center justify-center gap-1 text-[11px] text-muted data-[status=active]:text-green"
            >
              <Icon aria-hidden className="size-5" />
              {item.label}
            </Link>
          );
        })}
      </nav>
    </div>
  );
}
