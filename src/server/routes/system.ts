import { Hono } from 'hono';
import { lanSettingSchema, type NetworkStatus } from '../../shared/schemas/settings';
import type { Database } from '../db/connection';
import { getSettings, setLanEnabled } from '../db/repositories/settings';
import { parseBody } from '../http/errors';
import type { AppEnv } from '../http/session';

export interface NetworkDeps {
  readonly port: number;
  /** IPv4 addresses of this PC on the local network. */
  readonly lanAddresses: () => string[];
  /** Whether the running process is bound to the LAN (decided at startup). */
  readonly listeningOnLan?: boolean;
}

export function systemRoutes(db: Database, now: () => Date, network: NetworkDeps): Hono<AppEnv> {
  const routes = new Hono<AppEnv>();
  const listeningOnLan = network.listeningOnLan ?? false;

  routes.get('/system/network', (c) => {
    const { lanEnabled } = getSettings(db);
    const status: NetworkStatus = {
      lanEnabled,
      listening: listeningOnLan ? 'lan' : 'localhost',
      urls: [
        `http://localhost:${network.port}`,
        ...(lanEnabled ? network.lanAddresses().map((ip) => `http://${ip}:${network.port}`) : []),
      ],
    };
    return c.json(status);
  });

  routes.put('/settings/lan', async (c) => {
    const { enabled } = await parseBody(c, lanSettingSchema);
    setLanEnabled(db, enabled, now());
    return c.json({ lanEnabled: enabled, restartRequired: enabled !== listeningOnLan });
  });

  return routes;
}
