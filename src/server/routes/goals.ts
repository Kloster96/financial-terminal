import { Hono } from 'hono';
import { contributionSchema, createGoalSchema, goalBarColorSchema, reorderGoalsSchema, updateGoalSchema } from '../../shared/schemas/goals';
import type { Database } from '../db/connection';
import { setGoalBarColorMode } from '../db/repositories/settings';
import { parseBody } from '../http/errors';
import { rejectFutureDates } from '../http/dates';
import type { AppEnv } from '../http/session';
import {
  addContribution,
  createGoal,
  goalHistory,
  listGoalDtos,
  listPeriodContributions,
  reorderGoals,
  reverseContribution,
  setGoalArchived,
  updateGoal,
} from '../services/goals';

export function goalRoutes(db: Database, now: () => Date): Hono<AppEnv> {
  const routes = new Hono<AppEnv>();
  const key = (header: string | undefined) => header ?? '';

  routes.get('/goals', (c) => c.json({ goals: listGoalDtos(db, now(), c.req.query('archived') === 'all') }));

  routes.post('/goals', async (c) => {
    const body = await parseBody(c, createGoalSchema);
    return c.json(createGoal(db, key(c.req.header('Idempotency-Key')), body, now()).result, 201);
  });

  routes.post('/goals/reorder', async (c) => {
    const { ids } = await parseBody(c, reorderGoalsSchema);
    return c.json(reorderGoals(db, key(c.req.header('Idempotency-Key')), ids, now()).result);
  });

  routes.patch('/goals/:id', async (c) => {
    const body = await parseBody(c, updateGoalSchema);
    return c.json(updateGoal(db, c.req.param('id'), body, now()));
  });

  for (const [action, archived] of [['archive', true], ['unarchive', false]] as const) {
    routes.post(`/goals/:id/${action}`, (c) => {
      return c.json(setGoalArchived(db, key(c.req.header('Idempotency-Key')), c.req.param('id'), archived, now()).result);
    });
  }

  routes.get('/goals/:id/history', (c) => c.json(goalHistory(db, c.req.param('id'), now())));

  routes.get('/goals/periods/:id/contributions', (c) => c.json({ contributions: listPeriodContributions(db, c.req.param('id')) }));

  routes.post('/goals/periods/:id/contributions', async (c) => {
    const body = await parseBody(c, contributionSchema);
    rejectFutureDates(db, now(), body.contributedOn);
    return c.json(addContribution(db, key(c.req.header('Idempotency-Key')), c.req.param('id'), body, now()).result, 201);
  });

  routes.post('/goals/contributions/:id/reverse', (c) =>
    c.json(reverseContribution(db, key(c.req.header('Idempotency-Key')), c.req.param('id'), now()).result, 201),
  );

  routes.put('/settings/goal-bar-color', async (c) => {
    const { mode } = await parseBody(c, goalBarColorSchema);
    setGoalBarColorMode(db, mode, now());
    return c.json({ goalBarColorMode: mode });
  });

  return routes;
}
