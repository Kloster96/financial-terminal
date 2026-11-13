import type { ApiErrorBody } from '../../shared/errors';
import { errorMessage } from '../i18n/errors';

/** An API failure with the server's stable code and a Spanish message ready to show. */
export class ApiError extends Error {
  override readonly name = 'ApiError';
  readonly code: string;
  readonly status: number;

  constructor(code: string, status: number, message: string) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

interface RequestOptions {
  readonly method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  readonly body?: unknown;
  /** Operation id for idempotent writes; reuse it when retrying the same submission (ADR 0011). */
  readonly idempotencyKey?: string;
}

async function readErrorBody(response: Response): Promise<ApiErrorBody | undefined> {
  try {
    return (await response.json()) as ApiErrorBody;
  } catch {
    return undefined;
  }
}

/**
 * Same-origin JSON call to the local server. The session travels in the httpOnly cookie, so
 * no token is ever handled here (ADR 0013).
 */
export async function apiFetch<T>(path: string, options: RequestOptions = {}): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`/api${path}`, {
      method: options.method ?? 'GET',
      credentials: 'same-origin',
      headers: {
        ...(options.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(options.idempotencyKey ? { 'Idempotency-Key': options.idempotencyKey } : {}),
      },
      ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
    });
  } catch {
    throw new ApiError('NETWORK_ERROR', 0, errorMessage('NETWORK_ERROR'));
  }

  if (response.ok) {
    return (response.status === 204 ? undefined : await response.json()) as T;
  }
  const code = (await readErrorBody(response))?.error.code ?? 'INTERNAL_ERROR';
  const retryAfter = response.headers.get('Retry-After');
  const message = errorMessage(code, retryAfter ? { retryAfterSeconds: Number(retryAfter) } : {});
  throw new ApiError(code, response.status, message);
}
