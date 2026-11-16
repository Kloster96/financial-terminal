import { Hono } from 'hono';
import { lanSettingSchema, sessionIdleSchema, type AppSettings, type NetworkStatus } from '../../shared/schemas/settings';
import type { Database } from '../db/connection';
import { getSettings, homeModules, setLanEnabled, setSessionIdleMinutes } from '../db/repositories/settings';
import { parseBody } from '../http/errors';
import type { AppEnv } from '../http/session';

export interface NetworkDeps {
  readonly port: number;
  /** Private IPv4 addresses of this PC on the local network. */
  readonly lanAddresses?: () => string[];
  /** Whether the running process currently serves the LAN. */
  readonly isListeningOnLan?: () => boolean;
  /** Stops serving the LAN immediately. Turning LAN on still needs a restart to bind. */
  readonly closeLan?: () => void | Promise<void>;
}

export function systemRoutes(db: Database, now: () => Date, network: NetworkDeps): Hono<AppEnv> {
  const routes = new Hono<AppEnv>();
  const onLan = () => network.isListeningOnLan?.() ?? false;

  routes.get('/system/network', (c) => {
    const { lanEnabled } = getSettings(db);
    const status: NetworkStatus = {
      lanEnabled,
      listening: onLan() ? 'lan' : 'localhost',
      urls: [
        `http://localhost:${network.port}`,
        ...(lanEnabled ? (network.lanAddresses?.() ?? []).map((ip) => `http://${ip}:${network.port}`) : []),
      ],
    };
    return c.json(status);
  });

  routes.get('/settings', (c) => {
    const { sessionIdleMinutes, lanEnabled, goalBarColorMode } = getSettings(db);
    const settings: AppSettings = { sessionIdleMinutes, lanEnabled, goalBarColorMode, homeModules: homeModules(db) };
    return c.json(settings);
  });

  routes.put('/settings/session-idle', async (c) => {
    const { minutes } = await parseBody(c, sessionIdleSchema);
    setSessionIdleMinutes(db, minutes, now());
    return c.json({ sessionIdleMinutes: minutes });
  });

  routes.put('/settings/lan', async (c) => {
    const { enabled } = await parseBody(c, lanSettingSchema);
    setLanEnabled(db, enabled, now());
    if (!enabled && onLan()) await network.closeLan?.();
    return c.json({ lanEnabled: enabled, restartRequired: enabled && !onLan() });
  });

  return routes;
}
