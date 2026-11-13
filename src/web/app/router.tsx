import { createRootRoute, createRoute, createRouter } from '@tanstack/react-router';
import { SecuritySettings } from '../features/settings/SecuritySettings';
import { AppShell } from './AppShell';
import { ComingSoon, MorePage } from './pages';

const rootRoute = createRootRoute({ component: AppShell });

const page = (path: string, title: string) =>
  createRoute({ getParentRoute: () => rootRoute, path, component: () => <ComingSoon title={title} /> });

// Every section has its own URL so back, bookmarks and reload work (spec §11).
const routeTree = rootRoute.addChildren([
  page('/', 'Inicio'),
  page('/movimientos', 'Movimientos'),
  page('/inversiones', 'Inversiones'),
  page('/objetivos', 'Objetivos'),
  page('/proyecciones', 'Proyecciones'),
  page('/historial', 'Historial'),
  page('/reportes', 'Reportes'),
  createRoute({ getParentRoute: () => rootRoute, path: '/mas', component: MorePage }),
  createRoute({ getParentRoute: () => rootRoute, path: '/configuracion', component: SecuritySettings }),
]);

export const router = createRouter({ routeTree });

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router;
  }
}
