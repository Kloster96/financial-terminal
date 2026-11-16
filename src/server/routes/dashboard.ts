import { Hono } from 'hono';
import { dashboardQuerySchema, homeModulesSchema } from '../../shared/schemas/home';
import type { Database } from '../db/connection';
import { setHomeModules } from '../db/repositories/settings';
import { HttpError, parseBody } from '../http/errors';
import type { AppEnv } from '../http/session';
import { dashboard } from '../services/dashboard';

export function dashboardRoutes(db: Database, now: () => Date): Hono<AppEnv> {
  const routes = new Hono<AppEnv>();

  routes.get('/dashboard', (c) => {
    const query = dashboardQuerySchema.safeParse(c.req.query());
    if (!query.success) throw new HttpError(400, 'VALIDATION_ERROR', query.error.issues.map((i) => i.message).join('; '));
    return c.json(dashboard(db, now(), query.data));
  });

  routes.put('/settings/home-modules', async (c) => {
    const { modules } = await parseBody(c, homeModulesSchema);
    setHomeModules(db, modules, now());
    return c.json({ modules });
  });

  return routes;
}
