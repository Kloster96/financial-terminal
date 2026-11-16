import { useCallback, useState } from 'react';
import { ApiError } from '../api/client';
import { newOperationId } from '../lib/input';

/**
 * The server stores the outcome of an operation under its id, rejections included (ADR 0011). So:
 * - after an answer from the server (4xx), that id is spent: a corrected resubmit needs a new one,
 *   or it would get IDEMPOTENCY_CONFLICT;
 * - after a network error or a 5xx the request may or may not have been applied: keep the id so a
 *   retry is answered from the stored outcome instead of applying twice.
 */
export const shouldRenewOperationId = (error: unknown): boolean => error instanceof ApiError && error.status >= 400 && error.status < 500;

/** One idempotency key per attempt of a form: pass `afterError` to the mutation and `renew` after a success that keeps the form open. */
export function useOperationId() {
  const [id, setId] = useState(newOperationId);
  const renew = useCallback(() => setId(newOperationId()), []);
  const afterError = useCallback((error: unknown) => {
    if (shouldRenewOperationId(error)) setId(newOperationId());
  }, []);
  return { id, renew, afterError };
}
