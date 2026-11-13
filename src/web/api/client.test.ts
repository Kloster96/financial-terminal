import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError, apiFetch } from './client';

const respond = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  vi.spyOn(globalThis, 'fetch').mockResolvedValue(
    new Response(body === undefined ? null : JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...headers } }),
  );

afterEach(() => vi.restoreAllMocks());

describe('apiFetch', () => {
  it('sends JSON to the same-origin API and returns the parsed body', async () => {
    const fetchSpy = respond(200, { authenticated: true });
    await expect(apiFetch('/auth/login', { method: 'POST', body: { secret: '482915' } })).resolves.toEqual({ authenticated: true });
    const [url, init] = fetchSpy.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('/api/auth/login');
    expect(init.method).toBe('POST');
    expect(init.credentials).toBe('same-origin');
    expect(new Headers(init.headers).get('Content-Type')).toBe('application/json');
    expect(init.body).toBe('{"secret":"482915"}');
  });

  it('sends the operation id as Idempotency-Key and supports PATCH', async () => {
    const fetchSpy = respond(201, { id: 'x' });
    await apiFetch('/accounts', { method: 'POST', body: { name: 'Galicia' }, idempotencyKey: 'op-123' });
    expect(new Headers((fetchSpy.mock.calls[0] as [string, RequestInit])[1].headers).get('Idempotency-Key')).toBe('op-123');
    respond(200, {});
    await apiFetch('/accounts/x', { method: 'PATCH', body: { archived: true } });
  });

  it('returns undefined for 204 responses', async () => {
    respond(204, undefined);
    await expect(apiFetch('/auth/logout', { method: 'POST' })).resolves.toBeUndefined();
  });

  it('turns server errors into Spanish messages, keeping the code', async () => {
    respond(401, { error: { code: 'INVALID_CREDENTIALS', message: 'Wrong password or PIN' } });
    const error = await apiFetch('/auth/login', { method: 'POST', body: {} }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ code: 'INVALID_CREDENTIALS', status: 401, message: 'Contraseña o PIN incorrecto.' });
  });

  it('includes the lockout wait from Retry-After', async () => {
    respond(429, { error: { code: 'LOCKED', message: 'Too many failed attempts' } }, { 'Retry-After': '60' });
    const error = (await apiFetch('/auth/login', { method: 'POST', body: {} }).catch((e: unknown) => e)) as ApiError;
    expect(error.message).toBe('Demasiados intentos fallidos. Se podrá volver a intentar en 1 minuto.');
  });

  it('reports an unreachable server as a connection problem', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('Failed to fetch'));
    const error = (await apiFetch('/auth/status').catch((e: unknown) => e)) as ApiError;
    expect(error).toMatchObject({ code: 'NETWORK_ERROR', status: 0 });
    expect(error.message).toContain('No hay conexión');
  });

  it('handles error responses without a JSON body', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('Bad gateway', { status: 502 }));
    const error = (await apiFetch('/auth/status').catch((e: unknown) => e)) as ApiError;
    expect(error).toMatchObject({ code: 'INTERNAL_ERROR', status: 502 });
  });
});
