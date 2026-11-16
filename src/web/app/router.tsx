import { createRootRoute, createRoute, createRouter } from '@tanstack/react-router';
import { AccountsPage } from '../features/accounts/AccountsPage';
import { GoalsPage } from '../features/goals/GoalsPage';
import { HomePage } from '../features/home/HomePage';
import { parseHomeSearch } from '../features/home/search';
import { MovementsPage } from '../features/movements/MovementsPage';
import { PendingPage } from '../features/pending/PendingPage';
import { ReportsPage } from '../features/reports/ReportsPage';
import { SimulatorPage } from '../features/simulator/SimulatorPage';
import { SecuritySettings } from '../features/settings/SecuritySettings';
import { AppShell } from './AppShell';
import { ComingSoon, MorePage } from './pages';

const rootRoute = createRootRoute({ component: AppShell });

const page = (path: string, title: string) =>
  createRoute({ getParentRoute: () => rootRoute, path, component: () => <ComingSoon title={title} /> });

// Every section has its own URL so back, bookmarks and reload work (spec §11).
const routeTree = rootRoute.addChildren([
  createRoute({ getParentRoute: () => rootRoute, path: '/', component: HomePage, validateSearch: parseHomeSearch }),
  createRoute({ getParentRoute: () => rootRoute, path: '/movimientos', component: MovementsPage }),
  createRoute({ getParentRoute: () => rootRoute, path: '/cuentas', component: AccountsPage }),
  createRoute({ getParentRoute: () => rootRoute, path: '/pendientes', component: PendingPage }),
  page('/inversiones', 'Inversiones'),
  createRoute({ getParentRoute: () => rootRoute, path: '/objetivos', component: GoalsPage }),
  createRoute({ getParentRoute: () => rootRoute, path: '/proyecciones', component: SimulatorPage }),
  page('/historial', 'Historial'),
  createRoute({ getParentRoute: () => rootRoute, path: '/reportes', component: ReportsPage }),
  createRoute({ getParentRoute: () => rootRoute, path: '/mas', component: MorePage }),
  createRoute({ getParentRoute: () => rootRoute, path: '/configuracion', component: SecuritySettings }),
]);

export const router = createRouter({ routeTree });

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router;
  }
}
