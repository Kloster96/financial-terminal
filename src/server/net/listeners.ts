import { createAdaptorServer } from '@hono/node-server';
import { getConnInfo } from '@hono/node-server/conninfo';
import type { Context } from 'hono';
import type { Server as HttpServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { isLoopbackAddress } from '../config';

type FetchCallback = Parameters<typeof createAdaptorServer>[0]['fetch'];
type Server = ReturnType<typeof createAdaptorServer>;

export interface Listeners {
  readonly port: number;
  listeningOnLan(): boolean;
  /** Stops serving the LAN right away, dropping open connections; localhost keeps working. */
  closeLan(): Promise<void>;
  closeAll(): Promise<void>;
}

/** Loopback is decided by the TCP peer address, never by headers such as X-Forwarded-For. */
export const isLoopbackConnection = (c: Context): boolean => isLoopbackAddress(getConnInfo(c).remote.address);

function listen(fetch: FetchCallback, port: number, address: string): Promise<Server> {
  const server = createAdaptorServer({ fetch });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, address, () => {
      server.off('error', reject);
      resolve(server);
    });
  });
}

function close(server: Server): Promise<void> {
  return new Promise((resolve) => {
    // createAdaptorServer builds a plain HTTP/1.1 server; drop keep-alive sockets so closing is immediate.
    (server as HttpServer).closeAllConnections();
    server.close(() => resolve());
  });
}

/**
 * One server per address: the first is localhost, the rest are LAN addresses. They share a port
 * (resolved from the first when port is 0).
 */
export async function startListeners(fetch: FetchCallback, input: { port: number; addresses: readonly string[] }): Promise<Listeners> {
  const [primaryAddress = '127.0.0.1', ...lanAddresses] = input.addresses;
  const primary = await listen(fetch, input.port, primaryAddress);
  const port = (primary.address() as AddressInfo).port;
  let lan: Server[] = [];
  try {
    lan = await Promise.all(lanAddresses.map((address) => listen(fetch, port, address)));
  } catch (error) {
    await close(primary);
    throw error;
  }

  const closeLan = async () => {
    const closing = lan;
    lan = [];
    await Promise.all(closing.map(close));
  };
  return {
    port,
    listeningOnLan: () => lan.length > 0,
    closeLan,
    async closeAll() {
      await closeLan();
      await close(primary);
    },
  };
}
