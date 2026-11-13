import { afterEach, describe, expect, it } from 'vitest';
import { createTestDb } from '../__fixtures__/db';
import { createApp } from '../app';
import { isLoopbackConnection, startListeners, type Listeners } from './listeners';

let listeners: Listeners | undefined;
afterEach(async () => {
  await listeners?.closeAll();
  listeners = undefined;
});

describe('startListeners (real sockets)', () => {
  it('detects loopback from the TCP peer, so first setup works from the PC', async () => {
    const db = createTestDb();
    const app = createApp({ db, network: { port: 0, isLoopbackRequest: isLoopbackConnection } });
    listeners = await startListeners(app.fetch, { port: 0, addresses: ['127.0.0.1'] });
    const base = `http://127.0.0.1:${listeners.port}`;

    const res = await fetch(`${base}/api/auth/setup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: base },
      body: JSON.stringify({ kind: 'pin', secret: '482915' }),
    });
    expect(res.status).toBe(201);
  });

  it('ignores spoofed forwarding headers when deciding loopback', async () => {
    const db = createTestDb();
    const app = createApp({ db, network: { port: 0, isLoopbackRequest: () => false } });
    listeners = await startListeners(app.fetch, { port: 0, addresses: ['127.0.0.1'] });
    const base = `http://127.0.0.1:${listeners.port}`;
    const res = await fetch(`${base}/api/auth/setup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: base, 'X-Forwarded-For': '127.0.0.1' },
      body: JSON.stringify({ kind: 'pin', secret: '482915' }),
    });
    expect(res.status).toBe(403);
  });

  it('releases the localhost port if a LAN address cannot be bound', async () => {
    const app = createApp({ db: createTestDb(), network: { port: 0 } });
    const probe = await startListeners(app.fetch, { port: 0, addresses: ['127.0.0.1'] });
    const port = probe.port;
    await probe.closeAll();

    // 203.0.113.0/24 is reserved for documentation: never assigned to a local interface.
    await expect(startListeners(app.fetch, { port, addresses: ['127.0.0.1', '203.0.113.1'] })).rejects.toThrow(/EADDRNOTAVAIL/);
    listeners = await startListeners(app.fetch, { port, addresses: ['127.0.0.1'] });
    expect(listeners.port).toBe(port);
  });

  it('closes only the LAN listeners on demand and keeps localhost serving', async () => {
    const app = createApp({ db: createTestDb(), network: { port: 0 } });
    // IPv6 loopback stands in for the LAN address (CI has no LAN; macOS has no 127.0.0.2).
    listeners = await startListeners(app.fetch, { port: 0, addresses: ['127.0.0.1', '::1'] });
    const viaLan = `http://[::1]:${listeners.port}/api/health`;
    expect(listeners.listeningOnLan()).toBe(true);

    await listeners.closeLan();
    expect(listeners.listeningOnLan()).toBe(false);
    await expect(fetch(viaLan, { signal: AbortSignal.timeout(1000) })).rejects.toThrow();
    expect((await fetch(`http://127.0.0.1:${listeners.port}/api/health`)).status).toBe(200);
  });
});
